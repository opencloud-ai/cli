import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { beginDeviceAuthorization } from "./account-auth.js";
import { OpenCloudClient } from "./api-client.js";
import {
  cliUserAgent,
  lastUsedApiUrl,
  requestIdForError,
  resetApiUsage,
  setCliVersion,
  usedApiCredential,
  withCliHeaders,
} from "./cli-http.js";
import { doctorDiagnostics } from "./doctor.js";
import { SANDBOX_CHAT_ORIGIN_HEADERS } from "./sandbox-origin.js";

const REQUEST_ID = /^cli-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  resetApiUsage();
  setCliVersion("0.0.0");
});

function recordingFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response> = () => Response.json({ ok: true })) {
  const calls: Array<{ url: string; headers: Headers; init: RequestInit }> = [];
  const fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init.headers), init });
    return respond(url, init);
  }) as typeof fetch;
  return { calls, fetcher };
}

describe("CLI request headers", () => {
  it("names the CLI, its platform and runtime in the user-agent", () => {
    setCliVersion("3.16.0");
    expect(cliUserAgent()).toBe(
      `opencloud-cli/3.16.0 (${process.platform} ${process.arch}; node ${process.versions.node})`,
    );
  });

  it("adds a user-agent and a fresh x-request-id unless the caller set them", async () => {
    setCliVersion("3.16.0");
    const { calls, fetcher } = recordingFetch();
    const send = withCliHeaders(fetcher);
    await send("https://api.example.test/v1/apps");
    await send("https://api.example.test/v1/apps");
    await send("https://api.example.test/v1/apps", {
      headers: { "user-agent": "custom/1", "x-request-id": "caller-chosen" },
    });
    expect(calls[0]!.headers.get("user-agent")).toBe(cliUserAgent());
    expect(calls[0]!.headers.get("x-request-id")).toMatch(REQUEST_ID);
    expect(calls[1]!.headers.get("x-request-id")).not.toBe(
      calls[0]!.headers.get("x-request-id"),
    );
    expect(calls[2]!.headers.get("user-agent")).toBe("custom/1");
    expect(calls[2]!.headers.get("x-request-id")).toBe("caller-chosen");
  });

  it("sends both headers on API client JSON calls, downloads and uploads", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "cli-http-"));
    try {
      const upload = path.join(root, "upload.txt");
      await writeFile(upload, "bytes");
      const { calls, fetcher } = recordingFetch((url) =>
        url.endsWith("/file") ? new Response("downloaded") : Response.json({ ok: true }),
      );
      const client = new OpenCloudClient({
        apiUrl: "https://api.example.test",
        token: "synthetic-token",
        fetch: fetcher,
      });
      await client.get("/v1/apps");
      await client.post("/v1/apps/one/restart", { reason: "test" });
      await client.download("/file");
      await client.uploadFile("PUT", "/upload", upload);
      expect(calls).toHaveLength(4);
      for (const call of calls) {
        expect(call.headers.get("user-agent")).toMatch(/^opencloud-cli\//);
        expect(call.headers.get("x-request-id")).toMatch(REQUEST_ID);
        expect(call.headers.get("authorization")).toBe("Bearer synthetic-token");
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("sends both headers on the doctor probe and login discovery", async () => {
    const { calls, fetcher } = recordingFetch((url) =>
      url.endsWith("/oauth-protected-resource/api")
        ? Response.json({ resource: "https://other.example.test", authorization_servers: ["https://auth.example.test"] })
        : Response.json({ version: "test" }),
    );
    await doctorDiagnostics(
      {
        apiUrl: "https://api.example.test",
        token: null,
        cliVersion: "3.16.0",
        currentDirectory: "/work",
        sessionFile: "/work/.opencloud/session.json",
        identitySource: "none",
        sessionState: null,
        appId: null,
        credentialExpiresAt: null,
      },
      fetcher,
    );
    await expect(beginDeviceAuthorization("https://api.example.test", fetcher)).rejects.toThrow(
      "invalid API authorization metadata",
    );
    expect(calls.map((call) => call.url)).toEqual([
      "https://api.example.test/version",
      "https://api.example.test/.well-known/oauth-protected-resource/api",
    ]);
    for (const call of calls) {
      expect(call.headers.get("user-agent")).toMatch(/^opencloud-cli\//);
      expect(call.headers.get("x-request-id")).toMatch(REQUEST_ID);
    }
  });

  it("lets an error answer without x-request-id quote the request's ID", async () => {
    const { calls, fetcher } = recordingFetch((url) =>
      url.endsWith("/echo")
        ? Response.json({ message: "down" }, { status: 502, headers: { "x-request-id": "server-id" } })
        : new Response("<html>Bad gateway</html>", { status: 502 }),
    );
    const client = new OpenCloudClient({ apiUrl: "https://api.example.test", fetch: fetcher });
    const proxied = await client.get("/v1/apps").catch((error: unknown) => error);
    expect(proxied).toMatchObject({
      status: 502,
      requestId: calls[0]!.headers.get("x-request-id"),
    });
    const echoed = await client.get("/echo").catch((error: unknown) => error);
    expect(echoed).toMatchObject({ status: 502, requestId: "server-id" });
  });

  it("remembers the request ID of a request that got no answer", async () => {
    const failure = new TypeError("fetch failed");
    const { calls, fetcher } = recordingFetch(() => {
      throw failure;
    });
    await expect(withCliHeaders(fetcher)("https://api.example.test/v1/apps")).rejects.toBe(failure);
    expect(requestIdForError(failure)).toBe(calls[0]!.headers.get("x-request-id"));
    expect(requestIdForError(new Error("unrelated"))).toBeNull();
  });

  it("remembers the API and credential a client used, only for that origin", async () => {
    const { fetcher } = recordingFetch();
    expect(lastUsedApiUrl()).toBeNull();
    await new OpenCloudClient({
      apiUrl: "https://api.example.test/",
      token: "used-token",
      fetch: fetcher,
    }).get("/v1/apps");
    expect(lastUsedApiUrl()).toBe("https://api.example.test");
    expect(usedApiCredential("https://api.example.test")).toBe("used-token");
    expect(usedApiCredential("https://API.example.test/")).toBe("used-token");
    expect(usedApiCredential("https://other.example.test")).toBeNull();
    expect(usedApiCredential("http://api.example.test")).toBeNull();

    // A request elsewhere through the same client is never attributed to it.
    await withCliHeaders(fetcher, { apiUrl: "https://api.example.test" })(
      "https://elsewhere.example.test/x",
      { headers: { authorization: "Bearer foreign-token" } },
    );
    expect(usedApiCredential("https://api.example.test")).toBe("used-token");
  });

  it("forwards sandbox chat origin headers only on API deployment submissions and re-reads atomic session file updates", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "cli-http-sandbox-"));
    const appId = "11111111-1111-4111-8111-111111111111";
    const draftId = "22222222-2222-4222-8222-222222222222";
    const sessionId = "33333333-3333-4333-8333-333333333333";
    const workspaceId = "44444444-4444-4444-8444-444444444444";
    const ctxFile = path.join(root, `${sessionId}.json`);
    const prevEnv = {
      file: process.env.OPENCLOUD_SANDBOX_SESSION_FILE,
      engine: process.env.OPENCLOUD_SANDBOX_ENGINE,
      sessionId: process.env.OPENCLOUD_SANDBOX_SESSION_ID,
      appId: process.env.OPENCLOUD_APP_ID,
      workspace: process.env.OPENCLOUD_WORKSPACE,
    };
    try {
      await writeFile(
        ctxFile,
        JSON.stringify({
          schemaVersion: 1,
          engine: "claude",
          daemonSessionId: sessionId,
          sessionId: null,
          appId,
          workspaceId,
          rootWorkspace: true,
        }),
      );
      process.env.OPENCLOUD_SANDBOX_SESSION_FILE = ctxFile;
      process.env.OPENCLOUD_SANDBOX_ENGINE = "claude";
      delete process.env.OPENCLOUD_SANDBOX_SESSION_ID;
      delete process.env.OPENCLOUD_APP_ID;
      delete process.env.OPENCLOUD_WORKSPACE;

      const { calls, fetcher } = recordingFetch();
      const client = new OpenCloudClient({
        apiUrl: "https://api.example.test",
        token: "sandbox-token",
        fetch: fetcher,
      });

      // Before native sessionId is written, no sandbox headers are sent.
      await client.post(`/v1/apps/${appId}/drafts/${draftId}/deploy`, undefined, "idem-1");
      expect(calls[0]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.engine)).toBeNull();
      expect(calls[0]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.sessionId)).toBeNull();

      // Daemon updates the context file once the native session ID is known.
      await writeFile(
        ctxFile,
        JSON.stringify({
          schemaVersion: 1,
          engine: "claude",
          daemonSessionId: sessionId,
          sessionId: "claude-native-99",
          appId,
          workspaceId,
          rootWorkspace: true,
        }),
      );

      // Non-deploy requests never carry sandbox chat headers.
      await client.get(`/v1/apps/${appId}/deployments`);
      await client.post(`/v1/apps/${appId}/restart`, { reason: "test" });
      expect(calls[1]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.engine)).toBeNull();
      expect(calls[2]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.engine)).toBeNull();

      // All three deployment submission endpoints carry the fresh headers.
      await client.post(`/v1/apps/${appId}/drafts/${draftId}/deploy`, undefined, "idem-2");
      await client.post(`/v1/apps/${appId}/dev-sessions/${sessionId}/promote`, undefined, "idem-3");
      await client.post(`/v1/apps/${appId}/deployments`, { ok: true }, "idem-4");
      for (const idx of [3, 4, 5]) {
        expect(calls[idx]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.engine)).toBe("claude");
        expect(calls[idx]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.sessionId)).toBe("claude-native-99");
        expect(calls[idx]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId)).toBe(appId);
        expect(calls[idx]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.workspaceId)).toBe(workspaceId);
        expect(calls[idx]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.rootWorkspace)).toBe("1");
      }

      // Cross-origin POSTs never receive sandbox headers.
      await withCliHeaders(fetcher, { apiUrl: "https://api.example.test" })(
        `https://other.example.test/v1/apps/${appId}/drafts/${draftId}/deploy`,
        { method: "POST" },
      );
      expect(calls[6]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.engine)).toBeNull();

      // Explicit caller-set sandbox headers (required or optional) are never mixed with environment context.
      await withCliHeaders(fetcher, { apiUrl: "https://api.example.test" })(
        `https://api.example.test/v1/apps/${appId}/drafts/${draftId}/deploy`,
        {
          method: "POST",
          headers: { [SANDBOX_CHAT_ORIGIN_HEADERS.engine]: "codex" },
        },
      );
      expect(calls[7]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.engine)).toBe("codex");
      expect(calls[7]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.sessionId)).toBeNull();

      await withCliHeaders(fetcher, { apiUrl: "https://api.example.test" })(
        `https://api.example.test/v1/apps/${appId}/drafts/${draftId}/deploy`,
        {
          method: "POST",
          headers: { [SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId]: appId },
        },
      );
      expect(calls[8]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId)).toBe(appId);
      expect(calls[8]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.engine)).toBeNull();
      expect(calls[8]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.sessionId)).toBeNull();
      expect(calls[8]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.workspaceId)).toBeNull();
      expect(calls[8]!.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.rootWorkspace)).toBeNull();

      // Typed OpenCloudClient.call("deployDraft") with query string and call("promoteDevRevision") forward headers.
      const now = "2026-12-23T00:00:00.000Z";
      const sha = "a".repeat(64);
      const deployResponse = {
        draft: {
          id: draftId,
          appId,
          name: "Test draft",
          revision: 1,
          status: "deployed",
          artifactSha256: sha,
          sdkVersion: "2.10.0",
          manifest: { schemaVersion: 3 },
          validation: null,
          baseDeploymentId: null,
          createdAt: now,
          updatedAt: now,
          deployedAt: now,
        },
        deployment: {
          id: "55555555-5555-4555-8555-555555555555",
          appId,
          version: "20261223-1",
          artifactSha256: sha,
          sdkVersion: "2.10.0",
          manifest: { schemaVersion: 3 },
          state: "queued",
          rollbackOfDeploymentId: null,
          error: null,
          createdAt: now,
          activatedAt: null,
        },
        operation: {
          id: "66666666-6666-4666-8666-666666666666",
          appId,
          deploymentId: "55555555-5555-4555-8555-555555555555",
          type: "deploy",
          state: "queued",
          actorType: "agent",
          actorId: "agent-1",
          idempotencyKey: "typed-deploy-1",
          attemptCount: 0,
          result: null,
          error: null,
          createdAt: now,
          updatedAt: now,
          finishedAt: null,
        },
      };
      const typedRec = recordingFetch(() => Response.json(deployResponse, { status: 202 }));
      const typedClient = new OpenCloudClient({
        apiUrl: "https://api.example.test",
        token: "sandbox-token",
        fetch: typedRec.fetcher,
      });
      await typedClient.call(
        "deployDraft",
        {
          appId,
          draftId,
          query: { expectedActiveDeploymentId: "77777777-7777-4777-8777-777777777777" },
        },
        { idempotencyKey: "typed-deploy-1" },
      );
      await typedClient.call(
        "promoteDevRevision",
        { appId, sessionId },
        { idempotencyKey: "typed-promote-1" },
      );
      expect(typedRec.calls).toHaveLength(2);
      for (const call of typedRec.calls) {
        expect(call.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.engine)).toBe("claude");
        expect(call.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.sessionId)).toBe("claude-native-99");
        expect(call.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.chatAppId)).toBe(appId);
        expect(call.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.workspaceId)).toBe(workspaceId);
        expect(call.headers.get(SANDBOX_CHAT_ORIGIN_HEADERS.rootWorkspace)).toBe("1");
      }
    } finally {
      if (prevEnv.file === undefined) delete process.env.OPENCLOUD_SANDBOX_SESSION_FILE;
      else process.env.OPENCLOUD_SANDBOX_SESSION_FILE = prevEnv.file;
      if (prevEnv.engine === undefined) delete process.env.OPENCLOUD_SANDBOX_ENGINE;
      else process.env.OPENCLOUD_SANDBOX_ENGINE = prevEnv.engine;
      if (prevEnv.sessionId === undefined) delete process.env.OPENCLOUD_SANDBOX_SESSION_ID;
      else process.env.OPENCLOUD_SANDBOX_SESSION_ID = prevEnv.sessionId;
      if (prevEnv.appId === undefined) delete process.env.OPENCLOUD_APP_ID;
      else process.env.OPENCLOUD_APP_ID = prevEnv.appId;
      if (prevEnv.workspace === undefined) delete process.env.OPENCLOUD_WORKSPACE;
      else process.env.OPENCLOUD_WORKSPACE = prevEnv.workspace;
      await rm(root, { recursive: true, force: true });
    }
  });
});
