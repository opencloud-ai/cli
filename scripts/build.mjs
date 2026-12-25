import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import {
  isAllowedBundledInputPath,
  PUBLIC_AGENT_PROTOCOL_BARREL_SOURCE,
} from "./public-boundary.mjs";

const root = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(root, "..", "..");
const isMirrorLayout = existsSync(path.join(root, "vendor", "contracts", "src"));
const packagesBase = isMirrorLayout
  ? path.join(root, "vendor")
  : path.join(repoRoot, "packages");
const outputDirectory = path.join(root, "dist");
const output = path.join(outputDirectory, "index.cjs");

const publicAgentProtocolDir = path.join(packagesBase, "agent-protocol", "src");

const publicAgentProtocolPlugin = {
  name: "opencloud-public-agent-protocol",
  setup(buildApi) {
    buildApi.onResolve({ filter: /^@opencloud\/agent-protocol$/ }, () => ({
      path: "barrel.ts",
      namespace: "opencloud-public-agent-protocol",
    }));
    buildApi.onLoad(
      { filter: /.*/, namespace: "opencloud-public-agent-protocol" },
      () => ({
        contents: PUBLIC_AGENT_PROTOCOL_BARREL_SOURCE,
        resolveDir: publicAgentProtocolDir,
        loader: "ts",
      }),
    );
  },
};

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
const result = await build({
  entryPoints: [path.join(root, "src", "index.ts")],
  outfile: output,
  absWorkingDir: isMirrorLayout ? root : repoRoot,
  bundle: true,
  metafile: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: false,
  legalComments: "none",
  external: ["@napi-rs/keyring"],
  plugins: [publicAgentProtocolPlugin],
  alias: {
    "@opencloud/compute-protocol": path.join(
      packagesBase,
      "compute-protocol",
      "src",
      "index.ts",
    ),
    "@opencloud/contracts/containers": path.join(
      packagesBase,
      "contracts",
      "src",
      "containers.ts",
    ),
    "@opencloud/contracts/control-plane": path.join(
      packagesBase,
      "contracts",
      "src",
      "control-plane-browser.ts",
    ),
    "@opencloud/contracts": path.join(
      packagesBase,
      "contracts",
      "src",
      "index.ts",
    ),
    "@opencloud/js": path.join(
      packagesBase,
      "browser-client",
      "src",
      "index.ts",
    ),
    "@opencloud/bundler": path.join(
      packagesBase,
      "bundler",
      "src",
      "index.ts",
    ),
    "@opencloud/control-plane-client": path.join(
      packagesBase,
      "control-plane-client",
      "src",
      "index.ts",
    ),
  },
});

const disallowedInputs = Object.keys(result.metafile?.inputs ?? {}).filter(
  (inputPath) => !isAllowedBundledInputPath(inputPath),
);
if (disallowedInputs.length > 0) {
  throw new Error(
    `Refusing to build @opencloud/cli: disallowed private inputs entered bundle:\n  ${disallowedInputs.join("\n  ")}`,
  );
}

const source = await readFile(output, "utf8");
if (!source.startsWith("#!/usr/bin/env node")) {
  throw new Error("Bundled CLI lost its executable hashbang");
}
await chmod(output, 0o755);
