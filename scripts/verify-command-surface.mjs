import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const HELP_CONCURRENCY = 8;

const root = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(root, "..", "..");
const binary = path.join(root, "dist", "index.cjs");
const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const isMirrorLayout = existsSync(path.join(root, "vendor", "contracts", "src"));
const snapshot = isMirrorLayout
  ? path.join(import.meta.dirname, `public-cli-${packageJson.version}-command-surface.json`)
  : path.join(repoRoot, "scripts", "public-cli-command-surface.json");
const writing = process.argv.includes("--write");
const contract = writing
  ? {
      schemaVersion: 1,
      package: packageJson.name,
      version: packageJson.version,
      sourceRepository: "https://github.com/opencloud-ai/cli",
      provenance: {
        source: isMirrorLayout
          ? "recursive --help output from the release-candidate package build"
          : "recursive --help output generated from cli/opencloud workspace build",
        entrypoint: "node_modules/@opencloud/cli/dist/index.cjs",
        rootUsage: "opencloud [options] [command]",
      },
    }
  : JSON.parse(await readFile(snapshot, "utf8"));

const version = spawnSync(process.execPath, [binary, "--cli-version"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(version.status, 0, version.stderr);
assert.equal(version.stdout.trim(), contract.version);

let activeHelpCalls = 0;
const helpWaiters = [];
async function withHelpSlot(fn) {
  if (activeHelpCalls >= HELP_CONCURRENCY) {
    await new Promise((resolve) => helpWaiters.push(resolve));
  }
  activeHelpCalls += 1;
  try {
    return await fn();
  } finally {
    activeHelpCalls -= 1;
    const next = helpWaiters.shift();
    if (next) next();
  }
}

async function commandHelp(parts) {
  return withHelpSlot(async () => {
    try {
      const { stdout } = await execFileAsync(
        process.execPath,
        [binary, ...parts, "--help"],
        {
          cwd: root,
          encoding: "utf8",
          maxBuffer: 2 * 1024 * 1024,
        },
      );
      return stdout;
    } catch (error) {
      const stderr = error && typeof error === "object" && "stderr" in error ? error.stderr : "";
      assert.fail(`Help failed for opencloud ${parts.join(" ")}: ${stderr || error}`);
    }
  });
}

function childNames(help) {
  const marker = "\nCommands:\n";
  const offset = help.indexOf(marker);
  if (offset < 0) return [];
  const section = help.slice(offset + marker.length);
  const names = [];
  for (const line of section.split("\n")) {
    const match = /^  ([a-z][a-z0-9-]*)(?:\s|$)/.exec(line);
    if (match?.[1] && match[1] !== "help") names.push(match[1]);
  }
  return [...new Set(names)];
}

async function visit(parts) {
  const help = await commandHelp(parts);
  const usage = /^Usage: (.+)$/m.exec(help)?.[1];
  assert.ok(usage, `Usage is absent for opencloud ${parts.join(" ")}`);
  const commandPath = ["opencloud", ...parts].join(" ");
  const entry = `${commandPath}|${usage}`;
  const children = childNames(help);
  if (parts.length && !children.length) {
    return { groups: [], commands: [entry] };
  }
  const localGroups = [];
  if (parts.length) localGroups.push(entry);
  else assert.equal(usage, contract.provenance.rootUsage);
  const childResults = await Promise.all(
    children.map((child) => visit([...parts, child])),
  );
  const groups = [...localGroups];
  const commands = [];
  for (const childResult of childResults) {
    groups.push(...childResult.groups);
    commands.push(...childResult.commands);
  }
  return { groups, commands };
}

const { groups, commands } = await visit([]);

if (writing) {
  if (isMirrorLayout) {
    contract.provenance.entrypointSha256 = createHash("sha256")
      .update(await readFile(binary))
      .digest("hex");
  }
  contract.provenance.groupCount = groups.length;
  contract.provenance.leafCount = commands.length;
  contract.groups = groups;
  contract.commands = commands;
  await writeFile(snapshot, `${JSON.stringify(contract, null, 2)}\n`);
}

const sorted = (values) =>
  [...values].sort((left, right) => left.localeCompare(right));
assert.deepEqual(sorted(groups), sorted(contract.groups));
assert.deepEqual(sorted(commands), sorted(contract.commands));
assert.equal(groups.length, contract.provenance.groupCount);
assert.equal(commands.length, contract.provenance.leafCount);
if (typeof contract.provenance.entrypointSha256 === "string") {
  assert.equal(
    createHash("sha256").update(await readFile(binary)).digest("hex"),
    contract.provenance.entrypointSha256,
  );
}

process.stdout.write(
  `OpenCloud CLI ${contract.version} exposes ${groups.length} groups and ${commands.length} leaf commands.\n`,
);
