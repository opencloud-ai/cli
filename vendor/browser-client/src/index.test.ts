import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as sdk from "./index.js";
import { defineFunction, schema, OpenCloudError as FunctionError } from "../../server/src/index.js";
import {
  OPEN_CLOUD_SDK_VERSION,
  OpenCloudError,
  isOpenCloudError,
  opencloud,
  type OpenCloudTelemetrySurface,
} from "./index.js";

const origin = "https://tasks.opencloud.test";
const appId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const fileId = "33333333-3333-4333-8333-333333333333";
const fileCreatedAt = "2026-08-10T00:00:00.000Z";

function managedFile(overrides: Record<string, unknown> = {}) {
  return {
    id: fileId,
    name: "proof.txt",
    contentType: "text/plain",
    size: 5,
    createdAt: fileCreatedAt,
    updatedAt: fileCreatedAt,
    ...overrides,
  };
}

const runtimeConfig = {
  appId,
  deploymentVersion: "release-7",
  visibility: "private",
  environment: "production",
  sdk: {
    package: "@opencloud/js",
    version: "2.10.0",
    module: "/_opencloud/sdk.js",
    types: "/_opencloud/sdk.d.ts",
    docs: "https://docs.opencloud.ai/sdk/javascript/",
  },
  capabilities: {
    auth: true,
    data: true,
    files: true,
    functions: true,
    notifications: true,
    realtime: true,
    telemetry: true,
  },
  files: { access: "user", maxUploadBytes: 10_000 },
  notifications: {
    worker: "/_opencloud/push-worker.js",
    scope: "/_opencloud/",
    applicationServerKey: `B${"A".repeat(86)}`,
  },
  functions: [
    { name: "private-probe", access: "user" },
    { name: "public-probe", access: "public" },
    { name: "stream-probe", access: "user" },
    { name: "cron-probe", access: "system" },
  ],
};

function wireSession(token = "private-access-token") {
  return {
    appId,
    userId,
    profile: {
      email: "person@example.test",
      displayName: "Test Person",
      avatarUrl: null,
    },
    accessToken: token,
    accessTokenExpiresAt: "2099-01-01T00:31:00.000Z",
    refreshAfter: "2099-01-01T00:30:00.000Z",
    sessionExpiresAt: "2099-01-31T00:00:00.000Z",
  };
}

function json(value: unknown, init: ResponseInit = {}): Response {
  return Response.json(value, init);
}

function requestUrl(source: URL | RequestInfo): URL {
  return new URL(String(source));
}

function installFetch(
  handler: (url: URL, init: RequestInit) => Promise<Response> | Response,
) {
  const mock = vi.fn((source: URL | RequestInfo, init: RequestInit = {}) =>
    handler(requestUrl(source), init),
  ) as unknown as typeof fetch;
  vi.stubGlobal("fetch", mock);
  return mock;
}

function standardFetch(
  handler?: (url: URL, init: RequestInit) => Promise<Response> | Response | undefined,
) {
  return installFetch(async (url, init) => {
    if (url.pathname === "/_opencloud/config") return json(runtimeConfig);
    if (url.pathname === "/_opencloud/session") {
      return json({ session: wireSession() });
    }
    const result = await handler?.(url, init);
    if (result) return result;
    if (url.pathname === "/_opencloud/realtime/token") {
      return json({
        token: "cf-jwt-1",
        expiresAt: new Date(Date.now() + 20_000).toISOString(),
        refreshAfter: new Date(Date.now() + 10_000).toISOString(),
        websocketPath: "/_opencloud/realtime/connection/websocket",
        appId,
        environment: "production",
      });
    }
    if (url.pathname === "/_opencloud/realtime/publish" && init.method === "POST") {
      return json({ accepted: true }, { status: 202 });
    }
    throw new Error(`Unexpected request ${init.method ?? "GET"} ${url}`);
  });
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static nextSubscribeReply: (
    channel: string,
    payload: Record<string, unknown>,
  ) => Record<string, unknown> = () => ({ epoch: "e1", offset: 0, recoverable: true });
  static nextPresenceClients: Record<string, Record<string, unknown>> = {};
  readonly sent: Record<string, unknown>[] = [];
  readonly rawSent: string[] = [];
  readonly url: string;
  readyState = 0;
  private readonly listeners = new Map<string, Set<(event: never) => void>>();

  constructor(url: string | URL) {
    this.url = String(url);
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.emit("open", {});
    });
  }

  addEventListener(type: string, listener: (event: never) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  send(source: string): void {
    this.rawSent.push(source);
    const message = JSON.parse(source) as Record<string, unknown>;
    this.sent.push(message);
    if (message.connect) {
      queueMicrotask(() => {
        this.emit("message", {
          data: JSON.stringify({ id: message.id, connect: { client: "c1" } }),
        });
      });
    } else if (message.subscribe) {
      const sub = message.subscribe as Record<string, unknown>;
      const reply = FakeWebSocket.nextSubscribeReply(String(sub.channel), sub);
      queueMicrotask(() => {
        this.emit("message", {
          data: JSON.stringify({ id: message.id, subscribe: reply }),
        });
      });
    } else if (message.refresh) {
      queueMicrotask(() => {
        this.emit("message", {
          data: JSON.stringify({ id: message.id, refresh: { expires: true, ttl: 20 } }),
        });
      });
    } else if (message.presence) {
      queueMicrotask(() => {
        this.emit("message", {
          data: JSON.stringify({
            id: message.id,
            presence: { presence: FakeWebSocket.nextPresenceClients },
          }),
        });
      });
    } else if (message.unsubscribe) {
      queueMicrotask(() => {
        this.emit("message", {
          data: JSON.stringify({ id: message.id, unsubscribe: {} }),
        });
      });
    }
  }

  pushPub(channel: string, event: string, payload: unknown, offset?: number): void {
    this.emit("message", {
      data: JSON.stringify({
        push: {
          channel,
          pub: {
            ...(offset !== undefined ? { offset } : {}),
            data: { event, payload },
          },
        },
      }),
    });
  }

  pushNdjson(frames: Record<string, unknown>[]): void {
    this.emit("message", {
      data: frames.map((f) => JSON.stringify(f)).join("\n"),
    });
  }

  pushPing(): void {
    this.emit("message", { data: "{}" });
  }

  pushJoin(channel: string, info: Record<string, unknown>): void {
    this.emit("message", { data: JSON.stringify({ push: { channel, join: { info } } }) });
  }

  pushLeave(channel: string, info: Record<string, unknown>): void {
    this.emit("message", { data: JSON.stringify({ push: { channel, leave: { info } } }) });
  }

  serverClose(): void {
    this.readyState = 3;
    this.emit("close", {});
  }

  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit("close", {});
  }

  private emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event as never);
    }
  }
}

beforeEach(() => {
  opencloud.dispose();
  vi.stubGlobal("location", { origin });
  FakeWebSocket.instances = [];
  FakeWebSocket.nextSubscribeReply = () => ({ epoch: "e1", offset: 0, recoverable: true });
  FakeWebSocket.nextPresenceClients = {};
});

afterEach(() => {
  opencloud.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("@opencloud/js v2", () => {
  it("uploads declared large inputs in bounded sessions and exposes a streaming download", async () => {
    const uploadSessionId = "44444444-4444-4444-8444-444444444444";
    const session = { uploadSessionId, fileId, path: "source.bin", sizeBytes: "1073741824", sha256: "a".repeat(64),
      offsetBytes: "0", chunkBytes: 8 * 1024 ** 2, state: "uploading", expiresAt: "2099-01-01T00:00:00Z" };
    const requests: { url: URL; init: RequestInit }[] = [];
    standardFetch((url, init) => {
      requests.push({ url, init });
      if (url.pathname.startsWith("/_opencloud/files/uploads")) return init.method === "DELETE" ? new Response(null, { status: 204 }) : json(session);
      if (url.pathname === `/_opencloud/files/${fileId}`) return new Response(new Uint8Array([1, 2, 3]), {
        headers: { "content-length": "3", "content-type": "application/octet-stream", "x-opencloud-file-name": "source.bin" },
      });
    });
    await opencloud.files.beginUpload({ workloadName: "transcode", name: "source.bin", contentType: "application/octet-stream",
      sizeBytes: session.sizeBytes, sha256: session.sha256, idempotencyKey: uploadSessionId });
    const chunk = new Blob([new Uint8Array([1, 2, 3])]);
    await opencloud.files.uploadChunk(uploadSessionId, { offsetBytes: "0", data: chunk, sha256: "b".repeat(64) });
    await opencloud.files.uploadStatus(uploadSessionId);
    await opencloud.files.abortUpload(uploadSessionId);
    const download = await opencloud.files.downloadStream(fileId);
    expect(new Uint8Array(await new Response(download.data).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    const sent = requests.find(request => request.url.pathname.endsWith("/chunks"))!;
    expect(sent.init.body).toBe(chunk);
    expect(new Headers(sent.init.headers).get("authorization")).toBeNull();
    expect(new Headers(sent.init.headers).get("x-opencloud-upload-offset")).toBe("0");
    expect(sent.init.credentials).toBe("same-origin");
  });
  it.each(["call", "stream"] as const)("preserves actual defineFunction typed failures through functions.%s", async (method) => {
    let handler: ((request: Request) => Response | Promise<Response>) | undefined;
    const bindings: Record<string, string> = {
      OPENCLOUD_APP_ID: appId,
      OPENCLOUD_ENVIRONMENT: "production",
      OPENCLOUD_SCHEMA: "app_test",
      OPENCLOUD_SDK_VERSION: "2.10.0",
      OPENCLOUD_DEPLOYMENT_VERSION: "release-7",
      SUPABASE_URL: "https://platform.test",
      SUPABASE_ANON_KEY: "synthetic-anon",
      OPENCLOUD_AI_BASE_URL: "https://ai.test/v1",
      OPENCLOUD_AI_API_KEY: "synthetic-ai-grant",
      OPENCLOUD_AI_MODEL: "synthetic-model",
      OPENCLOUD_FILES_URL: "https://files.test",
      OPENCLOUD_FILES_GRANT: "synthetic-files-grant",
      OPENCLOUD_INTEGRATIONS_URL: "https://integrations.test",
      OPENCLOUD_INTEGRATIONS_GRANT: "synthetic-integrations-grant",
      OPENCLOUD_FUNCTION_REQUEST_ID: "synthetic-function-request",
      OPENCLOUD_FUNCTION_CORRELATION_ID: "synthetic-correlation",
      OPENCLOUD_FUNCTION_NAME: "public-probe",
      OPENCLOUD_SECRET_NAMES: "[]",
    };
    vi.stubGlobal("Deno", {
      env: { get: (name: string) => bindings[name] },
      serve: (callback: typeof handler) => { handler = callback; },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    let failure = new FunctionError("Selected file is unavailable", {
      code: "FILE_INPUT_UNAVAILABLE", status: 403, retryable: false,
      requestId: "file-request", details: { reason: "delegation-denied" },
    });
    defineFunction({ input: schema.object({}), handler: () => { throw failure; } });
    let requestIdHeader: string | null | undefined;
    standardFetch(async (url, init) => {
      const response = await handler!(new Request(url, init));
      if (requestIdHeader === null) response.headers.delete("x-request-id");
      else if (requestIdHeader !== undefined) response.headers.set("x-request-id", requestIdHeader);
      return response;
    });
    await expect(opencloud.functions[method]("public-probe", {})).rejects.toMatchObject({
      code: "FILE_INPUT_UNAVAILABLE", message: "Selected file is unavailable",
      status: 403, surface: "functions", requestId: "file-request",
      retryable: false, details: { reason: "delegation-denied" },
    });
    failure = new FunctionError("Try again", {
      code: "FILE_PROVIDER_BUSY", status: 409, retryable: true, requestId: "retry-request",
    });
    await expect(opencloud.functions[method]("public-probe", {})).rejects.toMatchObject({
      code: "FILE_PROVIDER_BUSY", retryable: true, requestId: "retry-request",
    });
    failure = new FunctionError("Permanent refusal", {
      code: "FILE_DELEGATION_INVALID", status: 503, retryable: false,
    });
    await expect(opencloud.functions[method]("public-probe", {})).rejects.toMatchObject({
      code: "FILE_DELEGATION_INVALID", retryable: false,
    });
    failure = new FunctionError("Invalid wire code", {
      code: "unbounded invalid code", status: 400, requestId: "body-request",
    });
    requestIdHeader = "edge-request";
    await expect(opencloud.functions[method]("public-probe", {})).rejects.toMatchObject({
      code: "INVALID_ARGUMENT", requestId: "edge-request",
    });
    requestIdHeader = null;
    await expect(opencloud.functions[method]("public-probe", {})).rejects.toMatchObject({
      code: "INVALID_ARGUMENT", requestId: "body-request",
    });
  });

  it("exports one stable singleton contract without legacy factories or raw namespaces", () => {
    expect(OPEN_CLOUD_SDK_VERSION).toBe("2.10.0");
    expect("OPEN_CLOUD_JS_VERSION" in sdk).toBe(false);
    expect(opencloud).toMatchObject({
      app: { info: expect.any(Function) },
      auth: {
        currentUser: expect.any(Function),
        requireUser: expect.any(Function),
        signInUrl: expect.any(Function),
      },
      data: { table: expect.any(Function) },
      files: {
        upload: expect.any(Function),
        info: expect.any(Function),
        download: expect.any(Function),
        save: expect.any(Function),
        replace: expect.any(Function),
        remove: expect.any(Function),
        attach: expect.any(Function),
      },
      functions: {
        call: expect.any(Function),
        stream: expect.any(Function),
      },
      notifications: {
        status: expect.any(Function),
        subscribe: expect.any(Function),
        unsubscribe: expect.any(Function),
      },
      realtime: {
        subscribe: expect.any(Function),
        publish: expect.any(Function),
      },
      telemetry: {
        summary: expect.any(Function),
        increment: expect.any(Function),
        gauge: expect.any(Function),
      },
    });
    expect("createOpenCloudClient" in sdk).toBe(false);
    expect("OpenCloudBrowserClient" in sdk).toBe(false);
    expect(opencloud).not.toHaveProperty("rest");
    expect(opencloud).not.toHaveProperty("storage");
    expect(opencloud).not.toHaveProperty("config");
    expect(opencloud).not.toHaveProperty("session");
  });

  it("creates a safe same-origin sign-in URL that returns to the current page", () => {
    vi.stubGlobal("location", {
      origin,
      pathname: "/cases/claim-7",
      search: "?tab=files",
      hash: "#latest",
    });

    const target = new URL(opencloud.auth.signInUrl());

    expect(target.origin).toBe(origin);
    expect(target.pathname).toBe("/_opencloud/sign-in");
    expect(target.searchParams.get("return_to")).toBe(
      "/cases/claim-7?tab=files#latest",
    );
  });

  it("loads app info and current user without exposing token or requiring WebSocket", async () => {
    standardFetch();
    vi.stubGlobal("WebSocket", undefined);

    await expect(opencloud.app.info()).resolves.toEqual({
      id: appId,
      version: "release-7",
      environment: "production",
      visibility: "private",
      capabilities: runtimeConfig.capabilities,
    });
    const user = await opencloud.auth.requireUser();
    expect(user).toEqual({
      id: userId,
      email: "person@example.test",
      displayName: "Test Person",
      avatarUrl: null,
    });
    expect(JSON.stringify(user)).not.toContain("private-access-token");
  });

  it("rejects non-v2 runtime config shapes instead of interpreting compatibility aliases", async () => {
    const incompatibleConfigs = [
      { ...runtimeConfig, sdk: undefined, javascriptSdk: runtimeConfig.sdk },
      { ...runtimeConfig, environment: "prod" },
      { ...runtimeConfig, supabaseUrl: origin },
      { ...runtimeConfig, publicKey: "browser-key" },
      { ...runtimeConfig, supabaseAnonKey: "browser-key" },
      { ...runtimeConfig, functionsBasePath: "/custom/functions" },
      { ...runtimeConfig, storageAuthorization: "owner-prefix" },
      { ...runtimeConfig, storage: { authorization: "owner-prefix" } },
      {
        ...runtimeConfig,
        capabilities: { ...runtimeConfig.capabilities, database: true },
      },
      {
        ...runtimeConfig,
        functions: [{ name: "public-probe", verifyJwt: false }],
      },
    ];

    for (const config of incompatibleConfigs) {
      opencloud.dispose();
      installFetch((url) => {
        if (url.pathname === "/_opencloud/config") return json(config);
        throw new Error(`Unexpected request ${url}`);
      });
      await expect(opencloud.app.info()).rejects.toMatchObject({
        code: "INVALID_RESPONSE",
        surface: "app",
      });
    }
  });

  it("returns null for a signed-out visitor and throws a typed auth error when required", async () => {
    installFetch((url) => {
      if (url.pathname === "/_opencloud/config") return json(runtimeConfig);
      if (url.pathname === "/_opencloud/session") return json({ session: null });
      throw new Error(`Unexpected request ${url}`);
    });

    await expect(opencloud.auth.currentUser()).resolves.toBeNull();
    await expect(opencloud.auth.requireUser()).rejects.toMatchObject({
      code: "AUTH_REQUIRED",
      surface: "auth",
      status: 401,
    });
  });

  it("builds safe data reads and owns auth, projection, filters, ordering and pagination", async () => {
    const calls: Array<{ url: URL; init: RequestInit }> = [];
    standardFetch((url, init) => {
      calls.push({ url, init });
      return json([{ id: "task-1", title: "Ship", done: false }]);
    });

    const rows = await opencloud.data.table("tasks").list({
      select: ["id", "title", "done"],
      where: { done: false, status: "open" },
      orderBy: { column: "created_at", direction: "desc" },
      limit: 25,
      offset: 5,
    });

    expect(rows).toHaveLength(1);
    expect(calls[0]?.url.pathname).toBe("/rest/v1/tasks");
    expect(calls[0]?.url.searchParams.get("select")).toBe("id,title,done");
    expect(calls[0]?.url.searchParams.get("done")).toBe("eq.false");
    expect(calls[0]?.url.searchParams.get("status")).toBe("eq.open");
    expect(calls[0]?.url.searchParams.get("order")).toBe("created_at.desc");
    expect(calls[0]?.url.searchParams.get("limit")).toBe("25");
    expect(calls[0]?.url.searchParams.get("offset")).toBe("5");
    expect(new Headers(calls[0]?.init.headers).get("authorization")).toBe(
      "Bearer private-access-token",
    );
    expect(new Headers(calls[0]?.init.headers).has("apikey")).toBe(false);
  });

  it("creates, updates and deletes rows with JSON handling and narrow id filters", async () => {
    const calls: Array<{ url: URL; init: RequestInit }> = [];
    standardFetch((url, init) => {
      calls.push({ url, init });
      if (init.method === "POST") return json([{ id: "task-1", title: "Ship" }], { status: 201 });
      if (init.method === "PATCH") return json([{ id: "task-1", done: true }]);
      if (init.method === "DELETE") return json([{ id: "task-1" }]);
      return undefined;
    });
    const tasks = opencloud.data.table<{ id: string; title?: string; done?: boolean }>("tasks");

    await expect(tasks.create({ title: "Ship" })).resolves.toMatchObject({ id: "task-1" });
    await expect(tasks.updateById("task-1", { done: true })).resolves.toMatchObject({ done: true });
    await expect(tasks.deleteById("task-1")).resolves.toBe(true);

    expect(calls.map((call) => call.init.method)).toEqual(["POST", "PATCH", "DELETE"]);
    expect(calls[1]?.url.searchParams.get("id")).toBe("eq.task-1");
    expect(calls[2]?.url.searchParams.get("id")).toBe("eq.task-1");
    for (const call of calls) {
      expect(new Headers(call.init.headers).get("authorization")).toBe(
        "Bearer private-access-token",
      );
      expect(new Headers(call.init.headers).get("prefer")).toBe("return=representation");
    }
  });

  it("rejects malformed identifiers and broad mutations before a runtime request", async () => {
    const fetchMock = standardFetch();
    expect(() => opencloud.data.table("tasks?delete=all")).toThrow(/identifier/);
    await expect(opencloud.data.table("tasks").updateById("", { title: "x" })).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });
    await expect(opencloud.data.table("tasks").updateById("task-1", {})).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the managed opaque file gateway without buckets, object paths or bearer headers", async () => {
    const calls: Array<{ url: URL; init: RequestInit }> = [];
    standardFetch((url, init) => {
      calls.push({ url, init });
      if (url.pathname === "/_opencloud/files" && init.method === "POST") {
        return json(managedFile({
          name: "résumé.pdf",
          contentType: "application/pdf",
          size: 7,
        }), { status: 201 });
      }
      if (url.pathname === `/_opencloud/files/${fileId}/metadata`) {
        return json(managedFile({
          name: "résumé.pdf",
          contentType: "application/pdf",
          size: 7,
        }));
      }
      if (url.pathname === `/_opencloud/files/${fileId}` && !init.method) {
        return new Response("content", {
          headers: {
            "content-type": "application/pdf",
            "x-opencloud-file-name": encodeURIComponent("résumé.pdf"),
          },
        });
      }
      if (url.pathname === `/_opencloud/files/${fileId}` && init.method === "PUT") {
        return json(managedFile({
          name: "new.pdf",
          contentType: "application/pdf",
          size: 3,
        }));
      }
      if (url.pathname === `/_opencloud/files/${fileId}` && init.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

    const file = await opencloud.files.upload({
      data: new Blob(["content"], { type: "application/pdf" }),
      name: "résumé.pdf",
    });
    const info = await opencloud.files.info({ id: file.id });
    const downloaded = await opencloud.files.download(file);
    const replaced = await opencloud.files.replace(file, {
      data: new Blob(["new"], { type: "application/pdf" }),
      name: "new.pdf",
    });
    await opencloud.files.remove(file.id);

    expect(file.id).toBe(fileId);
    expect(info).toMatchObject({ id: fileId, name: "résumé.pdf" });
    expect(await downloaded.data.text()).toBe("content");
    expect(downloaded.name).toBe("résumé.pdf");
    expect(replaced).toMatchObject({ id: fileId, name: "new.pdf", size: 3 });
    expect(calls.map((call) => call.url.pathname)).toEqual([
      "/_opencloud/files",
      `/_opencloud/files/${fileId}/metadata`,
      `/_opencloud/files/${fileId}`,
      `/_opencloud/files/${fileId}`,
      `/_opencloud/files/${fileId}`,
    ]);
    expect(new Headers(calls[0]?.init.headers).get("x-opencloud-file-name")).toBe(
      encodeURIComponent("résumé.pdf"),
    );
    expect(new Headers(calls[0]?.init.headers).get("idempotency-key")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(new Headers(calls[3]?.init.headers).get("idempotency-key")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    for (const call of calls) {
      expect(call.url.pathname).not.toContain("storage");
      expect(new Headers(call.init.headers).has("authorization")).toBe(false);
      expect(new Headers(call.init.headers).has("apikey")).toBe(false);
      expect(call.init.credentials).toBe("same-origin");
    }
  });

  it("reports upload progress and safely retries once with the same private idempotency key", async () => {
    const progress: number[] = [];
    const idempotencyKeys: string[] = [];
    let attempts = 0;
    standardFetch((url, init) => {
      if (url.pathname !== "/_opencloud/files") return undefined;
      attempts += 1;
      idempotencyKeys.push(
        new Headers(init.headers).get("idempotency-key") ?? "",
      );
      if (attempts === 1) throw new TypeError("connection reset after commit");
      return json(managedFile({
        name: "proof.txt",
        contentType: "text/plain",
        size: 5,
      }));
    });

    await expect(
      opencloud.files.upload({
        data: new Blob(["proof"], { type: "text/plain" }),
        name: "proof.txt",
        onProgress: ({ percent }) => progress.push(percent),
      }),
    ).resolves.toMatchObject({ id: fileId, name: "proof.txt" });

    expect(attempts).toBe(2);
    expect(idempotencyKeys[0]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(idempotencyKeys[1]).toBe(idempotencyKeys[0]);
    expect(progress.at(0)).toBe(0);
    expect(progress.at(-1)).toBe(100);
  });

  it("rejects oversized files before contacting the managed gateway", async () => {
    const fetchMock = standardFetch();
    await expect(
      opencloud.files.upload({ data: new Blob(["123456"]), maxBytes: 5 }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE", surface: "files" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects invented file option fields instead of silently ignoring them", async () => {
    const fetchMock = standardFetch();

    await expect(
      opencloud.files.upload({
        data: new Blob(["proof"]),
        clientKey: "guessed-retry-key",
      } as never),
    ).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      surface: "files",
    });
    await expect(
      opencloud.files.attach({
        data: new Blob(["proof"]),
        table: "evidence",
        row: { case_id: "claim-1" },
      } as never),
    ).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      surface: "files",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("attaches a file and writes conventional metadata", async () => {
    const writes: Record<string, unknown>[] = [];
    standardFetch((url, init) => {
      if (url.pathname === "/_opencloud/files") {
        return json(managedFile());
      }
      if (url.pathname === "/rest/v1/evidence" && init.method === "POST") {
        const value = JSON.parse(String(init.body)) as Record<string, unknown>;
        writes.push(value);
        return json([{ id: "evidence-1", ...value }], { status: 201 });
      }
      return undefined;
    });

    const result = await opencloud.files.attach<{ id: string }>({
      data: new Blob(["proof"], { type: "text/plain" }),
      table: "evidence",
      values: { claim_id: "claim-1" },
      name: "proof.txt",
    });

    expect(result.record.id).toBe("evidence-1");
    expect(writes).toEqual([{
      claim_id: "claim-1",
      file_id: fileId,
      file_name: "proof.txt",
      file_type: "text/plain",
      file_size: 5,
    }]);
  });

  it("reconciles an ambiguous metadata write by stable file id", async () => {
    let metadataWrites = 0;
    let deletes = 0;
    standardFetch((url, init) => {
      if (url.pathname === "/_opencloud/files") {
        return json(managedFile());
      }
      if (url.pathname === "/rest/v1/evidence" && init.method === "POST") {
        metadataWrites += 1;
        throw new TypeError("connection reset after commit");
      }
      if (url.pathname === "/rest/v1/evidence" && !init.method) {
        expect(url.searchParams.get("file_id")).toBe(`eq.${fileId}`);
        return json([{ id: "evidence-1", file_id: fileId }]);
      }
      if (url.pathname === `/_opencloud/files/${fileId}` && init.method === "DELETE") {
        deletes += 1;
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

    await expect(opencloud.files.attach({
      data: new Blob(["proof"], { type: "text/plain" }),
      table: "evidence",
      name: "proof.txt",
    })).resolves.toMatchObject({ record: { id: "evidence-1" } });
    expect(metadataWrites).toBe(1);
    expect(deletes).toBe(0);
  });

  it("cleans up a definite attachment failure and reports unconfirmed cleanup", async () => {
    standardFetch((url, init) => {
      if (url.pathname === "/_opencloud/files") {
        return json(managedFile());
      }
      if (url.pathname === "/rest/v1/evidence") {
        return json({ message: "claim does not exist" }, { status: 400 });
      }
      if (url.pathname === `/_opencloud/files/${fileId}` && init.method === "DELETE") {
        return json({ message: "storage unavailable" }, { status: 503 });
      }
      return undefined;
    });

    const promise = opencloud.files.attach({
      data: new Blob(["proof"], { type: "text/plain" }),
      table: "evidence",
      name: "proof.txt",
    });
    await expect(promise).rejects.toMatchObject({
      code: "FILE_ATTACHMENT_INCOMPLETE",
      surface: "files",
      retryable: true,
      details: { file: { id: fileId }, cleanupRequired: true },
    });
  });

  it("selects declared Function access and parses JSON, empty and streaming responses", async () => {
    const calls: Array<{
      path: string;
      authorization: string | null;
      apiKey: string | null;
      body: unknown;
    }> = [];
    const fetchMock = standardFetch((url, init) => {
      if (!url.pathname.includes("probe")) return undefined;
      calls.push({
        path: url.pathname,
        authorization: new Headers(init.headers).get("authorization"),
        apiKey: new Headers(init.headers).get("apikey"),
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (url.pathname.endsWith("stream-probe")) return new Response("streamed");
      if (url.pathname.endsWith("public-probe")) return new Response(null, { status: 204 });
      return json({ ok: true });
    });

    await expect(opencloud.functions.call("cron-probe")).rejects.toMatchObject({
      code: "FUNCTION_SYSTEM_ONLY",
      surface: "functions",
      details: { name: "cron-probe" },
    });
    await expect(opencloud.functions.stream("cron-probe")).rejects.toMatchObject({
      code: "FUNCTION_SYSTEM_ONLY",
      surface: "functions",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(opencloud.functions.call("private-probe", { id: 1 })).resolves.toEqual({ ok: true });
    await expect(opencloud.functions.call("public-probe")).resolves.toBeUndefined();
    const stream = await opencloud.functions.stream("stream-probe", { id: 2 });
    expect(await new Response(stream).text()).toBe("streamed");

    expect(calls).toEqual([
      {
        path: "/functions/v1/private-probe",
        authorization: "Bearer private-access-token",
        apiKey: null,
        body: { id: 1 },
      },
      {
        path: "/functions/v1/public-probe",
        authorization: null,
        apiKey: null,
        body: undefined,
      },
      {
        path: "/functions/v1/stream-probe",
        authorization: "Bearer private-access-token",
        apiKey: null,
        body: { id: 2 },
      },
    ]);
    await expect(opencloud.functions.call("invented-method")).rejects.toMatchObject({
      code: "FUNCTION_NOT_DECLARED",
    });
    expect(calls).toHaveLength(3);
  });

  it("subscribes and unsubscribes Web Push only through the managed same-origin broker", async () => {
    let currentSubscription: PushSubscription | null = null;
    const unsubscribe = vi.fn(async () => {
      currentSubscription = null;
      return true;
    });
    const subscription = {
      endpoint: "https://web.push.apple.com/Q2/browser-subscription",
      expirationTime: null,
      options: { userVisibleOnly: true },
      getKey: vi.fn(),
      toJSON: () => ({
        endpoint: "https://web.push.apple.com/Q2/browser-subscription",
        expirationTime: null,
        keys: {
          p256dh: "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
          auth: "AAAAAAAAAAAAAAAAAAAAAA",
        },
      }),
      unsubscribe,
    } as unknown as PushSubscription;
    const pushManager = {
      getSubscription: vi.fn(async () => currentSubscription),
      subscribe: vi.fn(async () => {
        currentSubscription = subscription;
        return subscription;
      }),
    };
    const registration = {
      active: {},
      installing: null,
      waiting: null,
      pushManager,
    } as unknown as ServiceWorkerRegistration;
    const serviceWorker = {
      getRegistration: vi.fn(async () => registration),
      register: vi.fn(async () => registration),
    };
    class FakeNotification {
      static permission: NotificationPermission = "default";
      static async requestPermission(): Promise<NotificationPermission> {
        FakeNotification.permission = "granted";
        return "granted";
      }
    }
    vi.stubGlobal("navigator", {
      serviceWorker,
      userActivation: { isActive: true },
    });
    vi.stubGlobal("Notification", FakeNotification);
    vi.stubGlobal("PushManager", class {});
    const calls: Array<{ path: string; method: string; body: unknown }> = [];
    standardFetch((url, init) => {
      if (url.pathname === "/_opencloud/notifications/subscription") {
        calls.push({
          path: url.pathname,
          method: init.method ?? "GET",
          body: JSON.parse(String(init.body)),
        });
        return json({ subscribed: init.method === "PUT" });
      }
      if (url.pathname === "/_opencloud/notifications/subscription/status") {
        calls.push({
          path: url.pathname,
          method: init.method ?? "GET",
          body: JSON.parse(String(init.body)),
        });
        return json({ subscribed: true });
      }
      return undefined;
    });

    await expect(opencloud.notifications.status()).resolves.toMatchObject({
      state: "prompt",
      subscribed: false,
    });
    await expect(opencloud.notifications.subscribe()).resolves.toMatchObject({
      state: "subscribed",
      subscribed: true,
    });
    await expect(opencloud.notifications.status()).resolves.toMatchObject({
      state: "subscribed",
      subscribed: true,
    });
    await expect(opencloud.notifications.unsubscribe()).resolves.toMatchObject({
      state: "unsubscribed",
      subscribed: false,
    });
    expect(serviceWorker.register).toHaveBeenCalledWith(
      "/_opencloud/push-worker.js",
      { scope: "/_opencloud/", updateViaCache: "none" },
    );
    expect(pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
    expect(calls.map(({ method }) => method)).toEqual(["PUT", "POST", "DELETE"]);
    expect(calls[0]?.body).toMatchObject({
      endpoint: "https://web.push.apple.com/Q2/browser-subscription",
    });
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("normalizes backend and network errors into bounded typed failures", async () => {
    installFetch((url) => {
      if (url.pathname === "/_opencloud/config") return json(runtimeConfig);
      if (url.pathname === "/_opencloud/session") return json({ session: wireSession() });
      return json(
        { code: "23505", message: "duplicate task", details: "private database detail" },
        { status: 409, headers: { "x-request-id": "request-7" } },
      );
    });
    const conflict = opencloud.data.table("tasks").create({ title: "Duplicate" });
    await expect(conflict).rejects.toMatchObject({
      code: "CONFLICT",
      surface: "data",
      status: 409,
      requestId: "request-7",
      retryable: false,
      message: "duplicate task",
    });
    await conflict.catch((error: unknown) => {
      expect(isOpenCloudError(error)).toBe(true);
      expect(error).toBeInstanceOf(OpenCloudError);
    });

    opencloud.dispose();
    installFetch(() => {
      throw new TypeError("offline");
    });
    await expect(opencloud.app.info()).rejects.toMatchObject({
      code: "NETWORK_ERROR",
      surface: "app",
      retryable: true,
    });
  });

  it("retains top-level platform error precedence and legacy details", async () => {
    const body = {
      code: "FILE_INPUT_CHANGED", message: "Content was replaced", retryable: false,
      details: { current: "changed" },
      error: { code: "IGNORED_NESTED_CODE", message: "Ignored message", retryable: true },
    };
    standardFetch(() => json(body, { status: 409, headers: { "x-request-id": "top-request" } }));
    await expect(opencloud.functions.call("public-probe", {})).rejects.toMatchObject({
      code: "FILE_INPUT_CHANGED", message: "Content was replaced", requestId: "top-request",
      retryable: false, details: body,
    });
  });

  it("multiplexes topics over one Centrifugo WS, publishes via HTTP, answers pings, parses NDJSON, and closes on last unsubscribe", async () => {
    const fetchMock = standardFetch();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const taskMessages: unknown[] = [];
    const cursorMessages: unknown[] = [];

    const unsubTasks = await opencloud.realtime.subscribe("tasks", (message) => {
      taskMessages.push(message);
    });
    const unsubCursors = await opencloud.realtime.subscribe("cursors", (message) => {
      cursorMessages.push(message);
    });
    await opencloud.realtime.publish("tasks", "changed", { id: "task-1" });
    await opencloud.realtime.publish("cursors", "move", { x: 10 }, { ephemeral: true });

    expect(FakeWebSocket.instances).toHaveLength(1);
    const socket = FakeWebSocket.instances[0]!;
    expect(socket.url).toBe("wss://tasks.opencloud.test/_opencloud/realtime/connection/websocket");
    expect(socket.sent[0]).toMatchObject({ connect: { token: "cf-jwt-1" } });
    expect(socket.sent[1]).toMatchObject({ subscribe: { channel: `app_prod:${appId}:tasks` } });
    expect(socket.sent[2]).toMatchObject({ subscribe: { channel: `app_prod:${appId}:cursors` } });

    const publishCalls = fetchMock.mock.calls.filter(
      ([u]) => new URL(String(u)).pathname === "/_opencloud/realtime/publish",
    );
    expect(publishCalls).toHaveLength(2);
    expect(JSON.parse(String(publishCalls[0]![1]?.body))).toEqual({
      topic: "tasks",
      event: "changed",
      payload: { id: "task-1" },
    });
    expect(JSON.parse(String(publishCalls[1]![1]?.body))).toEqual({
      topic: "cursors",
      event: "move",
      payload: { x: 10 },
      ephemeral: true,
    });

    socket.pushPing();
    expect(socket.rawSent.at(-1)).toBe("{}");

    socket.pushNdjson([
      { push: { channel: `app_prod:${appId}:tasks`, pub: { offset: 1, data: { event: "changed", payload: { id: "task-2" } } } } },
      { push: { channel: `app_prod:${appId}:tasks`, pub: { offset: 1, data: { event: "changed", payload: { id: "dup" } } } } },
      { push: { channel: `app_prod:${appId}:cursors`, pub: { data: { event: "move", payload: { x: 20 } } } } },
    ]);
    expect(taskMessages).toEqual([{ event: "changed", payload: { id: "task-2" } }]);
    expect(cursorMessages).toEqual([{ event: "move", payload: { x: 20 } }]);

    unsubTasks();
    expect(socket.readyState).toBe(1);
    unsubCursors();
    expect(socket.readyState).toBe(3);
  });

  it("refreshes in-band without reconnecting, recovers missed offsets, suppresses duplicates, and calls onRecoveryGap", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const customOrigin = "https://customer.example";
    vi.stubGlobal("location", { origin: customOrigin });
    let tokenSeq = 0;
    const fetchMock = standardFetch((url) => {
      if (url.pathname === "/_opencloud/realtime/token") {
        tokenSeq += 1;
        return json({
          token: `cf-jwt-${tokenSeq}`,
          expiresAt: new Date(Date.now() + 20_000).toISOString(),
          refreshAfter: new Date(Date.now() + 10_000).toISOString(),
          websocketPath: "/_opencloud/realtime/connection/websocket",
          appId,
          environment: "production",
        });
      }
      return undefined;
    });
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const messages: unknown[] = [];
    let gapCount = 0;
    const unsubscribe = await opencloud.realtime.subscribe(
      "tasks",
      (msg) => messages.push(msg),
      { onRecoveryGap: () => { gapCount += 1; } },
    );
    const first = FakeWebSocket.instances[0]!;
    first.pushPub(`app_prod:${appId}:tasks`, "changed", { seq: 1 }, 1);

    // Advance past refreshAfter -> single in-band refresh on same socket
    await vi.advanceTimersByTimeAsync(10_500);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(first.sent.some((m) => (m.refresh as { token?: string } | undefined)?.token === "cf-jwt-2")).toBe(true);

    // Unexpected close -> reconnect with recover: true, epoch, offset
    FakeWebSocket.nextSubscribeReply = (_ch, sub) => {
      expect(sub).toMatchObject({ recover: true, epoch: "e1", offset: 1 });
      return {
        epoch: "e1",
        offset: 2,
        recoverable: true,
        recovered: false,
        publications: [
          { offset: 1, data: { event: "changed", payload: { seq: 1 } } },
          { offset: 2, data: { event: "changed", payload: { seq: 2 } } },
        ],
      };
    };
    first.serverClose();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.instances[1]!.url).toBe("wss://customer.example/_opencloud/realtime/connection/websocket");
    expect(gapCount).toBe(1);
    expect(messages).toEqual([
      { event: "changed", payload: { seq: 1 } },
      { event: "changed", payload: { seq: 2 } },
    ]);
    const calls = fetchMock.mock.calls.map(([u]) => new URL(String(u)));
    expect(calls.every((u) => u.origin === customOrigin)).toBe(true);
    unsubscribe();
  });

  it("queries presence and delivers join/leave events", async () => {
    standardFetch();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    FakeWebSocket.nextPresenceClients = {
      c1: { client: "c1", user: `app:${appId}:u:1`, conn_info: { actorId: "u1", displayName: "Ada" } },
    };
    const events: unknown[] = [];
    const unsubscribe = await opencloud.realtime.subscribePresence("tasks", (ev) => events.push(ev));
    const clients = await opencloud.realtime.presence("tasks");
    expect(clients).toEqual([
      { clientId: "c1", userId: `app:${appId}:u:1`, info: { actorId: "u1", displayName: "Ada" } },
    ]);
    const socket = FakeWebSocket.instances[0]!;
    socket.pushJoin(`app_prod:${appId}:tasks`, { client: "c2", user: `app:${appId}:u:2`, conn_info: { actorId: "u2" } });
    socket.pushLeave(`app_prod:${appId}:tasks`, { client: "c2", user: `app:${appId}:u:2` });
    expect(events).toEqual([
      { type: "join", client: { clientId: "c2", userId: `app:${appId}:u:2`, info: { actorId: "u2" } } },
      { type: "leave", client: { clientId: "c2", userId: `app:${appId}:u:2` } },
    ]);
    unsubscribe();
  });

  it("treats omitted recovered/offset on epoch change as a recovery gap and delivers new epoch offset 1", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    standardFetch();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    FakeWebSocket.nextSubscribeReply = () => ({ epoch: "e1", offset: 0, recoverable: true });
    const messages: unknown[] = [];
    let gaps = 0;
    const unsub = await opencloud.realtime.subscribe("tasks", (m) => messages.push(m), {
      onRecoveryGap: () => { gaps += 1; },
    });
    const first = FakeWebSocket.instances[0]!;
    first.pushPub(`app_prod:${appId}:tasks`, "old", { n: 8 }, 8);

    // Wire-shaped Centrifugo v6 JSON omits false/zero fields: recovered=false and offset=0 are omitted.
    FakeWebSocket.nextSubscribeReply = () => ({ epoch: "e2", recoverable: true });
    first.serverClose();
    await vi.advanceTimersByTimeAsync(1_000);

    const second = FakeWebSocket.instances[1]!;
    second.pushPub(`app_prod:${appId}:tasks`, "new", { n: 1 }, 1);
    expect(gaps).toBe(1);
    expect(messages).toEqual([
      { event: "old", payload: { n: 8 } },
      { event: "new", payload: { n: 1 } },
    ]);
    unsub();
  });

  it("deduplicates concurrent subscribe and subscribePresence calls to the same topic", async () => {
    standardFetch();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const msgsA: unknown[] = [];
    const msgsB: unknown[] = [];
    const presence: unknown[] = [];
    const [unsubA, unsubB, unsubP] = await Promise.all([
      opencloud.realtime.subscribe("room", (m) => msgsA.push(m)),
      opencloud.realtime.subscribe("room", (m) => msgsB.push(m)),
      opencloud.realtime.subscribePresence("room", (e) => presence.push(e)),
    ]);
    const socket = FakeWebSocket.instances[0]!;
    const subCommands = socket.sent.filter((m) => "subscribe" in m);
    expect(subCommands).toHaveLength(1);
    socket.pushPub(`app_prod:${appId}:room`, "hello", { ok: true }, 1);
    expect(msgsA).toEqual([{ event: "hello", payload: { ok: true } }]);
    expect(msgsB).toEqual([{ event: "hello", payload: { ok: true } }]);
    unsubA();
    unsubB();
    unsubP();
  });

  it("clears connectPromise on early unsubscribe during token fetch so later subscribes succeed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let tokenStartedResolve!: () => void;
    const tokenStarted = new Promise<void>((resolve) => {
      tokenStartedResolve = resolve;
    });
    let releaseToken!: () => void;
    let calls = 0;
    standardFetch((url) => {
      if (url.pathname === "/_opencloud/realtime/token") {
        calls += 1;
        if (calls === 2) {
          tokenStartedResolve();
          return new Promise<Response>((resolve) => {
            releaseToken = () =>
              resolve(
                json({
                  token: "cf-jwt-2",
                  expiresAt: new Date(Date.now() + 20_000).toISOString(),
                  refreshAfter: new Date(Date.now() + 10_000).toISOString(),
                  websocketPath: "/_opencloud/realtime/connection/websocket",
                  appId,
                  environment: "production",
                }),
              );
          });
        }
      }
      return undefined;
    });
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const unsub1 = await opencloud.realtime.subscribe("tasks", () => {});
    FakeWebSocket.instances[0]!.serverClose();
    await vi.advanceTimersByTimeAsync(1_000);
    await tokenStarted;

    // Unsubscribe while reconnect token fetch is in flight (without calling dispose)
    unsub1();
    releaseToken();
    await Promise.resolve();
    await Promise.resolve();

    const messages: unknown[] = [];
    const unsub2 = await opencloud.realtime.subscribe("tasks", (m) => messages.push(m));
    FakeWebSocket.instances.at(-1)!.pushPub(`app_prod:${appId}:tasks`, "ok", { n: 1 }, 1);
    expect(messages).toEqual([{ event: "ok", payload: { n: 1 } }]);
    unsub2();
  });

  it("retries transient resubscribe failures before emitting connected, and disconnects permanently denied topics", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    standardFetch();
    class ErrorAwareWs extends FakeWebSocket {
      override send(source: string): void {
        const message = JSON.parse(source) as Record<string, unknown>;
        if (message.subscribe) {
          this.rawSent.push(source);
          this.sent.push(message);
          const sub = message.subscribe as Record<string, unknown>;
          const reply = FakeWebSocket.nextSubscribeReply(String(sub.channel), sub);
          queueMicrotask(() => {
            if ("error" in reply) {
              this.emit("message", { data: JSON.stringify({ id: message.id, error: reply.error }) });
            } else {
              this.emit("message", { data: JSON.stringify({ id: message.id, subscribe: reply }) });
            }
          });
          return;
        }
        super.send(source);
      }
    }
    vi.stubGlobal("WebSocket", ErrorAwareWs as unknown as typeof WebSocket);
    const states: string[] = [];
    const messages: unknown[] = [];
    FakeWebSocket.nextSubscribeReply = () => ({ epoch: "e1", offset: 0, recoverable: true });
    const unsub = await opencloud.realtime.subscribe("tasks", (m) => messages.push(m), {
      onStateChange: (s) => states.push(s),
    });
    expect(states.at(-1)).toBe("connected");

    // Reconnect hits transient error first, then recovers on retry
    let attempts = 0;
    FakeWebSocket.nextSubscribeReply = () => {
      attempts += 1;
      if (attempts === 1) return { error: { code: 100, message: "internal", temporary: true } };
      return { epoch: "e1", offset: 1, recoverable: true, recovered: true };
    };
    FakeWebSocket.instances[0]!.serverClose();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(states.at(-1)).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(attempts).toBe(2);
    expect(states.at(-1)).toBe("connected");
    FakeWebSocket.instances[1]!.pushPub(`app_prod:${appId}:tasks`, "after-retry", { ok: true }, 2);
    expect(messages).toEqual([{ event: "after-retry", payload: { ok: true } }]);

    // Permanent denial removes topic and reports disconnected without retry loop
    FakeWebSocket.nextSubscribeReply = () => ({ error: { code: 103, message: "permission denied" } });
    FakeWebSocket.instances[1]!.serverClose();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(states.at(-1)).toBe("disconnected");
    unsub();
  });

  it("sends x-opencloud-realtime-continuation with the previous token on refresh", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const seenContinuations: Array<string | null> = [];
    let seq = 0;
    standardFetch((url, init) => {
      if (url.pathname === "/_opencloud/realtime/token") {
        seq += 1;
        seenContinuations.push(new Headers(init.headers).get("x-opencloud-realtime-continuation"));
        return json({
          token: `cf-jwt-${seq}`,
          expiresAt: new Date(Date.now() + 20_000).toISOString(),
          refreshAfter: new Date(Date.now() + 10_000).toISOString(),
          websocketPath: "/_opencloud/realtime/connection/websocket",
          appId,
          environment: "production",
        });
      }
      return undefined;
    });
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const unsub = await opencloud.realtime.subscribe("tasks", () => {});
    await vi.advanceTimersByTimeAsync(10_500);
    expect(seenContinuations).toEqual([null, "cf-jwt-1"]);
    unsub();
  });

  it("emits initial connected once for a second topic subscribed on an already-connected socket", async () => {
    standardFetch();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const alphaStates: string[] = [];
    const alphaSecondStates: string[] = [];
    const betaStates: string[] = [];
    const unsubA = await opencloud.realtime.subscribe("alpha", () => {}, {
      onStateChange: (s) => alphaStates.push(s),
    });
    const unsubA2 = await opencloud.realtime.subscribe("alpha", () => {}, {
      onStateChange: (s) => alphaSecondStates.push(s),
    });
    const unsubB = await opencloud.realtime.subscribe("beta", () => {}, {
      onStateChange: (s) => betaStates.push(s),
    });
    expect(alphaStates.filter((s) => s === "connected")).toHaveLength(1);
    expect(alphaSecondStates.filter((s) => s === "connected")).toHaveLength(1);
    expect(betaStates.filter((s) => s === "connected")).toHaveLength(1);
    unsubB();
    unsubA2();
    unsubA();
  });

  it("delivers batched subscribe recovery publications before subsequent live pushes in the same frame", async () => {
    class BatchRecoverySocket extends FakeWebSocket {
      override send(raw: string): void {
        const cmd = JSON.parse(raw) as { id: number; connect?: unknown; subscribe?: { recover?: boolean } };
        this.sent.push(cmd);
        if (cmd.connect) {
          queueMicrotask(() => {
            (this as unknown as { emit(t: string, e: unknown): void }).emit("message", {
              data: JSON.stringify({ id: cmd.id, connect: { client: "c-batch" } }),
            });
          });
          return;
        }
        if (cmd.subscribe) {
          queueMicrotask(() => {
            if (!cmd.subscribe?.recover) {
              (this as unknown as { emit(t: string, e: unknown): void }).emit("message", {
                data: JSON.stringify({ id: cmd.id, subscribe: { epoch: "ep-batch", offset: 1 } }),
              });
              return;
            }
            const channel = `app_prod:${appId}:batch-topic`;
            (this as unknown as { emit(t: string, e: unknown): void }).emit("message", {
              data: [
                JSON.stringify({
                  id: cmd.id,
                  subscribe: {
                    epoch: "ep-batch",
                    offset: 2,
                    recovered: true,
                    publications: [{ offset: 2, data: { event: "missed", payload: { n: 2 } } }],
                  },
                }),
                JSON.stringify({
                  push: {
                    channel,
                    pub: { offset: 3, data: { event: "live", payload: { n: 3 } } },
                  },
                }),
              ].join("\n"),
            });
          });
        }
      }
    }
    standardFetch();
    vi.stubGlobal("WebSocket", BatchRecoverySocket as unknown as typeof WebSocket);
    const received: Array<{ event: string; payload: unknown }> = [];
    const unsub = await opencloud.realtime.subscribe("batch-topic", (msg) => received.push(msg));
    FakeWebSocket.instances[0]!.serverClose();
    await vi.waitFor(() => expect(received).toHaveLength(2), { timeout: 3_000 });
    expect(received).toEqual([
      { event: "missed", payload: { n: 2 } },
      { event: "live", payload: { n: 3 } },
    ]);
    unsub();
  });

  it("rejects pending subscribe() immediately when dispose() runs during WebSocket handshake", async () => {
    class HangingHandshakeSocket extends FakeWebSocket {
      override addEventListener(type: string, cb: (...args: unknown[]) => void): void {
        super.addEventListener(type, cb);
      }
      override send(): void {
        // Never reply to connect/subscribe
      }
    }
    // Override open event not firing until manually triggered
    class ManualSocket {
      readyState = 0;
      private readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();
      constructor() {
        HangingHandshakeSocket.instances.push(this as unknown as FakeWebSocket);
      }
      addEventListener(type: string, cb: (...args: unknown[]) => void): void {
        const list = this.listeners.get(type) ?? [];
        list.push(cb);
        this.listeners.set(type, list);
      }
      send(): void {}
      close(code?: number): void {
        if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999)) {
          throw new DOMException("Invalid close code", "InvalidAccessError");
        }
        this.readyState = 3;
      }
    }
    standardFetch();
    vi.stubGlobal("WebSocket", ManualSocket as unknown as typeof WebSocket);
    const pending = opencloud.realtime.subscribe("hanging", () => {});
    await vi.waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
    opencloud.dispose();
    await expect(pending).rejects.toMatchObject({ code: "SUBSCRIPTION_CLOSED" });
  });

  it("uses valid browser close codes on denied connect/refresh and stops retry loop on 401/403 refresh", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const closedCodes: number[] = [];
    let denyRefreshHttp = false;
    class StrictCloseSocket extends FakeWebSocket {
      override close(code?: number): void {
        if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999)) {
          throw new RangeError(`Invalid WebSocket close code: ${code}`);
        }
        if (code !== undefined) closedCodes.push(code);
        super.close(code);
      }
    }
    const continuations: Array<string | null> = [];
    let tokenSeq = 0;
    standardFetch((url, init) => {
      if (url.pathname === "/_opencloud/realtime/token") {
        continuations.push(new Headers(init.headers).get("x-opencloud-realtime-continuation"));
        if (denyRefreshHttp) {
          return json({ error: { code: "AUTH_REQUIRED", message: "revoked" } }, { status: 401 });
        }
        tokenSeq += 1;
        return json({
          token: `cf-jwt-${tokenSeq}`,
          expiresAt: new Date(Date.now() + 20_000).toISOString(),
          refreshAfter: new Date(Date.now() + 10_000).toISOString(),
          websocketPath: "/_opencloud/realtime/connection/websocket",
          appId,
          environment: "production",
        });
      }
      return undefined;
    });
    vi.stubGlobal("WebSocket", StrictCloseSocket as unknown as typeof WebSocket);
    const unsub = await opencloud.realtime.subscribe("strict", () => {});
    denyRefreshHttp = true;
    await vi.advanceTimersByTimeAsync(10_500);
    expect(closedCodes).toContain(4001);
    expect(continuations[0]).toBeNull();
    expect(continuations[1]).toBe("cf-jwt-1");

    // Reconnect after close sends lastToken as continuation token
    denyRefreshHttp = false;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(continuations.at(-1)).toBe("cf-jwt-1");
    unsub();
  });

  it("fails locally when a declared capability is unavailable", async () => {
    const fetchMock = installFetch((url) => {
      if (url.pathname === "/_opencloud/config") {
        return json({
          ...runtimeConfig,
          environment: "dev",
          capabilities: { ...runtimeConfig.capabilities, files: false },
          files: undefined,
        });
      }
      throw new Error(`Unexpected request ${url}`);
    });

    await expect(opencloud.files.upload({ data: new Blob(["x"]) })).rejects.toMatchObject({
      code: "CAPABILITY_UNAVAILABLE",
      surface: "files",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("reads telemetry and writes declared metrics through cookie-bound host endpoints", async () => {
    const surfaces = Object.fromEntries(
      (["page", "rest", "storage", "realtime", "function", "cron"] as OpenCloudTelemetrySurface[])
        .map((surface) => [surface, {
          lastActivityAt: null,
          requests24h: 0,
          errors24h: 0,
          lastStatus: null,
        }]),
    );
    const calls: Array<{ path: string; init: RequestInit }> = [];
    standardFetch((url, init) => {
      calls.push({ path: url.pathname, init });
      if (url.pathname.endsWith("summary")) {
        return json({
          appId,
          asOf: "2026-01-01T00:00:00.000Z",
          usage: null,
          activity: {
            window: {
              from: "2025-12-31T00:00:00.000Z",
              to: "2026-01-01T00:00:00.000Z",
              seconds: 86400,
            },
            telemetry: {
              status: "available",
              latestIngestedAt: "2025-12-31T23:59:59.000Z",
              ingestionLagSeconds: 1,
              sampledEntries: 2,
              truncated: false,
            },
            surfaces,
          },
        });
      }
      return json({ accepted: 1, duplicates: 0, recordedAt: "2026-01-01T00:00:00.000Z" }, { status: 202 });
    });

    await expect(opencloud.telemetry.summary()).resolves.toMatchObject({ appId });
    await opencloud.telemetry.increment("tasks_created", 1, {
      dimensions: { actor: "member" },
    });
    await opencloud.telemetry.gauge("tasks_open", 7);
    expect(calls.map((call) => call.path)).toEqual([
      "/_opencloud/telemetry/summary",
      "/_opencloud/telemetry/metrics",
      "/_opencloud/telemetry/metrics",
    ]);
    expect(calls.every((call) => call.init.credentials === "same-origin")).toBe(true);
    const writes = calls.slice(1).map((call) =>
      JSON.parse(String(call.init.body)).measurements[0],
    );
    expect(writes.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    ]);
    expect(writes[0].idempotencyKey).not.toBe(writes[1].idempotencyKey);
  });
});
