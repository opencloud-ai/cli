import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { cliConfigDirectory } from "./cli-config-directory.mjs";

const binary = path.resolve(import.meta.dirname, "../dist/index.cjs");
const temporary = await mkdtemp(path.join(os.tmpdir(), "compute-contracts-cli-"));
const appId = "10000000-0000-4000-8000-000000000001";
const sessionId = "10000000-0000-4000-8000-000000000002";
const executionId = "10000000-0000-4000-8000-000000000003";
const failedExecutionId = "10000000-0000-4000-8000-000000000005";
const revisionId = "10000000-0000-4000-8000-000000000004";
const now = "2026-11-14T00:00:00Z";
const requests = [];
const effects = new Map();
let dropNext = false;
let denied = false;
/** Answers for the next mutations, in order: [status, body]. OpenCloud stores nothing for a refusal. */
const refusals = [];
/** An execution the next run and execution reads answer with. */
let executionAnswer = null;
/** The Agent Feed answers with a value this CLI's contract does not know yet. */
let feedDrift = false;
const refusal = (statusCode, code, message, details) => ({ statusCode, code, message, requestId: "compute-test", details });
const REVISION_CONFLICT = refusal(409, "COMPUTE_REVISION_CONFLICT", "The workload changed. Refresh its control generation.",
  { category: "configuration", origin: "policy", phase: "admission", retryScope: "none", retryable: false, billingDisposition: "none" });
const CAPACITY_EXCEEDED = refusal(429, "COMPUTE_CAPACITY_EXCEEDED", "The account has reached its container capacity limit.",
  { category: "capacity", origin: "policy", phase: "admission", retryScope: "request", retryable: true, billingDisposition: "none", retryAfterSeconds: 5 });
const OUTCOME_UNKNOWN = refusal(409, "COMPUTE_OUTCOME_UNKNOWN", "The execution outcome is not yet known. Do not repeat its effects.",
  { category: "execution", origin: "unknown", phase: "running", retryScope: "observer_reconciliation", retryable: false, billingDisposition: "pending_evidence" });
const usage = { quantities: { vcpuSeconds: "9007199254740993", memoryGiBSeconds: "4", scratchGiBSeconds: "2" }, currency: "usd",
  grossEstimatedCostMinor: "0.123456789012", appliedCreditMinor: "0.02", netEstimatedCostMinor: "0.103456789012",
  priceVersionIds: [revisionId], pendingEvidenceCount: 1, lastSettledAt: null, observedAt: now };
const freshness = { status: "partial", observedAt: now, lagSeconds: 16, truncated: false };
const environment = isDev => ({ environment: isDev ? "development" : "production", developmentSessionId: isDev ? sessionId : null });
const execution = isDev => ({ executionId, workloadName: "job", revisionId, ...environment(isDev), state: "queued", waitReason: "no_capacity",
  acceptedAt: now, queueDeadline: "2026-11-15T00:00:00Z", statusUrl: `/v1/apps/${appId}/container-executions/${executionId}`,
  attempt: 0, startedAt: null, finishedAt: null, executionDeadline: null, phaseDeadline: null, error: null, outputFileIds: [],
  completionDelivery: { state: "not_configured", attempts: 0, lastAttemptAt: null, nextAttemptAt: null, error: null }, usage });
// A job whose process exited 3: the error names its exit code.
const failedExecution = isDev => ({ ...execution(isDev), executionId: failedExecutionId, state: "failed", waitReason: null, attempt: 1,
  startedAt: now, finishedAt: now, error: { statusCode: 422, code: "COMPUTE_EXIT_NONZERO", message: "The container process exited unsuccessfully.",
    details: { category: "execution", origin: "app", phase: "running", retryScope: "known_failed_attempt", retryable: false, billingDisposition: "confirmed_usage", exitCode: 3 } } });
const workload = isDev => ({ name: "worker", kind: "worker", revisionId, ...environment(isDev), imageDigest: `registry.test/image@sha256:${"a".repeat(64)}`,
  resources: { cpu: 1, memoryGiB: 2, scratchGiB: 1 },
  volumes: [{ name: "data", mountPath: "/data", sizeGiB: 5 }],
  network: { enabled: true, ports: [{ port: 5432, protocol: "tcp" }] },
  dependsOn: [{ name: "db", condition: "ready" }],
  limits: { kind: "worker", startupTimeoutSeconds: 120, worker: { replicas: 1, maxReplicas: 1, restart: "always" } },
  hourlyEstimate: null,
  monthlyEstimate: {
    priceVersionId: revisionId,
    currency: "usd",
    computeMonthlyMinor: "1200",
    volumeMonthlyMinor: "50",
    totalMonthlyMinor: "1250",
    estimatedInstances: 1,
    volumeGiB: 5,
    volumePricePlaceholder: false,
  },
  scalingStatus: {
    desired: 1,
    min: 1,
    max: 1,
    action: "steady",
    reason: "within target band",
    blockedReason: null,
    activeRule: "default",
    observedValue: null,
    evaluatedAt: now,
  },
  futurePlatformField: "stripped-by-contract",
  state: "running", generation: 3, paused: false, pauseReason: null, replicaOverride: null,
  counts: { desired: 1, starting: 0, ready: 0, running: 1, draining: 0, failed: 0 }, instances: [], error: null, usage, observedAt: now });
const serviceWorkload = isDev => ({ name: "web", kind: "service", revisionId, ...environment(isDev), imageDigest: `registry.test/image@sha256:${"a".repeat(64)}`,
  resources: { cpu: 1, memoryGiB: 1, scratchGiB: 1 },
  limits: {
    kind: "service",
    startupTimeoutSeconds: 120,
    service: {
      port: 8080,
      concurrency: null,
      requestTimeoutSeconds: 60,
      drainTimeoutSeconds: 30,
      scaling: {
        minInstances: 1,
        maxInstances: 3,
        rules: [{ type: "open_requests", threshold: 500, scaleUpForSeconds: 60, scaleDownCooldownSeconds: 300, stepSize: 1 }],
      },
      startupProbe: { path: "/health", timeoutSeconds: 2 },
      readinessProbe: { path: "/health", timeoutSeconds: 2 },
    },
  },
  hourlyEstimate: null,
  state: "ready", generation: 1, paused: false, pauseReason: null, replicaOverride: null,
  counts: { desired: 1, starting: 0, ready: 1, running: 1, draining: 0, failed: 0 }, instances: [], error: null, usage, observedAt: now });
const volumeId = "10000000-0000-4000-8000-000000000006";
const buildId = "10000000-0000-4000-8000-000000000007";
const tokenId = "10000000-0000-4000-8000-000000000008";
const volume = isDev => ({
  volumeId, name: "data", workloadName: "worker", mountPath: "/data", sizeGiB: 5, ...environment(isDev),
  state: "active", attachedInstanceId: null, referencedByActiveRevision: true, missingOnHost: false, deletable: true,
  createdAt: now, updatedAt: now, lostAt: null, deletedAt: null,
});
const imageCatalog = (workspaceId, forAppId) => ({
  registryHost: "cr.example.test",
  namespace: forAppId ? `apps/${forAppId}` : `w-${workspaceId.replace(/-/g, "").slice(0, 12)}`,
  storedBytes: "1024",
  quotaBytes: "1048576",
  includedBytes: "524288",
  repositories: [{
    id: "10000000-0000-4000-8000-000000000009",
    name: forAppId ? `apps/${forAppId}/worker` : `w-abc/worker`,
    shortName: "worker",
    kind: forAppId ? "app" : "workspace",
    appId: forAppId ?? null,
    manifestCount: 1,
    createdAt: now,
    updatedAt: now,
    tags: [{
      tag: "v1",
      digest: `sha256:${"b".repeat(64)}`,
      reference: `cr.example.test/${forAppId ? `apps/${forAppId}/worker` : "w-abc/worker"}@sha256:${"b".repeat(64)}`,
      compressedBytes: "512",
      unpackedBytes: "1024",
      os: "linux",
      architecture: "amd64",
      verified: true,
      verifiedAt: now,
      pinned: false,
      buildId,
      updatedAt: now,
    }],
  }],
});
const imageBuild = (workspaceId, forAppId, status = "succeeded") => ({
  id: buildId, organisationId: workspaceId, appId: forAppId ?? null,
  targetRepository: forAppId ? `apps/${forAppId}/worker` : "w-abc/worker",
  targetTag: "v1", dockerfilePath: "Dockerfile", status,
  imageDigest: status === "succeeded" ? `cr.example.test/${forAppId ? `apps/${forAppId}/worker` : "w-abc/worker"}@sha256:${"b".repeat(64)}` : null,
  contextUploadUrl: null, vcpu: 2, memoryMib: 2048, timeoutSeconds: 600, guestExitCode: status === "succeeded" ? 0 : null,
  errorCode: null, errorMessage: null, billedVcpuSeconds: "3", logTail: "step 1 ok", logTruncated: false,
  startedAt: now, finishedAt: status === "succeeded" ? now : null, createdAt: now, updatedAt: now,
});
const registryTokenSummary = { id: tokenId, name: "ci-token", tokenPrefix: "ocrt_abcd", scopes: ["pull", "push"], createdAt: now, expiresAt: "2027-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null };
const connection = { id: revisionId, name: "Registry", registryHost: "registry.test", createdAt: now, revokedAt: null };
const price = { id: revisionId, version: 1, key: "standard", currency: "usd", taxBehavior: "exclusive", quantumSeconds: 1, minimumSeconds: 1,
  ratesMinorPerUnit: { vcpu_second: "0.00001", gib_memory_second: "0.000002", gib_scratch_second: "0.00000001" },
  effectiveFrom: now, state: "published", publishedAt: now };

const server = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString();
  const body = raw ? JSON.parse(raw) : null;
  const url = new URL(request.url, "http://localhost");
  const query = Object.fromEntries(url.searchParams);
  const isDev = url.pathname.includes(`/dev-sessions/${sessionId}/`);
  requests.push({ method: request.method, path: url.pathname, query, body, key: request.headers["idempotency-key"] });
  assert.equal(request.headers.authorization, url.pathname.startsWith("/v1/billing/") || url.pathname.startsWith("/v1/workspaces/") ? "Bearer synthetic-account-access" : "Bearer synthetic-compute-authority");
  response.setHeader("content-type", "application/json");
  let value;
  const wsMatch = /^\/v1\/workspaces\/([0-9a-f-]+)/.exec(url.pathname);
  const wsId = wsMatch?.[1] ?? "20000000-0000-4000-8000-000000000001";
  if (url.pathname === "/version") {
    value = { version: "test", commit: "test", builtAt: now, releaseId: "test", contracts: { cliMutationJournal: 1 } };
  } else if (url.pathname.endsWith("/images")) {
    value = imageCatalog(wsId, wsMatch ? null : appId);
  } else if (url.pathname.endsWith("/images/tags") && request.method === "DELETE") {
    value = { deleted: true, pinned: false };
  } else if (url.pathname.endsWith("/images/tokens") && request.method === "GET") {
    value = { tokens: [registryTokenSummary] };
  } else if (url.pathname.endsWith("/images/tokens") && request.method === "POST") {
    value = { token: registryTokenSummary, secret: "ocrt_synthetic_registry_secret", registryHost: "cr.example.test", username: "opencloud" };
  } else if (url.pathname.includes("/images/tokens/") && request.method === "DELETE") {
    value = { revoked: true };
  } else if (url.pathname.endsWith("/images/builds") && request.method === "GET") {
    value = { builds: [imageBuild(wsId, wsMatch ? null : appId)] };
  } else if (url.pathname.endsWith("/images/builds") && request.method === "POST") {
    assert.ok(request.headers["idempotency-key"], "image build lost its idempotency key");
    assert.ok(typeof body.contextTarGzBase64 === "string" && body.contextTarGzBase64.length > 0, "expected inline tar.gz base64 context");
    value = imageBuild(wsId, wsMatch ? null : appId, "succeeded");
  } else if (url.pathname.endsWith("/logs") && url.pathname.includes("/images/builds/")) {
    value = { buildId, status: "succeeded", logs: "step 1 ok\n", truncated: false };
  } else if (url.pathname.endsWith("/cancel") && url.pathname.includes("/images/builds/")) {
    assert.ok(request.headers["idempotency-key"], "image build cancel lost its idempotency key");
    value = imageBuild(wsId, wsMatch ? null : appId, "cancelled");
  } else if (url.pathname.includes("/images/builds/")) {
    value = imageBuild(wsId, wsMatch ? null : appId, "succeeded");
  } else if (url.pathname.endsWith("/container-volumes") && request.method === "GET") {
    value = { volumes: [volume(isDev)], observedAt: now };
  } else if (url.pathname.includes("/container-volumes/") && request.method === "DELETE") {
    assert.ok(request.headers["idempotency-key"], "volume delete lost its idempotency key");
    value = { volumeId, name: "data", state: "deleting", acceptedAt: now };
  } else if (url.pathname === "/v1/billing/compute/prices") {
    value = { prices: [price] };
  } else if (url.pathname === "/v1/billing/compute") {
    value = { payerId: revisionId, enabled: true, mode: "operator", currency: "usd", priceVersionId: revisionId, price,
      nextPriceVersionId: null, nextEffectiveAt: null, monthlyLimitMinor: "10000", dailyLimitMinor: null,
      activeInstanceLimit: 10, dailyTransferBytes: "10737418240", subscriptionState: "not_required", consentedAt: null, updatedAt: now };
  } else if (url.pathname === "/v1/billing/compute/usage") {
    value = { payerId: revisionId, from: query.from, to: query.to, production: usage, development: usage, reservedMinor: "0.02", availableCreditMinor: "10" };
  } else if (denied) {
    response.statusCode = 503;
    value = { statusCode: 503, code: "COMPUTE_STARTING_PENDING", message: "The service is still starting.", requestId: "compute-test",
      details: { category: "ingress", origin: "policy", phase: "ingress", retryScope: "request", retryable: true, billingDisposition: "confirmed_usage" } };
  } else if (url.pathname.endsWith("/logs/query")) {
    value = { status: "success", data: { resultType: "streams", result: [] } };
  } else if (url.pathname.endsWith("/logs/page")) {
    // A Function's log line keeps the fields it logged.
    value = { entries: [{ id: "f".repeat(64), timestamp: now, level: "info", surface: "runtime", message: "check summary", requestId: null,
      fields: { checked: 5, up: 4, slowest: { url: "https://example.test", ms: 647 } } }], nextCursor: "logs+/=", computeObservation: { ...freshness, gaps: [{ instanceId: null, workloadName: "job", from: now, to: now, droppedLines: "3" }], retentionSeconds: 604800 } };
  } else if (url.pathname.endsWith("/agent-feed")) {
    value = { contractVersion: query.contractVersion ?? "1", app: { id: appId, name: "Compute", slug: "compute", state: "active", activeDeployment: null },
      observedAt: now, telemetry: { status: feedDrift ? "warming_up" : "unavailable", latestIngestedAt: null, ingestionLagSeconds: null, stale: true },
      signals: [], alerts: [], recentBreaches: [], breachesTruncated: false, events: [], eventsTruncated: false, nextSince: now,
      ...(query.contractVersion === "2" ? { computeSources: { control: freshness, logs: freshness, resources: freshness, usage: freshness } } : {}) };
  } else if (url.pathname.endsWith("/compute/registries")) {
    value = request.method === "GET" ? { connections: [connection] } : connection;
  } else if (url.pathname.includes("/compute/registries/")) value = { revoked: true };
  else if (request.method !== "GET" && refusals.length) {
    assert.ok(request.headers["idempotency-key"], "mutation lost its stable key");
    const [status, answer] = refusals.shift();
    response.statusCode = status;
    value = answer;
  } else if (request.method !== "GET") {
    assert.ok(request.headers["idempotency-key"], "mutation lost its stable key");
    const identity = `${url.pathname}:${request.headers["idempotency-key"]}`;
    if (!effects.has(identity)) effects.set(identity, body);
    else assert.deepEqual(body, effects.get(identity), "server replay changed the request");
    value = url.pathname.endsWith("/executions") || url.pathname.endsWith("/cancel") ? executionAnswer ?? execution(isDev)
      // A control change commits at once: the receipt names the next generation, no operation.
      : { workloadName: "worker", generation: 4, acceptedAt: now };
    if (dropNext) { dropNext = false; response.destroy(); return; }
  } else if (url.pathname.endsWith("/containers")) value = { workloads: [workload(isDev), serviceWorkload(isDev)], nextCursor: "opaque+/=", observedAt: now };
  else if (url.pathname.endsWith("/containers/web")) value = serviceWorkload(isDev);
  else if (url.pathname.endsWith("/container-executions")) value = { executions: [execution(isDev)], nextCursor: null, observedAt: now };
  else if (url.pathname.endsWith(`/container-executions/${failedExecutionId}`)) value = failedExecution(isDev);
  else if (url.pathname.includes("/container-executions/")) value = executionAnswer ?? execution(isDev);
  else if (url.pathname.endsWith("/events")) value = { events: [], nextCursor: null, observedAt: now };
  else value = workload(isDev);
  response.end(JSON.stringify(value));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const apiUrl = `http://127.0.0.1:${server.address().port}`;
const directory = path.join(temporary, "app");
await mkdir(path.join(directory, ".opencloud"), { recursive: true });
await writeFile(path.join(directory, ".opencloud/dev.json"), JSON.stringify({ schemaVersion: 1, appId, sessionId, draftId: revisionId, artifactSha256: "a".repeat(64), updatedAt: now }));
const taskHome = path.join(temporary, "home");
const taskConfig = path.join(temporary, "config");
const credentials = path.join(cliConfigDirectory({ home: taskHome, configHome: taskConfig }), "credentials");
await mkdir(taskHome);
await mkdir(credentials, { recursive: true, mode: 0o700 });
const accountName = `account-${createHash("sha256").update(apiUrl).digest("hex")}`;
await writeFile(path.join(credentials, `${accountName}.json`), JSON.stringify({ schemaVersion: 1, kind: "account", apiUrl, issuer: apiUrl,
  tokenEndpoint: `${apiUrl}/oauth/token`, revocationEndpoint: `${apiUrl}/oauth/revoke`, accessToken: "synthetic-account-access",
  accessExpiresAt: new Date(Date.now() + 900000).toISOString(), refreshToken: "synthetic-account-refresh",
  refreshExpiresAt: new Date(Date.now() + 86400000).toISOString() }), { mode: 0o600 });

async function run(args, status = 0, stdin = "", account = false, workspaceEnv) {
  const env = { ...process.env, HOME: taskHome, XDG_CONFIG_HOME: taskConfig, OPENCLOUD_TELEMETRY: "0", OPENCLOUD_MUTATION_JOURNAL_DIR: path.join(temporary, "journal") };
  for (const key of ["INIT_CWD", "OPENCLOUD_TOKEN", "OPENCLOUD_API_URL", "OPENCLOUD_SESSION_FILE", "OPENCLOUD_WORKSPACE_FILE", "OPENCLOUD_WORKSPACE", "DO_NOT_TRACK"]) delete env[key];
  if (workspaceEnv !== undefined) env.OPENCLOUD_WORKSPACE = workspaceEnv;
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [binary, "--api-url", apiUrl, ...(account ? [] : ["--token", "synthetic-compute-authority"]), ...args], { cwd: temporary, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => stdout += chunk);
    child.stderr.on("data", chunk => stderr += chunk);
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin);
  });
  assert.equal(result.code, status, JSON.stringify({ args, ...result }));
  const text = (status ? result.stderr : result.stdout).trim();
  assert.equal(text.split("\n").length, 1, text);
  for (const secret of ["synthetic-compute-authority", "synthetic-account-access", "synthetic-account-refresh"]) assert.ok(!text.includes(secret));
  return JSON.parse(text);
}
const business = offset => requests.slice(offset).filter(r => r.path !== "/version");

try {
  const controlOutputs = new Map();
  for (const isDev of [false, true]) {
    const prefix = isDev ? ["app", "dev", "containers"] : ["containers"];
    const scope = isDev ? directory : appId;
    const route = `/v1/apps/${appId}${isDev ? `/dev-sessions/${sessionId}` : ""}`;
    const listed = await run([...prefix, "list", scope, "--kind", "worker", "--limit", "2"]);
    assert.equal(listed.workloads[0].developmentSessionId, isDev ? sessionId : null);
    assert.equal(listed.workloads[1].limits.service.concurrency, null);
    assert.equal(listed.workloads[1].limits.service.scaling.rules[0].threshold, 500);
    assert.equal(requests.at(-1).path, `${route}/containers`);
    assert.equal((await run([...prefix, "get", scope, "worker"])).usage.quantities.vcpuSeconds, "9007199254740993");
    const web = await run([...prefix, "get", scope, "web"]);
    assert.equal(web.limits.service.concurrency, null);
    assert.equal(web.limits.service.scaling.rules[0].threshold, 500);
    const key = `compute-run-${isDev}`;
    const args = [...prefix, "run", scope, "job", "--input", '{"private":"input-payload"}', "--input-file", revisionId, "--idempotency-key", key];
    const before = requests.length;
    dropNext = true;
    await run(args, 1);
    assert.equal(business(before).length, 1, "uncertain mutation was automatically repeated");
    assert.equal((await run(args)).executionId, executionId);
    assert.equal(effects.get(`${route}/containers/job/executions:${key}`).input.private, "input-payload");
    const conflictBefore = requests.length;
    const changed = args.map(value => value === '{"private":"input-payload"}' ? '{"private":"changed"}' : value);
    // J2b: a key that already named a finished submission is reused with
    // other input. That needs a new key, so it is a conflict, never retryable.
    const reused = (await run(changed, 1)).error;
    assert.equal(reused.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(reused.retryable, false);
    assert.equal(reused.pending.state, "completed");
    assert.equal(reused.hint, "Use a new --idempotency-key for this request.");
    assert.equal(business(conflictBefore).length, 0, "changed input replay reached the API");
    const waiting = await run([...prefix, "execution", scope, executionId]);
    assert.equal(waiting.completionDelivery.state, "not_configured");
    assert.equal(waiting.waitReason, "no_capacity", "a queued job's wait reason is printed");
    const failed = await run([...prefix, "execution", scope, failedExecutionId]);
    assert.deepEqual([failed.waitReason, failed.error.code, failed.error.details.exitCode], [null, "COMPUTE_EXIT_NONZERO", 3]);
    await run([...prefix, "executions", scope, "--workload", "job", "--cursor", "opaque+/="]);
    assert.equal(requests.at(-1).query.cursor, "opaque+/=");
    await run([...prefix, "cancel", scope, executionId, "--idempotency-key", `cancel-${isDev}`]);
    for (const action of ["pause", "resume", "restart", "scale"]) {
      const receipt = await run([...prefix, action, scope, "worker", "--generation", "3", "--idempotency-key", `${action}-${isDev}-key`, ...(action === "scale" ? ["--replicas", "2"] : [])]);
      controlOutputs.set(`${action}:${isDev}`, receipt);
      assert.equal(requests.at(-1).body.expectedGeneration, 3);
      assert.equal(requests.at(-1).path, `${route}/containers/worker/${action}`);
    }
    await run([...prefix, "events", scope, "worker", "--limit", "2"]);
    assert.equal(requests.at(-1).path, `${route}/containers/worker/events`);
  }
  // K5, K13: refused and uncertain controls. A definite refusal settles its
  // entry, so the corrected control is sent; a retryable or uncertain answer
  // holds the target, and only the same request resumes it, with its key.
  const control = (action, generation, status = 0) =>
    run(["containers", action, appId, "worker", "--generation", String(generation), ...(action === "scale" ? ["--replicas", "2"] : [])], status);
  refusals.push([409, REVISION_CONFLICT]);
  let at = requests.length;
  const stale = (await control("pause", 2, 1)).error;
  assert.deepEqual([stale.code, stale.status, stale.retryable], ["COMPUTE_REVISION_CONFLICT", 409, false]);
  assert.equal(business(at).length, 1, "a refused control was sent again");
  at = requests.length;
  assert.equal((await control("pause", 3)).generation, 4, "the corrected control was held behind the refused one");
  assert.equal(business(at).length, 1);
  assert.equal(requests.at(-1).body.expectedGeneration, 3);
  for (const [status, answer] of [[429, CAPACITY_EXCEEDED], [503, {}], [409, OUTCOME_UNKNOWN]]) {
    refusals.push([status, answer]);
    at = requests.length;
    const held = (await control("resume", 3, 1)).error;
    assert.equal(held.status, status);
    assert.equal(held.code, answer.code ?? `HTTP_${status}`);
    const heldKey = requests.at(-1).key;
    // Retryable (429, a proxy's 503) or uncertain (COMPUTE_OUTCOME_UNKNOWN):
    // nothing proves it took no effect, so a different control waits for it.
    at = requests.length;
    const waiting = (await control("resume", 5, 1)).error;
    assert.equal(waiting.code, "MUTATION_IN_PROGRESS", JSON.stringify(waiting));
    assert.equal(waiting.pending.idempotencyKey, heldKey);
    assert.equal(business(at).length, 0, "a different control overtook an unresolved one");
    at = requests.length;
    await control("resume", 3);
    assert.equal(business(at).length, 1);
    assert.equal(requests.at(-1).key, heldKey, "the same control resumed with another key");
  }
  // Answers with an uncertain or replaced job are printed as received: a run
  // whose outcome is not yet known, and one a newer release cancelled.
  executionAnswer = { ...execution(false), state: "outcome_unknown", waitReason: null, attempt: 1, startedAt: now };
  const uncertain = await run(["containers", "run", appId, "job", "--input", "{}", "--idempotency-key", "uncertain-run-1"]);
  assert.equal(uncertain.state, "outcome_unknown");
  assert.equal((await run(["containers", "execution", appId, executionId])).state, "outcome_unknown");
  executionAnswer = { ...execution(false), state: "cancelled", waitReason: null, finishedAt: now,
    error: refusal(409, "COMPUTE_RELEASE_REPLACED", "Another release (a deploy, rollback or dev sync) replaced the one this job was accepted for, so the waiting job was cancelled. Start it again to run it on the current release.",
      { category: "configuration", origin: "policy", phase: "admission", retryScope: "none", retryable: false, billingDisposition: "none" }) };
  delete executionAnswer.error.requestId;
  const replaced = await run(["containers", "execution", appId, executionId]);
  assert.deepEqual([replaced.state, replaced.error.code, replaced.error.details.retryScope], ["cancelled", "COMPUTE_RELEASE_REPLACED", "none"]);
  executionAnswer = null;

  // Production and development controls print the same full receipt (W3 saw them differ).
  for (const action of ["pause", "resume", "restart", "scale"]) {
    assert.deepEqual(controlOutputs.get(`${action}:false`), { workloadName: "worker", generation: 4, acceptedAt: now });
    assert.deepEqual(controlOutputs.get(`${action}:true`), controlOutputs.get(`${action}:false`), `${action} output differs between production and development`);
  }
  assert.equal((await run(["logs", appId])).status, "success", "legacy logs changed shape");
  const page = await run(["logs", appId, "--workload", "job", "--execution", executionId, "--from", now, "--to", "2026-11-14T01:00:00Z"]);
  const loggedFields = { checked: 5, up: 4, slowest: { url: "https://example.test", ms: 647 } };
  assert.deepEqual(page.entries[0].fields, loggedFields, "logs --page keeps a Function's logged fields");
  assert.deepEqual((await run(["logs", appId, "--page", "--from", now, "--to", "2026-11-14T01:00:00Z"])).entries[0].fields, loggedFields);
  assert.equal(page.computeObservation.gaps[0].droppedLines, "3");
  // W1b, W2b, K7: Function lines are the `function` surface. A plural and the
  // older name `runtime` are sent as typed, never mapped: OpenCloud reads each
  // alias itself, and an older release matches Function lines only as
  // `runtime`. An unknown surface is refused first.
  for (const alias of ["functions", "runtime", "Runtime"]) {
    await run(["logs", appId, "--surface", alias, "--from", now, "--to", "2026-11-14T01:00:00Z"]);
    assert.equal(requests.at(-1).body.surface, alias.toLowerCase());
  }
  const surfaceBefore = requests.length;
  const unknownSurface = (await run(["logs", appId, "--surface", "edge", "--from", now, "--to", "2026-11-14T01:00:00Z"], 1)).error;
  assert.equal(unknownSurface.code, "LOG_SURFACE_UNKNOWN");
  assert.equal(unknownSurface.message, 'Unknown log surface "edge": use function, container, http, ai or platform (runtime, the older name for function, still works)');
  assert.deepEqual(unknownSurface.details, { field: "surface", allowed: ["function", "container", "http", "ai", "platform"],
    aliases: { functions: "function", runtime: "function", containers: "container", page: "http", rest: "http", storage: "http" } });
  const cron = (await run(["logs", appId, "--surface", "cron", "--from", now, "--to", "2026-11-14T01:00:00Z"], 1)).error;
  assert.deepEqual([cron.code, cron.details.use], ["LOG_SURFACE_UNKNOWN", ["function", "platform"]]);
  assert.equal(requests.length, surfaceBefore, "an unknown surface reached the API");
  // The dashboard's old request kinds are sent as typed; OpenCloud reads them as http.
  await run(["logs", appId, "--surface", "page", "--from", now, "--to", "2026-11-14T01:00:00Z"]);
  assert.equal(requests.at(-1).body.surface, "page");
  // --page is accepted here too; development logs are always a page.
  const devPage = await run(["app", "dev", "logs", directory, "--page", "--kind", "job", "--surface", "container", "--from", now, "--to", "2026-11-14T01:00:00Z"]);
  assert.equal(requests.at(-1).body.surface, "container");
  assert.deepEqual(devPage.entries[0].fields, loggedFields, "app dev logs keeps a Function's logged fields");
  assert.equal(requests.at(-1).path, `/v1/apps/${appId}/dev-sessions/${sessionId}/logs/page`);
  assert.equal((await run(["agent-feed", appId])).contractVersion, "1");
  assert.equal((await run(["agent-feed", appId, "--contract-version", "2"])).computeSources.usage.status, "partial");
  assert.equal(requests.at(-1).query.contractVersion, "2");
  // K10: a value a newer OpenCloud adds is printed as received, not refused.
  feedDrift = true;
  assert.equal((await run(["agent-feed", appId, "--since", now])).telemetry.status, "warming_up");
  assert.deepEqual(requests.at(-1).query, { since: now });
  feedDrift = false;
  const feedBefore = requests.length;
  await run(["agent-feed", appId, "--contract-version", "3"], 1);
  assert.equal(requests.length, feedBefore, "an unknown contract version reached the API");
  const registryArgs = ["containers", "registry", "create", appId, "--name", "Registry", "--host", "registry.test", "--username", "reader", "--password-stdin", "--idempotency-key", "registry-key"];
  await run(registryArgs, 0, "synthetic-registry-password\n");
  assert.equal(requests.at(-1).body.password, "synthetic-registry-password");
  // K8: the journal digests the name, host and username, never the password,
  // so the same key with another password reaches OpenCloud, which compares it.
  const passwordBefore = requests.length;
  await run(registryArgs, 0, "synthetic-other-password\n");
  assert.equal(business(passwordBefore).length, 1, "the journal refused a request it could only tell apart by its password");
  assert.equal(requests.at(-1).body.password, "synthetic-other-password");
  assert.equal((await run(["containers", "registry", "list", appId])).connections.length, 1);
  await run(["containers", "registry", "remove", appId, revisionId]);

  // Persistent volume commands (production + development) and ADR 0009 workload fields.
  const inspectedWorker = await run(["containers", "get", appId, "worker"]);
  assert.equal(inspectedWorker.volumes[0].name, "data");
  assert.equal(inspectedWorker.network.ports[0].port, 5432);
  assert.equal(inspectedWorker.dependsOn[0].name, "db");
  assert.equal(inspectedWorker.monthlyEstimate.totalMonthlyMinor, "1250");
  assert.equal(inspectedWorker.scalingStatus.action, "steady");
  assert.equal("futurePlatformField" in inspectedWorker, false);
  assert.equal((await run(["containers", "volumes", "list", appId])).volumes[0].volumeId, volumeId);
  assert.equal(requests.at(-1).path, `/v1/apps/${appId}/container-volumes`);
  assert.equal((await run(["containers", "volumes", "delete", appId, volumeId, "--idempotency-key", "vol-del-prod"])).state, "deleting");
  assert.equal(requests.at(-1).path, `/v1/apps/${appId}/container-volumes/${volumeId}`);
  assert.equal((await run(["app", "dev", "containers", "volumes", "list", directory])).volumes[0].developmentSessionId, sessionId);
  assert.equal(requests.at(-1).path, `/v1/apps/${appId}/dev-sessions/${sessionId}/container-volumes`);
  assert.equal((await run(["app", "dev", "containers", "volumes", "delete", directory, volumeId, "--idempotency-key", "vol-del-dev"])).state, "deleting");
  assert.equal(requests.at(-1).path, `/v1/apps/${appId}/dev-sessions/${sessionId}/container-volumes/${volumeId}`);

  // Customer container image registry & microVM build commands (app-scoped + workspace-scoped).
  const imgContextDir = path.join(temporary, "image-context");
  await mkdir(imgContextDir, { recursive: true });
  await writeFile(path.join(imgContextDir, "Dockerfile"), "FROM alpine:3.21\nCMD [\"echo\", \"ok\"]\n");
  assert.equal((await run(["images", "list", "--app", appId])).repositories[0].kind, "app");
  assert.equal(requests.at(-1).path, `/v1/apps/${appId}/images`);
  const builtAppImg = await run(["images", "build", imgContextDir, "--app", appId, "--name", "worker", "--tag", "v1", "--build-arg", "ENV=prod", "--idempotency-key", "img-build-app"]);
  assert.equal(builtAppImg.status, "succeeded");
  assert.ok(builtAppImg.imageDigest.startsWith(`cr.example.test/apps/${appId}/worker@sha256:`));
  assert.equal((await run(["images", "builds", "--app", appId])).builds[0].id, buildId);
  assert.equal((await run(["images", "build-get", buildId, "--app", appId])).id, buildId);
  assert.equal((await run(["images", "build-logs", buildId, "--app", appId])).logs, "step 1 ok\n");
  assert.equal((await run(["images", "build-cancel", buildId, "--app", appId, "--idempotency-key", "img-cancel-app"])).status, "cancelled");
  assert.equal((await run(["images", "delete", `apps/${appId}/worker`, "v1", "--app", appId])).deleted, true);

  const imgWsId = "20000000-0000-4000-8000-000000000001";
  assert.equal((await run(["images", "list", "--workspace", imgWsId], 0, "", true)).repositories[0].kind, "workspace");
  assert.equal(requests.at(-1).path, `/v1/workspaces/${imgWsId}/images`);
  const builtWsImg = await run(["images", "build", imgContextDir, "--workspace", imgWsId, "--name", "worker", "--tag", "v1", "--idempotency-key", "img-build-ws"], 0, "", true);
  assert.equal(builtWsImg.status, "succeeded");
  assert.equal((await run(["images", "builds", "--workspace", imgWsId], 0, "", true)).builds[0].id, buildId);
  assert.equal((await run(["images", "build-get", buildId, "--workspace", imgWsId], 0, "", true)).id, buildId);
  assert.equal((await run(["images", "build-logs", buildId, "--workspace", imgWsId], 0, "", true)).logs, "step 1 ok\n");
  assert.equal((await run(["images", "build-cancel", buildId, "--workspace", imgWsId, "--idempotency-key", "img-cancel-ws"], 0, "", true)).status, "cancelled");
  assert.equal((await run(["images", "delete", "w-abc/worker", "v1", "--workspace", imgWsId], 0, "", true)).deleted, true);
  assert.equal((await run(["images", "tokens", "list", "--workspace", imgWsId], 0, "", true)).tokens[0].id, tokenId);
  assert.equal((await run(["images", "tokens", "create", "--workspace", imgWsId, "--name", "ci-token"], 0, "", true)).token.id, tokenId);
  assert.equal((await run(["images", "tokens", "revoke", tokenId, "--workspace", imgWsId], 0, "", true)).revoked, true);
  assert.equal((await run(["compute", "settings"], 0, "", true)).price.id, revisionId);
  assert.equal(requests.at(-1).query.workspaceId, undefined);
  assert.equal((await run(["compute", "prices"], 0, "", true)).prices[0].ratesMinorPerUnit.vcpu_second, "0.00001");
  assert.equal(requests.at(-1).query.workspaceId, undefined);
  assert.equal((await run(["compute", "usage", "--from", now, "--to", "2026-11-14T01:00:00Z"], 0, "", true)).production.quantities.vcpuSeconds, "9007199254740993");
  assert.equal(requests.at(-1).query.workspaceId, undefined);
  // Multi-workspace payer reads forward workspaceId from OPENCLOUD_WORKSPACE or --workspace (flag overrides env).
  const workspaceEnvId = "20000000-0000-4000-8000-000000000001";
  const workspaceFlagId = "20000000-0000-4000-8000-000000000002";
  await run(["compute", "settings"], 0, "", true, workspaceEnvId);
  assert.deepEqual(requests.at(-1).query, { workspaceId: workspaceEnvId });
  await run(["compute", "settings", "--workspace", workspaceFlagId], 0, "", true, workspaceEnvId);
  assert.deepEqual(requests.at(-1).query, { workspaceId: workspaceFlagId });
  await run(["--workspace", workspaceFlagId, "compute", "prices"], 0, "", true, workspaceEnvId);
  assert.deepEqual(requests.at(-1).query, { workspaceId: workspaceFlagId });
  await run(["compute", "prices"], 0, "", true, workspaceEnvId);
  assert.deepEqual(requests.at(-1).query, { workspaceId: workspaceEnvId });
  await run(["compute", "usage", "--from", now, "--to", "2026-11-14T01:00:00Z"], 0, "", true, workspaceEnvId);
  assert.deepEqual(requests.at(-1).query, { from: now, to: "2026-11-14T01:00:00Z", workspaceId: workspaceEnvId });
  await run(["compute", "usage", "--from", now, "--to", "2026-11-14T01:00:00Z", "--workspace", workspaceFlagId], 0, "", true, workspaceEnvId);
  assert.deepEqual(requests.at(-1).query, { from: now, to: "2026-11-14T01:00:00Z", workspaceId: workspaceFlagId });
  const badWsBefore = requests.length;
  assert.equal((await run(["compute", "settings", "--workspace", "not-a-uuid"], 1, "", true)).error.code, "INVALID_OPTION");
  assert.equal((await run(["compute", "prices", "--workspace", "not-a-uuid"], 1, "", true)).error.code, "INVALID_OPTION");
  assert.equal((await run(["compute", "usage", "--from", now, "--to", "2026-11-14T01:00:00Z", "--workspace", "not-a-uuid"], 1, "", true)).error.code, "INVALID_OPTION");
  assert.equal(requests.length, badWsBefore, "invalid --workspace on compute payer reads reached the API");
  for (const args of [
    ["containers", "list", appId, "--limit", "101"],
    ["containers", "executions", appId, "--state", "crash_loop"],
    ["containers", "run", appId, "job", "--idempotency-key", "bad key"],
    ["containers", "scale", appId, "worker", "--generation", "0", "--replicas", "1"],
    // An unset variable is an empty option: never zero replicas or generation 0.
    ["containers", "scale", appId, "worker", "--generation", "3", "--replicas", ""],
    ["containers", "scale", appId, "worker", "--generation", "3", "--replicas", " "],
    ["containers", "scale", appId, "worker", "--generation", "3", "--replicas", "0x2"],
    ["app", "dev", "containers", "scale", directory, "worker", "--generation", "3", "--replicas", ""],
    ["containers", "pause", appId, "worker", "--generation", ""],
    ["app", "dev", "containers", "restart", directory, "worker", "--generation", "1e1"],
    ["containers", "get", appId, "../escape"],
    ["logs", appId, "--workload", ""],
    ["compute", "settings"], ["compute", "prices"], ["compute", "usage", "--from", now, "--to", "2026-11-14T01:00:00Z"],
  ]) {
    const before = requests.length;
    const refused = (await run(args, 1)).error;
    assert.equal(requests.length, before, "invalid input or app-token payer read reached the API");
    if (args.includes("--replicas") && args.at(-1) !== "1") assert.equal(refused.code, "INVALID_OPTION", JSON.stringify(refused));
  }
  denied = true;
  const before = requests.length;
  const failure = await run(["containers", "get", appId, "worker"], 1);
  assert.equal(failure.error.code, "COMPUTE_STARTING_PENDING");
  assert.equal(failure.error.details.origin, "policy");
  assert.equal(failure.error.details.retryScope, "request");
  assert.equal(business(before).length, 1, "denial triggered alternate authority or replay");
  for (const file of await readdir(path.join(temporary, "journal"), { recursive: true })) {
    if (!file.endsWith(".json")) continue;
    const content = await readFile(path.join(temporary, "journal", file), "utf8");
    for (const secret of ["synthetic-registry-password", "synthetic-other-password", "input-payload", "synthetic-compute-authority"]) assert.ok(!content.includes(secret), "journal retained private data");
  }
  console.log("Compute HTTP contract passed: production/development routes, durable replay, lost replies, validation, logs, Feed v2, registry privacy and payer authority.");
} finally {
  await new Promise(resolve => server.close(resolve));
  await rm(temporary, { recursive: true, force: true });
}
