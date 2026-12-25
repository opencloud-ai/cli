# Public platform snapshots

Generated automatically from `opencloud-ai/platform` commit `5963e96127ba46d5a1d9c4414bc471fd484eeb1b` (`platform-v3.26.1`) for `@opencloud/cli` `v3.33.2`.

Explicitly allowlisted public snapshots included in this mirror (enforced by `scripts/public-boundary.mjs`):

- `vendor/agent-protocol/src/`: `identifiers.ts`, `model-choices.ts`, `platform-ai.ts`, `reasoning.ts`, `sandbox-primitives.ts`, `task-preparation.ts`, `workspace-agents.ts`, `workspace-codes.ts` + generated public barrel `index.ts`
- `vendor/browser-client/src/`: `@opencloud/js` browser SDK
- `vendor/bundler/src/`: `@opencloud/bundler` manifest/archive bundler
- `vendor/compute-protocol/src/`: `@opencloud/compute-protocol` public compute schemas
- `vendor/contracts/src/`: allowlisted public `@opencloud/contracts` schemas
- `vendor/control-plane-client/src/`: allowlisted public `@opencloud/control-plane-client` transport
- `vendor/server/src/`: `@opencloud/server` Function SDK source and tests

Private platform administration contracts, control-plane services, Agent runtimes, and infrastructure code are excluded fail-closed by `scripts/public-boundary.mjs`.
