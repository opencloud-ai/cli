import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UserPlatformIssue } from "@opencloud/contracts";
import { ApiError } from "./api-client.js";
import { isCallerFailure } from "./caller-failure.js";
import {
  buildAckPayload,
  checkAndNotifyResolvedIssues,
  createRefreshingAccountTokenProvider,
  followPlatformIssue,
  formatResolutionNotice,
  isTerminalIssueStatus,
  mapPlatformIssueError,
  MAX_TRACKED_ISSUES_PER_API,
  parseIssueNumberArg,
  parseOptionalIssueIdempotencyKey,
  readTrackedIssues,
  recordTrackedIssue,
  removeTrackedIssues,
  sanitizeTerminalText,
  writeTrackedIssues,
} from "./platform-issues.js";

function sampleIssue(
  overrides: Partial<UserPlatformIssue> = {},
): UserPlatformIssue {
  return {
    issueNumber: 42,
    status: "new",
    title: "Deploy failed with 502",
    details: "Happened during release publish.",
    appId: null,
    requestId: "cli-req-1",
    operationId: null,
    createdAt: "2026-12-14T10:00:00.000Z",
    statusChangedAt: null,
    resolvedAt: null,
    notificationPending: false,
    ...overrides,
  };
}

describe("platform-issues helpers", () => {
  const directories: string[] = [];

  function tempFile(name = "tracked-issues.json"): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), "oc-platform-issues-"));
    directories.push(dir);
    return path.join(dir, name);
  }

  afterEach(() => {
    for (const dir of directories.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses valid issue numbers and rejects invalid values as caller failures", () => {
    expect(parseIssueNumberArg("42")).toBe("42");
    expect(parseIssueNumberArg("#42")).toBe("42");
    expect(parseIssueNumberArg("  #123456  ")).toBe("123456");

    for (const bad of ["", "0", "#0", "-5", "1.5", "abc", "##42", "9".repeat(16)]) {
      let caught: unknown;
      try {
        parseIssueNumberArg(bad);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(isCallerFailure(caught)).toBe(true);
    }
  });

  it("validates optional idempotency keys against server bounds, header safety, and credential shapes", () => {
    expect(parseOptionalIssueIdempotencyKey(undefined)).toBeUndefined();
    expect(parseOptionalIssueIdempotencyKey("  issue-key-123  ")).toBe(
      "issue-key-123",
    );
    expect(parseOptionalIssueIdempotencyKey("a".repeat(200))).toBe(
      "a".repeat(200),
    );
    const credentialLike = "oc_agent_secret_token_123456";
    for (const bad of [
      "",
      "short",
      "a".repeat(201),
      "has space key",
      "bad\r\nheader",
      "non-ascii-é-key",
      credentialLike,
    ]) {
      let caught: unknown;
      try {
        parseOptionalIssueIdempotencyKey(bad);
      } catch (error) {
        caught = error;
      }
      expect(isCallerFailure(caught)).toBe(true);
      expect((caught as { code?: string }).code).toBe("INVALID_IDEMPOTENCY_KEY");
      expect((caught as Error).message).not.toContain(credentialLike);
    }
  });

  it("distinguishes missing/isolated issues from legacy installations on 404", () => {
    const missing = new ApiError(404, "Platform issue #42 was not found", {
      code: "PLATFORM_ISSUE_NOT_FOUND",
    });
    expect(() => mapPlatformIssueError(missing, "42")).toThrow(
      /Platform issue #42 was not found/,
    );
    try {
      mapPlatformIssueError(missing, "42");
    } catch (error) {
      expect(isCallerFailure(error)).toBe(true);
      expect((error as { code?: string }).code).toBe("PLATFORM_ISSUE_NOT_FOUND");
    }

    const legacy = new ApiError(404, "Cannot GET /v1/platform-issues", {
      code: "NOT_FOUND",
    });
    try {
      mapPlatformIssueError(legacy);
    } catch (error) {
      expect(isCallerFailure(error)).toBe(true);
      expect((error as { code?: string }).code).toBe(
        "PLATFORM_ISSUES_UNSUPPORTED",
      );
    }

    const serverError = new ApiError(500, "Internal failure", {
      code: "INTERNAL",
    });
    expect(() => mapPlatformIssueError(serverError)).toThrow(serverError);
  });

  it("persists tracked issue numbers atomically with mode 0600 and ignores corrupt files", () => {
    const file = tempFile();
    expect(readTrackedIssues(file)).toEqual({ schemaVersion: 1, byApi: {} });

    writeFileSync(file, "{bad json");
    expect(readTrackedIssues(file)).toEqual({ schemaVersion: 1, byApi: {} });

    recordTrackedIssue(file, "https://api.opencloud.ai/", 42);
    recordTrackedIssue(file, "https://api.opencloud.ai", 43);
    recordTrackedIssue(file, "https://api.opencloud.ai", 42);

    const store = readTrackedIssues(file);
    expect(store).toEqual({
      schemaVersion: 1,
      byApi: { "https://api.opencloud.ai": { issues: [42, 43] } },
    });
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }

    removeTrackedIssues(
      file,
      "https://api.opencloud.ai/",
      [42],
      "2026-12-14T12:00:00.000Z",
    );
    expect(readTrackedIssues(file)).toEqual({
      schemaVersion: 1,
      byApi: {
        "https://api.opencloud.ai": {
          issues: [43],
          lastCheckedAt: "2026-12-14T12:00:00.000Z",
        },
      },
    });

    removeTrackedIssues(file, "https://api.opencloud.ai", [43]);
    expect(readTrackedIssues(file)).toEqual({ schemaVersion: 1, byApi: {} });

    // Caps tracked issues per API URL.
    const many = Array.from(
      { length: MAX_TRACKED_ISSUES_PER_API + 15 },
      (_, index) => index + 1,
    );
    writeTrackedIssues(file, {
      schemaVersion: 1,
      byApi: { "https://api.opencloud.ai": { issues: many } },
    });
    const reread = readTrackedIssues(file);
    expect(reread.byApi["https://api.opencloud.ai"]?.issues).toHaveLength(
      MAX_TRACKED_ISSUES_PER_API,
    );
    expect(reread.byApi["https://api.opencloud.ai"]?.issues[0]).toBe(16);
  });

  it("sanitizes terminal text including C1/OSC/bidi sequences and preserves user title under branding", () => {
    expect(
      sanitizeTerminalText("\u001b[31mRed\u001b[0m\r\nAlert\u0007   title"),
    ).toBe("Red Alert title");
    expect(
      sanitizeTerminalText(
        "\u001b]52;c;c2VjcmV0\u0007\u009b31mC1\u009d0;title\u009c\u202eSafe\u202c",
      ),
    ).toBe("C1 Safe");
    // Truncation never splits a UTF-16 surrogate pair.
    const emojiTitle = `hello ${"🚀".repeat(10)}`;
    const truncated = sanitizeTerminalText(emojiTitle, 8);
    expect(truncated).toBe("hello …");
    expect(sanitizeTerminalText("x".repeat(150), 20)).toBe(`${"x".repeat(19)}…`);

    const resolved = sampleIssue({
      issueNumber: 77,
      status: "resolved",
      title: "\u001b[32mDeploy timeout\u001b[0m",
      notificationPending: true,
    });
    expect(
      formatResolutionNotice(resolved, {
        productName: "OpenCloud",
        command: "opencloud",
      }),
    ).toBe(
      'OpenCloud issue #77 ("Deploy timeout") is now resolved. Run `opencloud issue get 77` for details.',
    );

    const wontFix = sampleIssue({
      issueNumber: 88,
      status: "wont_fix",
      title: "OpenCloud deploy failed on opencloud app list",
      notificationPending: true,
    });
    expect(
      formatResolutionNotice(wontFix, {
        productName: "Sprout",
        command: "sprout",
      }),
    ).toBe(
      'Sprout issue #88 ("OpenCloud deploy failed on opencloud app list") was closed as won\'t fix. Run `sprout issue get 88` for details.',
    );
  });

  it("builds acknowledgement payloads only for pending terminal issues", () => {
    expect(isTerminalIssueStatus("new")).toBe(false);
    expect(isTerminalIssueStatus("in_progress")).toBe(false);
    expect(isTerminalIssueStatus("resolved")).toBe(true);
    expect(isTerminalIssueStatus("wont_fix")).toBe(true);

    const items = buildAckPayload([
      sampleIssue({ issueNumber: 1, status: "new", notificationPending: false }),
      sampleIssue({
        issueNumber: 2,
        status: "resolved",
        statusChangedAt: "2026-12-14T11:00:00.000Z",
        notificationPending: false,
      }),
      sampleIssue({
        issueNumber: 3,
        status: "resolved",
        statusChangedAt: "2026-12-14T11:00:00.000Z",
        notificationPending: true,
      }),
      sampleIssue({
        issueNumber: 4,
        status: "wont_fix",
        statusChangedAt: "2026-12-14T11:05:00.000Z",
        notificationPending: true,
      }),
    ]);
    expect(items).toEqual([
      {
        issueNumber: 3,
        status: "resolved",
        statusChangedAt: "2026-12-14T11:00:00.000Z",
      },
      {
        issueNumber: 4,
        status: "wont_fix",
        statusChangedAt: "2026-12-14T11:05:00.000Z",
      },
    ]);
  });

  it("follows an issue until terminal status, auto-acks, and times out cleanly", async () => {
    let clock = 1_000;
    const states: UserPlatformIssue[] = [
      sampleIssue({ status: "in_progress" }),
      sampleIssue({
        status: "resolved",
        statusChangedAt: "2026-12-14T11:00:00.000Z",
        resolvedAt: "2026-12-14T11:00:00.000Z",
        notificationPending: true,
      }),
    ];
    let reads = 0;
    const acknowledge = vi.fn().mockResolvedValue({ acknowledged: 1 });

    const finalIssue = await followPlatformIssue({
      issueNumber: "42",
      initial: sampleIssue({ status: "new" }),
      readIssue: async () => states[reads++]!,
      acknowledge,
      intervalMs: 100,
      timeoutMs: 1_000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });

    expect(finalIssue.status).toBe("resolved");
    expect(finalIssue.notificationPending).toBe(false);
    expect(acknowledge).toHaveBeenCalledWith([
      {
        issueNumber: 42,
        status: "resolved",
        statusChangedAt: "2026-12-14T11:00:00.000Z",
      },
    ]);

    // Still returns the terminal issue if best-effort ack fails.
    const failedAck = await followPlatformIssue({
      issueNumber: "42",
      initial: sampleIssue({
        status: "resolved",
        statusChangedAt: "2026-12-14T11:00:00.000Z",
        resolvedAt: "2026-12-14T11:00:00.000Z",
        notificationPending: true,
      }),
      readIssue: async () => sampleIssue(),
      acknowledge: async () => {
        throw new Error("transient ack failure");
      },
      intervalMs: 100,
      timeoutMs: 1_000,
    });
    expect(failedAck.status).toBe("resolved");
    expect(failedAck.notificationPending).toBe(true);

    // Leaves notificationPending true if server returns acknowledged: 0 (e.g. reopened concurrently).
    const zeroAck = await followPlatformIssue({
      issueNumber: "42",
      initial: sampleIssue({
        status: "resolved",
        statusChangedAt: "2026-12-14T11:00:00.000Z",
        resolvedAt: "2026-12-14T11:00:00.000Z",
        notificationPending: true,
      }),
      readIssue: async () => sampleIssue(),
      acknowledge: async () => ({ acknowledged: 0 }),
      intervalMs: 100,
      timeoutMs: 1_000,
    });
    expect(zeroAck.status).toBe("resolved");
    expect(zeroAck.notificationPending).toBe(true);

    // Timeout throws retryable ISSUE_WAIT_TIMEOUT with sub-second formatting.
    let timeoutClock = 0;
    await expect(
      followPlatformIssue({
        issueNumber: "42",
        initial: sampleIssue({ status: "in_progress" }),
        readIssue: async () => sampleIssue({ status: "in_progress" }),
        intervalMs: 100,
        timeoutMs: 250,
        now: () => timeoutClock,
        sleep: async (ms) => {
          timeoutClock += ms;
        },
      }),
    ).rejects.toMatchObject({
      code: "ISSUE_WAIT_TIMEOUT",
      message: expect.stringContaining("Timed out after 250ms"),
      retryable: true,
      fields: { issueNumber: 42, status: "in_progress" },
    });
  });

  it("handles passive terminal resolution notifications, gating, throttling, and error suppression", async () => {
    const file = tempFile();
    const apiUrl = "https://api.opencloud.ai";
    const resolved = sampleIssue({
      issueNumber: 42,
      status: "resolved",
      statusChangedAt: "2026-12-14T11:00:00.000Z",
      resolvedAt: "2026-12-14T11:00:00.000Z",
      notificationPending: true,
    });
    const listUnseen = vi.fn().mockResolvedValue([resolved]);
    const acknowledge = vi.fn().mockResolvedValue({ acknowledged: 1 });
    const stderrLines: string[] = [];

    // Zero network calls when nothing is tracked locally.
    expect(
      await checkAndNotifyResolvedIssues({
        settingsFile: file,
        apiUrl,
        listUnseen,
        acknowledge,
        stderrIsTTY: true,
        writeStderr: (line) => stderrLines.push(line),
        env: {},
      }),
    ).toBe(0);
    expect(listUnseen).not.toHaveBeenCalled();

    recordTrackedIssue(file, apiUrl, 42);
    recordTrackedIssue(file, apiUrl, 43);

    // Skipped on non-TTY unless OPENCLOUD_ISSUE_NOTIFICATIONS=1.
    expect(
      await checkAndNotifyResolvedIssues({
        settingsFile: file,
        apiUrl,
        listUnseen,
        acknowledge,
        stderrIsTTY: false,
        writeStderr: (line) => stderrLines.push(line),
        env: {},
      }),
    ).toBe(0);
    expect(listUnseen).not.toHaveBeenCalled();

    // Skipped when explicitly disabled even on TTY.
    expect(
      await checkAndNotifyResolvedIssues({
        settingsFile: file,
        apiUrl,
        listUnseen,
        acknowledge,
        stderrIsTTY: true,
        writeStderr: (line) => stderrLines.push(line),
        env: { OPENCLOUD_ISSUE_NOTIFICATIONS: "0" },
      }),
    ).toBe(0);
    expect(listUnseen).not.toHaveBeenCalled();

    // Notifies on TTY, acks, and drops only the resolved issue from local tracking.
    const t0 = new Date("2026-12-14T12:00:00.000Z");
    expect(
      await checkAndNotifyResolvedIssues({
        settingsFile: file,
        apiUrl,
        listUnseen,
        acknowledge,
        stderrIsTTY: true,
        writeStderr: (line) => stderrLines.push(line),
        env: {},
        now: () => t0,
      }),
    ).toBe(1);
    expect(stderrLines).toHaveLength(1);
    expect(stderrLines[0]).toContain('OpenCloud issue #42 ("Deploy failed with 502") is now resolved.');
    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(readTrackedIssues(file).byApi[apiUrl]).toEqual({
      issues: [43],
      lastCheckedAt: t0.toISOString(),
    });

    // Throttled within 60 seconds even when OPENCLOUD_ISSUE_NOTIFICATIONS=1.
    listUnseen.mockClear();
    expect(
      await checkAndNotifyResolvedIssues({
        settingsFile: file,
        apiUrl,
        listUnseen,
        acknowledge,
        stderrIsTTY: false,
        writeStderr: (line) => stderrLines.push(line),
        env: { OPENCLOUD_ISSUE_NOTIFICATIONS: "1" },
        now: () => new Date("2026-12-14T12:00:30.000Z"),
      }),
    ).toBe(0);
    expect(listUnseen).not.toHaveBeenCalled();

    // Runs again after 60 seconds; if ack returns 0 (concurrent reopen), keeps issue #43 tracked.
    const resolved43 = sampleIssue({
      issueNumber: 43,
      status: "wont_fix",
      statusChangedAt: "2026-12-14T12:01:00.000Z",
      resolvedAt: "2026-12-14T12:01:00.000Z",
      notificationPending: true,
    });
    listUnseen.mockResolvedValueOnce([resolved43]);
    const partialAck = vi.fn().mockResolvedValue({ acknowledged: 0 });
    const t2 = new Date("2026-12-14T12:01:05.000Z");
    expect(
      await checkAndNotifyResolvedIssues({
        settingsFile: file,
        apiUrl,
        listUnseen,
        acknowledge: partialAck,
        stderrIsTTY: true,
        writeStderr: (line) => stderrLines.push(line),
        env: {},
        now: () => t2,
      }),
    ).toBe(1);
    expect(readTrackedIssues(file).byApi[apiUrl]).toEqual({
      issues: [43],
      lastCheckedAt: t2.toISOString(),
    });

    // Swallows listUnseen errors silently AND persists lastCheckedAt for 60s backoff.
    const t3 = new Date("2026-12-14T12:02:10.000Z");
    const offlineList = vi.fn().mockRejectedValue(new Error("offline"));
    expect(
      await checkAndNotifyResolvedIssues({
        settingsFile: file,
        apiUrl,
        listUnseen: offlineList,
        acknowledge,
        stderrIsTTY: false,
        writeStderr: (line) => stderrLines.push(line),
        env: { OPENCLOUD_ISSUE_NOTIFICATIONS: "1" },
        now: () => t3,
      }),
    ).toBe(0);
    expect(offlineList).toHaveBeenCalledTimes(1);
    expect(readTrackedIssues(file).byApi[apiUrl]).toEqual({
      issues: [43],
      lastCheckedAt: t3.toISOString(),
    });
    // Backed off within 60s after the error.
    expect(
      await checkAndNotifyResolvedIssues({
        settingsFile: file,
        apiUrl,
        listUnseen: offlineList,
        acknowledge,
        stderrIsTTY: false,
        writeStderr: (line) => stderrLines.push(line),
        env: { OPENCLOUD_ISSUE_NOTIFICATIONS: "1" },
        now: () => new Date("2026-12-14T12:02:30.000Z"),
      }),
    ).toBe(0);
    expect(offlineList).toHaveBeenCalledTimes(1);
  });

  it("caches account tokens while fresh and deduplicates refreshes when nearing expiry", async () => {
    let nowMs = Date.parse("2026-12-14T12:00:00.000Z");
    const refresh = vi.fn().mockImplementation(async () => ({
      accessToken: "refreshed-token",
      accessExpiresAt: new Date(nowMs + 15 * 60_000).toISOString(),
    }));
    const tokenProvider = createRefreshingAccountTokenProvider(
      {
        accessToken: "initial-token",
        accessExpiresAt: "2026-12-14T12:15:00.000Z",
      },
      refresh,
      () => nowMs,
    );

    expect(await tokenProvider()).toBe("initial-token");
    expect(refresh).not.toHaveBeenCalled();

    // Advance into the 60s refresh window; concurrent calls share one refresh.
    nowMs = Date.parse("2026-12-14T12:14:05.000Z");
    const [a, b] = await Promise.all([tokenProvider(), tokenProvider()]);
    expect(a).toBe("refreshed-token");
    expect(b).toBe("refreshed-token");
    expect(refresh).toHaveBeenCalledTimes(1);

    // Subsequent calls reuse the refreshed token without refreshing again.
    expect(await tokenProvider()).toBe("refreshed-token");
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
