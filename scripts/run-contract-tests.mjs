import { existsSync } from "node:fs";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const prepared = process.env.OPENCLOUD_RELEASE_PREPARED === "1";
const distExists = existsSync(path.join(root, "dist", "index.cjs"));

// Order heaviest contract scripts first (longest processing time first) so they
// never become late-starting single-core tails under bounded concurrency.
const scripts = [
  "mutation-recovery-contract.mjs",
  "artifact-compression-contract.mjs",
  "compute-http-contract.mjs",
  "release-source-contract.mjs",
  "owner-http-contract.mjs",
  "audit-mutation-dispositions.mjs",
  "verify-command-surface.mjs",
  "workspace-http-contract.mjs",
  "error-report-contract.mjs",
  "platform-issues-http-contract.mjs",
  "integration-http-contract.mjs",
  "portability-http-contract.mjs",
  "history-http-contract.mjs",
  "domain-http-contract.mjs",
  "identity-http-contract.mjs",
  "dev-workflow-lock-contract.mjs",
];

function runSync(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function runScript(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, "scripts", script)], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", reject);
    child.once("close", (code) => {
      resolve({ script, code: code ?? 1, stdout, stderr });
    });
  });
}

if (!prepared || !distExists) {
  runSync(process.execPath, [path.join(root, "scripts", "build.mjs")]);
}

const rawConcurrency = Number.parseInt(
  process.env.OPENCLOUD_CLI_CONTRACT_CONCURRENCY ?? "",
  10,
);
const defaultConcurrency = Math.min(
  8,
  Math.max(1, typeof os.availableParallelism === "function" ? os.availableParallelism() : 2),
);
const concurrency =
  Number.isFinite(rawConcurrency) && rawConcurrency >= 1
    ? Math.min(rawConcurrency, scripts.length)
    : defaultConcurrency;

let nextIndex = 0;
let firstFailure = null;

async function worker() {
  while (true) {
    const index = nextIndex;
    nextIndex += 1;
    if (index >= scripts.length) return;
    const script = scripts[index];
    const result = await runScript(script);
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.code !== 0 && firstFailure === null) {
      firstFailure = result;
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));

if (firstFailure) {
  process.stderr.write(
    `CLI contract script failed: ${firstFailure.script} (exit ${firstFailure.code})\n`,
  );
  process.exit(firstFailure.code);
}
