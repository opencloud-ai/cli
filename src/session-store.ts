import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";

export interface PendingOnboardingSession {
  schemaVersion: 1;
  state: "awaiting_email_verification";
  apiUrl: string;
  onboardingId: string;
  completionToken: string;
  verificationExpiresAt: string;
}

export interface StartingOnboardingSession {
  schemaVersion: 1;
  state: "starting";
  apiUrl: string;
  idempotencyKey: string;
  email: string;
  projectName: string;
  visibility: "public" | "private";
}

interface ReadyAgentSessionBase {
  state: "ready";
  apiUrl: string;
  appId: string;
  token: string;
  credentialExpiresAt: string;
}

export interface LegacyReadyAgentSession extends ReadyAgentSessionBase {
  schemaVersion: 1;
  appUrl: string;
}

interface RuntimeReadyAgentSessionBase extends ReadyAgentSessionBase {
  schemaVersion: 2;
  appUrl?: string;
}

export interface RuntimeLegacyReadyAgentSession
  extends RuntimeReadyAgentSessionBase {
  authorityMode?: "legacy_split_v1";
  rootRunId?: never;
  familyId?: never;
}

export interface RuntimeAppOwnerReadyAgentSession
  extends RuntimeReadyAgentSessionBase {
  authorityMode: "app_owner_v1";
  rootRunId: string;
  familyId: string;
}

export type RuntimeReadyAgentSession =
  | RuntimeLegacyReadyAgentSession
  | RuntimeAppOwnerReadyAgentSession;

export type ReadyAgentSession =
  | LegacyReadyAgentSession
  | RuntimeReadyAgentSession;

export type OpenCloudSession =
  | StartingOnboardingSession
  | PendingOnboardingSession
  | ReadyAgentSession;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function defaultSessionFile(cwd = process.cwd()): string {
  return path.join(cwd, ".opencloud", "session.json");
}

export function resolveSessionFile(
  value?: string,
  cwd = process.env.INIT_CWD ?? process.cwd(),
): string {
  const start = path.resolve(cwd);
  if (value) return path.resolve(start, value);
  let current = start;
  while (true) {
    const candidate = defaultSessionFile(current);
    if (existsSync(candidate)) return candidate;
    const parent = path.dirname(current);
    if (parent === current) return defaultSessionFile(start);
    current = parent;
  }
}

export function loadSession(file: string): OpenCloudSession | null {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return null;
    }
    throw error;
  }
  const value = JSON.parse(raw) as Partial<OpenCloudSession> &
    Record<string, unknown>;
  if (typeof value.apiUrl !== "string" || !value.apiUrl) {
    throw new Error(`Invalid OpenCloud session file: ${file}`);
  }
  if (
    value.schemaVersion === 1 &&
    value.state === "starting" &&
    typeof value.idempotencyKey === "string" &&
    typeof value.email === "string" &&
    typeof value.projectName === "string" &&
    (value.visibility === "public" || value.visibility === "private")
  ) {
    return value as StartingOnboardingSession;
  }
  if (
    (value.schemaVersion === 1 || value.schemaVersion === 2) &&
    value.state === "ready" &&
    typeof value.appId === "string" &&
    typeof value.token === "string" &&
    typeof value.credentialExpiresAt === "string" &&
    (value.schemaVersion === 1
      ? typeof value.appUrl === "string"
      : (value.appUrl === undefined || typeof value.appUrl === "string") &&
        ((value.authorityMode === undefined &&
          value.rootRunId === undefined &&
          value.familyId === undefined) ||
          (value.authorityMode === "legacy_split_v1" &&
            value.rootRunId === undefined &&
            value.familyId === undefined) ||
          (value.authorityMode === "app_owner_v1" &&
            typeof value.rootRunId === "string" &&
            UUID.test(value.rootRunId) &&
            typeof value.familyId === "string" &&
            UUID.test(value.familyId))))
  ) {
    return value as ReadyAgentSession;
  }
  if (
    value.schemaVersion === 1 &&
    value.state === "awaiting_email_verification" &&
    typeof value.onboardingId === "string" &&
    typeof value.completionToken === "string" &&
    typeof value.verificationExpiresAt === "string"
  ) {
    return value as PendingOnboardingSession;
  }
  throw new Error(`Invalid OpenCloud session file: ${file}`);
}

async function isSharedOrForeignDirectory(directory: string): Promise<boolean> {
  if (process.platform === "win32") return false;
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  const isRestricted = (metadata: { mode: number; uid: number }) =>
    (metadata.mode & 0o1000) !== 0 || (uid !== null && metadata.uid !== uid);
  const linkStat = await fs.lstat(directory);
  if (isRestricted(linkStat)) return true;
  if (linkStat.isSymbolicLink()) {
    return isRestricted(await fs.stat(directory));
  }
  return false;
}

export async function saveSession(
  file: string,
  session: OpenCloudSession,
): Promise<void> {
  const directory = path.dirname(file);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await isSharedOrForeignDirectory(directory))) {
    await fs.chmod(directory, 0o700);
    try {
      await fs.writeFile(
        path.join(directory, ".gitignore"),
        "*\n!.gitignore\n",
        {
          encoding: "utf8",
          flag: "wx",
          mode: 0o600,
        },
      );
    } catch (error) {
      if (
        !error ||
        typeof error !== "object" ||
        !("code" in error) ||
        error.code !== "EEXIST"
      ) {
        throw error;
      }
    }
  }

  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    const handle = await fs.open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(session, null, 2)}\n`, "utf8");
      if (process.platform !== "win32") {
        await handle.chmod(0o600);
      }
    } finally {
      await handle.close();
    }
    await fs.rename(temporary, file);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function deleteSession(file: string): Promise<boolean> {
  if (!existsSync(file)) return false;
  const metadata = lstatSync(file);
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error(`Refusing to remove unsafe OpenCloud session path: ${file}`);
  }
  await fs.rm(file);
  return true;
}
