import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    maxWorkers: Math.min(8, Math.max(2, os.availableParallelism())),
    testTimeout: 30_000,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
  resolve: {
    alias: {
      "@opencloud/agent-protocol": path.resolve("vendor/agent-protocol/src/index.ts"),
      "@opencloud/compute-protocol": path.resolve("vendor/compute-protocol/src/index.ts"),
      "@opencloud/contracts/containers": path.resolve("vendor/contracts/src/containers.ts"),
      "@opencloud/contracts/control-plane": path.resolve("vendor/contracts/src/control-plane-browser.ts"),
      "@opencloud/contracts": path.resolve("vendor/contracts/src/index.ts"),
      "@opencloud/js": path.resolve("vendor/browser-client/src/index.ts"),
      "@opencloud/bundler": path.resolve("vendor/bundler/src/index.ts"),
      "@opencloud/control-plane-client": path.resolve("vendor/control-plane-client/src/index.ts"),
    },
  },
});
