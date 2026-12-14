import { randomUUID } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type {
  AckPlatformIssueNotificationsRequest,
  UserPlatformIssue,
  UserPlatformIssueStatus,
  UserPlatformIssueTerminalStatus,
} from "@opencloud/contracts";
import { normalizeApiUrl } from "./account-auth.js";
import { ApiError } from "./api-client.js";
import { brandText, resolveBrand, type Brand } from "./brand.js";
import { callerFailure } from "./caller-failure.js";
import { CliContractError } from "./cli-contract-error.js";
import type { AccountCredential } from "./credential-store.js";
import { credentialShape } from "./mutation-journal.js";

export const TRACKED_ISSUES_FILE = "tracked-issues.json";
export const ISSUE_NOTIFICATIONS_ENV_VAR = "OPENCLOUD_ISSUE_NOTIFICATIONS";
export const ISSUE_NOTIFICATION_CHECK_INTERVAL_MS = 60_000;
export const ISSUE_NOTIFICATION_TIMEOUT_MS = 1_500;
export const MAX_TRACKED_ISSUES_PER_API = 100;
export const ISSUE_IDEMPOTENCY_KEY_MIN = 8;
export const ISSUE_IDEMPOTENCY_KEY_MAX = 200;

export const USER_PLATFORM_ISSUE_LIST_STATUSES = [
  "all",
  "open",
  "new",
  "in_progress",
  "resolved",
  "wont_fix",
] as const;

export const PLATFORM_ISSUES_UNSUPPORTED =
  "This OpenCloud installation does not support tracked platform issues yet.";

const ISSUE_NUMBER_PATTERN = /^#?([1-9][0-9]{0,14})$/;
/** Printable ASCII header-safe characters (no control chars, whitespace, or non-ASCII bytes). */
const HEADER_SAFE_IDEMPOTENCY_KEY = /^[\x21-\x7e]+$/;

export interface TrackedApiIssues {
  issues: number[];
  lastCheckedAt?: string | undefined;
}

export interface TrackedIssuesStore {
  schemaVersion: 1;
  /** Normalized API URL -> tracked open issue numbers and last passive check time. */
  byApi: Record<string, TrackedApiIssues>;
}

export function isTerminalIssueStatus(
  status: UserPlatformIssueStatus,
): status is UserPlatformIssueTerminalStatus {
  return status === "resolved" || status === "wont_fix";
}

/**
 * Keeps an account OAuth access token cached while more than `refreshWindowMs`
 * remains, and transparently refreshes it (deduplicating concurrent calls)
 * during long-running commands such as `issue get --follow`.
 */
export function createRefreshingAccountTokenProvider(
  initial: Pick<AccountCredential, "accessToken" | "accessExpiresAt">,
  refresh: () => Promise<
    Pick<AccountCredential, "accessToken" | "accessExpiresAt">
  >,
  now: () => number = Date.now,
  refreshWindowMs = 60_000,
): () => Promise<string> {
  let current = initial;
  let refreshInFlight: Promise<string> | null = null;
  return async () => {
    if (Date.parse(current.accessExpiresAt) > now() + refreshWindowMs) {
      return current.accessToken;
    }
    refreshInFlight ??= refresh()
      .then((next) => {
        current = next;
        return current.accessToken;
      })
      .finally(() => {
        refreshInFlight = null;
      });
    return refreshInFlight;
  };
}

export function parseIssueNumberArg(
  raw: string,
  label = "issue-number",
): string {
  const match = ISSUE_NUMBER_PATTERN.exec(raw.trim());
  if (!match?.[1]) {
    throw callerFailure(
      new CliContractError(
        "INVALID_OPTION",
        `${label} must be a positive integer issue number (for example 42 or #42).`,
      ),
    );
  }
  const numeric = Number(match[1]);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw callerFailure(
      new CliContractError(
        "INVALID_OPTION",
        `${label} must be a positive integer issue number.`,
      ),
    );
  }
  return match[1];
}

export function parseOptionalIssueIdempotencyKey(
  raw: unknown,
): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (
    trimmed.length < ISSUE_IDEMPOTENCY_KEY_MIN ||
    trimmed.length > ISSUE_IDEMPOTENCY_KEY_MAX ||
    !HEADER_SAFE_IDEMPOTENCY_KEY.test(trimmed)
  ) {
    throw callerFailure(
      new CliContractError(
        "INVALID_IDEMPOTENCY_KEY",
        `--idempotency-key must contain ${ISSUE_IDEMPOTENCY_KEY_MIN} through ${ISSUE_IDEMPOTENCY_KEY_MAX} printable ASCII characters without spaces or control characters.`,
      ),
    );
  }
  const credential = credentialShape(trimmed);
  if (credential) {
    throw callerFailure(
      new CliContractError(
        "INVALID_IDEMPOTENCY_KEY",
        `This idempotency key looks like ${credential}; don't put credentials in idempotency keys. Choose a key that names the issue submission, such as issue-2026-12-14-1.`,
      ),
    );
  }
  return trimmed;
}

/**
 * Distinguishes an installation that has not implemented `/v1/platform-issues`
 * from a missing/isolated issue (`PLATFORM_ISSUE_NOT_FOUND`).
 */
export function mapPlatformIssueError(
  error: unknown,
  issueNumber?: string,
): never {
  if (error instanceof ApiError && error.status === 404) {
    if (error.code === "PLATFORM_ISSUE_NOT_FOUND") {
      throw callerFailure(
        new CliContractError(
          "PLATFORM_ISSUE_NOT_FOUND",
          issueNumber
            ? `Platform issue #${issueNumber} was not found.`
            : "Platform issue was not found.",
          { cause: error },
        ),
      );
    }
    throw callerFailure(
      new CliContractError(
        "PLATFORM_ISSUES_UNSUPPORTED",
        PLATFORM_ISSUES_UNSUPPORTED,
        { cause: error },
      ),
    );
  }
  throw error;
}

export function readTrackedIssues(file: string): TrackedIssuesStore {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { schemaVersion: 1, byApi: {} };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { schemaVersion: 1, byApi: {} };
  }
  const candidate = raw as Record<string, unknown>;
  if (candidate.schemaVersion !== 1) {
    return { schemaVersion: 1, byApi: {} };
  }
  const byApi: Record<string, TrackedApiIssues> = {};
  if (
    candidate.byApi &&
    typeof candidate.byApi === "object" &&
    !Array.isArray(candidate.byApi)
  ) {
    for (const [rawApiUrl, entry] of Object.entries(
      candidate.byApi as Record<string, unknown>,
    )) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      let normalized: string;
      try {
        normalized = normalizeApiUrl(rawApiUrl);
      } catch {
        continue;
      }
      const record = entry as Record<string, unknown>;
      const issues = Array.isArray(record.issues)
        ? [
            ...new Set(
              record.issues.filter(
                (value): value is number =>
                  typeof value === "number" &&
                  Number.isSafeInteger(value) &&
                  value > 0,
              ),
            ),
          ].slice(-MAX_TRACKED_ISSUES_PER_API)
        : [];
      const lastCheckedAt =
        typeof record.lastCheckedAt === "string" &&
        Number.isFinite(Date.parse(record.lastCheckedAt))
          ? record.lastCheckedAt
          : undefined;
      if (issues.length > 0 || lastCheckedAt) {
        byApi[normalized] = {
          issues,
          ...(lastCheckedAt ? { lastCheckedAt } : {}),
        };
      }
    }
  }
  return { schemaVersion: 1, byApi };
}

export function writeTrackedIssues(
  file: string,
  store: TrackedIssuesStore,
): void {
  const directory = path.dirname(file);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") chmodSync(directory, 0o700);
  const temporary = path.join(
    directory,
    `.tracked-issues-${process.pid}-${randomUUID()}.tmp`,
  );
  try {
    writeFileSync(temporary, `${JSON.stringify(store, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    if (process.platform !== "win32") chmodSync(temporary, 0o600);
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export function recordTrackedIssue(
  file: string,
  apiUrl: string,
  issueNumber: number,
): void {
  const normalized = normalizeApiUrl(apiUrl);
  const store = readTrackedIssues(file);
  const existing = store.byApi[normalized] ?? { issues: [] };
  const merged = [...new Set([...existing.issues, issueNumber])].slice(
    -MAX_TRACKED_ISSUES_PER_API,
  );
  store.byApi[normalized] = {
    ...existing,
    issues: merged,
  };
  writeTrackedIssues(file, store);
}

export function removeTrackedIssues(
  file: string,
  apiUrl: string,
  issueNumbers: readonly number[],
  checkedAt?: string,
): void {
  if (issueNumbers.length === 0 && !checkedAt) return;
  const normalized = normalizeApiUrl(apiUrl);
  const store = readTrackedIssues(file);
  const existing = store.byApi[normalized];
  if (!existing) return;
  const drop = new Set(issueNumbers);
  const remaining = existing.issues.filter((number) => !drop.has(number));
  if (remaining.length === 0) {
    delete store.byApi[normalized];
  } else {
    store.byApi[normalized] = {
      issues: remaining,
      ...(checkedAt
        ? { lastCheckedAt: checkedAt }
        : existing.lastCheckedAt
          ? { lastCheckedAt: existing.lastCheckedAt }
          : {}),
    };
  }
  writeTrackedIssues(file, store);
}

export function sanitizeTerminalText(value: string, maxLength = 120): string {
  // Strip 7-bit/8-bit OSC/DCS/SOS/PM/APC sequences, 7-bit/8-bit CSI sequences,
  // 2-byte ESC sequences, C0/DEL/C1 controls, and Unicode bidi overrides before
  // writing server-supplied text to stderr.
  const stripped = value
    .replace(
      /(?:\u001b[\]PX^_]|[\u0090\u0098\u009d-\u009f])[\s\S]*?(?:\u0007|\u001b\\|\u009c|$)/g,
      "",
    )
    .replace(/(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b[@-Z\\-_]/g, "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (stripped.length <= maxLength) return stripped;
  let end = Math.max(0, maxLength - 1);
  // Never leave half of a UTF-16 surrogate pair.
  if (/[\uD800-\uDBFF]/.test(stripped.charAt(end - 1))) end -= 1;
  return `${stripped.slice(0, end)}…`;
}

export function formatResolutionNotice(
  issue: UserPlatformIssue,
  brand: Brand = resolveBrand(),
): string {
  const title = sanitizeTerminalText(issue.title, 120);
  const outcome =
    issue.status === "wont_fix"
      ? "was closed as won't fix"
      : "is now resolved";
  const prefix = brandText(`OpenCloud issue #${issue.issueNumber}`, brand);
  const suffix = brandText(
    `${outcome}. Run \`opencloud issue get ${issue.issueNumber}\` for details.`,
    brand,
  );
  return `${prefix} ("${title}") ${suffix}`;
}

export function buildAckPayload(
  issues: readonly UserPlatformIssue[],
): AckPlatformIssueNotificationsRequest["acknowledgements"] {
  const items: AckPlatformIssueNotificationsRequest["acknowledgements"] = [];
  for (const issue of issues) {
    if (!issue.notificationPending) continue;
    if (!isTerminalIssueStatus(issue.status)) continue;
    items.push({
      issueNumber: issue.issueNumber,
      status: issue.status,
      statusChangedAt: issue.statusChangedAt,
    });
  }
  return items;
}

export async function followPlatformIssue(options: {
  issueNumber: string;
  initial: UserPlatformIssue;
  readIssue: (issueNumber: string) => Promise<UserPlatformIssue>;
  acknowledge?: (
    items: AckPlatformIssueNotificationsRequest["acknowledgements"],
  ) => Promise<{ acknowledged: number }>;
  intervalMs: number;
  timeoutMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<UserPlatformIssue> {
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = now() + options.timeoutMs;
  let current = options.initial;

  while (!isTerminalIssueStatus(current.status)) {
    const remaining = deadline - now();
    if (remaining <= 0) {
      const waited =
        options.timeoutMs < 1_000
          ? `${Math.round(options.timeoutMs)}ms`
          : `${Math.round(options.timeoutMs / 1_000)}s`;
      throw new CliContractError(
        "ISSUE_WAIT_TIMEOUT",
        `Timed out after ${waited} waiting for platform issue #${options.issueNumber} to resolve (last status: ${current.status}).`,
        {
          retryable: true,
          fields: {
            issueNumber: current.issueNumber,
            status: current.status,
          },
          hint: `Run opencloud issue get ${options.issueNumber} --follow to keep waiting, or opencloud issue list --unseen later.`,
        },
      );
    }
    await sleep(Math.min(options.intervalMs, remaining));
    current = await options.readIssue(options.issueNumber);
  }

  const ackItems = buildAckPayload([current]);
  if (ackItems.length > 0 && options.acknowledge) {
    try {
      const result = await options.acknowledge(ackItems);
      if (result.acknowledged >= ackItems.length) {
        return { ...current, notificationPending: false };
      }
    } catch {
      // Never lose the observed terminal issue if the best-effort ack fails.
    }
  }
  return current;
}

export async function checkAndNotifyResolvedIssues(options: {
  settingsFile: string;
  apiUrl: string;
  listUnseen: () => Promise<readonly UserPlatformIssue[]>;
  acknowledge: (
    items: AckPlatformIssueNotificationsRequest["acknowledgements"],
  ) => Promise<{ acknowledged: number }>;
  stderrIsTTY?: boolean;
  writeStderr?: (line: string) => unknown;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  minIntervalMs?: number;
}): Promise<number> {
  const env = options.env ?? process.env;
  const override = env[ISSUE_NOTIFICATIONS_ENV_VAR]?.trim().toLowerCase();
  if (override === "0" || override === "false" || override === "off") {
    return 0;
  }
  const forceShow =
    override === "1" || override === "true" || override === "always";
  const isTTY = options.stderrIsTTY ?? process.stderr.isTTY === true;
  if (!isTTY && !forceShow) return 0;

  let normalizedApiUrl: string;
  try {
    normalizedApiUrl = normalizeApiUrl(options.apiUrl);
  } catch {
    return 0;
  }

  const store = readTrackedIssues(options.settingsFile);
  const tracked = store.byApi[normalizedApiUrl];
  if (!tracked || tracked.issues.length === 0) return 0;

  const nowDate = (options.now ?? (() => new Date()))();
  const minInterval =
    options.minIntervalMs ?? ISSUE_NOTIFICATION_CHECK_INTERVAL_MS;
  if (
    tracked.lastCheckedAt &&
    nowDate.getTime() - Date.parse(tracked.lastCheckedAt) < minInterval
  ) {
    return 0;
  }

  let unseen: readonly UserPlatformIssue[];
  try {
    unseen = await options.listUnseen();
  } catch {
    try {
      removeTrackedIssues(
        options.settingsFile,
        normalizedApiUrl,
        [],
        nowDate.toISOString(),
      );
    } catch {
      // Bookkeeping failures never disturb the main CLI command.
    }
    return 0;
  }

  const pending = unseen.filter(
    (issue) => issue.notificationPending && isTerminalIssueStatus(issue.status),
  );
  const writeStderr =
    options.writeStderr ?? ((line: string) => process.stderr.write(line));
  const brand = resolveBrand(env);
  for (const issue of pending) {
    writeStderr(`${formatResolutionNotice(issue, brand)}\n`);
  }

  const ackItems = buildAckPayload(pending);
  let acknowledged = ackItems.length === 0;
  if (ackItems.length > 0) {
    try {
      const result = await options.acknowledge(ackItems);
      acknowledged = result.acknowledged >= ackItems.length;
    } catch {
      acknowledged = false;
    }
  }

  try {
    removeTrackedIssues(
      options.settingsFile,
      normalizedApiUrl,
      acknowledged ? pending.map((issue) => issue.issueNumber) : [],
      nowDate.toISOString(),
    );
  } catch {
    // Bookkeeping failures never disturb the main CLI command.
  }

  return pending.length;
}
