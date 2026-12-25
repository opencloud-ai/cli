/**
 * Single source of truth for the fail-closed public boundary of `@opencloud/cli`.
 *
 * Every workspace package exported to the bundled CLI or the public
 * `opencloud-ai/cli` mirror is governed by an EXPLICIT file allowlist below.
 * Adding a new file under `packages/` never publishes it automatically; it must
 * be classified here before `build.mjs` or `scripts/cli-mirror.mjs` will accept it.
 *
 * Used by:
 *   - `cli/opencloud/scripts/build.mjs` (enforces esbuild metafile inputs so
 *     private platform code can never be bundled into `dist/index.cjs`);
 *   - `scripts/cli-mirror.mjs` (exports and audits only allowlisted public files
 *     into the `opencloud-ai/cli` mirror repository);
 *   - `scripts/public-cli-source.test.mjs` and `scripts/cli-mirror.test.mjs`.
 */

export const PUBLIC_AGENT_PROTOCOL_FILES = Object.freeze([
  "identifiers.ts",
  "model-choices.ts",
  "platform-ai.ts",
  "reasoning.ts",
  "sandbox-primitives.ts",
  "task-preparation.ts",
  "workspace-agents.ts",
  "workspace-codes.ts",
]);

export const PUBLIC_AGENT_PROTOCOL_BARREL_SOURCE = `// Auto-generated public facade exposing only the credential-free agent-protocol
// schemas imported by public @opencloud/contracts modules.
export {
  aiAutomaticSourceSchema,
  aiModelPriceSchema,
  aiQualifiedModelIdSchema,
  aiAutomaticStatusSchema,
  aiChoiceLabelSchema,
  aiModelChoiceSchema,
  aiModelPickerGroupSchema,
} from "./model-choices.js";
export {
  aiNanodollarsSchema,
  aiPolicyPlanSchema,
  platformAiModelPricingCatalog,
} from "./platform-ai.js";
export { agentReasoningVariantSchema } from "./reasoning.js";
export { runtimeTaskPreparationSchema } from "./task-preparation.js";
export {
  WORKSPACE_ERROR_CODES,
  isErrorCode,
  legacyErrorCode,
  legacyWorkspaceErrorCode,
  workspaceErrorCode,
  workspaceErrorDetails,
  type LegacyWorkspaceErrorCode,
  type WorkspaceErrorCode,
} from "./workspace-codes.js";
export {
  workspaceAgentReadRequestSchema,
  workspaceAgentReadResponseSchema,
  workspaceAgentsListRequestSchema,
  workspaceAgentsListResponseSchema,
} from "./workspace-agents.js";
`;

export const PUBLIC_CONTRACTS_FILES = Object.freeze([
  "account-lifecycle.ts",
  "agent-task-dashboard.ts",
  "agent-tasks.ts",
  "ai-capacity.ts",
  "api-core.ts",
  "api.ts",
  "app-audiences.ts",
  "app-domains.ts",
  "app-invitations.ts",
  "app-portability.ts",
  "app-routes.ts",
  "assistant.ts",
  "billing.ts",
  "brand-pack.ts",
  "brand-palette.ts",
  "brand-text.ts",
  "brand.generated.ts",
  "capacity-units.ts",
  "cli-installer.ts",
  "compute-control-plane.ts",
  "compute-files.ts",
  "compute-images.ts",
  "compute-observation.ts",
  "containers.ts",
  "control-plane-browser.ts",
  "control-plane-records.ts",
  "control-plane.ts",
  "custom-integrations.ts",
  "dashboard-integrations.ts",
  "dashboard-routes.ts",
  "data-search.ts",
  "feature-flags.ts",
  "index.ts",
  "installation-sections.ts",
  "installation.ts",
  "integration-manifest.ts",
  "job-file-delegation.ts",
  "manifest.ts",
  "notification-preferences.ts",
  "object-storage-control-plane.ts",
  "object-storage.ts",
  "organisation-capacity.ts",
  "organisation-directory.ts",
  "organisation-domains.ts",
  "organisation.ts",
  "platform-issues.ts",
  "sql-conventions.ts",
  "workspace-codes.ts",
  "workspace-governance.ts",
]);

export const PUBLIC_CONTRACTS_TEST_FILES = Object.freeze([
  "account-organisation.test.ts",
  "agent-tasks.test.ts",
  "api.app-identity-resolution.test.ts",
  "api.test.ts",
  "app-portability.test.ts",
  "app-routes.test.ts",
  "assistant.test.ts",
  "billing.test.ts",
  "brand-palette.test.ts",
  "brand.test.ts",
  "compute-images.test.ts",
  "containers.test.ts",
  "control-plane.app-identity.test.ts",
  "control-plane.test.ts",
  "custom-integrations.test.ts",
  "dashboard-integrations.test.ts",
  "dashboard-routes.test.ts",
  "data-search.test.ts",
  "job-file-delegation.test.ts",
  "manifest.test.ts",
  "notification-preferences.test.ts",
  "object-storage.test.ts",
  "sql-conventions.test.ts",
]);

export const PUBLIC_CONTROL_PLANE_CLIENT_FILES = Object.freeze([
  "browser.ts",
  "draft-validation.ts",
  "errors.ts",
  "index.ts",
  "node.ts",
  "request-signal.ts",
  "transport.ts",
]);

export const PUBLIC_CONTROL_PLANE_CLIENT_TEST_FILES = Object.freeze([
  "browser.test.ts",
  "development-readiness.test.ts",
  "draft-validation.test.ts",
  "index.test.ts",
  "token-provider.test.ts",
]);

export const PUBLIC_COMPUTE_PROTOCOL_FILES = Object.freeze([
  "index.ts",
  "tar-volume-scanner.ts",
]);

export const PUBLIC_COMPUTE_PROTOCOL_TEST_FILES = Object.freeze([
  "host-quiescence.test.ts",
  "index.test.ts",
  "tar-volume-scanner.test.ts",
]);

export const PUBLIC_BUNDLER_FILES = Object.freeze(["index.ts"]);
export const PUBLIC_BUNDLER_TEST_FILES = Object.freeze(["index.test.ts"]);

export const PUBLIC_BROWSER_CLIENT_FILES = Object.freeze(["index.ts"]);
export const PUBLIC_BROWSER_CLIENT_TEST_FILES = Object.freeze(["index.test.ts"]);

export const PUBLIC_SERVER_FILES = Object.freeze(["index.ts"]);
export const PUBLIC_SERVER_TEST_FILES = Object.freeze(["index.test.ts"]);

export const PUBLIC_PACKAGE_RUNTIME_ALLOWLISTS = Object.freeze({
  "agent-protocol": new Set(PUBLIC_AGENT_PROTOCOL_FILES),
  "browser-client": new Set(PUBLIC_BROWSER_CLIENT_FILES),
  bundler: new Set(PUBLIC_BUNDLER_FILES),
  "compute-protocol": new Set(PUBLIC_COMPUTE_PROTOCOL_FILES),
  contracts: new Set(PUBLIC_CONTRACTS_FILES),
  "control-plane-client": new Set(PUBLIC_CONTROL_PLANE_CLIENT_FILES),
  server: new Set(PUBLIC_SERVER_FILES),
});

export const PUBLIC_PACKAGE_MIRROR_ALLOWLISTS = Object.freeze({
  "agent-protocol": new Set(PUBLIC_AGENT_PROTOCOL_FILES),
  "browser-client": new Set([
    ...PUBLIC_BROWSER_CLIENT_FILES,
    ...PUBLIC_BROWSER_CLIENT_TEST_FILES,
  ]),
  bundler: new Set([...PUBLIC_BUNDLER_FILES, ...PUBLIC_BUNDLER_TEST_FILES]),
  "compute-protocol": new Set([
    ...PUBLIC_COMPUTE_PROTOCOL_FILES,
    ...PUBLIC_COMPUTE_PROTOCOL_TEST_FILES,
  ]),
  contracts: new Set([...PUBLIC_CONTRACTS_FILES, ...PUBLIC_CONTRACTS_TEST_FILES]),
  "control-plane-client": new Set([
    ...PUBLIC_CONTROL_PLANE_CLIENT_FILES,
    ...PUBLIC_CONTROL_PLANE_CLIENT_TEST_FILES,
  ]),
  server: new Set([...PUBLIC_SERVER_FILES, ...PUBLIC_SERVER_TEST_FILES]),
});

/**
 * Checks whether a normalized repo-relative (or mirror-relative) path is
 * permitted inside the bundled `@opencloud/cli` artifact (strict fail-closed
 * file allowlist across every workspace package).
 */
export function isAllowedBundledInputPath(normalizedRelativePath) {
  const rel = normalizedRelativePath.replaceAll("\\", "/").replace(/^\.\//, "");

  // Third-party dependencies and virtual facade modules.
  if (
    rel.startsWith("node_modules/") ||
    rel.includes("/node_modules/") ||
    rel.startsWith("opencloud-public-agent-protocol:")
  ) {
    return true;
  }

  // CLI's own source files.
  if (rel.startsWith("cli/opencloud/src/") || rel.startsWith("src/")) {
    return true;
  }

  // Allowlisted public packages in either monorepo (`packages/...`) or mirror (`vendor/...`).
  const pkgMatch = rel.match(/^(?:packages|vendor)\/([^/]+)\/src\/(.+)$/);
  if (!pkgMatch) {
    return false;
  }
  const [, pkgName, subPath] = pkgMatch;
  const allowlist = PUBLIC_PACKAGE_RUNTIME_ALLOWLISTS[pkgName];
  if (!allowlist) {
    return false;
  }
  return allowlist.has(subPath);
}
