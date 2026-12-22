# Public platform snapshots

## CLI 3.32.0 SDK 2.10.0, Centrifugo Realtime, and Compute ingress protocol v3

`contracts/src/{containers,containers.test,manifest,manifest.test,feature-flags,feature-flags.test}.ts`,
`compute-protocol/src/{index,index.test}.ts`, `browser-client/src/{index,index.test}.ts`,
and `server/src/{index,index.test}.ts` are verbatim snapshots from platform
`main` commit `1d06dc8b5` (incorporating PR #679). That adds SDK `2.10.0`,
schema-3 `realtime: { publicAccess: "none" | "subscribe" }`, optional
container `permissions.realtime`, container service
`websocketIdleTimeoutSeconds` / `websocketMaxDurationSeconds`, Compute ingress
protocol v3, email `replyTo`, and sets `DEFAULT_SDK_VERSION = "2.10.0"` for
`opencloud init` and unpinned manifests.

## CLI 3.30.0 unlimited container service concurrency (`null` default, `1..10000` explicit bound)

`compute-protocol/src/index.ts` (and `index.test.ts`, `tar-volume-scanner.ts`,
`tar-volume-scanner.test.ts`) and `contracts/src/containers.ts` (and
`containers.test.ts`) are verbatim snapshots from platform branch
`remove-container-concurrency-limit` commit `20846c592` (rebased onto `main`
`90ad2cb25`, including Docker `VOLUME` protocol helpers from `#616`). That adds
`COMPUTE_MAX_SERVICE_CONCURRENCY` (`10_000`) and
`computeServiceConcurrencySchema`, makes `service.concurrency` nullable with
default `null` (unlimited per instance, bounded by host limits) and optional
numeric ceiling `1..10_000`, and raises `open_requests` scaling rule
`threshold` max from `100` to `10_000`.

## CLI 3.29.0 tracked platform issue submissions and resolution notifications

`contracts/src/platform-issues.ts` is a verbatim snapshot from platform branch
`feat/cli-platform-issue-submit` commit `bf3eed68d`, re-exported from
`contracts/src/index.ts` and `contracts/src/control-plane-browser.ts`, with
`submitPlatformIssue`, `listPlatformIssues`, `getPlatformIssue`,
`acknowledgePlatformIssueNotifications`, and `contracts.platformIssueSubmissions: 1`
added to `contracts/src/control-plane.ts`.

## CLI 3.28.0 app object storage (`storage.s3`) manifest & capability contracts

`contracts/src/object-storage.ts` (and `object-storage.test.ts`),
`contracts/src/manifest.ts`, `contracts/src/installation.ts` (and
`installation.test.ts`), `contracts/src/installation-sections.ts` (and
`installation-sections.test.ts`), and `contracts/src/app-portability.ts` are
verbatim snapshots from platform `main` commit `ddd416eff` (incorporating PR
#554 App Object Storage), re-exported from `contracts/src/index.ts`. That adds
schema-3 `storage.s3` manifest parsing and validation, `capabilities.objectStorage`
(`s3` and `s3VirtualHosts`), `object-storage-s3` installation-section blocks,
and `"objectStorageS3"` / `portableS3*` app-portability contracts.

## CLI 3.27.0 container sizes in steps of 0.25

`compute-protocol/src/index.ts` (and `index.test.ts`) and
`contracts/src/containers.ts` (and `containers.test.ts`) apply platform branch
`feat/capacity-density` commits `0128a63d2` and `a9dce43f2` (capacity PRD R6): quarter-step
`resources.cpu` / `resources.memoryGiB`, a 0.25 GiB scratch size,
`DEFAULT_CONTAINER_RESOURCES` (0.5 vCPU / 0.5 GiB / 0.25 GiB scratch),
`JOB_FILES_DEFAULT_SCRATCH_GIB` (a job with inputs or outputs keeps 1 GiB of
scratch), `isWholeComputeAllocation`, and the worker `hello` `fractionalSizes`
capability with quarter-step sold capacity.

`compute-protocol/src/index.ts` and `contracts/src/containers.ts` are now
verbatim copies of the platform's merged OpenCloud 3.0 tree (PR #528 with
`feat/capacity-density` `aa8430980`). That adds the rest of the capacity
work: the `COMPUTE_PLATFORM_MEMORY_RECLAIMED` error code, the inspection's
`oomCause` and the worker `hello` `pool` block. `server/src/index.test.ts`
matches the platform: SDK 2.9.0's union is frozen, so the test lists codes
added after it.

## CLI 3.26.0 OpenCloud 3.0 readiness (`containers[].build`, `pro` plan, `app import from-export`, SDK 2.9.0 default)

`bundler/src/index.ts` (and `index.test.ts`), `contracts/src/containers.ts` (and
`containers.test.ts`), `contracts/src/manifest.ts` (and `manifest.test.ts`),
`contracts/src/app-portability.ts`, `contracts/src/compute-images.ts` (and
`compute-images.test.ts`), `contracts/src/control-plane-records.ts`,
`contracts/src/api.ts`, `contracts/src/installation.ts`, and
`control-plane-client/src/draft-validation.ts` (and `draft-validation.test.ts`,
`transport.ts`) are snapshots from platform `evaluate-app-dashboard-kumo-ui`
(on top of `b142bc521`), with `contracts/src/organisation-directory.ts`
accepting both OpenCloud 3.0 `"pro"` and legacy 2.x `"core"`/`"scale"` workspace
plans for backward compatibility and `contracts/src/control-plane.ts` adding
`contracts.containerSourceBuilds`, `imagesReleasedAt`, `importAppFromExport`,
and `computeOffOperationViews` updates. `src/sdk-version.ts` sets
`DEFAULT_SDK_VERSION = "2.9.0"` for `opencloud init` and unpinned manifests.

## CLI 3.25.0 container app networks, rolling deploys, volume backups, and scaling rules

`compute-protocol/src/index.ts` (and `index.test.ts`), `contracts/src/containers.ts`
(and `containers.test.ts`), `contracts/src/manifest.ts`, and
`contracts/src/installation.test.ts` are verbatim snapshots from platform
`evaluate-app-dashboard-kumo-ui` commit `d300c6211` (PR #528 Container Compute
ADR 0009: private app networks, database containers, opt-in rolling deployments,
live XFS volume backups & restore, and declarative scaling rules), with
`backupVolumeSnapshotOutput`, `backupOutput.volumes`, and `restoreBackup`
`body.scope` applied to `contracts/src/control-plane.ts`.

## CLI 3.24.0 persistent volumes and customer container images

`compute-protocol/src/index.ts` (and `index.test.ts`), `contracts/src/containers.ts`
(and `containers.test.ts`), `contracts/src/compute-control-plane.ts`,
`contracts/src/compute-images.ts` (and `compute-images.test.ts`), and
`contracts/src/installation.test.ts` are verbatim snapshots from platform
`evaluate-app-dashboard-kumo-ui` (incorporating commits `573ed13d4` persistent
volumes v1 and `2eefafe9f` / `2197256ef` customer image registry and microVM
builds), with `computeImageControlPlaneOperations` wired into
`contracts/src/control-plane.ts` and re-exported from `contracts/src/index.ts`.

## CLI 3.23.1 workspace-scoped compute payer queries

`contracts/src/compute-control-plane.ts` adds the optional `workspaceId` query
parameter to `getComputePrices`, `getComputeSettings`, `updateComputeSettings`,
`createComputeCheckout`, `createComputeBillingPortal`, and
`getComputePayerUsage`, and `contracts/src/containers.ts` adds
`"workspace_plan"` to `computeCommercialModeSchema` so `opencloud compute
settings` accepts unified workspace-plan compute bindings, snapshotted from the
platform `evaluate-app-dashboard-kumo-ui` branch on top of `dfd82a724`.

## CLI 3.23.0 multi-workspace awareness

Workspace contract updates (`contracts/src/api-core.ts`,
`contracts/src/organisation-directory.ts`, `contracts/src/app-portability.ts`,
and the `/v1/workspaces`, `/v1/workspaces/{workspaceId}`, and
`/v1/account/workspace` routes in `contracts/src/control-plane.ts`) are
snapshotted from platform commit `957637c55` (PR #528 unified workspaces).
`organisationSchema.plan` defaults to `"free"` and the CLI falls back from
`GET /v1/workspaces` to `GET /v1/organisations` on 404 so older installations
remain compatible.

## CLI 3.22.0 container compute

Public Contracts and control-plane client files needed by this release are
verbatim snapshots from accepted platform commit `f7249b1c`; the compute price
catalog, settings projection and installed SDK test are from `0f8cb1b0`.
The bundler and compute-protocol files are from `78d17bf5`. Browser and Function
SDK source/tests were from `68650784` (SDK 2.8.0), and are now SDK 2.9.0 (see
the 3.22.0 refreshes at the end of this section); immutable older SDK artifacts
are untouched. The CLI does not take its default SDK from this snapshot:
`@opencloud/js` resolves to the CLI-owned `src/sdk-version.ts`, which
re-exports the vendored browser client but sets `OPEN_CLOUD_SDK_VERSION`, the
version the vendored bundler gives an unpinned manifest, per manifest: 2.3.0
(CLI 3.20's default, which every supported OpenCloud installs, and what
`init` pins), or 2.9.0 when the manifest declares containers.
Unrelated brand and installer snapshots retain their previous provenance.

The final candidate refresh takes `contracts/src/containers.ts` and its tests
from platform `37f2ad50`, including exact 413/431 ingress errors and JSON Schema
serialization with unchanged normalized payloads. `compute-protocol/src/index.ts`
and its tests are from `3ccc51f2`, including the required explicit null-or-pinned
digest for guarded unresolved image retention release. These files are also
verbatim; private platform administration and MCP implementation are not vendored.
`contracts/src/control-plane.ts` and its tests are refreshed from `56448bad` so
alert detail can retain container metric provenance while Feed v1 stays unchanged.
The final resource-sampling refinement takes `compute-protocol/src/index.ts`,
its tests and `contracts/src/compute-observation.ts` verbatim from `b17c3617`.
Optional running/terminal metadata preserves each counter's measurement time;
older samples remain valid without inferred per-counter timestamps.
`contracts/src/containers.ts` and its tests are subsequently refreshed verbatim
from `ef62035c`: service-body Base64 validation uses bounded linear work and
checks the decoded 32 MiB limit without a repeated-group regex stack overflow.
`compute-protocol/src/index.ts` and its tests are subsequently refreshed verbatim
from `ff05f2af`. Retired allowances with lost counters have explicit null byte
measurements and separate full daily-quota forfeiture; measured receipts remain
readable. This internal transport refinement adds no public CLI authority.
The same two files are refreshed verbatim from `b21f1d1e` to distinguish proven
never-started allowances with explicit `unused` accounting. Lost counters still
require forfeiture; neither receipt is a diagnostic byte measurement.
`contracts/src/containers.ts` and its tests are then refreshed verbatim from
platform `8c99de9df` (`feat/container-runtime-exploration`, after the
container usability fixes): executions carry a required, nullable
`waitReason`; the catalog adds `COMPUTE_HOST_UNAVAILABLE`, `COMPUTE_NOT_LIVE`,
`COMPUTE_RELEASE_REPLACED` and `COMPUTE_CAPABILITY_INVALID`; and a Function's
request body to a service is capped at 4 MiB while responses keep 32 MiB.
Failed jobs' `details.exitCode` and `details.signal` were already optional
fields of the error details.
The same file is refreshed again verbatim from platform `da2040de5`: the
catalog adds `COMPUTE_NOT_OFFERED`, `COMPUTE_METRIC_INVALID`,
`COMPUTE_METRIC_LIMIT`, `COMPUTE_OUTPUT_DIRECTORY_MISSING` and
`COMPUTE_FUNCTION_FAILED` (which replaces `COMPUTE_UPSTREAM_FAILED` on
container capability calls), and error details gain an optional
`upstreamStatus`. Its tests are unchanged. `server/src/index.ts` and its
tests, the Function SDK 2.8.0 source, are refreshed verbatim from the same
commit: its container types name `waitReason` and every catalog code (a test
compares them with this catalog), and it refuses a service request body over
4 MiB, as the contract does. The CLI bundle does not import the Function SDK.
`contracts/src/{compute-control-plane.ts,containers.ts,control-plane.ts}` and
`control-plane-client/src/browser.test.ts` are then refreshed verbatim from
platform `2858c4d11` (`feat/container-runtime-exploration`): pause, resume,
restart and scale answer with `computeControlReceiptSchema` (`workloadName`,
the new `generation` and `acceptedAt`), which replaces
`computeOperationReceiptSchema` and its `operationId`, because the change
commits at once and has no operation to follow. The log page's `surface`
filter documents the accepted names and aliases; its shape is unchanged.
Upstream `compute-observation.test.ts` and `control-plane-client/src/compute.test.ts`
also changed in that range and are still not copied: they import the private
administrator contracts and client. The CLI's own tests and
`test:contract` read the new receipt instead.
`contracts/src/control-plane-browser.ts` and
`compute-protocol/src/{index.ts,index.test.ts,host-quiescence.test.ts}` are
then refreshed verbatim from platform `3fcfd7251` (the same files as at
`2858c4d11`), which the 3.21 candidate had drifted from: the browser entry
exports the `ComputeInstanceDiagnostics` type, and the protocol carries the
platform's current internal transport. The symbols the vendored contracts
import from it keep their shapes. The trimmed `package.json` stubs and the
brand and installer snapshots keep their earlier provenance.
`contracts/src/control-plane.ts` is refreshed verbatim from platform
`9e3803b49`, the final platform head for this release: `/version` adds
`contracts.pinnedDraftValidation`, which the CLI requires before it pins
validation to a revision; the raw log query describes its optional `surface`
and `developmentSessionId` filters (the CLI's plain `logs` still sends its
body as before); and the log page's surface lists `page`, `rest` and
`storage` as names for `http`. Every other vendored file is byte-identical to
that commit, except the trimmed `package.json` stubs and the brand and
installer snapshots noted above.

Validation waiting takes `contracts/src/control-plane.test.ts` and
`control-plane-client/src/{node.ts,browser.ts,browser-entry.test.ts,draft-validation.ts,draft-validation.test.ts}`
verbatim from accepted platform `151106e207ee5c872bdbdecbbb13a2c05fcdc3c0`.
`contracts/src/control-plane.ts` and
`control-plane-client/src/development-readiness.test.ts` are verbatim from
accepted platform `03bee78b8da592d638bf1565b1c11845c71a50cd`, adding the exact
validation progress contract and documented development readiness allowance.
The platform source prefix for these paths is `packages/`; the CLI prefix is
`vendor/`. The CLI's durable mutation recovery remains in its own `src/`.
`contracts/src/{control-plane.ts,api.ts}` and
`control-plane-client/src/browser.test.ts` are then refreshed verbatim from
platform `ea8759cf4` (`feat/container-runtime-exploration`): log page entries
keep the optional `fields` a Function logged. The same files bring the
platform's compute-off operation views (used by MCP only), Agent Feed v2
schemas factored into named parts with unchanged shapes, and its current
draft validation descriptions; no parsed shape the CLI reads changes.

For 3.22.0, after the merge of 3.21.0, `contracts/src/{manifest.ts,manifest.test.ts}`
add SDK 2.9.0 to the installed manifest versions, and
`contracts/src/{api.ts,containers.ts,containers.test.ts,control-plane.ts}` and
`server/src/index.ts` follow the platform's container compute fixes. The
bundler, `compute-protocol/src/{index.ts,index.test.ts}`,
`contracts/src/ai-capacity.ts`, the browser client (SDK 2.9.0) and the
Function SDK (`server/src`, SDK 2.9.0) are then refreshed verbatim from platform
`2214629ca` (`feat/container-runtime-exploration`), and `server/src/index.ts`
and its tests again from `4f4d1e023`, whose `decodeBase64` takes linear time.
Platform `b3c1aaa18` changes none of these files. The bundler
(`bundler/src/{index.ts,index.test.ts}`) and
`agent-protocol/src/model-choices.ts` are then refreshed verbatim from
platform `46e12328d`: the bundler's E2E test check reads regular expressions
the way JavaScript does, and `model-choices.ts` adds `requestedAiModelSchema`
and `resolveRequestedAiModel`, which nothing vendored imports. The bundler,
`compute-protocol/src/index.ts` and `server/src/{index.ts,index.test.ts}` are
then refreshed verbatim from platform `b124a41c8`: the E2E test check refuses
the shapes it misread, the route table may carry a host-outage reason, and
`containers.request` refuses a body over 4 MiB with `COMPUTE_REQUEST_TOO_LARGE`.
`compute-protocol/src/index.ts` and `contracts/src/containers.ts` are then
refreshed verbatim from platform `434a56677`, which lets a held host recovery
name its blocker in `details.reason`. `contracts/src/{containers.ts,containers.test.ts}`
and `server/src/{index.ts,index.test.ts}` are then refreshed verbatim from
platform `bbc9f77e1`: `containers.request` reads the service's answer as raw
bytes rather than Base64 inside JSON. `contracts/src/{containers.ts,containers.test.ts}`
are then refreshed verbatim from platform `83c445952`, which adds the plain
refusal page a visitor's browser gets, and again from `ddac0e8df`, whose page
says plainly whether to wait. `contracts/src/{api.ts,control-plane.ts}` are then
refreshed verbatim from platform `a6bb20216`, whose cron run history lists
skipped runs, and again from `e32a6189c`, whose skip reasons name a busy
scheduler, and again from `cb62ad893`, whose Agent Feed lists skipped runs
as events. Every file this release changed under `vendor/` is byte-identical to
platform `cb62ad893`.
The trimmed `package.json` stubs and the brand and installer snapshots keep
their earlier provenance.

The Contracts public type graph requires the exact `model-choices`, `reasoning`,
`identifiers`, `task-preparation`, and `platform-ai` Agent protocol files:
`model-choices` from `46e12328d` (see above), the other four from `f7249b1c`,
unchanged at `46e12328d`. The CLI-owned `src/agent-protocol-snapshot.ts` facade exports only
their public credential-free dependencies; no Agent service implementation is
included. The public package still contains only the standalone bundle and
release documents.

Portable compute, manifest, transport and SDK tests run locally. Upstream
`compute-control-plane.test.ts` and `compute-observation.test.ts` are not copied
because they import private administrator contracts. The copied feature flag
test also requires private administrator contracts, and installation-section
tests compare a platform docs build copy, so Vitest excludes those alongside
the existing platform packaging tests. `src/compute.test.ts` and
`scripts/compute-http-contract.mjs` cover public compute validation, routes,
session isolation, immutable replay, errors, logs and Feed behavior here.

Contracts, the bundler, and the typed control-plane client are copied verbatim
from the OpenCloud platform source paths
`packages/{contracts,bundler,control-plane-client}/src`. Structural dashboard,
organisation, and integration contracts are retained because the public
operation type graph imports them; no platform service implementation is copied.
The private operator contracts (`contracts/src/platform-admin*.ts`) and client
(`control-plane-client/src/platform-admin/`) are excluded: the public graph does
not import them, and they depend on private platform packages.

The public CLI owns disk upload/download adapters and manifest serialization in
`src/api-client.ts` and `src/bundle.ts`. Two upstream tests that inspect platform
package metadata/OpenAPI files are excluded from the public Vitest configuration.
All portable upstream contract and transport tests run here.

## CLI 3.11.0 organisation-built integrations

The contract, typed-client, and bundler snapshots are copied from platform
commit `710446e3e6b8a604f077ba95911ff4ba7f7ca057` (merged in pull request
#330), which contains the organisation-built integration contracts and the
bundler check that each Function's relative imports stay inside its own
directory. Every vendored contract, typed-client, and bundler file is
byte-identical to that commit. Browser SDK 2.3.0 remains the local default;
providers that declare sync, webhooks, or events explicitly select SDK 2.6.0
on an updated platform.

## CLI 3.12.0 SDK 2.7.0

The contract, typed-client, and bundler snapshots are copied from platform
commit `c349f235cce46738dc38a24939d39b31e5c50c6a` (pull request #363), which
adds SDK 2.7.0 to the installed manifest versions. Every vendored contract,
typed-client, and bundler file is byte-identical to that commit. Browser SDK
2.3.0 remains the local default. The brand, installer, and installation tests
read platform files (`SKILL.md`, `install.sh`, brand assets, private admin
contracts) and are excluded from the public Vitest configuration like the
earlier platform-only checks.

## CLI 3.13.0 release source and platform builds

The contract, typed-client, and bundler snapshots are copied from platform
commit `f762d21b7c0da56d339046aba22100282f17f718` (pull request #378). It
contains pull request #374, which keeps each release's draft source, adds the
release source and artifact downloads, and accepts
`expectedActiveDeploymentId` on deploys and dev starts, and #378 itself, which
builds a frontend that declares `frontend.build` during validation and lets a
local bundle leave that frontend out. `contracts/src/ai-capacity.ts` is new
because the public operation type graph now imports it. Every vendored
contract, typed-client, and bundler source file is byte-identical to that
commit. Browser SDK 2.3.0 remains the local default.

## CLI 3.14.0 signed-in identity

The contract, typed-client, and bundler snapshots are copied from platform
commit `f08e2e699c4b5b35df507525454cb93cf356368b` (pull request #404), which
adds `GET /v1/auth/identity` (`getCurrentIdentity`). It also brings the
contracts merged since #378 (organisation billing, brand packs, organisation
directory, and installation capabilities). Every vendored contract,
typed-client, and bundler source file is byte-identical to that commit.
Browser SDK 2.3.0 remains the local default.

## CLI 3.19.0 executable Agent tasks

`contracts/src/agent-tasks.ts`, `contracts/src/manifest.ts` and their tests are
copied from platform commit `6854d1edef741987727cd33223f1394597171a0b`
(pull request #480), which lets an Agent task name a declared `access: system`
Function as its `entrypoint` instead of static `instructions`. Those four files
are byte-identical to that commit. The manifest file also carries that
commit's `latestCronOccurrence` helper, which the CLI does not use. Every other
vendored file stays as in the 3.14.0 snapshot (platform commit
`f08e2e699c4b5b35df507525454cb93cf356368b`). Browser SDK 2.3.0 remains the
local default.

## CLI 3.21.0 SDK 2.8.0

`contracts/src/manifest.ts` and `contracts/src/manifest.test.ts` are copied from
platform commit `4e0556e9ef809565dea52b8871af7a8690d5c127`, which adds SDK 2.8.0 to the
installed manifest versions. Both files are byte-identical to that commit and
differ from the 3.19.0 snapshot only in that list. Every other vendored file
stays as before. Browser SDK 2.3.0 remains the local default.
