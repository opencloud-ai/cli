# Changelog

## 3.33.2

- Re-release of `3.33.1` with a regenerated standalone `package-lock.json`
  including optional peer dependencies so `npm ci` passes cleanly across
  Linux, Alpine, and macOS release environments.

## 3.33.1

- Reliability fixes for sandboxes, shared temp directories, and local disk errors:
  - Re-anchor non-mount-point mutation journal witnesses automatically when a
    remount changes `st_dev` uniformly while root, `entries`, and `locks`
    inodes/ownership and `binding.json` remain identical (`MUTATION_JOURNAL_ROOT_CHANGED`).
  - Allow `saveSession` to write mode-`0600` session files directly in sticky or
    foreign-owned directories such as `/tmp` without failing `chmod` (`EPERM`)
    or creating `.gitignore` there.
  - Exclude local `ENOSPC` / `EDQUOT` disk-full failures from automatic platform
    error reports while keeping API 5xx errors reportable.
  - Includes the monorepo `AppDomainBinding.statusSummary` schema so
    `opencloud app domain get|add|check` accept `statusSummary` cleanly.

## 3.33.0

- Personal Agent Sandbox release origin forwarding:
  - Reads optional sandbox chat session context from
    `OPENCLOUD_SANDBOX_SESSION_FILE` (preferred, re-read on each deployment
    submission so daemon-updated native session IDs are captured) or
    `OPENCLOUD_SANDBOX_ENGINE` / `OPENCLOUD_SANDBOX_SESSION_ID` environment
    fallbacks, and forwards display-only `x-opencloud-sandbox-*` headers on
    same-origin deployment and dev-promotion `POST` requests
    (`/v1/apps/:appId/deployments`, `/v1/apps/:appId/drafts/:draftId/deploy`,
    and `/v1/apps/:appId/dev-sessions/:sessionId/promote`).
  - Rejects symlinks, relative paths, oversized or malformed session context
    files, and terminal PTYs without failing deployments, and never falls back
    to `OPENCLOUD_SANDBOX_DAEMON_SESSION_ID`.

## 3.32.0

- SDK `2.10.0` default and Realtime / persistent WebSocket manifest support:
  - Added SDK `2.10.0` to the vendored manifest contract (`vendor/contracts`),
    updated vendored `@opencloud/js`, `@opencloud/server`, and
    `@opencloud/compute-protocol` snapshots from `opencloud-ai/platform`
    `1d06dc8b5`, and set `DEFAULT_SDK_VERSION = "2.10.0"` for `opencloud init`
    and unpinned manifests (keeping explicit older pins unchanged and
    `CONTAINER_SDK_VERSION = "2.9.0"` for container upgrade warnings).
  - Supports schema-3 `realtime: { publicAccess: "none" | "subscribe" }`
    (requiring SDK `2.10.0+` for `"subscribe"` and normalizing explicit
    `"none"` away), optional container `permissions.realtime` (normalizing
    explicit `false` away), container service `websocketIdleTimeoutSeconds`
    (`15..3600`) and `websocketMaxDurationSeconds` (`60..86400`), Compute
    ingress protocol v3, and email `replyTo`.

## 3.31.0

- Optional external E2E browser specs and clean `opencloud init` scaffolding:
  - `opencloud init` no longer scaffolds a deliberately failing `REQ-001` stub
    at `tests/opencloud.e2e.js` (or an empty `tests/` directory).
  - `opencloud app dev verify` no longer sends hard-coded
    `requireInteractionContract: true` and `requireExternalE2eSpec: true` flags;
    when `tests/opencloud.e2e.js` is present, development verification runs it
    automatically. An unfinished `app dev verify` started by CLI `<= 3.30.0`
    must be rerun with a new `--idempotency-key` (or a fresh dev session)
    because the journaled request shape changed.
  - `opencloud app dev promote` no longer refuses promotion locally when
    `tests/opencloud.e2e.js` is omitted.
  - Platform compatibility: on platform releases before `opencloud-ai/platform#647`,
    omitting the flags already makes `tests/opencloud.e2e.js` optional, while a
    spec that is present still requires `REQ-###` titles and first-screen DOM
    audits remain hard failures until the platform upgrades.

## 3.30.0

- Unlimited container service request concurrency by default:
  - Updated vendored `@opencloud/compute-protocol` and `@opencloud/contracts`
    snapshots (`containers.ts`, `compute-protocol/src/index.ts`, and
    `tar-volume-scanner.ts`) so `service.concurrency` is nullable and defaults
    to `null` (unlimited per instance, bounded by host limits), explicit
    numeric `service.concurrency` allows `1`–`10000`, and `open_requests`
    scaling rule `threshold` allows `1`–`10000`.
  - `opencloud containers list|get` and `opencloud app dev containers list|get`
    accept service workloads with `limits.service.concurrency: null` or values
    up to `10000`, and `opencloud validate|deploy|app dev start|sync` preserve
    the `null` default instead of materializing `20`.

## 3.29.0

- Tracked platform issue submission, status polling, and resolution notifications:
  - Added `opencloud issue submit` (`--title`, `--details`, `--details-file`,
    `--error`, `--app`, `--request-id`, `--operation-id`, `--command`,
    `--idempotency-key`, `--follow`, `--interval`, `--timeout`) to submit a
    platform issue, receive a unique positive integer `issueNumber`, and
    optionally wait until resolution.
  - Added `opencloud issue list` (`--status`, `--unseen`, `--limit`,
    `--cursor`, `--ack`), `opencloud issue get <issue-number>` (`--follow`,
    `--interval`, `--timeout`, `--ack`), and
    `opencloud issue ack [issue-numbers...] [--all]` to inspect strictly
    reporter-isolated issues and acknowledge terminal status updates.
  - Added local tracking in `tracked-issues.json` (mode `0600`, issue numbers
    only) plus a throttled, best-effort terminal notice on standard error when a
    tracked issue reaches `resolved` or `wont_fix` (controlled by
    `OPENCLOUD_ISSUE_NOTIFICATIONS=0|1`, never alters stdout or exit code, and
    makes zero requests when no issues are tracked).
  - Updated vendored `@opencloud/contracts` (`platform-issues.ts`,
    `control-plane.ts`, `control-plane-browser.ts`, `index.ts`) with the
    `/v1/platform-issues` operations and `/version` `contracts.platformIssueSubmissions`.

## 3.28.0

- App object storage (`storage.s3`) manifest support: `opencloud validate`,
  `opencloud deploy`, and `opencloud app dev start|sync|promote` accept
  schema-3 `storage.s3` declarations (`true`, `false`, or
  `{ enabled?, buckets?, awsEnvironment? }`), validate logical bucket names,
  reject duplicate bucket declarations and `AWS_*` env/secret collisions when
  `awsEnvironment: true`, preserve `storage` in bundled `opencloud.json`, and
  include `storage` in `opencloud validate` JSON output when declared. Updated
  the vendored `@opencloud/contracts` snapshots (`object-storage.ts`,
  `manifest.ts`, `installation.ts`, `installation-sections.ts`, and
  `app-portability.ts`) to match platform commit `ddd416eff`, adding
  `capabilities.objectStorage` and the `"objectStorageS3"` portable package
  capability.

## 3.27.0

- Container sizes in steps of 0.25: `opencloud validate`, `opencloud deploy` and
  `opencloud app dev start|sync|promote` accept `resources.cpu` from 0.25 to 8
  vCPU and `resources.memoryGiB` from 0.25 to 32 GiB in steps of 0.25, and a
  0.25 GiB `resources.scratchGiB`. A container that names no size gets the
  platform default (0.5 vCPU, 0.5 GiB memory, 0.25 GiB scratch; a job with
  `inputs` or `outputs` keeps 1 GiB of scratch). Updated the
  vendored `@opencloud/contracts` and `@opencloud/compute-protocol` snapshots.
  The CLI uploads the manifest with defaults filled in, so an installation
  older than this platform release refuses any container that uses the new
  sizes, including one that names no size; name a whole size (for example
  `resources: { cpu: 1, memoryGiB: 1, scratchGiB: 1 }`) to deploy there.
  `opencloud validate` reports a size off the 0.25 steps as `must be a
  multiple of 0.25`.

## 3.26.0

- Full OpenCloud 3.0 readiness:
  - Added source-built container support (`containers[].build` in `opencloud.yaml`):
    - Updated vendored `@opencloud/contracts`, `@opencloud/bundler`, and
      `@opencloud/control-plane-client` snapshots so `opencloud validate`,
      `opencloud deploy`, and `opencloud app dev start|sync|promote` accept
      authored `containers[].build` (`dockerfile`, `context`, `target`, `args`,
      `timeoutSeconds`, `noCache`), report `CONTAINER_BUILT_BY_PLATFORM` during
      local validation, check installation `capabilities.compute.imageBuilds`
      and `/version` `contracts.containerSourceBuilds`, budget validation wait
      timeouts for container builds, and use the server's validated artifact
      digest after server-side builds.
  - Added `opencloud app import from-export --source-app <app-id> --export <export-id> --idempotency-key <key>`
    to stage a new import directly from a completed export on an app you own in
    the same installation (`POST /v1/app-imports/from-export`), and added
    `"containerImageBuilds"` to portable app capability requirements.
  - Updated workspace plan parsing to accept OpenCloud 3.0 `"pro"` alongside
    legacy `"core"`, `"scale"`, `"free"`, and `"enterprise"` workspace plans,
    and added `imagesReleasedAt` on deployment records.
  - Bumped the default SDK version for `opencloud init` and unpinned manifests
    from `2.3.0` to `2.9.0`. Existing manifests with an explicit
    `runtime.sdk.version` pin remain unchanged.

## 3.25.0

- Added full Container Compute ADR 0009 contract support (private app networks,
  database containers, opt-in rolling deployments, live volume backups & restore,
  and declarative scaling rules):
  - Updated vendored manifest and compute contracts (`@opencloud/contracts` and
    `@opencloud/compute-protocol`) so `opencloud.yaml` accepts
    `deploy.containerStrategy: "rolling"`, container `network` (`enabled`,
    `ports`), `dependsOn`, `stopSignal`, `stopGraceSeconds`, worker TCP/HTTP
    probes (`startupProbe`, `readinessProbe`, `livenessProbe`), and declarative
    `scaling.rules` (`open_requests`, `cpu`, `memory`, `queue_backlog`,
    `custom_metric`).
  - Updated `opencloud containers list|get` response parsing (`computeWorkloadSchema`)
    to accept `network`, `dependsOn`, `monthlyEstimate`, and `scalingStatus`, and
    to `.strip()` unknown top-level workload fields for forward compatibility.
  - Updated installation capability checks (`assertContainersOffered`) to
    recognize `appNetwork`, `rollingDeploys`, `volumeBackups`, and
    `scalingRules`.
  - Added `--scope <all|database|volumes>` to `opencloud backup restore`
    (defaults to `all`; validates scope locally before calling the API) and
    added `volumes` snapshot metadata to `backupOutput`.

## 3.24.0

- Added full support for container persistent volumes (ADR 0008):
  - Updated vendored manifest and compute contracts (`@opencloud/contracts` and
    `@opencloud/compute-protocol`) so `opencloud.yaml` accepts `volumes`
    (`name`, `mountPath`, `sizeGiB` in `{1, 2, 5, 10, 20, 50}`) on
    single-instance `service` (`scaling.maxInstances: 1`) and `worker`
    (`maxReplicas: 1`) containers, `opencloud containers list|get` parses
    volume metadata, and installation capability checks recognize
    `persistentVolumes`, `imageRegistry`, and `imageBuilds`.
  - Added production volume commands: `opencloud containers volumes list <app-id>`
    and `opencloud containers volumes delete <app-id> <volume-id>`.
  - Added development volume commands: `opencloud app dev containers volumes list <directory>`
    and `opencloud app dev containers volumes delete <directory> <volume-id>`.
- Added customer container image registry and microVM Dockerfile build commands
  (`opencloud images`):
  - `opencloud images list` (`--app` or `--workspace` / pinned workspace)
  - `opencloud images build <directory>` (`--name`, `--tag`, `--file`,
    `--build-arg`, `--app` or `--workspace`, `--no-wait`, `--timeout`) — packs
    the local context honoring `.dockerignore`, sends inline base64 `.tar.gz`
    when `<= 24 MiB` or streams via `PUT .../context` up to `100 MiB`, and
    polls to completion returning the verified immutable `imageDigest`.
  - `opencloud images builds`, `opencloud images build-get <build-id>`,
    `opencloud images build-logs <build-id>`, `opencloud images build-cancel <build-id>`,
    and `opencloud images delete <repository> <tag>`.
  - `opencloud images login` (mints a revocable workspace registry token and
    pipes its secret over stdin to `docker login --password-stdin`) and
    `opencloud images tokens list|create|revoke`.

## 3.23.1

- Forward the active workspace pin (`--workspace`, `OPENCLOUD_WORKSPACE`, or
  `opencloud workspace use`) as `workspaceId` on `opencloud compute settings`,
  `opencloud compute prices`, and `opencloud compute usage` so multi-workspace
  accounts (including Personal Agent Sandbox sessions) can read compute payer
  state without hitting `409 WORKSPACE_REQUIRED`. Omitted when no workspace is
  pinned to stay compatible with older OpenCloud installations.
- Accept `mode: "workspace_plan"` in `opencloud compute settings` responses for
  workspaces funded through unified Core/Scale/Enterprise workspace plans.

## 3.23.0

- Added multi-workspace awareness and default workspace pinning:
  - New `opencloud workspace` command group: `workspace list` (reads
    `GET /v1/workspaces`, falling back to `GET /v1/organisations` on older
    installations), `workspace current`, `workspace use <workspace-id>` (pins
    a per-API default in `<configDir>/workspaces.json`), and
    `workspace clear`.
  - Added `--workspace <workspace-id>` and `OPENCLOUD_WORKSPACE` (precedence:
    `--workspace` flag > `OPENCLOUD_WORKSPACE` env > saved default) across
    `app create`, `app list` (with `--all-workspaces` to bypass any pin), and
    `app import install`.
  - `auth status` reports `defaultWorkspace` and `whoami` includes
    `defaultWorkspace` when a workspace is pinned (for example inside a
    Personal Agent Sandbox session).
  - Structured error output now preserves `details.choices` and adds an
    actionable hint when OpenCloud returns `409 WORKSPACE_REQUIRED`.

## 3.22.1

- `app dev verify` now completes its mutation-journal entry when OpenCloud
  definitively refuses or fails verification with a non-retryable 4xx response
  (such as `BROWSER_DIAGNOSTICS_FAILED`, `E2E_TEST_TOO_SHALLOW`, or
  `DEV_FUNCTION_COVERAGE_FAILED`), so fixing the app, running `app dev sync`,
  and re-running `app dev verify` without `--idempotency-key` works instead of
  failing with `DEV_VERIFICATION_TARGET_CHANGED`. `DEV_VERIFICATION_IN_PROGRESS`
  stays unsettled so a retry reconciles the active verification.

## 3.22.0

- `cron history` lists skipped scheduled runs too: `--state skipped` selects
  them, and `--after` compares a skipped run's scheduled time. OpenCloud starts
  a scheduled run only within 5 minutes of its time and records any it couldn't
  start as skipped, with the reason.
- `app request --access-token-env` takes any variable name, `OC_FOO`
  included; it refuses only a name shaped like a token itself (`oc_app_…` at
  a token's length, or another credential), still without repeating it.
- An idempotency key is taken for a credential only when it has a real
  credential's prefix and length, the prefix starting the key or following a
  character that is not a letter or digit: `s5-otherdesk-deploy-001` and
  `s5-task-abcdefghij` held `sk-` and ten more characters and were refused.
  The refusal now names the kind of credential the key looks like, without
  repeating it, and says not to put credentials in idempotency keys. A CLI
  login's access token (`oc_cli_…`), its refresh token (`oc_refresh_…`) and
  a device code (`oc_device_…`) count as credentials too.
- Accept SDK 2.9.0 pins. Server SDK 2.9.0 lets a Function call the app's
  containers. Deploying a 2.9.0 pin needs a platform release that installs
  it. SDK 2.3.0 remains the default for new and unpinned apps without
  containers.
- A failure to reach OpenCloud (a refused or reset connection, a timeout, or
  `fetch failed`) prints `retryable: true`. A host name DNS can't find
  (`ENOTFOUND`, usually a mistyped `--api-url`) prints `retryable: false`,
  as a retry won't find it either.
- `app dev start` and `sync` in a folder whose development draft a promotion
  deployed (one whose release then failed and was undone too) or that was
  discarded fail with `DEV_DRAFT_CLOSED` and the commands that work: `app dev
  stop <dir>`, then `app dev start <dir>`. They used to say "start a new dev
  session for the next change", which `app dev start` had just refused.
- A deploy whose reply was lost (a timeout, a reset connection) or that was
  killed before it saved the operation is not sent twice. Run again, it sends
  the deploy again with the same key while its draft still holds the
  validated revision, and follows the release it started (OpenCloud answers
  a key it knows with that release), then verifies it and records it in
  `.opencloud/base.json`. 3.21 found the draft deployed and stopped with
  "The source draft is deployed", every time, holding later deploys behind
  that entry. Refused again with
  `ACTIVE_DEPLOYMENT_CHANGED` while the draft never deployed, it is settled
  as any stale copy is; a deployed draft OpenCloud refuses to answer for ends
  as `DEPLOY_OUTCOME_UNKNOWN` (not retryable), which names `deployment list`.
  It holds back only that same source: a deploy of changed source without a
  key replaces the entry, and the same source again needs a new
  `--idempotency-key`.
- Validation waits on the in-progress answer OpenCloud actually sends: its
  error filter drops the body's `retryable` flag, which the contract requires,
  so the first "still running" answer used to end the wait with
  `DRAFT_VALIDATION_IN_PROGRESS` and `retryable: false`. An error without a
  retryable flag of its own now prints `retryable` as the client read it:
  `details.retryable`, else true for 408, 425, 429 and 5xx.
- Allow up to 15 minutes for development container readiness. Save the session
  before applying, and reconcile lost start/sync apply replies through exact
  reads without automatically repeating the request. The reads back off from
  every 2 seconds to every 15, and one last read after the deadline confirms
  an apply that became ready at the very end instead of calling it unknown;
  running the command again takes that last look too.
- Wait for slow draft validation using short requests pinned to the exact
  revision, where OpenCloud advertises `contracts.pinnedDraftValidation` in
  `/version`. An OpenCloud without it (2.35.x and older) gets 3.20's
  requests: no revision, up to nine minutes for a frontend build, and
  `FRONTEND_BUILD_BUSY` validated again on the same revision, up to 20 times.
  Persist each dispatch and acknowledged response before continuing.
  Deployment, development and direct draft validation share this behavior.
  Resumed validation can still normalize the source manifest after its exact
  result has been durably acknowledged. Validating the same revision again
  joins OpenCloud's run for it, so a validation is never left as an unknown
  outcome: when the wait ends without a result (a lost reply, a proxy's 5xx or
  429, or `DRAFT_VALIDATION_WAIT_TIMEOUT`), the entry is settled and holds
  nothing back; the same command with the same input rejoins that validation,
  in a fresh window once the kept one has passed, and a changed request starts
  afresh. Ctrl-C while waiting settles the entry the same way and exits 130
  with `VALIDATION_INTERRUPTED`; a run killed outright leaves its validation
  for the next run of the same command, which sends it again. A rejoined
  validation whose draft no longer matches (edited elsewhere) is dropped, and
  the run applies its source again; one whose draft holds this source's
  canonical `opencloud.json` (a second validation stopped) is rejoined as it
  is; one whose draft was deployed or discarded elsewhere fails with
  `DRAFT_NOT_OPEN`, sends nothing, and the next run starts from a new draft.
  `APP_LOCK_BUSY` (nothing started) is sent again while the window lasts;
  once OpenCloud said the validation is running (or an earlier run's request
  may have started it), a wait that ends on `APP_LOCK_BUSY` is settled as
  waiting, rejoined by the same command, not as "nothing started". Apps
  without containers or a frontend build wait at least 90
  seconds, not 30, and `DRAFT_VALIDATION_WAIT_TIMEOUT` names the entry and the
  command that rejoins it.
- Add production and isolated development container commands for jobs, HTTP
  services, and workers: list, get, run, executions, execution, cancel, pause,
  resume, restart, scale, and events. Mutations retain their exact scope and
  idempotency key; workload controls compare the observed generation and
  answer with `workloadName`, the new `generation` (the one the next control
  names) and `acceptedAt`. The change is saved when they answer; there is no
  operation to follow, so its effect shows in `get` and `events`.
- Add app-bound registry management with passwords read from standard input,
  and account-only compute payer settings, prices, and usage reads. Consent
  and budget changes remain in the browser. The mutation journal records
  only a digest of the registry's name, host and username, never of its
  password, and error reports never include the password.
- Add Agent Feed v2 and scoped container log pages with cursors, gaps, and
  source freshness. Expected app and policy errors keep their structured
  diagnostics without becoming platform error reports. `agent-feed` checks
  its options but prints OpenCloud's answer as received, as before, so a
  value a newer platform adds (such as a new signal or alert state) never
  fails the read with `API_CONTRACT_MISMATCH` and an error report.
- `metrics --metric custom.<name>` reads a metric the app records (a
  container's `recordMetric` or the browser SDK), as the Agent Feed names it;
  a name without `custom.` is always a platform series. Its help says so, and
  that `rate` is a counter's increments or a gauge's change per second.
- `logs --page` and `app dev logs` keep the structured `fields` a Function
  passed to `log` on its log lines; they used to be dropped while the answer
  was parsed.
- `app dev logs` accepts `--page`, as `logs` does, and both help texts say when
  they return a page: development logs always do, while `logs` without
  `--page` or a page filter keeps the raw answer earlier CLIs printed.
- `metrics --help` explains the answer: Prometheus's matrix shape, one series
  per label set with at most one `[unix seconds, "value"]` point per step, at
  its start, that a long window lengthens the step, and how a `custom.<name>`
  metric's dimension sets and `--aggregation` map onto series.
- `logs` and `app dev logs` name the surfaces `--surface` accepts in their help
  (`function`, `container`, `http`, `ai` and `platform`, plus `functions`,
  `containers`, `page`, `rest` and `storage` for `http`, and `runtime`, the
  older name for `function`) and refuse any other value with
  `LOG_SURFACE_UNKNOWN` before sending a request, as the platform does,
  instead of returning an empty page; `realtime` and `cron` name both
  surfaces to use in `details.use`. Each name is sent as
  typed, never mapped: OpenCloud reads every alias itself, and a release from
  before the surface names still finds Function lines with `runtime`.
- When OpenCloud refuses the input itself, the error keeps what it should be
  in `details`: the `field`, the values it `allowed` and their `aliases`
  (`LOG_SURFACE_UNKNOWN`, whether the platform or the CLI refused it), or each
  refused field with its `code` and `message` (`invalid_request`). Only those
  bounded parts are kept, with credentials redacted. An owner-only action
  refused to a CLI login (`OWNER_ACTION_BROWSER_ONLY`) prints OpenCloud's way
  forward as the error's `hint`.
- `deploy` and `deployment rollback` run OpenCloud's production verification
  (`verify_app`) once the release is live, as `app dev promote` does, and print
  it as `verification`. A worker starts only after the switch, so a release
  whose worker can't start used to print "succeeded". When the verification
  fails, the command exits non-zero with `VERIFICATION_FAILED`, its code (such
  as `COMPUTE_CRASH_LOOP`) and reason, `verificationId` and `deploymentId`,
  and a hint naming the logs command, `app verify` and the rollback to the
  earlier release; the release stays live. `--no-verify` skips it, and
  `--no-follow` waits for neither. A credential without `app:observe` can't
  run it: the command succeeds and prints `verification: {"state":
  "skipped", "reason": "MISSING_OBSERVE_SCOPE", "message": …}`.
  Verification gets its own `--timeout`, counted from when it starts, so an
  upload, validation or container build before it never uses it up. One
  still running when that ends fails with `OPERATION_WAIT_TIMEOUT`
  (retryable, with `operationId`, `verificationId` and `deploymentId`); the
  release is live and the entry stays open, and the hint gives the same
  command with its idempotency key, which rejoins that verification and, for
  a deploy, records the release in `.opencloud/base.json`. A failure the app
  caused (its containers, or a public app's own answer to `HEAD /`,
  "returned HTTP 405") is not sent as an error report; a platform fault (no
  answer to `HEAD /`, a 502, 503 or 504 from the platform's router, a
  missing artifact) is. A release another deploy, a
  rollback or a pause replaced before it was verified fails with
  `VERIFICATION_FAILED` and `verificationCode: "ACTIVE_DEPLOYMENT_MISMATCH"`
  as the caller's conflict, not an error report; its hint names
  `deployment list` (and `pull`), and `.opencloud/base.json` keeps the
  release the copy was based on.
- A deploy or rollback OpenCloud compensated, which used to print only
  `OPERATION_FAILED` and `DEPLOYMENT_COMPENSATED`, now prints the operation's
  own message and the failed release: `deploymentId` and `deploymentError`
  (code, message and the compute details, such as `exitCode` and
  `workloadName`), with a hint giving the `logs --page --surface container`
  command for the deploy's window. `operation get` does the same. A release
  that failed for the app's own reason (its container, by the compute
  catalog, or a refused migration) is not sent as an error report, and an
  operation that failed or was cancelled settles its journal entry, so the
  next deploy of fixed source is not held behind it.
- A deploy refused with `ACTIVE_DEPLOYMENT_CHANGED` gives the exact recovery
  in its hint, with this copy's directory and the release to base it on: after
  a rollback (the copy's base was rolled back),
  `opencloud pull <dir> --deployment <live> --merged`; after someone else's
  newer release, `opencloud pull <dir>` (or `--merged` once merged by hand);
  either way, or `--force`.
- `deployment list`, `deployment get`, `operation get` and `operation list`
  work from the app ID alone with the account login when the folder isn't
  connected (or is connected to another app). `operation get`, which names
  no app, reads with a connected folder's own credential first, as 3.21 did,
  and uses the account login only when OpenCloud refuses that credential (403
  or 404), so an expired login doesn't stop it. Container, log and metric reads
  and every change still need the app's connected folder, because OpenCloud
  grants an account login only `app:read`; `WORKSPACE_NOT_CONNECTED` now says
  so to a signed-in person.
- `validate`, and `deploy` and `app dev start` or `sync` before uploading,
  warn with `CONTAINERS_NEED_SDK_2_9` when a manifest declares containers but
  pins an SDK older than 2.9.0, naming the fix (`runtime.sdk.version: 2.9.0`).
  `init` still pins 2.3.0.
- A manifest with containers, or a container frontend, fails with
  `COMPUTE_NOT_OFFERED` ("This installation doesn't run containers") before
  `deploy`, `app dev start` or `sync` upload anything when the installation's
  public `/v1/installation` says it doesn't run them, instead of with the
  server's SDK-version and unknown-key diagnostics. A server without that
  answer is left to its own validation.
- `/version` markers count only when they are exactly 1; any other value reads
  as absent (the earlier flow), not as `API_CONTRACT_MISMATCH` on every
  journaled command.
- The value `secret set` reads from standard input is kept out of error
  reports, and `containers run` journals only a keyed digest of the job's
  input (HMAC with a random key kept with the journal), never a plain digest
  a guess could be tested against.
- Accept container frontends and routes. A manifest that pins no SDK keeps
  CLI 3.20's default, 2.3.0, which every supported OpenCloud installs, so an
  unpinned app never moves to another SDK on its next deploy; one that
  declares containers gets 2.9.0, whose Functions can call them. `init`
  still pins 2.3.0. Pinned SDK versions and static frontends are unchanged.
- Refresh the shared compute schemas, preserving exact 413/431 request-size
  diagnostics and their no-replay policy, and container metric provenance in
  alert detail without changing Feed v1.
- Preserve optional per-counter sampling times in terminal resource diagnostics,
  so retained measurements remain distinguishable from newly measured values.
- Validate maximum-size compute HTTP bodies without a Base64 regex stack
  overflow, with canonical encoding checks: a Function's request to a service
  decodes to at most 4 MiB, its response to at most 32 MiB.
- Read the platform's newer container answers: a waiting job's `waitReason`
  (`no_capacity`, `host_unavailable`, `capacity_limit`, `budget`,
  `concurrency`, `paused`, `previous_attempt`, `app_busy` or `platform_error`,
  null otherwise), a failed job's `error.details.exitCode` and `signal`, a
  Function's error status as `details.upstreamStatus`, and the
  `COMPUTE_HOST_UNAVAILABLE`, `COMPUTE_NOT_LIVE`, `COMPUTE_RELEASE_REPLACED`,
  `COMPUTE_CAPABILITY_INVALID`, `COMPUTE_NOT_OFFERED`, `COMPUTE_METRIC_INVALID`,
  `COMPUTE_METRIC_LIMIT`, `COMPUTE_OUTPUT_DIRECTORY_MISSING` and
  `COMPUTE_FUNCTION_FAILED` codes with their structured details.
  `containers execution`, `executions` and `run` print them as received. An
  answer this CLI's contract cannot read fails with `API_CONTRACT_MISMATCH`,
  naming the field, instead of a bare schema error.
- Make the mutation journal's stops actionable. `MUTATION_IN_PROGRESS` names
  the unresolved request in `pending` (command, idempotency key, state and
  server coordinates), and its `hint` gives the exact command to resume it
  with that key, one to check it, and how to send a separate request. A key
  the journal generated, passed back, resumes that entry instead of starting
  a second one under the same key. Unknown outcomes carry `pending` too and
  say what to check, such as `app dev status` for a development apply.
- A given `--idempotency-key` that already names a different request, such as
  `containers run` repeated with other input, fails with
  `IDEMPOTENCY_KEY_REUSED` (not retryable), like the platform's reused-key
  conflicts, instead of a retryable `MUTATION_IN_PROGRESS`. A request sent
  without a key still waits for the target's unresolved one with
  `MUTATION_IN_PROGRESS`.
- A container command or registry change that OpenCloud refuses with its own
  code, not retryable (such as `COMPUTE_REVISION_CONFLICT` once the
  generation moved on), settles its journal entry: the corrected command, for
  example with the generation `containers get` now shows, is sent instead of
  failing with `MUTATION_IN_PROGRESS`. A retryable or uncertain answer
  (`COMPUTE_OUTCOME_UNKNOWN`) still holds the target until the same request
  resumes it with its key. A deploy or development start that fails with
  `ARTIFACT_MISMATCH` settles its entry too, so changed source goes out
  without a new key.
- A development apply OpenCloud refuses (a coded 4xx answer or a compute
  error such as `COMPUTE_NO_CAPACITY`) is recorded as refused, so running the
  command again sends a new apply instead of waiting out the old one's
  15-minute deadline. A start that ends refused or unconfirmed keeps its
  session in `.opencloud/dev.json`, so retries reuse that session and draft
  and `app dev status`, `containers`, `logs` and `stop` reach it.
- A session production has overtaken, or that stopped or expired, now fails
  before any apply with `ACTIVE_DEPLOYMENT_CHANGED` (with both release IDs),
  `DEV_SESSION_STALE`, `DEV_SESSION_STOPPED` or `DEV_SESSION_EXPIRED` and the
  commands to run, instead of `MUTATION_REPLAY_MISMATCH`. OpenCloud's own
  `details.suggestedFix` is printed as the error's `hint`, and its
  development-session refusals keep their session and release IDs.
- `app connect` says what the connected folder can do, in words that fit a
  person or any agent, instead of naming Codex.
- Test a private app's routes from a script. `app request` accepts every
  route method, a body (`--body`, `--body-file`, `--content-type`), a
  `--timeout`, and `--show-body` to print the first 64 KiB of the response
  (cut at a whole character; the response is streamed, so its size and
  digest cover all of it without holding it in memory). `bodyBytes` and
  `bodySha256` cover the raw bytes; 3.20 measured the body decoded as text,
  so a binary body reports different values. With
  `--access-token-env NAME` it sends the app access token held in that
  environment variable, which the owner revealed in the browser, so the
  request acts as the owner. The token is read only from the variable, sent
  only to the app's own HTTPS address (with `OPENCLOUD_EDGE_URL` set it fails
  with `ACCESS_TOKEN_DESTINATION_REFUSED` before sending anything), refused
  unless it is an `oc_app_` token, and never printed, stored or reported,
  not even the part of it a 64 KiB cut leaves at the end; output names
  `"credential": "app_access_token"`. Without it the request stays signed
  out, and the body stays unprinted unless asked for.
- An app command run in a folder that is not connected fails with
  `WORKSPACE_NOT_CONNECTED` and says what is missing: a signed-in person is
  told to run `app connect` with the command's app ID (or in the folder the
  command named), or to run the command in a connected folder; only someone
  without an account login is also told to run `login`. It used to say "Run
  opencloud login, then opencloud app connect <app-id> in this directory."
  to everyone.
- The local `validate` summary lists the containers (name, kind and image) and
  routes it read, next to the counts of migrations, Functions, queues and cron.
- An invalid manifest fails with `INVALID_MANIFEST` and one short line per
  problem, naming where it is and what is expected there (`opencloud.yaml has
  2 problems: containers[0].resources.cpu: must be one of 1, 2, 4, 8; …`),
  plus an `issues` list, instead of Zod's issue tree as JSON inside
  `CLI_ERROR`. Other invalid command input is listed the same way.
- `--replicas` and `--generation` take plain decimal digits. An empty value
  (such as an unset variable in `--replicas "$N"`), whitespace, `0x2` or `1e1`
  fails with `INVALID_OPTION` before any request, instead of being read as 0,
  2 or 10: `containers scale --replicas ""` used to stop every replica. Other
  numeric options accept what 3.20 accepted, such as `--timeout 1e2`.

## 3.21.0

- Accept SDK 2.8.0 pins. Server SDK 2.8.0 lets an AI text, stream, or object
  call name its `model`, which runs on the same provider as the app's
  automatic tasks. Deploying a 2.8.0 pin needs a platform release that
  installs it. SDK 2.3.0 remains the default for new and unpinned apps, and the
  command surface is unchanged.

## 3.20.0

- Add full app export and import: source, database and managed files in one
  package, up to 2 GiB compressed and expanded and five million rows. Requires
  a platform release with app portability. Uploads and downloads stream; ZIP
  downloads are checked against the server's size and SHA-256 before saving.
- Import local ZIPs, pinned HTTPS ZIPs, or reviewed shared-example manifests.
  Review user mappings, install a new private draft, publish its complete data,
  then explicitly enable Functions and automation. Discard temporary packages
  without changing their source apps. Stable keys support retries.

## 3.19.0

- Accept Agent tasks whose instructions come from code. A task in
  `opencloud.yaml` can name a declared `access: system` Function as its
  `entrypoint` instead of giving fixed `instructions`. The platform runs that
  Function before each run and gives the Agent the instructions it returns.
  Validation refuses a task that declares both or neither, or whose
  `entrypoint` doesn't match exactly one system Function. Tasks with fixed
  instructions work as before. Deploying a task with an `entrypoint` needs a
  platform release that supports it.

## 3.18.0

- Print the CLI version for `--version` and `-v` too, as `--cli-version` and
  `-V` do, when they come before any command. People and agents try
  `opencloud --version` first. After a command, `--version` still belongs to
  that command, as in `init --version`.

## 3.17.0

- Name an installation's own command and product in text people read. An
  installer wrapper such as `sprout` can set `OPENCLOUD_CLI_COMMAND=sprout`
  and `OPENCLOUD_CLI_PRODUCT_NAME=Sprout`; help, status lines, the `message`
  and `hint` of structured errors, and `next` steps then say `Run sprout
  login.` instead of naming an `opencloud` command that does not exist there.
  Field names, error codes, API data, `OPENCLOUD_*` variables, `.opencloud`
  files, the credential service and error reports keep OpenCloud's names, and
  error reports do not remove the brand's names as private values. Invalid
  values are ignored.
- Name the uploaded files that are not part of the app when `deploy`, `app
  dev start` or `app dev sync` keeps the app's source, since the app's admins
  can download it: `Also kept with the app's source, which its admins can
  download (not part of the app): sales-2026.csv. Add files you want to keep
  private to .gitignore.` The note names up to ten files, those at the top of
  the folder first, and the JSON results add `sourceOnlyFiles` (up to 100
  paths) and `sourceOnlyFileCount`. Which files are uploaded is unchanged.

## 3.16.0

- Send OpenCloud an error report when a command fails unexpectedly, so a
  fault like 3.7.0 to 3.15.0's failure of every app change on macOS is found
  without a bug report. Reports cover CLI errors and crashes, API answers of
  500 or above, requests that got no answer, and durable operations that
  failed or whose outcome is unknown. Outcomes the caller resolves are not
  reported: other API answers, usage errors, a missing or expired login, an
  invalid manifest, an app that fails validation or verification, `--help`
  and `--version`. A report names the command without its values, the
  error, the CLI version, the operating system and the runtime, including
  its zlib. It goes to the API the command used, with a credential the
  command has for that API, and is otherwise anonymous; the CLI never opens
  the OS credential store to send one. The home directory, credentials, URL
  query strings, file excerpts and argument and option values are removed
  first. Sending waits at most 2.5 seconds, is never retried and never
  changes the output or exit code. Platforms without
  `POST /v1/platform-errors/reports` answer 404, which the CLI ignores.
- Add `telemetry status`, `enable` and `disable`. `OPENCLOUD_TELEMETRY=0`, or
  any `DO_NOT_TRACK` other than `0`, turns reports off, and
  `OPENCLOUD_TELEMETRY=log` prints them to standard error instead of sending
  them. In a terminal, the first report prints a one-time notice; agents
  reading a pipe never see it.
- Name the CLI in a `user-agent` header, such as
  `opencloud-cli/3.16.0 (darwin arm64; node 22.12.0)`, and send
  `x-request-id: cli-<uuid>` with every API request that has none.
- Structured errors quote the answer's `x-request-id` when its body has no
  `requestId`. A request that got no answer names the request ID the CLI sent
  and its cause, such as `"cause": {"code": "ECONNREFUSED", ...}`, instead of
  only `fetch failed`.
- `scripts/error-report-contract.mjs` runs the built CLI against a fake
  control plane: which failures are reported, the exact report fields and
  limits, credentials and redaction, crashes, opt-outs, log mode, and report
  endpoints that fail, refuse or never answer.

## 3.15.2

- Fix `app dev start`, `dev sync` and `deploy` refusing a draft OpenCloud
  had validated, with "Local and server canonical bundle digests do not
  match", when the CLI runs on Node built against a system zlib (such as
  Homebrew's Node or a Linux distribution's package), on Bun or on Deno. A
  bundle's digest is the SHA-256 of its gzip archive, and those runtimes
  compress the same tar differently from the official Node builds OpenCloud
  runs. When the digests differ, the CLI now checks that OpenCloud built the
  same files with the same bytes and the same resolved manifest. If so,
  OpenCloud's digest identifies the release, as it already did for frontends
  OpenCloud builds, and `dev verify` and `dev promote` follow it.
- Retry with the canonical `opencloud.json` only when OpenCloud resolved the
  manifest differently, and name the keys. Before, the CLI always retried and
  asked to pin `runtime.sdk.version`, even when the manifest matched.
- When OpenCloud's artifact really differs, the `ARTIFACT_MISMATCH` error
  names both digests and the files and manifest keys that differ.
- A contract test now bundles each uploaded draft and compresses it with
  another zlib setting. CI and the release workflow also run the tests and
  contracts on Node built against a system zlib.

## 3.15.1

- Fix every app change on macOS. Since 3.7.0, each command that changes an
  app, such as `app dev start`, `dev sync`, `dev verify`, `dev promote`,
  `deploy` and `secret set`, failed on macOS with `ENOTDIR: not a
  directory, open '/dev/fd/<n>'` before contacting OpenCloud. The mutation
  journal worked inside its directories through `/dev/fd/<n>`, but on macOS
  that path reopens a descriptor and can't be opened as a directory or reach
  the files inside it. Outside Linux the journal now uses the directories'
  own paths and checks each directory's identity before and after every
  write, as it already did on Windows. A directory replaced during a command
  still fails that command, and the next one refuses the replacement. Linux,
  including the hosted Agent, still works through `/proc/self/fd/<n>`.
- Run the tests and the contract suite on macOS in CI, and on macOS before
  each release.

## 3.15.0

- Let the app's owner manage its custom domain from their own login. `app
  domain get`, `add`, `check` and `remove` now use the account login from
  `opencloud login`, even in a connected directory, whose app credential
  OpenCloud never accepts for domain changes. Before, they sent that app
  credential and were refused, or failed outside a connected directory. The
  mutations journal with the account login instead of the directory. An
  explicit `--token` or a hosted Agent session still takes precedence, and
  without an account login the directory's credential is sent as before. In
  a connected directory the commands still refuse another app
  (`MUTATION_APP_BINDING_MISMATCH`) and another installation's `--api-url`.
  OpenCloud accepts the login for changes only from the person who created
  the app; other admins use App Settings. Installations that do not support
  it yet refuse it.

## 3.14.0

- Add `whoami`, which names the person the CLI acts as, how its credential
  was obtained, and where the CLI found it. An app credential acts for the
  person who created it, and the hosted Agent for the person who delegated to
  it.
- Name the signed-in person in `login` and `auth status`, so people and
  agents can check the account before they change anything. When a login
  already exists, `login` says how to sign in as someone else.
- Installations that do not report identities yet keep working: `login` and
  `auth status` return `user: null` with a `userUnavailable` reason, and
  `whoami` explains that the installation does not report it.
- Refresh the public contract and typed-client snapshots for the platform's
  signed-in identity endpoint, `GET /v1/auth/identity`.

## 3.13.1

- Let `app dev verify` verify an app whose frontend OpenCloud builds. It
  compared the session's server-built artifact with the local bundle, which
  leaves the frontend out, so every such verification failed with
  `DEV_VERIFICATION_TARGET_CHANGED` and the revision could not be promoted.
  It now expects the server-built artifact recorded by `app dev start` and
  `app dev sync`.
- Authenticate `app dev status`, `request`, `requests`, `receipts`,
  `evidence`, `email list|get`, `notifications list` and `integration list`
  with the connection of the app directory they are given, as the dev
  mutations already do. Run from any other directory, they reported that the
  directory was not connected.
- Let JSON requests wait as long as their own timeout. Node's fetch gave up on
  any response slower than 300 seconds, so a validation whose frontend build
  ran to the platform's five-minute limit, or a long development
  verification, failed with `fetch failed` while OpenCloud finished it.

## 3.13.0

- Upload the whole working tree with each draft when the platform keeps
  release source, so every release can be recovered as source. The upload
  honours `.gitignore` files and never includes `.git`, `node_modules`,
  `.opencloud`, or `.env*`; links and files over 10 MiB are listed and
  left out. Bundle inputs, such as ignored build output, always travel. If the
  platform resolves the author manifest differently, the CLI keeps the source
  but sends the canonical `opencloud.json`, as before.
- Record the release a working copy is based on in `.opencloud/base.json`
  after a successful `deploy`, `app dev promote`, or `pull`. `deploy` and
  `app dev start` send it, and OpenCloud refuses with
  `ACTIVE_DEPLOYMENT_CHANGED` when a newer release replaced it. The error
  names the latest release. Pass `--force` to replace it deliberately; a
  refusal no longer blocks the next request.
- Add `pull [directory]` to download the live release, or `--deployment`, into
  a directory and record it as that copy's base. It uses the directory's
  connection or, before one exists, the account login. An untouched copy
  fast-forwards and drops files the release removed; local changes the release
  would overwrite are refused unless `--force`. Releases without recorded
  source fall back to their artifact and never remove files. After merging a
  release by hand, `pull --deployment <id> --merged` records it as the copy's
  base without changing any files, so the next deploy is based on it.
- Support frontends OpenCloud builds. When the manifest declares
  `frontend.build`, local bundling no longer needs the build output, the
  upload leaves any local build out, and the server's validated artifact
  identifies the release. Validation waits up to nine minutes for the build,
  retries while another build for the app runs, and prints validation errors
  such as a failed build's log. An API that cannot build frontends is refused
  before any request starts.
- A definite validation failure no longer blocks the next `deploy` or
  `app dev` request after a fix.
- Refresh the public contract, typed-client, and bundler snapshots for release
  source, release downloads, deploy preconditions, and platform builds.

## 3.12.0

- Refresh the public contract, typed-client, and bundler snapshots. Local
  validation now accepts SDK 2.7.0 pins, which add Function request `headers`
  and `data.asAppUser` for apps that manage their own sign-in. SDK 2.3.0
  remains the default for new and unpinned apps.

## 3.11.0

- Add `integration custom-list` to list the organisation-built integration
  contracts an app may declare, and `integration events` to read its recent
  production event deliveries with a bounded `--limit`.
- Add `app dev integration list|mode|test-connection|inject` to inspect and
  switch development slots between fake and live behaviour, select or clear a
  provider app's test connection, and deliver synthetic provider events to a
  slot's event handler. The three mutations use the exact-app journal, and
  event injection always sends the required `Idempotency-Key`.
- Refresh the public contract and typed-client snapshots. Local validation now
  accepts `provider: custom` slots, including `account: calling_user` and
  `events`, and `provides.integration` contracts with credential or OAuth 2.0
  authorization, sync, webhooks, and events. SDK 2.6.0 pins are accepted while
  2.3.0 remains the default for new and unpinned apps.
- Reject a Function whose relative import leaves its own directory or names a
  file that does not exist. Each Function is deployed with only its
  entrypoint's directory, so such a bundle previously deployed and then failed
  to start.
- Let `app email list` read installations that send through SES and preserve
  their custom-domain receiving metadata.

## 3.10.3

- Apply `app dev verify --timeout` to the verification HTTP request as well as
  receipt reconciliation. Long-running checks now return their real success or
  failure instead of aborting at the client's default 30-second request limit.

## 3.10.2

- Accept an explicit `--idempotency-key` for `app dev verify` so app-owner
  Agents can enter the existing receipt-based verification reconciliation
  workflow.
- Exclude empty directories from canonical app archives so file-only source
  drafts reconstruct to the same artifact digest during development startup.

## 3.10.1

- Require an explicit `--idempotency-key` for every app-owner Agent mutation.
  Reject a missing key before creating a mutation-journal entry or sending a
  request, preventing cancelled Agent roots from stranding a shared implicit
  mutation slot. Interactive human CLI use retains automatic keys.

## 3.10.0

- Support SDK 2.5.0 and bounded `agentTasks` declarations in local validation,
  bundles, and development uploads. Preserve result Function references.
- Validate and retain cron IANA timezones, keeping UTC as the default.
- Existing File upload and Function invocation commands remain unchanged.
- Keep SDK 2.3.0 as the default for existing installations; select 2.5.0
  explicitly when using task declarations on a compatible platform.

## 3.9.0

- Add `app domain get`, `add`, `check`, and `remove` with typed DNS/setup status
  and the existing crash-safe, exact-app mutation journal. Support one apex or
  subdomain per app with TXT verification and automatic HTTPS.
- Bundle schema-3 static aliases and Function routes with named, optional and
  wildcard parameters. Validate static targets and preserve route-free legacy
  artifacts. Routed Functions use the paired SDK 2.3.0 HTTP context.
- Refresh the required public contract, bundler and typed-client snapshots.

## 3.8.2

- Let `app request` use the installation's `OPENCLOUD_PUBLIC_EDGE_HOST` route
  when public-address loopback is unavailable. Preserve the canonical HTTP
  Host, TLS server name, certificate verification, and same-origin path checks.

## 3.8.1

- Reload the exact-app runtime session before each API request so an active
  command can follow its operation across credential rotation. Reject a changed
  API, app, root run, or credential family before sending another request.

## 3.8.0

- Add `app notifications list` and `app notifications get` for retained,
  app-scoped production Web Push history and anonymous delivery outcomes.
  Listing supports cursor pagination, recipient, status, and bounded date filters.
- Add `operation list --page` with cursor, type, and state filters. Existing
  unfiltered calls retain their array response and legacy endpoint.
- Snapshot the matching public read contracts and verify the command routes,
  query validation, structured output, and cross-app denials.

## 3.7.0

- Add a crash-safe, exact-app mutation journal with stable idempotency reuse,
  durable-operation and workflow checkpoints, concurrent process locking, and
  fail-closed recovery when a prior outcome cannot be reconciled safely.
- Bind runtime journals to the exact API base, app, Agent root run, and owner
  credential family without retaining URLs, credentials, request bodies,
  email addresses, source paths, or secret-derived fingerprints.
- Require the app-owner runtime journal to be its dedicated persistent Linux
  mount, retain inode-anchored root/entry/lock handles, and serialize complete
  development start/sync/promote/stop workflows across CLI processes.
- Reconcile development verification by exact revision receipts and make
  deploy, development start/sync/promote, draft apply, and production
  verification recoverable across process loss.
- Require the server's CLI mutation-journal compatibility marker before each
  journal-managed exact-app mutation. Add a release audit for those Commander
  leaves, vendored metadata, and entrypoint call sites, plus an explicit audit
  of account, OAuth, onboarding, app-create, and app-connect boundaries.
- Require a caller-stable key for pre-journal app creation. Document app
  connection's bounded unkeyed-credential orphan/expiry behavior instead of
  describing it as crash-safe replay.

## 3.6.0

- Add exact-app owner command parity for lifecycle and access, server drafts,
  production data, Functions and Files, operations, deployment cleanup,
  visitors, integration bindings, direct secret replacement, and legacy email
  capture inspection.
- Follow durable owner operations by default with bounded polling, typed
  terminal failures, caller-stable idempotency keys, and explicit recovery by
  operation ID after an ambiguous response or timeout.
- Stream managed File uploads and downloads, keep secrets on standard input,
  write one-time app credentials only to a new mode-`0600` file, and emit one
  compact structured JSON result or redacted structured error per command.
- Default new versionless app artifacts to manifest schema 3, while retaining
  immutable schema-2 artifacts and their legacy version metadata.
- Add command-surface, streaming-boundary, schema compatibility, and packed
  tarball acceptance checks for the public release candidate.

## 3.5.0

- Validate deployment-pinned alert rules against their declared custom metrics,
  including bounded thresholds, windows, severities, and default lifecycle
  settings.
- Reject duplicate rule IDs, unknown metric references, and aggregations that
  do not match counter or gauge metric semantics before building or deploying.

## 3.4.0

- Vendor the SDK 2.2.0 manifest and browser contracts so bundles can declare
  app-owned Google Analytics, Search Console, and Google Ads reporting access.
- Validate provider-scoped read capabilities and require SDK 2.2.0 for those
  reporting integrations while retaining SDK 2.0.0 and 2.1.0 compatibility.
- Default newly bundled apps to SDK 2.2.0 and preserve reporting declarations
  in deterministic archives for development and deployment.

## 3.3.1

- Accept protected schema-2 agent runtime sessions before a new app receives
  its public URL, so app-ID-based build, validation, and development work can
  begin while identity assignment completes in parallel.
- Keep schema-1 onboarding sessions compatible and recognize the public URL
  when the runtime atomically adds it to the schema-2 session.

## 3.3.0

- Vendor the Web Push manifest and browser SDK 2.1.0 contracts so apps can
  subscribe signed-in browsers through the managed same-origin broker.
- Validate optional same-origin notification icons and preserve them in local
  bundles, while retaining SDK 2.0.0 compatibility for apps without Web Push.
- Add `app dev notifications list` for provider-free inspection of visible
  notification payloads captured from the active development session.
- Surface each development session's authenticated `browserPreviewUrl` for
  owner/builder review before deployment, while retaining the raw
  `previewUrl` for bounded CLI and agent inspection.
- Direct humans to the persistent **Development preview — Not live** shell and
  its Full size, Tablet, Mobile, and Reload controls instead of the raw
  capability origin that can return `AUTH_REQUIRED` in a normal browser.

## 3.2.0

- Validate manifest-declared Postgres-backed queues, their bounded retry and
  concurrency policy, and system-only consumer Functions in local bundles.
- Preserve queue-free schema-2 archive compatibility while including declared
  queues in deterministic artifacts and development capability validation.
- Validate declarative brokered integration slots locally, including
  project-contained Asana access and app-owned HubSpot CRM capabilities, while
  keeping integration-free archives byte-compatible with older releases.
- Add `jobs list|get` for retained production depth, created/retried/succeeded/
  failed rollups, inclusive creation-time filtering, cursor pagination, and
  metadata-only job inspection without payloads or idempotency keys.

## 3.1.0

- Add `app email list|get` for filtered, cursor-paginated production message
  diagnostics and authorized retained content inspection.
- Add `app dev email list|get|inject` for provider-free capture and synthetic
  inbound testing, including file-backed text/HTML and bounded attachments.
- Vendor the application-email manifest, control-plane, and bundler contracts
  so aliases, system-only inbound handlers, and email-capable bundles validate
  locally before a development session or deployment.

## 3.0.1

- Include the conventional `tests/opencloud.e2e.js` source in deterministic
  bundles, validate its bounded test contract locally, and expose its immutable
  SHA-256 metadata.
- Require exact-revision external E2E evidence during `app dev verify`, with an
  optional bounded parallelism override, so a missing specification fails
  closed instead of producing a legacy receipt.
- Generate new projects with a deliberately failing external E2E starter that
  agents must replace with the app's primary outcomes before promotion.

## 3.0.0

- Vendor the hard-cut OpenCloud browser SDK 2.0.0 and final schema-2 manifest
  contract. Legacy SDK surfaces and `requiredSecrets` are rejected instead of
  translated.
- Replace raw-path development fixture writes with SDK-shaped table actions:
  `create`, `createMany`, `updateById`, and `deleteById`.
- Make secret intent declarative through `generated`, `required`, and
  `optional` manifest modes. Generated values are provisioned automatically;
  the CLI exposes only explicit `secret rotate` and secure `secret configure`
  workflows.
- Generate new projects with the stable singleton browser SDK and an empty
  declarative secret map.

## 2.0.0

- Make manifest schema 2 the only application contract. Projects now use
  `runtime.sdk`, `files.access`, and Function `access`; schema-1 fields fail
  with focused migration errors instead of being preserved or translated.
- Vendor OpenCloud SDK 1.0.0 and generate apps that import the stable
  `opencloud` singleton from `/_opencloud/sdk.js`.
- Replace deployment and draft response aliases with the canonical
  `sdkVersion` and `artifactFiles` fields, and expose the exact development
  capability contract.
- Generate a working SDK-connected starter with Files enabled and make
  `app sdk-inspect` report only the stable SDK module and declarations paths.
- Remove the partial local smoke, Chromium, session, and runtime-contract
  verification commands. `app verify` is now the single authoritative release
  gate.

## 1.0.0

- Add reusable account login through an explicit browser approval flow with
  `login`, `auth status`, and `logout`; no localhost callback, pasted code, or
  copied credential is required.
- Store rotating account credentials in the operating-system keyring with a
  protected per-user file fallback.
- Add `app create` and `app connect` so one account login can select and work
  across multiple app workspaces using renewable app-scoped credentials.
- Keep non-secret workspace bindings separate from protected credentials and
  retain legacy email onboarding as a compatibility path.
- Add source/artifact checkpoint evidence, runtime-aware SDK warnings, richer
  verification coverage, owner launch URLs, and refreshable typed API tokens.
- Move canonical CLI ownership entirely to this public repository.

## 0.6.1

- Negotiate development-session capabilities with the control plane instead
  of requiring one hard-coded capability vector.
- Accept boolean development capability values so a newly enabled platform
  capability cannot turn a successful response into a client-side schema
  failure.

## 0.6.0

- Add `doctor` with redacted session, endpoint, CLI, and deployed-platform diagnostics.
- Discover the nearest protected session file from nested source directories.
- Add bounded isolated fixture writes with `app dev data`.
- Add durable verification history and redacted exports with `app dev receipts` and `app dev evidence`.
- Surface undeclared conventional migration and Function entrypoint warnings during local validation, dev sync, and deployment.
- Make `app dev promote` follow deployment, run feature-aware production verification, report the live URL, and clean up dev only after success.

## 0.5.0

- Add isolated app development sessions with stable preview URLs, migration-replayed dummy databases, immutable revisions, and correlated diagnostics.
- Add `app dev start|sync|status|request|invoke|requests|verify|promote|stop`.
- Require successful explicit invocation of every dormant development Function before exact-revision verification.
- Promote only the verified receipt and refuse stale source, migration, or production-base revisions.
- Vendor the public dev-environment API contracts and bundler safeguards for the reserved `.opencloud` runtime directory.

## 0.4.0

- Add `agent-feed` for the stable, bounded app health, signal, alert, and
  recent-event contract.
- Add `alert-rule list|put|delete` for app-scoped fixed-window custom metric
  alert rules.
- Vendor the JavaScript SDK 0.2.2 custom counter/gauge contract and the updated
  control-plane/OpenAPI operation registry.

## 0.3.0

- Converge terminal deployment on the canonical control-plane registry,
  generated OpenAPI contract, shared typed client, and shared deterministic
  bundler.
- Add server-hosted source drafts with revision and base-hash guards,
  authoritative validation, exact digest matching, and validated-draft deploy.
- Add durable `app verify` with server-side HTTPS, SDK-pin, health, and
  Chromium verification.
- Support multiple apps from a provisional 24-hour account and automatic
  pause/resume after email expiry/verification.
- Add server-generated secrets and one-time browser entry links; remove
  plaintext secret setting from the CLI.
- Remove unsupported archive, unarchive, and restart commands from the
  canonical CLI surface.

## 0.2.1

- Make `opencloud.ai` the default hosted OpenCloud API and documentation
  domain.
- Keep existing explicit API URLs and saved sessions compatible with the
  previous domain during the hosted-service migration.

## 0.2.0

- Add zero-copy passwordless agent onboarding for new OpenCloud users and
  projects.
- Generate readable collision-resistant app addresses on the server.
- Gate existing-email requests on explicit 24-hour email confirmation.
- Store app-scoped credentials and completion secrets in an ignored mode-0600
  workspace session file instead of printing them.
- Preserve the onboarding idempotency key locally so failed requests retry
  without creating duplicate users or projects.
- Infer `init --app-id` from the onboarded workspace.

## 0.1.0

- First standalone OpenCloud CLI release.
- Build deterministic application bundles.
- Deploy and follow durable operations.
- Inspect applications, releases, logs, metrics, usage, secrets, cron, and
  backups.
- Run edge smoke, UI, session, and feature-aware runtime verification.
