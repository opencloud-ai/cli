import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";

/**
 * Display-only headers forwarded when the CLI runs inside a Personal Agent
 * Sandbox structured chat. The control plane only consults them when the
 * caller's bearer token is already bound to a sandbox refresh family, and
 * always sources `sandboxId` from the server-side token record.
 */
export const SANDBOX_CHAT_ORIGIN_HEADERS = {
  engine: "x-opencloud-sandbox-engine",
  sessionId: "x-opencloud-sandbox-session-id",
  chatAppId: "x-opencloud-sandbox-chat-app-id",
  workspaceId: "x-opencloud-sandbox-workspace-id",
  rootWorkspace: "x-opencloud-sandbox-root-workspace",
} as const;

const SANDBOX_CHAT_ENGINES = new Set(["claude", "codex", "agy"]);
const SANDBOX_SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEPLOYMENT_SUBMISSION_PATH =
  /^\/v1\/apps\/[^/]+\/(?:deployments|drafts\/[^/]+\/deploy|dev-sessions\/[^/]+\/promote)$/;
const MAX_SESSION_CONTEXT_BYTES = 16 * 1024;

interface ParsedSessionContextFile {
  readonly engine: string | null;
  readonly sessionId: string | null;
  readonly appId: string | null;
  readonly workspaceId: string | null;
  readonly rootWorkspace: boolean;
}

function parseSandboxEngine(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  return SANDBOX_CHAT_ENGINES.has(normalized) ? normalized : null;
}

function parseSandboxSessionId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return SANDBOX_SESSION_ID_PATTERN.test(trimmed) ? trimmed : null;
}

function parseOptionalUuid(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed.toLowerCase() : null;
}

async function readSessionContextFile(
  filePath: string,
): Promise<ParsedSessionContextFile | null> {
  const trimmed = filePath.trim();
  if (!trimmed || !path.isAbsolute(trimmed)) return null;
  const flags =
    constants.O_RDONLY |
    (typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0) |
    (typeof constants.O_NONBLOCK === "number" ? constants.O_NONBLOCK : 0);
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(trimmed, flags);
    const stats = await handle.stat();
    if (!stats.isFile() || stats.size > MAX_SESSION_CONTEXT_BYTES) return null;
    const buffer = Buffer.alloc(MAX_SESSION_CONTEXT_BYTES + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        buffer.length - offset,
        offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset === 0 || offset > MAX_SESSION_CONTEXT_BYTES) return null;
    const parsed: unknown = JSON.parse(buffer.subarray(0, offset).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.schemaVersion !== 1) return null;
    const appId = parseOptionalUuid(record.appId);
    return {
      engine: parseSandboxEngine(record.engine),
      sessionId: parseSandboxSessionId(record.sessionId),
      appId,
      workspaceId: parseOptionalUuid(record.workspaceId),
      rootWorkspace: Boolean(appId && record.rootWorkspace === true),
    };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/**
 * Returns true only for POST requests targeting this API origin's deployment
 * submission endpoints (direct deploy, draft deploy, or dev promote).
 */
export function isDeploymentSubmissionRequest(
  apiUrl: string,
  url: string,
  method: string | undefined,
): boolean {
  if ((method ?? "GET").toUpperCase() !== "POST") return false;
  try {
    const base = new URL(apiUrl);
    const target = new URL(url);
    if (target.origin !== base.origin) return false;
    const basePath = base.pathname.replace(/\/+$/, "");
    const targetPath = target.pathname.replace(/\/+$/, "");
    let relativePath = targetPath;
    if (basePath) {
      if (targetPath !== basePath && !targetPath.startsWith(`${basePath}/`)) {
        return false;
      }
      relativePath = targetPath.slice(basePath.length);
    }
    return DEPLOYMENT_SUBMISSION_PATH.test(relativePath);
  } catch {
    return false;
  }
}

/**
 * Reads optional Personal Agent Sandbox chat origin context from the daemon's
 * atomic session context file (preferred) or environment variables, returning
 * display-only `x-opencloud-sandbox-*` headers. Never throws: missing, terminal,
 * or malformed inputs degrade cleanly to an empty header map.
 */
export async function resolveSandboxOriginHeaders(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Record<string, string>> {
  const sessionFile = env.OPENCLOUD_SANDBOX_SESSION_FILE?.trim();
  const envEngine = env.OPENCLOUD_SANDBOX_ENGINE;
  if (envEngine?.trim().toLowerCase() === "terminal") return {};
  if (!sessionFile && !envEngine) return {};

  const fileContext = sessionFile
    ? await readSessionContextFile(sessionFile)
    : null;

  const engine = fileContext
    ? fileContext.engine
    : parseSandboxEngine(envEngine);
  if (!engine) return {};

  const canUseEnvSessionId =
    !fileContext ||
    !envEngine?.trim() ||
    parseSandboxEngine(envEngine) === engine;
  const sessionId =
    fileContext?.sessionId ??
    (canUseEnvSessionId
      ? parseSandboxSessionId(env.OPENCLOUD_SANDBOX_SESSION_ID)
      : null);
  if (!sessionId) return {};

  const chatAppId = fileContext
    ? fileContext.appId
    : parseOptionalUuid(env.OPENCLOUD_APP_ID);
  const workspaceId = fileContext
    ? fileContext.workspaceId
    : parseOptionalUuid(env.OPENCLOUD_WORKSPACE);
  const rootWorkspace = Boolean(chatAppId && fileContext?.rootWorkspace);

  return {
    [SANDBOX_CHAT_ORIGIN_HEADERS.engine]: engine,
    [SANDBOX_CHAT_ORIGIN_HEADERS.sessionId]: sessionId,
    ...(chatAppId ? { [SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId]: chatAppId } : {}),
    ...(workspaceId
      ? { [SANDBOX_CHAT_ORIGIN_HEADERS.workspaceId]: workspaceId }
      : {}),
    ...(rootWorkspace
      ? { [SANDBOX_CHAT_ORIGIN_HEADERS.rootWorkspace]: "1" }
      : {}),
  };
}
