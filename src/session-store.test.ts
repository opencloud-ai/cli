import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  deleteSession,
  loadSession,
  resolveSessionFile,
  saveSession,
  type ReadyAgentSession,
} from "./session-store.js";

const directories: string[] = [];
const files: string[] = [];

afterEach(async () => {
  await Promise.all([
    ...directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
    ...files.splice(0).map((file) => rm(file, { force: true })),
  ]);
});

describe("OpenCloud CLI session store", () => {
  it("stores app credentials in an ignored mode-0600 file", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const file = path.join(directory, ".opencloud", "session.json");
    const session: ReadyAgentSession = {
      schemaVersion: 1,
      state: "ready",
      apiUrl: "https://api.opencloud.ai",
      appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
      appUrl: "https://family-tasks-a1b2c3.opencloud.ai",
      token: "oc_agent_secret",
      credentialExpiresAt: "2026-07-30T12:00:00.000Z",
    };

    await saveSession(file, session);

    expect(loadSession(file)).toEqual(session);
    if (process.platform !== "win32") {
      expect((await stat(path.dirname(file))).mode & 0o777).toBe(0o700);
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    }
    expect(
      await readFile(path.join(directory, ".opencloud", ".gitignore"), "utf8"),
    ).toBe("*\n!.gitignore\n");
  });

  it.runIf(process.platform !== "win32")(
    "saves directly inside a sticky/foreign host temp directory with mode 0600 without chmodding or adding .gitignore",
    async () => {
      const uid = typeof process.getuid === "function" ? process.getuid() : null;
      const isRestricted = (metadata: { mode: number; uid: number }) =>
        (metadata.mode & 0o1000) !== 0 || (uid !== null && metadata.uid !== uid);
      let sharedTmpDirectory: string | null = null;
      for (const candidate of [os.tmpdir(), "/tmp"]) {
        try {
          const meta = await stat(candidate);
          if (meta.isDirectory() && isRestricted(meta)) {
            sharedTmpDirectory = candidate;
            break;
          }
        } catch {
          // Ignore unavailable candidate directory.
        }
      }
      if (!sharedTmpDirectory) return;

      const hadGitignoreBefore = existsSync(
        path.join(sharedTmpDirectory, ".gitignore"),
      );
      const file = path.join(
        sharedTmpDirectory,
        `opencloud-session-test-${randomUUID()}.json`,
      );
      files.push(file);
      const session: ReadyAgentSession = {
        schemaVersion: 1,
        state: "ready",
        apiUrl: "https://api.opencloud.ai",
        appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
        appUrl: "https://family-tasks-a1b2c3.opencloud.ai",
        token: "oc_agent_secret",
        credentialExpiresAt: "2026-07-30T12:00:00.000Z",
      };

      await saveSession(file, session);

      expect(loadSession(file)).toEqual(session);
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      if (!hadGitignoreBefore) {
        expect(existsSync(path.join(sharedTmpDirectory, ".gitignore"))).toBe(
          false,
        );
      }
    },
  );

  it("cleans up the temporary credential file if renaming fails", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const collidingDir = path.join(directory, "session.json");
    await mkdir(collidingDir);
    const session: ReadyAgentSession = {
      schemaVersion: 1,
      state: "ready",
      apiUrl: "https://api.opencloud.ai",
      appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
      appUrl: "https://family-tasks-a1b2c3.opencloud.ai",
      token: "oc_agent_secret",
      credentialExpiresAt: "2026-07-30T12:00:00.000Z",
    };

    await expect(saveSession(collidingDir, session)).rejects.toThrow();
    const entries = await readdir(directory);
    expect(entries.filter((entry) => entry.endsWith(".tmp"))).toEqual([]);
  });

  it.runIf(process.platform !== "win32")(
    "skips chmod and .gitignore for a sticky shared directory and a symlink to one",
    async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
      directories.push(root);
      const shared = path.join(root, "shared-tmp");
      await mkdir(shared);
      await chmod(shared, 0o1777);
      const linked = path.join(root, "shared-link");
      await symlink(shared, linked);

      const session: ReadyAgentSession = {
        schemaVersion: 1,
        state: "ready",
        apiUrl: "https://api.opencloud.ai",
        appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
        appUrl: "https://family-tasks-a1b2c3.opencloud.ai",
        token: "oc_agent_secret",
        credentialExpiresAt: "2026-07-30T12:00:00.000Z",
      };

      const directFile = path.join(shared, "direct.json");
      await saveSession(directFile, session);
      expect(loadSession(directFile)).toEqual(session);
      expect((await stat(directFile)).mode & 0o777).toBe(0o600);
      expect((await stat(shared)).mode & 0o1777).toBe(0o1777);
      expect(existsSync(path.join(shared, ".gitignore"))).toBe(false);

      const linkedFile = path.join(linked, "via-link.json");
      await saveSession(linkedFile, session);
      expect(loadSession(linkedFile)).toEqual(session);
      expect((await stat(linkedFile)).mode & 0o777).toBe(0o600);
      expect((await stat(shared)).mode & 0o1777).toBe(0o1777);
      expect(existsSync(path.join(shared, ".gitignore"))).toBe(false);
    },
  );

  it("loads a runtime session before and after the app receives a public URL", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const file = path.join(directory, ".opencloud", "session.json");
    const pendingSession: ReadyAgentSession = {
      schemaVersion: 2,
      state: "ready",
      apiUrl: "https://api.opencloud.ai",
      appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
      token: "oc_agent_secret",
      credentialExpiresAt: "2026-07-30T12:00:00.000Z",
    };

    await saveSession(file, pendingSession);
    expect(loadSession(file)).toEqual(pendingSession);

    const assignedSession: ReadyAgentSession = {
      ...pendingSession,
      appUrl: "https://family-tasks-a1b2c3.opencloud.ai",
    };
    await saveSession(file, assignedSession);
    expect(loadSession(file)).toEqual(assignedSession);
  });

  it("retains a validated app-owner root and credential family binding", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const file = path.join(directory, ".opencloud", "session.json");
    const session: ReadyAgentSession = {
      schemaVersion: 2,
      state: "ready",
      apiUrl: "https://api.opencloud.ai",
      appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
      token: "oc_agent_secret",
      credentialExpiresAt: "2026-07-30T12:00:00.000Z",
      authorityMode: "app_owner_v1",
      rootRunId: "11111111-1111-4111-8111-111111111111",
      familyId: "22222222-2222-4222-8222-222222222222",
    };

    await saveSession(file, session);
    expect(loadSession(file)).toEqual(session);
  });

  it("rejects an app-owner runtime session without its root/family pair", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const file = path.join(directory, ".opencloud", "session.json");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      file,
      JSON.stringify({
        schemaVersion: 2,
        state: "ready",
        apiUrl: "https://api.opencloud.ai",
        appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
        token: "oc_agent_secret",
        credentialExpiresAt: "2026-07-30T12:00:00.000Z",
        authorityMode: "app_owner_v1",
        rootRunId: "11111111-1111-4111-8111-111111111111",
      }),
    );

    expect(() => loadSession(file)).toThrow("Invalid OpenCloud session file");
  });

  it("keeps the public URL required in legacy ready sessions", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const file = path.join(directory, ".opencloud", "session.json");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      file,
      JSON.stringify({
        schemaVersion: 1,
        state: "ready",
        apiUrl: "https://api.opencloud.ai",
        appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
        token: "oc_agent_secret",
        credentialExpiresAt: "2026-07-30T12:00:00.000Z",
      }),
    );

    expect(() => loadSession(file)).toThrow("Invalid OpenCloud session file");
  });

  it("persists the retry key before onboarding can return a credential", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const file = path.join(directory, ".opencloud", "session.json");

    await saveSession(file, {
      schemaVersion: 1,
      state: "starting",
      apiUrl: "https://api.opencloud.ai",
      idempotencyKey: "b7e0066f-33cb-4f4a-9909-401e9c702f3e",
      email: "person@example.test",
      projectName: "Family tasks",
      visibility: "private",
    });

    expect(loadSession(file)).toMatchObject({
      state: "starting",
      idempotencyKey: "b7e0066f-33cb-4f4a-9909-401e9c702f3e",
    });
  });

  it("discovers the nearest session file from a nested app directory", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const nested = path.join(directory, "apps", "frontend");
    await mkdir(nested, { recursive: true });
    const file = path.join(directory, ".opencloud", "session.json");
    await saveSession(file, {
      schemaVersion: 1,
      state: "ready",
      apiUrl: "https://api.opencloud.ai",
      appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
      appUrl: "https://family-tasks-a1b2c3.opencloud.ai",
      token: "oc_agent_secret",
      credentialExpiresAt: "2026-07-30T12:00:00.000Z",
    });

    expect(resolveSessionFile(undefined, nested)).toBe(file);
  });

  it("removes only a regular legacy session file", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const file = path.join(directory, ".opencloud", "session.json");
    await saveSession(file, {
      schemaVersion: 1,
      state: "ready",
      apiUrl: "https://api.opencloud.ai",
      appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
      appUrl: "https://family-tasks-a1b2c3.opencloud.ai",
      token: "oc_agent_secret",
      credentialExpiresAt: "2026-07-30T12:00:00.000Z",
    });

    await expect(deleteSession(file)).resolves.toBe(true);
    expect(loadSession(file)).toBeNull();
    await expect(deleteSession(file)).resolves.toBe(false);
  });

  it("refuses to follow a symlink when clearing a legacy session", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-"));
    directories.push(directory);
    const target = path.join(directory, "target.json");
    const file = path.join(directory, "session.json");
    await saveSession(target, {
      schemaVersion: 1,
      state: "ready",
      apiUrl: "https://api.opencloud.ai",
      appId: "248c0b0d-4a85-46de-af54-e3afb145dc2b",
      appUrl: "https://family-tasks-a1b2c3.opencloud.ai",
      token: "oc_agent_secret",
      credentialExpiresAt: "2026-07-30T12:00:00.000Z",
    });
    await symlink(target, file);

    await expect(deleteSession(file)).rejects.toThrow(
      "unsafe OpenCloud session",
    );
    expect(loadSession(target)).not.toBeNull();
  });
});
