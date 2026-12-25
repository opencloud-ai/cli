# OpenCloud CLI

The public, versioned command-line client for building, validating, deploying,
and verifying applications on [OpenCloud](https://opencloud.ai).

This repository is the sole editable source for the application CLI. The
platform repository consumes exact published releases.

The CLI is intended for coding agents and humans with a terminal. A
browser-only chat that cannot run Node.js and shell commands can prepare an
offline source bundle, but cannot connect to or deploy through OpenCloud.

## Install a pinned release

OpenCloud application skills pin an exact CLI release. To install `v3.33.1` in
an isolated task directory:

```bash
OPENCLOUD_CLI_VERSION="v3.33.1"
OPENCLOUD_CLI_PACKAGE="opencloud-cli-3.33.1.tgz"
OPENCLOUD_CLI_DIR="$(mktemp -d)"

curl -fsSLo "$OPENCLOUD_CLI_DIR/$OPENCLOUD_CLI_PACKAGE" \
  "https://github.com/opencloud-ai/cli/releases/download/$OPENCLOUD_CLI_VERSION/$OPENCLOUD_CLI_PACKAGE"
curl -fsSLo "$OPENCLOUD_CLI_DIR/checksums.txt" \
  "https://github.com/opencloud-ai/cli/releases/download/$OPENCLOUD_CLI_VERSION/checksums.txt"

(
  cd "$OPENCLOUD_CLI_DIR"
  sha256sum --check --ignore-missing checksums.txt
  npm install --ignore-scripts --no-audit --no-fund \
    "./$OPENCLOUD_CLI_PACKAGE"
)

OPENCLOUD_CLI="$OPENCLOUD_CLI_DIR/node_modules/.bin/opencloud"
"$OPENCLOUD_CLI" --version
```

## Installation wrappers

An installation's own installer can run the CLI through a wrapper with its own
command, such as `sprout`. Besides `OPENCLOUD_API_URL`, the wrapper sets the
names people see:

```bash
export OPENCLOUD_CLI_PRODUCT_NAME="Sprout"
export OPENCLOUD_CLI_COMMAND="sprout"
```

Help, status lines, and the CLI's sentences in JSON output, such as the
`message` and `hint` of structured errors and `next` steps, then name that
product and command, as in `Run sprout login.` Nothing a program reads
changes: field names, error codes, API data, `OPENCLOUD_*` variables,
`.opencloud` files, the credential service, and error reports keep OpenCloud's
names. The product name takes 1–40 letters, digits, spaces, dots, or hyphens,
starting with a letter or digit; the command takes a lowercase letter and up
to 31 more lowercase letters, digits, or hyphens. An invalid value is ignored.

## Account login and workspace connection

Sign in to an existing account through an explicit browser approval, then
select an app and connect its source directory:

```bash
"$OPENCLOUD_CLI" auth status
"$OPENCLOUD_CLI" login
"$OPENCLOUD_CLI" whoami
"$OPENCLOUD_CLI" app list
cd /absolute/path/to/app
"$OPENCLOUD_CLI" app connect "$APP_ID"
"$OPENCLOUD_CLI" doctor
```

`login` prints and opens a short-lived HTTPS approval page. The user signs in
with a one-time email link or configured password and explicitly allows the
CLI. It does not start a localhost callback or ask anyone to paste a code,
email link, cookie, password, or token. Use `login --no-browser` when the
terminal cannot open a browser, or `login --force` to replace an unusable
stored login.

`auth status` and `login` name the signed-in person in `user`: their ID,
email, and display name. `whoami` reports who the CLI acts as, how its
credential was obtained (`credential.kind`), and where the CLI found it
(`credential.source`). It uses an explicit `--token` or `OPENCLOUD_TOKEN`
first, then the account login, the directory's app credential, and a hosted
Agent session. An app credential acts for the person who created it, and the
hosted Agent for the person who delegated to it. Check `user` before
creating or changing apps, and run `login --force` to sign in as someone else.
An OpenCloud installation that does not report identities yet returns
`user: null` with a `userUnavailable` reason, and `whoami` fails.

The 15-minute account access token and rotating 30-day refresh token are stored
in the operating-system credential service under `ai.opencloud.cli`. A
headless environment without a usable keyring falls back to a mode-`0600`
per-user credential file under the normal OpenCloud configuration directory.
Never inspect, print, copy, upload, or commit either credential backend.

The account credential can list, inspect, and create apps, but it cannot build
or deploy them. From any folder, it also reads an app's deployments and
operations (`deployment list`, `deployment get`, `operation get`, `operation
list`) from the app ID alone. Container, log and metric reads and every change
need the app's own connection, because OpenCloud grants an account login only
the `app:read` scope; in a folder that isn't connected, those commands fail
with `WORKSPACE_NOT_CONNECTED` and say so. `app connect` writes only a non-secret `.opencloud/app.json`
binding and stores a separate renewable 24-hour app credential in the protected
backend. This lets later terminal sessions reuse the account login and lets one
user work safely across multiple app directories.

`app create` runs before an app-scoped recovery journal exists, so it requires
a caller-stable `--idempotency-key`; reuse that key only for retries of the
same create request. `app connect` is an unkeyed credential exchange. If its
response is lost before protected storage completes, the bounded 24-hour
credential may remain orphaned until expiry and rerunning connect mints a
replacement.

```bash
# Inspect workspaces and optionally pin a default for this API URL:
"$OPENCLOUD_CLI" workspace list
"$OPENCLOUD_CLI" workspace use "$WORKSPACE_ID"
"$OPENCLOUD_CLI" workspace current

# Only when the requested app does not already exist:
"$OPENCLOUD_CLI" app create \
  --name "Family tasks" \
  --workspace "$WORKSPACE_ID" \
  --visibility private \
  --idempotency-key "$IDEMPOTENCY_KEY"

# Revoke the login family and derived workspace credentials:
"$OPENCLOUD_CLI" logout
```

## Passwordless project onboarding

For a new project, agents can request passwordless onboarding directly. For an
existing account, use `login` and `app connect`.

Give the CLI the user's email and agreed project title:

```bash
"$OPENCLOUD_CLI" onboard \
  --email person@example.com \
  --name "Family tasks" \
  --visibility private
```

OpenCloud selects the app address from the title and adds a six-character
random suffix.

- A new email gets a provisional account, project, and 24-hour app credential
  immediately. The user confirms the OpenCloud email within 24 hours.
- An existing email gets no credential until its owner confirms the emailed
  request. Then run `"$OPENCLOUD_CLI" onboard-complete`.

The CLI stores the short-lived secret in `.opencloud/session.json`, creates a
protective `.gitignore`, and forces mode `0600`. Never read, print, copy, or
commit that session file. Commands use it automatically:

```bash
"$OPENCLOUD_CLI" app list
"$OPENCLOUD_CLI" app get "$APP_ID"
"$OPENCLOUD_CLI" doctor
"$OPENCLOUD_CLI" init /absolute/path/to/app
"$OPENCLOUD_CLI" artifact-check /absolute/path/to/app \
  --expect-app-id "$APP_ID" \
  --max-files 4
"$OPENCLOUD_CLI" validate /absolute/path/to/app
"$OPENCLOUD_CLI" deploy /absolute/path/to/app
"$OPENCLOUD_CLI" app verify "$APP_ID"
```

`deploy` uses the canonical server draft, file-change, validation, and
deployment contract. It refuses deployment when the local and server bundle
digests differ. Once the release is live, `deploy` (like `deployment
rollback`) runs OpenCloud's production verification and prints it as
`verification`: a worker starts only after the switch, so this is what says
whether the release runs. A failed verification exits non-zero with
`VERIFICATION_FAILED`, its code (such as `COMPUTE_CRASH_LOOP`) and reason,
and a hint naming the logs, `app verify` and the rollback; the release stays
live. `--no-verify` skips it. Verification has its own `--timeout`, counted
from when it starts; one still running then fails with
`OPERATION_WAIT_TIMEOUT`, and the same command run again (the hint gives it
with its idempotency key) rejoins it and records the release in
`.opencloud/base.json`. A deploy interrupted after it was sent (a lost reply,
a killed process) is followed, not sent again, when the same command runs
again. For normal agent work, prefer the isolated development and
verified-promotion flow below.

New projects use manifest schema 3 and omit a top-level release version;
OpenCloud assigns that version while promoting the immutable artifact. Pass
`init --version <legacy-version>` only when intentionally creating a
schema-2-compatible source tree.

## Exact-app owner operations

CLI 3.7 provides public command parity for an exact-app owner Agent: app lifecycle
and access changes, source drafts, production data and Function execution,
streamed managed Files, integration bindings, visitors, and durable operation
recovery. Run `opencloud <group> --help` for the bounded command contract.

Mutation commands that return an operation follow it to terminal success by
default. Use `--no-follow` to retain the accepted operation immediately, and
recover an interrupted or timed-out wait without repeating the mutation:

```bash
"$OPENCLOUD_CLI" operation get "$OPERATION_ID" --follow \
  --interval 2 --timeout 300
"$OPENCLOUD_CLI" operation list "$APP_ID" --limit 50
```

Every app-owner Agent mutation requires one explicit `--idempotency-key`.
Reuse it only for retries of the same intended effect; use a new key for
materially different input. The CLI rejects a missing key before creating a
journal entry or starting a request. A key is 8 through 200 letters, numbers,
dots, colons, underscores, or dashes. Keys are kept in the journal and sent
with each request, so the CLI refuses one that looks like a credential (an
`sk-…` API key, an OpenCloud, Stripe or GitHub token, or a JSON Web Token, by
its real prefix and length) and names the kind without repeating the key.
Every success emits one compact JSON
document; failures emit redacted structured JSON and exit non-zero. `secret set` reads only standard input. `app
credential-create` requires `--token-file`, refuses overwrite, writes the
one-time token with mode `0600`, and never includes it in command output.

Mutations are retained in a protected local recovery journal. Agent runtimes
set `OPENCLOUD_MUTATION_JOURNAL_DIR` to the dedicated persistent Linux mount at
`/workspace/.opencloud/agent-mutations`; the CLI verifies the exact mount,
rejects symlinked components, retains inode-anchored journal directories, and
binds unresolved work to the exact API base, app, runtime root, and credential
family before replay. Human use remains portable and defaults to the nearest
connected workspace, or the protected OpenCloud configuration directory when
no workspace exists. All development start/sync/promote/stop workflows also
share one stale-recoverable cross-process lock so a completed stop cannot race
with a late state write. Journal files contain only opaque digests, idempotency
keys, and server coordinates—never credentials, request bodies, email
addresses, secret fingerprints, bearer URLs, or absolute source paths. The
journal guarantee applies to exact-app mutations. Account OAuth,
passwordless legacy onboarding, app creation, and app connection are separately
audited authority/bootstrap boundaries with the recovery limits described
above.

While a journaled request is unresolved, a different request for the same
target fails with `MUTATION_IN_PROGRESS`. Its `pending` field names the
unresolved request (command, idempotency key, state and server coordinates),
and its `hint` gives the exact command that resumes it with that same key, a
command that shows what it did, and how to send a separate request instead.
An `--idempotency-key` that already names a different request, finished or
not, fails with `IDEMPOTENCY_KEY_REUSED` instead. Waiting never clears it, so
it is not retryable: send the new request with a new key.
A key the journal generated, passed back with `--idempotency-key`, resumes
that same entry; it never starts a second one under the same key. Unknown
outcomes (`DEV_APPLY_OUTCOME_UNKNOWN`, `MUTATION_OUTCOME_UNKNOWN`) carry the
same `pending` field and say what to check before deciding on a new key.
`DEPLOY_OUTCOME_UNKNOWN` (OpenCloud deployed the draft but wouldn't say which
release that made) holds back only the same source: a deploy of changed
source is sent as usual, and the same source again needs a new key.

Where OpenCloud advertises `contracts.pinnedDraftValidation` in `/version`,
validation is pinned to the uploaded draft revision and waited for with short
requests. An OpenCloud without it (2.35.x and older) gets 3.20's requests: no
revision, up to nine minutes for a frontend build, and `FRONTEND_BUILD_BUSY`
validated again on the same revision. A result for another revision there
means the draft changed meanwhile and fails with `DRAFT_REVISION_CHANGED`.

Validation is never an unknown outcome: validating the same draft revision
again joins OpenCloud's run for it. When `deploy` or `app dev start` or `sync`
stops waiting without a result (a lost reply, a proxy's error, or
`DRAFT_VALIDATION_WAIT_TIMEOUT` after the waiting budget, at least 90
seconds), its entry is settled and holds nothing back: the same command with the
same input rejoins that validation, in a fresh window if the last one has
passed, and a changed request starts afresh. Ctrl-C while waiting settles the
entry the same way and exits 130 with `VALIDATION_INTERRUPTED`; a command
killed outright leaves its validation to the same command, which sends it
again. When a rejoined draft no longer matches (edited elsewhere), the kept
validation is dropped and the source applied again; a draft deployed or
discarded elsewhere fails with `DRAFT_NOT_OPEN` and the next run starts from
a new draft. `APP_LOCK_BUSY` started nothing, so it is sent again while the
window lasts. A container command or registry change
that OpenCloud refused with its own code, not retryable, holds nothing, so a
corrected request is sent; so is a deploy after `ARTIFACT_MISMATCH`.

The provisional account may create multiple apps during its 24-hour window.
If the email remains unverified when that window ends, OpenCloud pauses every
linked app, function, and cron schedule while preserving data and releases.
Email verification resumes them.

Declare secret intent in `opencloud.yaml`; values never cross the terminal
transcript:

```yaml
secrets:
  SESSION_KEY: generated
  PAYMENT_API_KEY: required
  ORGANIZATION_LABEL: optional
```

Generated values are provisioned automatically. Use these commands only to
rotate a generated value or securely configure a required/optional value:

```bash
"$OPENCLOUD_CLI" secret rotate "$APP_ID" SESSION_KEY
"$OPENCLOUD_CLI" secret configure "$APP_ID" PAYMENT_API_KEY
```

Rotation never returns the generated value. Configuration returns a one-time
browser URL where the owner enters a value directly into OpenCloud.

Existing installations can still supply `OPENCLOUD_API_URL` and
`OPENCLOUD_TOKEN` explicitly.

See the [OpenCloud CLI reference](https://docs.opencloud.ai/reference/cli) and
[agent guide](https://docs.opencloud.ai/getting-started/agents).

## Isolated development environments

Use the stable capability preview and isolated migration-replayed database before changing production:

```bash
"$OPENCLOUD_CLI" app dev start .
"$OPENCLOUD_CLI" app dev sync .
"$OPENCLOUD_CLI" app dev request . /
"$OPENCLOUD_CLI" app dev data . items create \
  --values '{"title":"Preview item"}'
"$OPENCLOUD_CLI" app dev data . items updateById \
  --id "$ITEM_ID" --values '{"title":"Updated preview item"}'
"$OPENCLOUD_CLI" app dev email inject . \
  --to support --from customer@example.test \
  --subject "Test request" --text "Please acknowledge this message."
"$OPENCLOUD_CLI" app dev email list .
"$OPENCLOUD_CLI" app dev email get . "$MESSAGE_ID"
"$OPENCLOUD_CLI" app dev notifications list .
"$OPENCLOUD_CLI" app dev invoke . function-name --body '{"example":true}'
"$OPENCLOUD_CLI" app dev requests .
"$OPENCLOUD_CLI" app dev verify . --parallelism 5 \
  --idempotency-key "$VERIFY_IDEMPOTENCY_KEY"
"$OPENCLOUD_CLI" app dev promote . \
  --idempotency-key "$PROMOTE_IDEMPOTENCY_KEY"
"$OPENCLOUD_CLI" app dev receipts .
"$OPENCLOUD_CLI" app dev evidence .
```

`app dev start` returns `session.browserPreviewUrl`, and `app dev status`
returns the same owner/builder review link as top-level `browserPreviewUrl`.
Give that URL to a human reviewer: it opens the isolated revision in a
persistent **Development preview — Not live** shell with Full size, Tablet,
Mobile, and Reload controls. Keep the raw `previewUrl` for CLI and agent
inspection; opening it directly in a normal browser may return
`AUTH_REQUIRED`.

`app dev start` saves the session identity in its recovery journal before
applying the validated draft. Development preparation can take up to 15
minutes. Start and sync send one apply request with that allowance; an
interrupted reply is reconciled only by reading the exact session, draft
revision, artifact and production base. Rerunning the same command resumes
those reads within the original deadline and never repeats an apply whose
outcome is unknown. If no matching active revision can be confirmed, the CLI
reports `DEV_APPLY_OUTCOME_UNKNOWN`: check with `app dev status`, whose
`activeRevision.draftRevision` shows whether the apply took effect, and run
the command again with a new `--idempotency-key` only if it did not.

When OpenCloud refuses the apply itself, with a coded 4xx answer or a compute
error such as `COMPUTE_NO_CAPACITY`, nothing was applied: the journal records
the refusal, and running the command again sends a new apply. A gateway error
or a lost reply stays uncertain as above. A start that ends refused, or with
an unknown outcome, keeps its development session in `.opencloud/dev.json`, so
`app dev status`, `containers`, `logs` and `stop` reach it and the next start
retries with that session and draft instead of creating new ones; `app dev
verify` says when the session has no applied revision yet.

A promotion deploys the session's draft, even one whose release then fails,
and a draft can be discarded; either way it takes no more changes. `app dev
start` and `sync` then fail with `DEV_DRAFT_CLOSED`: run `app dev stop`, which
stops that session and clears the folder, then `app dev start`, which begins
a new session from a new draft.

A session that production has overtaken, or that stopped or expired, fails
before any apply is sent with `ACTIVE_DEPLOYMENT_CHANGED` (naming the
session's release and the live one), `DEV_SESSION_STALE`,
`DEV_SESSION_STOPPED` or `DEV_SESSION_EXPIRED`, as OpenCloud itself answers;
run `app dev stop`, then `app dev start`, as the error's `hint` says. Any
error whose OpenCloud answer has `details.suggestedFix` prints it as `hint`,
as an owner-only action refused to a CLI login does
(`OWNER_ACTION_BROWSER_ONLY`). When OpenCloud refuses the input itself,
the error's `details` keep what it should be: the `field`, the values it
`allowed` and their `aliases` (an unknown log surface), or each refused field
with its `code` and `message` in `fields` (`invalid_request`).

Development data is isolated from production and uses dummy records. Auth,
Files, Functions, and background jobs are available; Realtime and cron are not. Manifest-
generated secrets receive isolated synthetic development values, while owner-
configured required values remain unavailable and optional values may be
absent. Web Push deliveries are captured for inspection with
`app dev notifications list` instead of contacting browser push services.
Ordinary Functions imported from `@opencloud/server` remain dormant
until `app dev invoke` or a deliberate preview interaction calls them. A
Function enqueue wakes its declared system consumer in the same isolated
namespace. Exact-revision verification requires every declared Function to be
successfully exercised through its intended path and automatically runs
`tests/opencloud.e2e.js` when present (optional, but strongly recommended for
persisted data, auth/RLS, Functions, and visitor workflows). When included, the
conventional test source stays outside `frontend.directory`, is included in the
deterministic artifact, and must use only the bounded `@opencloud/test` UI
fixtures.

`app dev promote` is the completion path: it deploys only the verified receipt,
follows the durable production operation, runs feature-aware production
verification, prints the live HTTPS URL, and removes the dev environment only
after success. If deployment or verification fails, dev remains available for
repair.

`app dev verify --timeout <seconds>` controls both the verification HTTP request
and any receipt reconciliation wait (default 900 seconds, range 1–1800).
An interrupted request can continue running on the server; rerun the same
command to reconcile retained evidence before starting another attempt.

## Release source and newer releases

On a platform that keeps release source, every draft upload carries the whole
working tree, so each release can be recovered as source. The CLI honours
`.gitignore` files and never uploads `.git`, `node_modules`, `.opencloud`, or
`.env*`.

The app's admins can download that source, so `deploy`, `app dev start`, and
`app dev sync` name the uploaded files that are not part of the app, such as a
spreadsheet left in the folder, on standard error:

```text
Also kept with the app's source, which its admins can download (not part of the app): sales-2026.csv. Add files you want to keep private to .gitignore.
```

The note names up to ten files, those at the top of the folder first. Their
JSON results add `sourceOnlyFiles` (up to 100 paths, in the same order) and
`sourceOnlyFileCount`; both are absent when only the bundle is uploaded.

After a successful `deploy`, `app dev promote`, or `pull`, the CLI records the
release a working copy is based on in `.opencloud/base.json`. The next
`deploy` or `app dev start` sends it. If someone has released since, OpenCloud
refuses with `ACTIVE_DEPLOYMENT_CHANGED` and names the latest release, and the
error's `hint` gives the exact command for this copy. After a rollback (the
copy's base was rolled back), `pull <dir> --deployment <live-release> --merged`
records the live release as the base without changing files. After someone
else's newer release, update the copy and reapply your change. Either way you
can pass `--force` to replace that release deliberately:

```bash
"$OPENCLOUD_CLI" pull "$APP_DIR"
"$OPENCLOUD_CLI" pull "$NEW_DIR" --app "$APP_ID" --deployment "$DEPLOYMENT_ID"
```

`pull` downloads the live release, or the one named by `--deployment`, using
the directory's connection or your account login, so a new directory needs no
`app connect` first. An untouched copy fast-forwards and drops files the release removed. Local
changes the release would overwrite are refused unless `--force`. A release
without recorded source falls back to its artifact and never removes files.

When the newer release conflicts with your edits, pull it into a separate
directory, merge its changes into your copy, and record that your copy now
includes it. `--merged` changes no files; it needs the exact release you
merged, so a release that lands meanwhile is still caught by the next deploy:

```bash
"$OPENCLOUD_CLI" pull "$MERGE_DIR" --app "$APP_ID" --deployment "$DEPLOYMENT_ID"
# merge $MERGE_DIR into $APP_DIR, then:
"$OPENCLOUD_CLI" pull "$APP_DIR" --deployment "$DEPLOYMENT_ID" --merged
"$OPENCLOUD_CLI" deploy "$APP_DIR"
```

## Frontends OpenCloud builds

A manifest can ask OpenCloud to build the frontend during validation:

```yaml
frontend:
  directory: frontend/dist
  spa: true
  build:
    script: build
```

OpenCloud runs `npm ci` from the committed `package-lock.json` (without
lifecycle scripts) and then `npm run build` in an isolated sandbox. The CLI
does not need, and never uploads, `frontend/dist`; build errors appear as
validation errors with the end of the build log. The server's validated
artifact digest identifies the release, so it differs from the local
`validate` digest.

## Application email

Inspect retained production message metadata with cursor, alias, direction,
and date filters, then fetch one authorized message's normalized text/HTML,
safe headers, and attachment metadata:

```bash
"$OPENCLOUD_CLI" app email list "$APP_ID" \
  --alias support --direction inbound --limit 25
"$OPENCLOUD_CLI" app email get "$APP_ID" "$MESSAGE_ID"
```

Pass the returned `nextCursor` back through `--cursor` for the next page. Raw
MIME and attachment bytes are never returned. Development Function sends are
captured instead of delivered; `app dev email inject` accepts only reserved
`.test` sender and Reply-To addresses, and body/attachment file paths resolve
relative to the app directory.

## Organisation-built integrations

Apps can use integrations that other apps in the same organisation publish with
`provides.integration`. List the contracts this app may use, then declare a
`provider: custom` slot with only the capabilities it needs:

```bash
"$OPENCLOUD_CLI" integration custom-list "$APP_ID"
```

```yaml
integrations:
  crm:
    provider: custom
    integration: acme-crm
    account: app
    capabilities: [contacts.read]
    events:
      function: on-contact
      types: [contact.created]
```

Consumer slots need runtime SDK 2.2.0 or later; the 2.9.0 default qualifies. A
provider contract that declares `sync`, `webhook`, or `events` must pin SDK
2.6.0 or later (the 2.9.0 default qualifies). Local validation checks both
shapes before development or deployment.
Integration sharing is evaluated for a person, so `integration custom-list`
uses the signed-in account or app-owner session rather than a workspace app
credential.

Development returns each operation's declared fake output. Switch one
app-account slot to live only to confirm real behaviour, prefer reads, and
switch back to fake; live calls use the app's production binding and are
audited. `calling_user` slots and verification sandboxes always stay fake:

```bash
"$OPENCLOUD_CLI" app dev integration list .
"$OPENCLOUD_CLI" app dev integration mode . crm live \
  --idempotency-key "$LIVE_IDEMPOTENCY_KEY"
"$OPENCLOUD_CLI" app dev integration mode . crm fake \
  --idempotency-key "$FAKE_IDEMPOTENCY_KEY"
```

Production events never reach development. Test a slot's `events.function`
with a synthetic event of a type the provider declares. Omit `--data` to use
the provider's fake payload, or pass an object with `--data` or `--data-file`
(relative to the app directory); reuse `--id` to test duplicate delivery:

```bash
"$OPENCLOUD_CLI" app dev integration inject . crm \
  --type contact.created --data '{"contactId":"c_1"}' \
  --idempotency-key "$EVENT_IDEMPOTENCY_KEY"
```

Every injection sends the required `Idempotency-Key`: the explicit key, or the
journal's stable key during interactive use, so a retry cannot run the handler
twice.

A provider app tests its own operation, sync, and webhook Functions with a test
connection. Choose an eligible connection shown by `app dev integration list`,
preferably a sandbox, and clear it when finished. Eligibility and selection are
evaluated for the person behind the credential:

```bash
"$OPENCLOUD_CLI" app dev integration test-connection . "$CONNECTION_ID" \
  --idempotency-key "$SELECT_IDEMPOTENCY_KEY"
"$OPENCLOUD_CLI" app dev integration test-connection . --clear \
  --idempotency-key "$CLEAR_IDEMPOTENCY_KEY"
```

Inspect recent production event deliveries, attempts, and the last error;
event payloads are not returned:

```bash
"$OPENCLOUD_CLI" integration events "$APP_ID" --limit 25
```

Connecting accounts, entering credential values, OAuth sign-in, and running a
connection's sync now remain human browser actions in OpenCloud. The CLI never
receives connection credentials.

## Web Push notifications

Read retained production history with `app notifications list <app-id>` and
inspect a payload with `app notifications get <app-id> <message-id>`. Listing
supports `--cursor`, `--limit` (1–200), `--user-id`, `--status`, `--from`, and
`--to`. Supply the same filters and limit when continuing with `nextCursor`.
History is retained for 30 days. `accepted` means provider acceptance, not
device receipt, display, or engagement. Results omit subscription and provider
target identifiers. These commands do not send notifications.

For paginated durable operations, use
`operation list <app-id> --page --limit 50 --type deploy --state succeeded`.
Continue with `--cursor <nextCursor>` and the same filters and limit. Page
results contain `asOf`, `operations`, and `nextCursor`. Without `--page`,
`--cursor`, `--type`, or `--state`, the original array result is preserved.

Declare `notifications.webPush: true` with runtime SDK `2.1.0`, then use
`opencloud.notifications.status()`, `.subscribe()`, and `.unsubscribe()` in the
frontend. Subscribing must follow a user click or tap. Functions send visible
notifications through their managed `notifications.send()` context; app code
never receives VAPID keys or browser endpoints.

The optional manifest `notifications.icon` is the app-wide fallback. A Function
may override it per message, and OpenCloud uses its own logo if neither is
provided. Browsers may apply platform-specific presentation rules; iOS and
iPadOS currently display the installed web app icon instead of the per-message
Web Push icon.

## Background jobs

Inspect retained production queue depth, per-queue policy and outcomes, or one
job's safe execution metadata:

```bash
"$OPENCLOUD_CLI" jobs list "$APP_ID" --limit 25
"$OPENCLOUD_CLI" jobs list "$APP_ID" \
  --queue reminder-delivery --state dead_lettered \
  --from 2026-08-18T09:00:00Z --to 2026-08-18T17:00:00Z
"$OPENCLOUD_CLI" jobs get "$APP_ID" "$JOB_ID"
```

`--from` and `--to` are inclusive ISO 8601 creation times and apply to totals,
queue rollups, and history. Pass `nextCursor` back through `--cursor` to
continue history. Successful and failed terminal records are retained for 14
days; active work remains visible until terminal. These commands never return
job payloads, idempotency keys, or enqueuing user identifiers, and intentionally
provide no cancel or redrive action.

## Containers

Container compute requires an installation with compute enabled and a configured
payer. Declare jobs, services, and workers in `opencloud.yaml` using either a
pre-built `image:` or a source-built `build:` (`dockerfile`, optional `context`,
`target`, `args`, `timeoutSeconds`, `noCache`); commands cannot override their
image, resources, or permissions. `opencloud init` and unpinned manifests
default to SDK 2.9.0, whose Functions can call the containers. Explicit SDK
pins remain unchanged; a manifest with containers and a pin older than 2.9.0
gets a `CONTAINERS_NEED_SDK_2_9` warning from `validate` and before uploading,
which names the fix. Where the installation's public `/v1/installation` says it
doesn't run containers (or hosted container image builds for `build:`),
`deploy` and `app dev start` or `sync` fail with `COMPUTE_NOT_OFFERED` before
uploading anything.

```bash
opencloud containers list "$APP_ID"
opencloud containers get "$APP_ID" web
opencloud containers run "$APP_ID" report --input '{"month":"2026-11"}' \
  --idempotency-key report-2026-11
opencloud containers executions "$APP_ID" --workload report
opencloud containers execution "$APP_ID" "$EXECUTION_ID"
opencloud containers cancel "$APP_ID" "$EXECUTION_ID" --idempotency-key cancel-report-2026-11
opencloud containers pause "$APP_ID" web --generation 3
opencloud containers resume "$APP_ID" web --generation 4
opencloud containers restart "$APP_ID" web --generation 5
opencloud containers scale "$APP_ID" consumer --generation 2 --replicas 3
opencloud containers events "$APP_ID" web --limit 50
```

`run` returns durable acceptance, followed by execution status and independently
reported completion delivery. After a lost reply, repeat the same input and key
to recover that execution. An unknown process outcome is never permission to
repeat its effects. A deploy or rollback OpenCloud compensated (a new
container that never became ready, or exited) fails with `OPERATION_FAILED`,
and its error names the release in `deploymentId` and its own failure in
`deploymentError` (code, message and details such as `exitCode`), with a
`hint` giving the `logs --page --surface container` command for that window;
the release that was live keeps serving. Control commands require the generation from `get`; scaling
applies only to workers and resets at the next deployment. `pause`, `resume`,
`restart` and `scale` answer with `workloadName`, the new `generation` and
`acceptedAt`. The change is already saved when the command answers, so there is
no operation to follow: watch its effect in `get` and `events`, and give the
returned `generation` to the next control command. Usage includes exact decimal
costs, integer quantities, and pending evidence.

Every workload command also exists under `app dev containers`, taking a local
directory in place of the app ID. It uses that directory's saved session:

```bash
opencloud app dev containers run ./app report --input '{}' --idempotency-key dev-report-1
opencloud app dev containers get ./app web
opencloud app dev logs ./app --workload web
opencloud logs "$APP_ID" --workload web --page
opencloud agent-feed "$APP_ID" --contract-version 2
```

Log pages expose source freshness and explicit gaps. Continue a cursor with
exactly the same filters, `--from`, `--to`, and limit. `logs` without
`--page` or any compute filter retains its legacy response; `app dev logs`
always returns a page and accepts `--page` for symmetry. Feed v1 stays the default.
`--surface` selects where lines came from: `function` (the app's Functions),
`container`, `http` (the edge), `ai` (the AI gateway) or `platform`;
`functions` and `containers` work too, `page`, `rest` and `storage` select
`http`, and `runtime` is the older name for `function` and the only one an
OpenCloud release from before these names knows. Each is sent as typed, never
mapped to another name, and OpenCloud decides; where containers don't run it
refuses `container`. `realtime` and `cron` name lines of two surfaces, so
they fail with `LOG_SURFACE_UNKNOWN` and both surfaces in `details.use`, as
any other value does, before a request is sent.

Registry connections belong to one app and one exact host. They authorize
trusted image fetching; containers never receive the credential:

```bash
opencloud containers registry create "$APP_ID" --name Images --host registry.example \
  --username reader --password-stdin --idempotency-key registry-images-1 < registry-password.txt
opencloud containers registry list "$APP_ID"
opencloud containers registry remove "$APP_ID" "$CONNECTION_ID"
```

The password is read only from standard input. The local mutation journal
keeps a digest of the registry's name, host and username but nothing derived
from the password, and error reports never include it.

`compute settings`, `compute prices`, and `compute usage --from <iso> --to <iso>`
use your stored account login and current payer authority. App tokens and Agent
runtime credentials cannot run these commands. Use the browser for payer
consent and budget changes. The CLI does not change a budget when resuming work.

## Agent Feed and alert rules

Read the stable app health, signal, alert, and recent-event contract without
depending on internal Prometheus, Loki, or Grafana APIs. `agent-feed` prints
OpenCloud's answer as received, so values a newer platform adds appear as they
are; `--contract-version 2` adds container sources:

```bash
"$OPENCLOUD_CLI" agent-feed "$APP_ID"
"$OPENCLOUD_CLI" alert-rule list "$APP_ID"
"$OPENCLOUD_CLI" alert-rule put "$APP_ID" too-many-overdue \
  --name "Too many overdue tasks" \
  --metric overdue_tasks \
  --aggregation latest \
  --operator gt \
  --threshold 10 \
  --window 15m
```

Custom metrics and rules are bounded platform contracts. Alerts inform an
agent; they do not authorize automatic rollback or destructive repair.

`metrics` reads a metric's production series, one value per step (60 seconds
by default). A metric the app records itself, from a container's
`recordMetric` or the browser SDK, is read by the name the Agent Feed shows,
`custom.<name>`; a name without `custom.` is always one of the platform's own
series, even when the app declares a metric of that name. `--aggregation rate`
gives a counter's increments per second, or a gauge's change per second from
one step to the next:

```bash
"$OPENCLOUD_CLI" metrics "$APP_ID" --metric custom.backlog_depth --aggregation max
```

The answer keeps Prometheus's matrix shape: `data.result` holds one series per
label set, each with `metric` (its labels) and `values`, a list of
`[unix seconds, "value"]` points, at most one per step at the step's start. A
step is `--step` seconds, or longer when a long window would need too many
points.

On an installation without containers, OpenCloud refuses `custom.` names.

## Verification

`app request` sends one request to the live app's canonical address through
the edge and prints its status, type, size and digest; it never retries. It is
signed out unless it is given an app access token, and the response body is
printed only with `--show-body`: its first 64 KiB, cut at a whole character.
The response is read as it arrives, so its size and digest cover all of its
raw bytes without holding it in memory. Any method a route accepts can
be sent, with `--body` or `--body-file` and `--content-type` (application/json
when the body is JSON, otherwise text/plain).

To test a private app's routes, Functions or container services from a
script, the app's owner approves an app access token in the browser
(`opencloud app access-token request "$APP_ID" --name "Route tests"` prints the
approval link) and keeps the revealed `oc_app_…` value wherever they keep
secrets. Set an environment variable from there, never on a command line, and
name it with `--access-token-env`; the request then acts as the owner, as
OpenCloud does for any program the owner gives that token:

```bash
opencloud app request "$APP_ID" /render --method POST \
  --content-type text/markdown --body '# Hello' \
  --access-token-env ROUTE_TEST_TOKEN --show-body
```

The CLI reads the token only from that variable, sends it only to the app's
own HTTPS address, and never prints, stores or reports it; output says
`"credential": "app_access_token"`. With `OPENCLOUD_EDGE_URL` set, which sends
requests to another host, a request with a token fails with
`ACCESS_TOKEN_DESTINATION_REFUSED` before anything is sent. It accepts only `oc_app_` tokens, which
work on deployed app hosts, not development previews, and never authorize
control-plane commands. Revoke a token with `app access-token revoke`.

Installation-managed runtimes can set `OPENCLOUD_PUBLIC_EDGE_HOST` to route
`app request` through a local public-edge bridge when public-address loopback
is unavailable. This changes address resolution only: the canonical HTTP Host,
TLS server name, and certificate checks remain active. It cannot be combined
with the separate `OPENCLOUD_EDGE_URL` test adapter.

`app verify` is the authoritative durable release gate. OpenCloud runs health,
exact runtime metadata, SDK-pin, HTTPS, Chromium diagnostics, and the
app-declared interaction contract on the server:

```bash
"$OPENCLOUD_CLI" app verify "$APP_ID"
```

CLI v3 has one release-verification command. The former local smoke, Chromium,
session, and verification-contract commands were removed so agents cannot
mistake a partial diagnostic for the authoritative gate.

## Custom domains and routes

Owners can configure one hostname per app, including an apex domain such as
`example.com` or a subdomain such as `app.example.com`:

```bash
opencloud app domain add APP_ID example.com
opencloud app domain get APP_ID
opencloud app domain check APP_ID
opencloud app domain remove APP_ID
```

Add returns the installation's exact TXT ownership challenge and traffic DNS
instructions. Configure those records, then run check to refresh verification and
HTTPS status. Cloudflare proxying may be enabled from the start. Each hostname
must be configured separately. Mutations use the normal persistent retry journal;
`--idempotency-key` overrides its stable key when needed. Read with get to inspect
status without starting a new check.

From a terminal, OpenCloud accepts domain changes only from the person who
created the app, so these commands use your own account login
(`opencloud login`), even in a connected directory: the directory's app
credential cannot change a domain. Other app admins use App Settings →
Domains. In a connected directory the commands still refuse another app and
another installation's `--api-url`. Their journal is kept with the account
login, not the directory. An explicit `--token` or a hosted Agent session
still takes precedence, and without an account login the directory's
credential is used as before. An installation that does not yet accept the
account login for domain changes refuses it with 403; use App Settings →
Domains there. The journal keeps a refused request, so to try a different
hostname afterwards pass a new `--idempotency-key`.

Schema 3 apps can declare routes alongside Functions and frontend configuration:

```yaml
routes:
  - id: favicon
    path: /favicon.png
    asset: icon.png
    access: public
  - id: apple
    path: /apple-icon.png
    asset: icon.png
    access: public
  - id: pixel
    path: /pixel{.:ext}
    function: pixel
    methods: [GET, HEAD]
```

Assets are regular files relative to `frontend.directory`. Public asset access
allows these icons to load for a private app without exposing other app content.
Function routes require SDK 2.3. Path parameters use `:name`, optional groups use
braces (`/users{/:id}`), and named wildcards use `*path`. Query strings remain
request data: `/pixel.jpg?param1=test123` matches `/pixel.jpg`; do not put the query
string in the route pattern. Existing schema 2 artifacts remain readable.

## Error reports

When a command fails unexpectedly, the CLI sends OpenCloud a short error report
so the problem can be found and fixed, and support can follow up. It reports
CLI errors and crashes, API answers with status 500 or above, requests that got
no answer, and durable operations that failed or whose outcome is unknown.
Outcomes that are yours to resolve are not reported: other API answers
(validation, permission, not found, conflict, limits), usage errors, a missing
or expired login, an invalid manifest, an app that fails OpenCloud's
validation or verification, `--help`, `--version` and `telemetry` commands.

A report contains the command without its values (for example
`app dev start`), the names of the options used, the error's name, code,
message and stack trace, request and operation IDs, the HTTP status, the
connected app's ID, the CLI version, operating system, architecture and runtime,
and whether the CLI ran in CI, a terminal or the hosted Agent. It goes to the
API the command used or is configured for (by default `api.opencloud.ai`) and
is linked to your account when the command has a credential for that API;
otherwise it is anonymous. The CLI never opens the OS credential store just to
send a report. Before sending, it replaces your home directory with `~` and
removes credentials, URL query strings, file excerpts, and argument, option
and environment values from error messages. Reports never include argument or
option values, file contents, source code, environment variables or
credentials.

Sending waits at most 2.5 seconds, is never retried, and never changes a
command's output or exit code. In a terminal, the first report prints a
one-time notice. To turn reports off, or check the setting:

```bash
"$OPENCLOUD_CLI" telemetry disable
"$OPENCLOUD_CLI" telemetry status
```

`OPENCLOUD_TELEMETRY=0` (or `false`, `off`, `no`) turns reports off and `=1`
(or `true`, `on`, `yes`) turns them on, over the saved setting. Any
`DO_NOT_TRACK` value other than `0` turns them off and takes precedence.
`OPENCLOUD_TELEMETRY=log` prints each report to standard error instead of
sending it, so you can see exactly what would be sent.

## Submit and track platform issues

You can submit a platform issue directly from the CLI, receive a unique
positive integer issue number, poll its status, and be notified when it is
resolved:

```bash
"$OPENCLOUD_CLI" issue submit --title "Deploy timed out on build" --details "Steps to reproduce..." --request-id "cli-..."
"$OPENCLOUD_CLI" issue list --status open
"$OPENCLOUD_CLI" issue get 42
"$OPENCLOUD_CLI" issue get 42 --follow --interval 15 --timeout 1800
"$OPENCLOUD_CLI" issue list --unseen
"$OPENCLOUD_CLI" issue ack 42
"$OPENCLOUD_CLI" issue ack --all
```

Issues are strictly isolated to the submitting user (and app/sandbox scope for
app-scoped credentials). Reporters never see internal issues, other users'
issues, or internal triage notes. When you have locally tracked open issues,
subsequent interactive CLI commands check at most once per minute for newly
resolved issues and print a one-line notice to standard error without changing
standard output or exit codes. Set `OPENCLOUD_ISSUE_NOTIFICATIONS=0` to disable
passive terminal notices, or `OPENCLOUD_ISSUE_NOTIFICATIONS=1` to force them on
non-TTY streams.

## Export and import complete apps

These commands require an installation with app portability. Exports contain
the active release's source, artifact, full business database and managed files.
The app needs retained release source and a reviewed `opencloud.portability.json`
declaring user and file references. Limits are 2 GiB compressed and expanded,
and five million total database rows. There are no partial exports.

```bash
opencloud app export create APP_ID --idempotency-key export-move-001
opencloud app export download APP_ID EXPORT_ID --output app.zip
# Sign in to the destination installation before importing.
opencloud app import upload app.zip --idempotency-key upload-move-001
opencloud app import get IMPORT_ID
opencloud app import install IMPORT_ID --name "My app" --mappings users.json --idempotency-key install-move-001
# Review the draft and configure secrets/connections before these explicit actions.
opencloud app import publish IMPORT_ID --idempotency-key publish-move-001
opencloud app portability enable NEW_APP_ID --idempotency-key enable-move-001
```

Set `--api-url` for each installation. Export creation returns a durable operation
whose result includes `exportId`. Upload returns `id` for the import receipt.
`users.json` maps source user UUIDs to confirmed destination user UUIDs; omit it
only when no manual mapping is needed. Each import creates one new private app
and draft, with full production data staged until publication. Development
previews remain isolated. Publication keeps Functions and automatic work held
until the separate enable action. Platform accounts, sharing and provider
permissions are never transferred.

Uploads and downloads stream. Downloads verify size and SHA-256 before saving a
private file, and protect existing output unless `--force` is used. A corrupt
download never replaces existing output. Reuse each action's retry key if its
response is lost; export/publish/enable support `--no-follow` and operation polling.

Use `app import inspect MANIFEST_URL` followed by `app import stage INTENT_ID
--idempotency-key KEY` for a shared example. Use `app import from-export
--source-app APP_ID --export EXPORT_ID --idempotency-key KEY` to clone or move
a completed export directly within the same installation. Use `app import
from-url ZIP_URL --sha256 DIGEST --bytes SIZE --idempotency-key KEY` for a
directly hosted HTTPS package. Keep private packages and signed URLs private. `app export get`,
`app export discard`, `app import discard`, and `app portability get` inspect
or clean up temporary packages and execution holds. Export links and uninstalled
reviews expire after 24 hours; installed drafts retain data until publication
or deletion of the new app.

## Develop

```bash
npm ci
npm test
npm run typecheck
npm run build
npm run test:contract
npm run test:package
node dist/index.cjs --cli-version
```

The release bundle contains the exact OpenCloud manifest contracts and
JavaScript SDK version used by that CLI release. Release tarballs are generated
from tags and accompanied by SHA-256 checksums.
