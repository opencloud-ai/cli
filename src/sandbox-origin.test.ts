import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
import {
  isDeploymentSubmissionRequest,
  resolveSandboxOriginHeaders,
  SANDBOX_CHAT_ORIGIN_HEADERS,
} from "./sandbox-origin.js";

const APP_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_ID = "22222222-2222-4222-8222-222222222222";
const SANDBOX_ID = "33333333-3333-4333-8333-333333333333";
const DAEMON_SESSION_ID = "44444444-4444-4444-8444-444444444444";

const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "cli-sandbox-origin-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("isDeploymentSubmissionRequest", () => {
  it("matches only POST requests to deployment submission routes on the configured API origin", () => {
    const api = "https://api.example.test";
    expect(
      isDeploymentSubmissionRequest(api, `${api}/v1/apps/${APP_ID}/deployments`, "POST"),
    ).toBe(true);
    expect(
      isDeploymentSubmissionRequest(
        api,
        `${api}/v1/apps/${APP_ID}/drafts/${WORKSPACE_ID}/deploy?expectedActiveDeploymentId=${SANDBOX_ID}`,
        "post",
      ),
    ).toBe(true);
    expect(
      isDeploymentSubmissionRequest(
        api,
        `${api}/v1/apps/${APP_ID}/dev-sessions/${DAEMON_SESSION_ID}/promote`,
        "POST",
      ),
    ).toBe(true);
    expect(
      isDeploymentSubmissionRequest(
        "https://edge.example.test/api/",
        `https://edge.example.test/api/v1/apps/${APP_ID}/drafts/${WORKSPACE_ID}/deploy`,
        "POST",
      ),
    ).toBe(true);

    expect(
      isDeploymentSubmissionRequest(api, `${api}/v1/apps/${APP_ID}/deployments`, "GET"),
    ).toBe(false);
    expect(
      isDeploymentSubmissionRequest(
        api,
        `${api}/v1/apps/${APP_ID}/deployments/${SANDBOX_ID}/rollback`,
        "POST",
      ),
    ).toBe(false);
    expect(
      isDeploymentSubmissionRequest(api, `${api}/v1/apps/${APP_ID}/restart`, "POST"),
    ).toBe(false);
    expect(
      isDeploymentSubmissionRequest(
        api,
        `https://other.example.test/v1/apps/${APP_ID}/drafts/${WORKSPACE_ID}/deploy`,
        "POST",
      ),
    ).toBe(false);
  });
});

describe("resolveSandboxOriginHeaders", () => {
  it("returns empty headers when no sandbox environment is configured", async () => {
    expect(await resolveSandboxOriginHeaders({})).toEqual({});
  });

  it("reads full chat origin headers from OPENCLOUD_SANDBOX_SESSION_FILE", async () => {
    const dir = await createTempDir();
    const ctxFile = path.join(dir, `${DAEMON_SESSION_ID}.json`);
    await writeFile(
      ctxFile,
      JSON.stringify({
        schemaVersion: 1,
        sandboxId: SANDBOX_ID,
        engine: "Claude",
        daemonSessionId: DAEMON_SESSION_ID,
        sessionId: "claude_sess_01",
        appId: APP_ID.toUpperCase(),
        workspaceId: WORKSPACE_ID.toUpperCase(),
        rootWorkspace: true,
      }),
    );

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: ctxFile,
        OPENCLOUD_SANDBOX_ENGINE: "codex",
        OPENCLOUD_SANDBOX_SESSION_ID: "older-session",
      }),
    ).toEqual({
      [SANDBOX_CHAT_ORIGIN_HEADERS.engine]: "claude",
      [SANDBOX_CHAT_ORIGIN_HEADERS.sessionId]: "claude_sess_01",
      [SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId]: APP_ID,
      [SANDBOX_CHAT_ORIGIN_HEADERS.workspaceId]: WORKSPACE_ID,
      [SANDBOX_CHAT_ORIGIN_HEADERS.rootWorkspace]: "1",
    });
  });

  it("treats a valid schemaVersion 1 context file as authoritative for null appId/workspaceId and omits rootWorkspace without appId", async () => {
    const dir = await createTempDir();
    const ctxFile = path.join(dir, "standalone.json");
    await writeFile(
      ctxFile,
      JSON.stringify({
        schemaVersion: 1,
        sandboxId: SANDBOX_ID,
        engine: "codex",
        daemonSessionId: DAEMON_SESSION_ID,
        sessionId: "thread_xyz",
        appId: null,
        workspaceId: null,
        rootWorkspace: true,
      }),
    );

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: ctxFile,
        OPENCLOUD_APP_ID: APP_ID,
        OPENCLOUD_WORKSPACE: WORKSPACE_ID,
      }),
    ).toEqual({
      [SANDBOX_CHAT_ORIGIN_HEADERS.engine]: "codex",
      [SANDBOX_CHAT_ORIGIN_HEADERS.sessionId]: "thread_xyz",
    });
  });

  it("falls back to OPENCLOUD_SANDBOX_SESSION_ID when context file has sessionId: null, and never uses daemonSessionId", async () => {
    const dir = await createTempDir();
    const ctxFile = path.join(dir, "pending.json");
    await writeFile(
      ctxFile,
      JSON.stringify({
        schemaVersion: 1,
        sandboxId: SANDBOX_ID,
        engine: "agy",
        daemonSessionId: DAEMON_SESSION_ID,
        sessionId: null,
        appId: APP_ID,
        workspaceId: WORKSPACE_ID,
        rootWorkspace: false,
      }),
    );

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: ctxFile,
        OPENCLOUD_SANDBOX_DAEMON_SESSION_ID: DAEMON_SESSION_ID,
      }),
    ).toEqual({});

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: ctxFile,
        OPENCLOUD_SANDBOX_DAEMON_SESSION_ID: DAEMON_SESSION_ID,
        OPENCLOUD_SANDBOX_ENGINE: "codex",
        OPENCLOUD_SANDBOX_SESSION_ID: "codex-other-engine-session",
      }),
    ).toEqual({});

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: ctxFile,
        OPENCLOUD_SANDBOX_DAEMON_SESSION_ID: DAEMON_SESSION_ID,
        OPENCLOUD_SANDBOX_ENGINE: "AGY",
        OPENCLOUD_SANDBOX_SESSION_ID: "agy-conv-77",
      }),
    ).toEqual({
      [SANDBOX_CHAT_ORIGIN_HEADERS.engine]: "agy",
      [SANDBOX_CHAT_ORIGIN_HEADERS.sessionId]: "agy-conv-77",
      [SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId]: APP_ID,
      [SANDBOX_CHAT_ORIGIN_HEADERS.workspaceId]: WORKSPACE_ID,
    });

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: ctxFile,
        OPENCLOUD_SANDBOX_DAEMON_SESSION_ID: DAEMON_SESSION_ID,
        OPENCLOUD_SANDBOX_SESSION_ID: "agy-conv-77",
      }),
    ).toEqual({
      [SANDBOX_CHAT_ORIGIN_HEADERS.engine]: "agy",
      [SANDBOX_CHAT_ORIGIN_HEADERS.sessionId]: "agy-conv-77",
      [SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId]: APP_ID,
      [SANDBOX_CHAT_ORIGIN_HEADERS.workspaceId]: WORKSPACE_ID,
    });
  });

  it("falls back to environment variables when OPENCLOUD_SANDBOX_SESSION_FILE is absent or unreadable", async () => {
    const dir = await createTempDir();
    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: path.join(dir, "missing.json"),
        OPENCLOUD_SANDBOX_ENGINE: "codex",
        OPENCLOUD_SANDBOX_SESSION_ID: "codex-env-1",
        OPENCLOUD_APP_ID: APP_ID,
        OPENCLOUD_WORKSPACE: WORKSPACE_ID,
      }),
    ).toEqual({
      [SANDBOX_CHAT_ORIGIN_HEADERS.engine]: "codex",
      [SANDBOX_CHAT_ORIGIN_HEADERS.sessionId]: "codex-env-1",
      [SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId]: APP_ID,
      [SANDBOX_CHAT_ORIGIN_HEADERS.workspaceId]: WORKSPACE_ID,
    });
  });

  it("returns empty headers for terminal PTYs, invalid session IDs, symlinks, relative paths, or oversized context files", async () => {
    const dir = await createTempDir();
    const realFile = path.join(dir, "real.json");
    const linkFile = path.join(dir, "link.json");
    await writeFile(
      realFile,
      JSON.stringify({
        schemaVersion: 1,
        engine: "claude",
        sessionId: "sess-via-symlink",
      }),
    );
    await symlink(realFile, linkFile);

    const oversized = path.join(dir, "big.json");
    await writeFile(
      oversized,
      JSON.stringify({
        schemaVersion: 1,
        engine: "claude",
        sessionId: "sess-big",
        padding: "x".repeat(20_000),
      }),
    );

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_ENGINE: "terminal",
        OPENCLOUD_SANDBOX_SESSION_ID: "sess-1",
      }),
    ).toEqual({});

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_ENGINE: "terminal",
        OPENCLOUD_SANDBOX_SESSION_FILE: realFile,
        OPENCLOUD_SANDBOX_SESSION_ID: "sess-1",
      }),
    ).toEqual({});

    if (process.platform !== "win32") {
      const fifoPath = path.join(dir, "pipe.json");
      await execFileAsync("mkfifo", [fifoPath]);
      expect(
        await resolveSandboxOriginHeaders({
          OPENCLOUD_SANDBOX_SESSION_FILE: fifoPath,
        }),
      ).toEqual({});
    }

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_ENGINE: "claude",
        OPENCLOUD_SANDBOX_SESSION_ID: "../bad/path",
      }),
    ).toEqual({});

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: linkFile,
      }),
    ).toEqual({});

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: "relative/context.json",
      }),
    ).toEqual({});

    expect(
      await resolveSandboxOriginHeaders({
        OPENCLOUD_SANDBOX_SESSION_FILE: oversized,
      }),
    ).toEqual({});
  });
});
