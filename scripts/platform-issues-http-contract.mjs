import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { cliConfigDirectory } from "./cli-config-directory.mjs";

// End-to-end HTTP contract test for `opencloud issue submit|list|get|ack`,
// --follow polling/timeout, passive stderr resolution notifications, and
// isolation/legacy-server error mapping.

const root = path.resolve(import.meta.dirname, "..");
const binary = path.join(root, "dist", "index.cjs");
const version = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).version;
const temporary = await realpath(
  await mkdtemp(path.join(os.tmpdir(), "opencloud-platform-issues-contract-")),
);
const home = path.join(temporary, "home");
const configHome = path.join(temporary, "config");
const configDirectory = cliConfigDirectory({ home, configHome });
const trackedFile = path.join(configDirectory, "tracked-issues.json");
await mkdir(home, { recursive: true });

const token = "synthetic-issue-contract-token";
const appId = "10000000-0000-4000-8000-000000000010";
const operationId = "20000000-0000-4000-8000-000000000020";

let nextIssueNumber = 42;
let legacyMode = false;
let partialReopenIssueNumber = null;
const issues = new Map();
const followReads = new Map();
const requests = [];
const errorReports = [];
const refreshedAuthHeaders = [];

function createStoredIssue(body) {
  const issueNumber = nextIssueNumber++;
  const issue = {
    issueNumber,
    status: "new",
    title: body.title,
    details: body.details ?? null,
    appId: body.appId ?? null,
    requestId: body.requestId ?? null,
    operationId: body.operationId ?? null,
    createdAt: "2026-12-14T10:00:00.000Z",
    statusChangedAt: null,
    resolvedAt: null,
    notificationPending: false,
  };
  issues.set(issueNumber, issue);
  return issue;
}

const server = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const rawBody = Buffer.concat(chunks).toString("utf8");
  const parsedUrl = new URL(request.url, "http://127.0.0.1");
  const record = {
    method: request.method,
    pathname: parsedUrl.pathname,
    searchParams: Object.fromEntries(parsedUrl.searchParams.entries()),
    headers: request.headers,
    body: rawBody,
  };
  if (parsedUrl.pathname === "/v1/platform-errors/reports") {
    errorReports.push(record);
    response.writeHead(202, { "content-type": "application/json" });
    return response.end(JSON.stringify({ accepted: 1, references: [] }));
  }
  requests.push(record);

  const requestId = request.headers["x-request-id"];
  const send = (status, value) => {
    response.writeHead(status, {
      "content-type": "application/json",
      ...(requestId ? { "x-request-id": requestId } : {}),
    });
    response.end(JSON.stringify(value));
  };

  if (parsedUrl.pathname === "/v1/apps" && request.method === "GET") {
    return send(200, []);
  }

  if (request.method === "POST" && parsedUrl.pathname === "/oauth/token") {
    return send(200, {
      access_token: "refreshed-account-token",
      token_type: "Bearer",
      expires_in: 900,
      refresh_token: "refreshed-refresh-token",
      refresh_expires_in: 2_592_000,
      scope: "account:read",
      resource: apiUrl,
    });
  }

  if (legacyMode && parsedUrl.pathname.startsWith("/v1/platform-issues")) {
    return send(404, {
      statusCode: 404,
      code: "NOT_FOUND",
      message: `Cannot ${request.method} ${parsedUrl.pathname}`,
    });
  }

  if (request.method === "POST" && parsedUrl.pathname === "/v1/platform-issues") {
    const body = JSON.parse(rawBody);
    const created = createStoredIssue(body);
    return send(201, created);
  }

  if (request.method === "GET" && parsedUrl.pathname === "/v1/platform-issues") {
    const status = parsedUrl.searchParams.get("status") ?? "all";
    const unseen = parsedUrl.searchParams.get("unseen") === "true";
    const limit = Number(parsedUrl.searchParams.get("limit") ?? "50");
    let items = [...issues.values()].sort((a, b) => b.issueNumber - a.issueNumber);
    const pendingNotificationCount = items.filter((item) => item.notificationPending).length;
    if (status === "open") {
      items = items.filter((item) => item.status === "new" || item.status === "in_progress");
    } else if (status !== "all") {
      items = items.filter((item) => item.status === status);
    }
    if (unseen) {
      items = items.filter((item) => item.notificationPending);
    }
    return send(200, {
      issues: items.slice(0, limit),
      nextCursor: null,
      pendingNotificationCount,
    });
  }

  if (
    request.method === "POST" &&
    parsedUrl.pathname === "/v1/platform-issues/notifications/ack"
  ) {
    const body = JSON.parse(rawBody);
    let acknowledged = 0;
    for (const item of body.acknowledgements) {
      const existing = issues.get(item.issueNumber);
      if (partialReopenIssueNumber === item.issueNumber && existing) {
        partialReopenIssueNumber = null;
        existing.status = "in_progress";
        existing.resolvedAt = null;
        existing.notificationPending = false;
        continue;
      }
      if (
        existing &&
        existing.notificationPending &&
        existing.status === item.status &&
        existing.statusChangedAt === item.statusChangedAt
      ) {
        existing.notificationPending = false;
        acknowledged += 1;
      }
    }
    return send(200, { acknowledged });
  }

  const getMatch = /^\/v1\/platform-issues\/([1-9][0-9]*)$/.exec(parsedUrl.pathname);
  if (request.method === "GET" && getMatch) {
    const issueNumber = Number(getMatch[1]);
    const existing = issues.get(issueNumber);
    if (!existing) {
      return send(404, {
        code: "PLATFORM_ISSUE_NOT_FOUND",
        message: `Platform issue #${issueNumber} was not found`,
      });
    }
    if (request.headers.authorization) {
      refreshedAuthHeaders.push({ issueNumber, authorization: request.headers.authorization });
    }
    const sequence = followReads.get(issueNumber);
    if (sequence && sequence.length > 0) {
      const nextState = sequence.shift();
      Object.assign(existing, nextState);
    }
    return send(200, existing);
  }

  return send(404, { code: "NOT_FOUND", message: "Not found" });
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const apiUrl = `http://127.0.0.1:${server.address().port}`;

async function run(args, { cwd = temporary, env = {}, authority = true } = {}) {
  const environment = { ...process.env };
  for (const name of Object.keys(environment)) {
    if (name.startsWith("OPENCLOUD_") || name === "DO_NOT_TRACK" || name === "INIT_CWD") {
      delete environment[name];
    }
  }
  Object.assign(environment, {
    HOME: home,
    XDG_CONFIG_HOME: configHome,
    APPDATA: configHome,
    ...env,
  });
  const child = spawn(
    process.execPath,
    [binary, "--api-url", apiUrl, ...(authority ? ["--token", token] : []), ...args],
    { cwd, env: environment, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
  const status = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  return { status, stdout, stderr };
}

try {
  // 1. Submit an issue with full context & idempotency key.
  const submitted = await run([
    "issue",
    "submit",
    "--title",
    "Deploy timed out on build",
    "--details",
    "Reproduced on branch preview.",
    "--error",
    "Error: build timed out",
    "--app",
    appId,
    "--request-id",
    "cli-req-999",
    "--operation-id",
    operationId,
    "--command",
    "deploy",
    "--idempotency-key",
    "issue-submit-contract-1",
  ]);
  assert.equal(submitted.status, 0, submitted.stderr);
  assert.equal(submitted.stderr, "");
  const issue42 = JSON.parse(submitted.stdout);
  assert.equal(issue42.issueNumber, 42);
  assert.equal(issue42.status, "new");
  assert.equal(issue42.appId, appId);

  const submitReq = requests.at(-1);
  assert.equal(submitReq.method, "POST");
  assert.equal(submitReq.pathname, "/v1/platform-issues");
  assert.equal(submitReq.headers.authorization, `Bearer ${token}`);
  assert.equal(submitReq.headers["idempotency-key"], "issue-submit-contract-1");
  const submitBody = JSON.parse(submitReq.body);
  assert.equal(submitBody.title, "Deploy timed out on build");
  assert.equal(submitBody.errorText, "Error: build timed out");
  assert.equal(submitBody.command, "deploy");
  assert.deepEqual(submitBody.client, {
    name: "opencloud-cli",
    version,
    platform: process.platform,
    arch: process.arch,
    runtime: `node ${process.versions.node}`,
  });

  // Tracked file stores only issue numbers with mode 0600 and never tokens or titles.
  const trackedRaw = await readFile(trackedFile, "utf8");
  assert.ok(!trackedRaw.includes(token));
  assert.ok(!trackedRaw.includes("Deploy timed out"));
  assert.deepEqual(JSON.parse(trackedRaw), {
    schemaVersion: 1,
    byApi: { [apiUrl]: { issues: [42] } },
  });
  if (process.platform !== "win32") {
    assert.equal((await stat(trackedFile)).mode & 0o777, 0o600);
  }

  // 2. Submit with --details-file and reject mutually exclusive --details + --details-file.
  const detailsPath = path.join(temporary, "details.txt");
  await writeFile(detailsPath, "Details read from file.");
  const fromFile = await run([
    "issue",
    "submit",
    "--title",
    "Second issue",
    "--details-file",
    detailsPath,
  ]);
  assert.equal(fromFile.status, 0, fromFile.stderr);
  const issue43 = JSON.parse(fromFile.stdout);
  assert.equal(issue43.issueNumber, 43);
  assert.equal(issue43.details, "Details read from file.");

  const mutuallyExclusive = await run([
    "issue",
    "submit",
    "--title",
    "Bad flags",
    "--details",
    "inline",
    "--details-file",
    detailsPath,
  ]);
  assert.equal(mutuallyExclusive.status, 1);
  assert.equal(JSON.parse(mutuallyExclusive.stderr).error.code, "INVALID_OPTIONS");

  // 3. List open issues & get by #number.
  const listed = await run(["issue", "list", "--status", "open"]);
  assert.equal(listed.status, 0, listed.stderr);
  const listedPayload = JSON.parse(listed.stdout);
  assert.deepEqual(
    listedPayload.issues.map((item) => item.issueNumber),
    [43, 42],
  );

  const got = await run(["issue", "get", "#42"]);
  assert.equal(got.status, 0, got.stderr);
  assert.equal(JSON.parse(got.stdout).issueNumber, 42);
  assert.equal(requests.at(-1).pathname, "/v1/platform-issues/42");

  // 4. Follow #42 until resolved: auto-acks and drops #42 from tracked-issues.json.
  followReads.set(42, [
    { status: "in_progress", statusChangedAt: "2026-12-14T10:05:00.000Z" },
    {
      status: "resolved",
      statusChangedAt: "2026-12-14T10:10:00.000Z",
      resolvedAt: "2026-12-14T10:10:00.000Z",
      notificationPending: true,
    },
  ]);
  const followed = await run([
    "issue",
    "get",
    "42",
    "--follow",
    "--interval",
    "0.05",
    "--timeout",
    "5",
  ]);
  assert.equal(followed.status, 0, followed.stderr);
  const followedIssue = JSON.parse(followed.stdout);
  assert.equal(followedIssue.status, "resolved");
  assert.equal(followedIssue.notificationPending, false);
  assert.equal(issues.get(42).notificationPending, false);
  assert.deepEqual(JSON.parse(await readFile(trackedFile, "utf8")).byApi[apiUrl].issues, [43]);

  // 5. Follow timeout on #43 produces retryable ISSUE_WAIT_TIMEOUT without sending an error report.
  const timedOut = await run([
    "issue",
    "get",
    "43",
    "--follow",
    "--interval",
    "0.05",
    "--timeout",
    "0.12",
  ]);
  assert.equal(timedOut.status, 1);
  assert.equal(timedOut.stdout, "");
  const timeoutError = JSON.parse(timedOut.stderr).error;
  assert.equal(timeoutError.code, "ISSUE_WAIT_TIMEOUT");
  assert.match(timeoutError.message, /Timed out after 120ms/);
  assert.equal(timeoutError.retryable, true);
  assert.equal(timeoutError.issueNumber, 43);

  // Reject credential-shaped or header-unsafe idempotency keys before sending any request.
  const badKeyCount = requests.length;
  for (const badKey of ["oc_agent_secret_key_12345", "bad\nkey-value"]) {
    const refused = await run([
      "issue",
      "submit",
      "--title",
      "Should fail locally",
      "--idempotency-key",
      badKey,
    ]);
    assert.equal(refused.status, 1);
    assert.equal(JSON.parse(refused.stderr).error.code, "INVALID_IDEMPOTENCY_KEY");
    assert.ok(!refused.stderr.includes("oc_agent_secret_key_12345"));
  }
  assert.equal(requests.length, badKeyCount);

  // 6. Submit --follow transitions to wont_fix and cleans up local tracking.
  followReads.set(44, [
    {
      status: "wont_fix",
      statusChangedAt: "2026-12-14T10:15:00.000Z",
      resolvedAt: "2026-12-14T10:15:00.000Z",
      notificationPending: true,
    },
  ]);
  const submittedFollowed = await run([
    "issue",
    "submit",
    "--title",
    "Follow on submit",
    "--follow",
    "--interval",
    "0.05",
    "--timeout",
    "5",
  ]);
  assert.equal(submittedFollowed.status, 0, submittedFollowed.stderr);
  assert.equal(JSON.parse(submittedFollowed.stdout).status, "wont_fix");
  assert.equal(JSON.parse(submittedFollowed.stdout).notificationPending, false);
  assert.deepEqual(JSON.parse(await readFile(trackedFile, "utf8")).byApi[apiUrl].issues, [43]);

  // 7. Passive stderr notice on subsequent command (`app list`), stdout stays clean JSON.
  Object.assign(issues.get(43), {
    title: "\u001b[31mSecond\u001b[0m\nissue",
    status: "resolved",
    statusChangedAt: "2026-12-14T10:20:00.000Z",
    resolvedAt: "2026-12-14T10:20:00.000Z",
    notificationPending: true,
  });

  // Piped stderr without OPENCLOUD_ISSUE_NOTIFICATIONS=1 stays silent and makes no issue requests.
  const reqCountBeforePiped = requests.length;
  const piped = await run(["app", "list"]);
  assert.equal(piped.status, 0, piped.stderr);
  assert.equal(piped.stdout, "[]\n");
  assert.equal(piped.stderr, "");
  assert.equal(
    requests
      .slice(reqCountBeforePiped)
      .filter((entry) => entry.pathname.startsWith("/v1/platform-issues")).length,
    0,
  );

  // Forced notification prints sanitized notice to stderr, keeps stdout JSON clean, and acks.
  const notified = await run(["app", "list"], {
    env: { OPENCLOUD_ISSUE_NOTIFICATIONS: "1" },
  });
  assert.equal(notified.status, 0);
  assert.equal(notified.stdout, "[]\n");
  assert.ok(!notified.stderr.includes("\u001b"), "ANSI escapes leaked to stderr");
  assert.equal(
    notified.stderr,
    'OpenCloud issue #43 ("Second issue") is now resolved. Run `opencloud issue get 43` for details.\n',
  );
  assert.equal(issues.get(43).notificationPending, false);
  assert.deepEqual(JSON.parse(await readFile(trackedFile, "utf8")).byApi, {});

  // Next command makes zero /v1/platform-issues calls once tracked-issues.json is empty.
  const reqCountAfterAck = requests.length;
  const secondRun = await run(["app", "list"], {
    env: { OPENCLOUD_ISSUE_NOTIFICATIONS: "1" },
  });
  assert.equal(secondRun.status, 0, secondRun.stderr);
  assert.equal(secondRun.stdout, "[]\n");
  assert.equal(secondRun.stderr, "");
  assert.equal(
    requests
      .slice(reqCountAfterAck)
      .filter((entry) => entry.pathname.startsWith("/v1/platform-issues")).length,
    0,
  );

  // 8. Explicit acknowledgement workflows: issue get --ack, issue list --unseen --ack, issue ack, issue ack --all.
  for (const title of ["Ack get", "Ack list", "Ack specific", "Ack all"]) {
    const res = await run(["issue", "submit", "--title", title]);
    assert.equal(res.status, 0, res.stderr);
    const num = JSON.parse(res.stdout).issueNumber;
    Object.assign(issues.get(num), {
      status: "resolved",
      statusChangedAt: "2026-12-14T11:00:00.000Z",
      resolvedAt: "2026-12-14T11:00:00.000Z",
      notificationPending: true,
    });
  }
  // Issues 45, 46, 47, 48 are now pending.
  const getAcked = await run(["issue", "get", "45", "--ack"]);
  assert.equal(getAcked.status, 0, getAcked.stderr);
  assert.equal(JSON.parse(getAcked.stdout).notificationPending, false);
  assert.equal(issues.get(45).notificationPending, false);

  const specificAck = await run(["issue", "ack", "#47"]);
  assert.equal(specificAck.status, 0, specificAck.stderr);
  assert.deepEqual(JSON.parse(specificAck.stdout), {
    acknowledged: 1,
    issueNumbers: [47],
  });
  assert.equal(issues.get(47).notificationPending, false);

  const listAck = await run(["issue", "list", "--unseen", "--limit", "1", "--ack"]);
  assert.equal(listAck.status, 0, listAck.stderr);
  const listAckBody = JSON.parse(listAck.stdout);
  assert.equal(listAckBody.acknowledged, 1);
  assert.equal(listAckBody.issues[0].issueNumber, 48);
  assert.equal(listAckBody.issues[0].notificationPending, false);

  const allAck = await run(["issue", "ack", "--all"]);
  assert.equal(allAck.status, 0, allAck.stderr);
  assert.deepEqual(JSON.parse(allAck.stdout), {
    acknowledged: 1,
    issueNumbers: [46],
  });
  assert.deepEqual(JSON.parse(await readFile(trackedFile, "utf8")).byApi, {});

  // Invalid ack invocations.
  assert.equal(JSON.parse((await run(["issue", "ack"])).stderr).error.code, "INVALID_OPTIONS");
  assert.equal(
    JSON.parse((await run(["issue", "ack", "46", "--all"])).stderr).error.code,
    "INVALID_OPTIONS",
  );

  // 8b. Partial ack when one issue is concurrently reopened reports only confirmed issue numbers
  // and keeps the reopened issue tracked locally.
  const sub49 = JSON.parse((await run(["issue", "submit", "--title", "Partial ack 1"])).stdout);
  const sub50 = JSON.parse((await run(["issue", "submit", "--title", "Partial ack 2"])).stdout);
  for (const num of [sub49.issueNumber, sub50.issueNumber]) {
    Object.assign(issues.get(num), {
      status: "resolved",
      statusChangedAt: "2026-12-14T11:30:00.000Z",
      resolvedAt: "2026-12-14T11:30:00.000Z",
      notificationPending: true,
    });
  }
  partialReopenIssueNumber = sub50.issueNumber;
  const partialAckRes = await run([
    "issue",
    "ack",
    String(sub49.issueNumber),
    String(sub50.issueNumber),
  ]);
  assert.equal(partialAckRes.status, 0, partialAckRes.stderr);
  assert.deepEqual(JSON.parse(partialAckRes.stdout), {
    acknowledged: 1,
    issueNumbers: [sub49.issueNumber],
  });
  assert.deepEqual(JSON.parse(await readFile(trackedFile, "utf8")).byApi[apiUrl].issues, [
    sub50.issueNumber,
  ]);

  // 8c. Long-running --follow refreshes an expiring account OAuth access token mid-poll
  // (run on headless Linux protected-file store to avoid writing to a macOS/Windows OS keyring).
  if (process.platform === "linux") {
    const credentialsDir = path.join(configDirectory, "credentials");
    await mkdir(credentialsDir, { recursive: true, mode: 0o700 });
    await writeFile(
      path.join(
        credentialsDir,
        `account-${createHash("sha256").update(apiUrl).digest("hex")}.json`,
      ),
      `${JSON.stringify({
        schemaVersion: 1,
        kind: "account",
        apiUrl,
        issuer: apiUrl,
        tokenEndpoint: `${apiUrl}/oauth/token`,
        revocationEndpoint: `${apiUrl}/oauth/revoke`,
        accessToken: "initial-account-token",
        // Valid on the first poll (>60s left, 3.5s boot margin), enters the 60s refresh window before the final poll (+4s).
        accessExpiresAt: new Date(Date.now() + 63_500).toISOString(),
        refreshToken: "synthetic-refresh-token",
        refreshExpiresAt: "2099-01-01T00:00:00.000Z",
      })}\n`,
      { mode: 0o600 },
    );
    refreshedAuthHeaders.length = 0;
    followReads.set(sub50.issueNumber, [
      { status: "in_progress" },
      { status: "in_progress" },
      {
        status: "resolved",
        statusChangedAt: "2026-12-14T12:00:00.000Z",
        resolvedAt: "2026-12-14T12:00:00.000Z",
        notificationPending: true,
      },
    ]);
    const refreshedFollow = await run(
      ["issue", "get", String(sub50.issueNumber), "--follow", "--interval", "2", "--timeout", "15"],
      { authority: false },
    );
    assert.equal(refreshedFollow.status, 0, refreshedFollow.stderr);
    assert.equal(JSON.parse(refreshedFollow.stdout).status, "resolved");
    const authsFor50 = refreshedAuthHeaders
      .filter((entry) => entry.issueNumber === sub50.issueNumber)
      .map((entry) => entry.authorization);
    assert.equal(authsFor50[0], "Bearer initial-account-token");
    assert.equal(authsFor50.at(-1), "Bearer refreshed-account-token");
    await rm(credentialsDir, { recursive: true, force: true });
  }

  // 9. Isolation 404 vs legacy installation 404, with zero automatic error reports.
  const missing = await run(["issue", "get", "999"]);
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stderr).error.code, "PLATFORM_ISSUE_NOT_FOUND");

  legacyMode = true;
  const unsupported = await run(["issue", "list"]);
  assert.equal(unsupported.status, 1);
  assert.equal(JSON.parse(unsupported.stderr).error.code, "PLATFORM_ISSUES_UNSUPPORTED");

  assert.equal(
    errorReports.length,
    0,
    `Expected zero automatic error reports for caller/timeout outcomes, got ${errorReports.length}`,
  );

  process.stdout.write(
    "Platform issues HTTP contract passed: submit, list, get, follow, timeout, ack, passive stderr notice, isolation 404, and legacy fallback verified.\n",
  );
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(temporary, { recursive: true, force: true });
}
