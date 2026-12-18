#!/usr/bin/env node
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  stat,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Argument, Command, Option } from "commander";
import YAML from "yaml";
import {
  OPEN_CLOUD_FAVICON_DATA_URI,
  OPEN_CLOUD_LOGO_DATA_URI,
  appOperationsPageQuerySchema,
  appDomainAddSchema,
  appImportReviewSchema,
  installAppPackageRequestSchema,
  installationViewSchema,
  portabilityLimits,
  type AckPlatformIssueNotificationsRequest,
  type AgentOnboardingResponse,
  type UserPlatformIssue,
} from "@opencloud/contracts";
import { isExpectedComputeError, unsupportedComputeCapabilities } from "@opencloud/contracts/containers";
import { ApiError, OpenCloudClient } from "./api-client.js";
import { validateDraftWithProgress } from "./draft-validation.js";
import { applyDevRevisionOnce, resumeDevApply } from "./dev-readiness.js";
import { APP_REQUEST_METHODS, requestApp, type AppRequestMethod } from "./app-edge.js";
import {
  withDevStateLock,
  withDevWorkflowLock,
} from "./dev-workflow-lock.js";
import {
  beginDeviceAuthorization,
  completeDeviceAuthorization,
  DEFAULT_API_URL,
  freshAccountCredential,
  normalizeApiUrl,
  openBrowser,
  revokeAccountCredential,
} from "./account-auth.js";
import {
  buildBundle,
  cliBundleWarnings,
  OPEN_CLOUD_E2E_TEST_PATH,
  serializeBundleManifest,
} from "./bundle.js";
import { CredentialStore } from "./credential-store.js";
import { DEFAULT_SDK_VERSION } from "./sdk-version.js";
import {
  lastUsedApiUrl,
  runtimeDescription,
  setCliVersion,
  usedApiCredential,
} from "./cli-http.js";
import {
  ErrorReporter,
  TELEMETRY_SETTINGS_FILE,
  describeInvocation,
  isSourceValidationError,
  resolveReportAuthority,
  type FailureSource,
} from "./error-reports.js";
import { runtimeSessionTokenProvider } from "./runtime-session-token.js";
import { doctorDiagnostics } from "./doctor.js";
import {
  IDENTITY_UNSUPPORTED,
  readIdentity,
  signedInUser,
  type IdentitySource,
} from "./identity.js";
import {
  archiveFileDigests,
  compareValidatedArtifact,
  describeArtifactMismatch,
  type ArtifactComparison,
} from "./artifact-identity.js";
import { devDataRequest, type DevDataAction } from "./dev-data.js";
import {
  collectOption,
  devEmailCaptureLimit,
  devEmailInjectionRequest,
  emailHistoryQuery,
} from "./email.js";
import {
  devIntegrationEventRequest,
  devIntegrationModeRequest,
  devIntegrationTestConnectionRequest,
  integrationEventDeliveriesQuery,
  integrationSlotName,
} from "./integrations.js";
import { backgroundJobPath, backgroundJobsQuery } from "./jobs.js";
import { computeInput, computeJson, computeKey, computeLogBody, computeQuery, controlGeneration, workerReplicas } from "./compute.js";
import {
  IMAGE_BUILD_INLINE_MAX_COMPRESSED_BYTES,
  packImageBuildContext,
  parseImageBuildArgs,
  pollImageBuild,
  runDockerLogin,
} from "./images.js";
import { devNotificationCaptureLimit, notificationHistoryQuery } from "./notifications.js";
import {
  deleteSession,
  loadSession,
  resolveSessionFile,
  saveSession,
  type OpenCloudSession,
} from "./session-store.js";
import {
  connectWorkspace,
  freshWorkspaceCredential,
} from "./workspace-auth.js";
import {
  loadWorkspaceBinding,
  resolveWorkspaceFile,
} from "./workspace-store.js";
import {
  WORKSPACE_PREFERENCES_FILE,
  clearSavedWorkspace,
  fetchAccessibleWorkspaces,
  filterAppsByWorkspace,
  parseWorkspaceId,
  resolveEnvWorkspace,
  resolvePinnedWorkspace,
  savedWorkspaceForApi,
  setSavedWorkspace,
  summarizeWorkspaces,
  type ResolvedWorkspacePin,
} from "./workspace-preference.js";
import type { MutationCommandId } from "./mutation-dispositions.js";
import {
  assertMutationJournalCompatibility,
  releaseContracts,
} from "./mutation-compatibility.js";
import {
  collectSourceTree,
  sha256Hex,
  SOURCE_TREE_MAX_BYTES,
  sourceOnlyFiles,
  sourceOnlyNote,
  sourceOnlyResult,
  sourceTreeDigest,
  type SkippedSourceFile,
} from "./source-tree.js";
import {
  readReleaseBase,
  writeReleaseBase,
} from "./release-base.js";
import { planPull, readReleaseArchive, type ReleaseKind } from "./pull.js";
import {
  MUTATION_JOURNAL_ENV,
  MutationJournal,
  MutationJournalError,
  assertAppOwnerMutationJournalDirectory,
  credentialShape,
  mutationDigest,
  resolveMutationJournalDirectory,
  type MutationIntentSpec,
  type MutationRun,
} from "./mutation-journal.js";
import {
  CliContractError,
  addOperationOptions,
  assertPathAbsent,
  downloadToFile,
  followOperation,
  jsonOption,
  OperationTerminalError,
  OperationWaitTimeoutError,
  operationFrom,
  parseBoundedNumber,
  parseCommaList,
  isDefiniteRefusal,
  parseDecimalInteger,
  persistCredentialToken,
  secretFromStdin,
  structuredCliError,
  type OperationOptions,
} from "./owner-parity.js";
import { callerFailure, isCallerFailure } from "./caller-failure.js";
import { isZodError, issueSummary, readableIssues } from "./readable-issues.js";
import { commandLine, journalHint, notConnectedMessage, shellArgument } from "./guidance.js";
import { hintOf, withHint } from "./cli-contract-error.js";
import { brandCliError, brandText, commandName } from "./brand.js";
import {
  ISSUE_NOTIFICATION_TIMEOUT_MS,
  TRACKED_ISSUES_FILE,
  USER_PLATFORM_ISSUE_LIST_STATUSES,
  buildAckPayload,
  checkAndNotifyResolvedIssues,
  createRefreshingAccountTokenProvider,
  followPlatformIssue,
  isTerminalIssueStatus,
  mapPlatformIssueError,
  parseIssueNumberArg,
  parseOptionalIssueIdempotencyKey,
  recordTrackedIssue,
  removeTrackedIssues,
} from "./platform-issues.js";
import { asksForVersion } from "./version-request.js";

const CLI_VERSION = "3.30.0";
setCliVersion(CLI_VERSION);

const program = new Command()
  .name(commandName())
  .description("Agent- and human-facing client for the OpenCloud control plane")
  .version(CLI_VERSION, "-V, --cli-version", "print the CLI version (also --version or -v)")
  .exitOverride()
  .configureOutput({ writeErr: () => undefined })
  // Descriptions follow the brand before Commander wraps them to the width.
  .configureHelp({ styleDescriptionText: (text) => brandText(text) })
  .addOption(
    new Option("--api-url <url>", "Control-plane API URL").env(
      "OPENCLOUD_API_URL",
    ),
  )
  .addOption(
    new Option("--token <token>", "API or app-scoped agent token").env(
      "OPENCLOUD_TOKEN",
    ),
  )
  .addOption(
    new Option(
      "--workspace <workspace-id>",
      "Target OpenCloud workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)",
    ).env("OPENCLOUD_WORKSPACE"),
  )
  .addOption(
    new Option(
      "--session-file <path>",
      "Secure CLI session file created by onboarding",
    ).env("OPENCLOUD_SESSION_FILE"),
  )
  .addOption(
    new Option(
      "--workspace-file <path>",
      "Non-secret app binding file (defaults to .opencloud/app.json)",
    ).env("OPENCLOUD_WORKSPACE_FILE"),
  );

const credentialStore = new CredentialStore();

/** What an error report may say about the running command; never values. */
const invocation: {
  route: string | null;
  optionNames: readonly string[];
  privateValues: readonly string[];
  /** The last connected directory the command read. */
  workspace: { apiUrl: string; appId: string } | null;
  /** Its values are unknown, so nothing is sent. */
  undescribed: boolean;
} = { route: null, optionNames: [], privateValues: [], workspace: null, undescribed: false };

/**
 * The running command, for guidance printed on this terminal only: its path
 * below the program and its arguments by name. Error reports never use it.
 */
const runningCommand: { route: string[]; args: Map<string, string> } = { route: [], args: new Map() };

program.hook("preAction", (_program, actionCommand) => {
  try {
    Object.assign(invocation, describeInvocation(actionCommand));
  } catch {
    // Report bookkeeping never stops a command.
    invocation.undescribed = true;
  }
  const route: string[] = [];
  for (let current: Command | null = actionCommand; current?.parent; current = current.parent) {
    route.unshift(current.name());
  }
  runningCommand.route = route;
  runningCommand.args = new Map(
    actionCommand.registeredArguments.flatMap((argument, index) => {
      const value: unknown = actionCommand.processedArgs[index];
      return typeof value === "string" ? [[argument.name(), value] as const] : [];
    }),
  );
});

const PASSIVE_ISSUE_CHECK_SKIP_ROOTS = new Set([
  "issue",
  "login",
  "logout",
  "auth",
  "telemetry",
]);

program.hook("postAction", async () => {
  try {
    const rootCommand = runningCommand.route[0];
    if (!rootCommand || PASSIVE_ISSUE_CHECK_SKIP_ROOTS.has(rootCommand)) return;
    const apiUrl = lastUsedApiUrl();
    if (!apiUrl) return;
    const token = usedApiCredential(apiUrl);
    if (!token) return;
    let notificationClient: OpenCloudClient | null = null;
    const getClient = () =>
      (notificationClient ??= new OpenCloudClient({ apiUrl, token }));
    await checkAndNotifyResolvedIssues({
      settingsFile: trackedIssuesFile(),
      apiUrl,
      listUnseen: async () => {
        const page = await getClient().call(
          "listPlatformIssues",
          { query: { status: "all", unseen: "true", limit: 20 } },
          { timeoutMs: ISSUE_NOTIFICATION_TIMEOUT_MS },
        );
        return page.issues;
      },
      acknowledge: (items) =>
        ackPlatformIssueNotifications(
          getClient(),
          items,
          ISSUE_NOTIFICATION_TIMEOUT_MS,
        ),
    });
  } catch {
    // Passive resolution notices never disturb the completed CLI command.
  }
});

/**
 * No credential applies to an app command: the folder has no app connection,
 * and perhaps there is no account login either. The top-level handler words
 * the message once it knows which, since checking the login reads the OS
 * credential store, which nothing else here needs.
 */
class WorkspaceNotConnectedError extends Error {
  readonly code = "WORKSPACE_NOT_CONNECTED";

  constructor(readonly cwd: string | undefined) {
    super(notConnectedMessage({ signedIn: null }));
    this.name = "WorkspaceNotConnectedError";
  }

  async describe(): Promise<void> {
    let signedIn: boolean | null;
    try {
      signedIn = Boolean(await credentialStore.loadAccount(normalizeApiUrl(targetApiUrl(this.cwd))));
    } catch {
      signedIn = null;
    }
    const directory = runningCommand.args.get("directory");
    const here = process.env.INIT_CWD ?? process.cwd();
    this.message = notConnectedMessage({
      signedIn,
      appId: runningCommand.args.get("app-id"),
      // A directory argument of "." is this folder.
      directory: directory !== undefined && path.resolve(here, directory) !== path.resolve(here) ? directory : undefined,
    });
  }
}

function sessionFile(): string {
  return resolveSessionFile(
    program.opts<{ sessionFile?: string }>().sessionFile,
  );
}

function workspaceFile(cwd = process.env.INIT_CWD ?? process.cwd()): string {
  const configured = program.opts<{ workspaceFile?: string }>().workspaceFile;
  return resolveWorkspaceFile(
    configured,
    configured ? process.env.INIT_CWD ?? process.cwd() : cwd,
  );
}

function availableSession(): OpenCloudSession | null {
  return loadSession(sessionFile());
}

function availableWorkspace(cwd?: string) {
  const binding = loadWorkspaceBinding(workspaceFile(cwd));
  if (binding) {
    invocation.workspace = { apiUrl: binding.apiUrl, appId: binding.appId };
  }
  return binding;
}

function quietly<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** Where an error report goes, what it concerns, and its credential. */
function failureSource(): FailureSource {
  const options = program.opts<{ apiUrl?: string; token?: string }>();
  const authority = resolveReportAuthority({
    lastUsedApiUrl: lastUsedApiUrl(),
    apiUrlOption: options.apiUrl,
    tokenOption: options.token,
    workspace: invocation.workspace ?? quietly(() => availableWorkspace()),
    session: quietly(() => availableSession()),
    defaultApiUrl: DEFAULT_API_URL,
    normalize: normalizeApiUrl,
    usedCredential: usedApiCredential,
    knownCredentials: () => credentialStore.knownCredentials(),
    storedAccount: (apiUrl) => credentialStore.accountFromFile(apiUrl),
  });
  return {
    context: {
      route: invocation.route,
      optionNames: invocation.optionNames,
      privateValues: invocation.privateValues,
      appId: authority.appId,
      hostedAgent: authority.hostedAgent,
    },
    apiUrl: invocation.undescribed ? null : authority.apiUrl,
    credential: authority.credential,
  };
}

const errorReporter = new ErrorReporter({
  settingsFile: path.join(credentialStore.configDirectory, TELEMETRY_SETTINGS_FILE),
  source: failureSource,
});
errorReporter.installCrashMonitor();

function targetApiUrl(cwd?: string): string {
  return (
    program.opts<{ apiUrl?: string }>().apiUrl ??
    availableWorkspace(cwd)?.apiUrl ??
    availableSession()?.apiUrl ??
    DEFAULT_API_URL
  );
}

function workspaceSettingsFile(): string {
  return path.join(credentialStore.configDirectory, WORKSPACE_PREFERENCES_FILE);
}

function trackedIssuesFile(): string {
  return path.join(credentialStore.configDirectory, TRACKED_ISSUES_FILE);
}

async function ackPlatformIssueNotifications(
  control: OpenCloudClient,
  acknowledgements: AckPlatformIssueNotificationsRequest["acknowledgements"],
  timeoutMs?: number,
) {
  try {
    return await control.call(
      "acknowledgePlatformIssueNotifications",
      { body: { acknowledgements } },
      timeoutMs !== undefined ? { timeoutMs } : {},
    );
  } catch (error) {
    return mapPlatformIssueError(error);
  }
}

async function readPlatformIssue(
  control: OpenCloudClient,
  issueNumber: string,
): Promise<UserPlatformIssue> {
  try {
    return await control.call("getPlatformIssue", { issueNumber });
  } catch (error) {
    return mapPlatformIssueError(error, issueNumber);
  }
}

async function confirmedAcknowledgedNumbers(
  control: OpenCloudClient,
  ackItems: AckPlatformIssueNotificationsRequest["acknowledgements"],
  acknowledgedCount: number,
): Promise<number[]> {
  if (acknowledgedCount <= 0 || ackItems.length === 0) return [];
  if (acknowledgedCount >= ackItems.length) {
    return ackItems.map((item) => item.issueNumber);
  }
  const confirmed: number[] = [];
  for (const item of ackItems) {
    try {
      const latest = await readPlatformIssue(control, String(item.issueNumber));
      if (isTerminalIssueStatus(latest.status) && !latest.notificationPending) {
        confirmed.push(item.issueNumber);
      }
    } catch {
      // Leave unconfirmed issues tracked locally.
    }
  }
  return confirmed;
}

type InvalidWorkspacePin = {
  state: "invalid";
  source: "env:OPENCLOUD_WORKSPACE" | "flag";
  reason: string;
};

type EnvWorkspaceInspection =
  | { state: "pinned"; pin: ResolvedWorkspacePin }
  | { state: "unpinned" }
  | { state: "invalid"; reason: string };

function explicitWorkspaceFlag(commandFlagValue?: string): string | undefined {
  if (commandFlagValue !== undefined) return commandFlagValue;
  return program.getOptionValueSource("workspace") === "cli"
    ? program.opts<{ workspace?: string }>().workspace
    : undefined;
}

function inspectEnvWorkspace(): EnvWorkspaceInspection {
  try {
    const pin = resolveEnvWorkspace(process.env);
    return pin ? { state: "pinned", pin } : { state: "unpinned" };
  } catch (error) {
    return {
      state: "invalid",
      reason: brandText(error instanceof Error ? error.message : String(error)),
    };
  }
}

/**
 * Resolves the target OpenCloud workspace UUID:
 *   1. explicit `--workspace` CLI flag (Commander routes both top-level and
 *      subcommand `--workspace` options onto the root program unless a
 *      subcommand receives its own parsed value)
 *   2. `OPENCLOUD_WORKSPACE` environment variable
 *   3. saved per-`apiUrl` default (`opencloud workspace use <id>`)
 */
function effectiveWorkspacePin(
  options?: {
    flagValue?: string | undefined;
    apiUrl?: string | undefined;
    cwd?: string | undefined;
  },
): ResolvedWorkspacePin | null {
  const apiUrl = normalizeApiUrl(options?.apiUrl ?? targetApiUrl(options?.cwd));
  return resolvePinnedWorkspace({
    flagValue: explicitWorkspaceFlag(options?.flagValue),
    env: process.env,
    settingsFile: workspaceSettingsFile(),
    apiUrl,
  });
}

/**
 * Resolves the workspace pin for read-only inspection commands (`whoami`,
 * `workspace list`, `workspace current`): fails fast on an explicit invalid
 * `--workspace` CLI flag, but reports a malformed `OPENCLOUD_WORKSPACE` env
 * var cleanly instead of crashing discovery commands.
 */
function inspectWorkspacePin(apiUrl: string): {
  pin: ResolvedWorkspacePin | null;
  invalid: InvalidWorkspacePin | null;
  savedWorkspaceId: string | null;
} {
  const normalizedApiUrl = normalizeApiUrl(apiUrl);
  const settingsFile = workspaceSettingsFile();
  const savedWorkspaceId = savedWorkspaceForApi(settingsFile, normalizedApiUrl);
  const flag = explicitWorkspaceFlag();
  if (flag !== undefined) {
    return {
      pin: {
        workspaceId: parseWorkspaceId(flag, "--workspace"),
        source: "flag",
      },
      invalid: null,
      savedWorkspaceId,
    };
  }
  const envState = inspectEnvWorkspace();
  if (envState.state === "pinned") {
    return { pin: envState.pin, invalid: null, savedWorkspaceId };
  }
  if (envState.state === "invalid") {
    return {
      pin: null,
      invalid: {
        state: "invalid",
        source: "env:OPENCLOUD_WORKSPACE",
        reason: envState.reason,
      },
      savedWorkspaceId,
    };
  }
  return {
    pin: savedWorkspaceId
      ? { workspaceId: savedWorkspaceId, source: "config" }
      : null,
    invalid: null,
    savedWorkspaceId,
  };
}

function client(cwd?: string): OpenCloudClient {
  const options = program.opts<{ apiUrl?: string; token?: string }>();
  const binding = availableWorkspace(cwd);
  const legacy = availableSession();
  const apiUrl = options.apiUrl ?? binding?.apiUrl ?? legacy?.apiUrl;
  if (options.token) {
    if (!apiUrl) {
      throw callerFailure(new Error(
        "Pass --api-url with --token outside a connected workspace.",
      ));
    }
    return new OpenCloudClient({ apiUrl, token: options.token });
  }
  if (binding) {
    if (
      options.apiUrl &&
      normalizeApiUrl(options.apiUrl) !== normalizeApiUrl(binding.apiUrl)
    ) {
      throw callerFailure(new Error(
        `This workspace is connected to ${binding.apiUrl}; remove --api-url or reconnect it.`,
      ));
    }
    let tokenPromise: Promise<string> | null = null;
    return new OpenCloudClient({
      apiUrl: binding.apiUrl,
      tokenProvider: () => {
        tokenPromise ??= freshWorkspaceCredential({
          store: credentialStore,
          bindingFile: workspaceFile(cwd),
        }).then((stored) => stored.credential.token);
        return tokenPromise;
      },
    });
  }
  if (legacy?.state === "ready") {
    if (
      options.apiUrl &&
      normalizeApiUrl(options.apiUrl) !== normalizeApiUrl(legacy.apiUrl)
    ) {
      throw callerFailure(new Error("The legacy session belongs to a different API URL."));
    }
    return new OpenCloudClient({
      apiUrl: legacy.apiUrl,
      ...(legacy.schemaVersion === 2 && legacy.authorityMode === "app_owner_v1"
        ? { tokenProvider: runtimeSessionTokenProvider(legacy, availableSession) }
        : { token: legacy.token }),
    });
  }
  if (legacy?.state === "awaiting_email_verification") {
    throw callerFailure(new Error(
      "Email verification is still pending. Run opencloud onboard-complete after confirming the email.",
    ));
  }
  if (legacy?.state === "starting") {
    throw callerFailure(new Error("Onboarding has not completed. Re-run the same opencloud onboard command."));
  }
  throw callerFailure(new WorkspaceNotConnectedError(cwd));
}

/**
 * For reads OpenCloud lets an account login make (scope app:read: an app's
 * deployments and operations): the folder's own credential when it is
 * connected to this app (or --token, or an Agent session), otherwise the
 * person's account login, so the command works from the app ID anywhere.
 * Container, log and metric reads need app:observe, and changes need the
 * app's own credential: OpenCloud grants an account login neither, so those
 * commands still need a connected folder.
 */
async function appReadClient(appId?: string): Promise<OpenCloudClient> {
  const binding = availableWorkspace();
  const session = availableSession();
  if (program.opts<{ token?: string }>().token || session?.state === "ready" ||
      (binding && appId !== undefined && binding.appId.toLowerCase() === String(appId).toLowerCase())) {
    return client();
  }
  const login = await ownerAccountLogin();
  return login ? login.control : client();
}

/**
 * `operation get` names no app, so the folder's own credential (or --token,
 * or an Agent session) reads the operation first, as 3.21 did: an expired
 * account login never stands in its way, and MUTATION_IN_PROGRESS hints
 * point here. Only when OpenCloud refuses the folder's credential (403 or
 * 404: another app's operation) does the account login read it, and a
 * folder that is not connected uses the login directly.
 */
async function readOperation(operationId: string): Promise<{ control: OpenCloudClient; started: unknown }> {
  const route = `/v1/operations/${encoded(operationId)}`;
  if (program.opts<{ token?: string }>().token || availableSession()?.state === "ready" || !availableWorkspace()) {
    const control = await appReadClient();
    return { control, started: await control.get(route) };
  }
  const own = client();
  try {
    return { control: own, started: await own.get(route) };
  } catch (error) {
    if (!(error instanceof ApiError) || (error.status !== 403 && error.status !== 404)) throw error;
    // The folder's refusal says more than a login that can't be used.
    const login = await ownerAccountLogin().catch(() => null);
    if (!login) throw error;
    return { control: login.control, started: await login.control.get(route) };
  }
}

/**
 * A connected directory's own credential, or otherwise the account login, so
 * a person can pull an app into a new directory before connecting it.
 */
async function directoryOrAccountClient(directory: string): Promise<OpenCloudClient> {
  if (program.opts<{ token?: string }>().token || availableWorkspace(directory)) {
    return client(directory);
  }
  return managementClient();
}

async function managementClient(): Promise<OpenCloudClient> {
  return (await managementAuthority()).control;
}

/** The credential account-level commands use, and where it was found. */
async function managementAuthority(): Promise<{
  control: OpenCloudClient;
  apiUrl: string;
  source: IdentitySource;
}> {
  const options = program.opts<{ token?: string }>();
  if (options.token) {
    const control = client();
    return {
      control,
      apiUrl: normalizeApiUrl(targetApiUrl()),
      source: "environment-or-flag",
    };
  }
  const apiUrl = normalizeApiUrl(targetApiUrl());
  const account = await credentialStore.loadAccount(apiUrl);
  if (account) {
    const initial = (await freshAccountCredential(credentialStore, apiUrl))
      .credential;
    return {
      control: new OpenCloudClient({
        apiUrl,
        tokenProvider: createRefreshingAccountTokenProvider(
          initial,
          async () =>
            (await freshAccountCredential(credentialStore, apiUrl)).credential,
        ),
      }),
      apiUrl,
      source: "account-login",
    };
  }
  const binding = availableWorkspace();
  if (binding) {
    return {
      control: client(),
      apiUrl: normalizeApiUrl(binding.apiUrl),
      source: "workspace-credential",
    };
  }
  const legacy = availableSession();
  if (legacy?.state === "ready") {
    return {
      control: new OpenCloudClient({
        apiUrl: legacy.apiUrl,
        ...(legacy.schemaVersion === 2 && legacy.authorityMode === "app_owner_v1"
          ? { tokenProvider: runtimeSessionTokenProvider(legacy, availableSession) }
          : { token: legacy.token }),
      }),
      apiUrl: normalizeApiUrl(legacy.apiUrl),
      source: "session-file",
    };
  }
  throw callerFailure(new Error("No OpenCloud account login was found. Run opencloud login."));
}

function requiredAccountCredential() {
  return freshAccountCredential(
    credentialStore,
    normalizeApiUrl(targetApiUrl()),
  );
}

function output(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function outputAsync(value: unknown): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    process.stdout.write(`${JSON.stringify(value)}\n`, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

interface ExactAppMutationContext {
  control: OpenCloudClient;
  journal: MutationJournal;
}

async function exactAppMutationContext(
  appIdValue: unknown,
  cwd?: string,
): Promise<ExactAppMutationContext> {
  const appId = String(appIdValue).toLowerCase();
  const bindingFile = workspaceFile(cwd);
  const binding = loadWorkspaceBinding(bindingFile);
  const legacy = availableSession();
  const apiUrl = normalizeApiUrl(targetApiUrl(cwd));
  const runtimeAuthority =
    legacy?.state === "ready" &&
    legacy.schemaVersion === 2 &&
    legacy.authorityMode === "app_owner_v1"
      ? {
          rootRunId: legacy.rootRunId,
          familyId: legacy.familyId,
          appId: legacy.appId,
          apiUrl: legacy.apiUrl,
          session: legacy,
        }
      : undefined;
  const configuredToken = program.opts<{ token?: string }>().token;
  if (runtimeAuthority && configuredToken) {
    throw new CliContractError(
      "MUTATION_AUTHORITY_SOURCE_CONFLICT",
      "An app-owner runtime session cannot be combined with --token or OPENCLOUD_TOKEN; no mutation was started",
    );
  }
  if (
    runtimeAuthority &&
    binding &&
    (await credentialStore.loadWorkspace(binding.apiUrl, binding.appId))
  ) {
    throw new CliContractError(
      "MUTATION_AUTHORITY_SOURCE_CONFLICT",
      "An app-owner runtime session cannot be combined with a stored workspace credential; no mutation was started",
    );
  }
  if (binding && binding.appId.toLowerCase() !== appId) {
    throw new CliContractError(
      "MUTATION_APP_BINDING_MISMATCH",
      `This workspace is connected to app ${binding.appId}; no mutation was started for ${appId}`,
    );
  }
  if (
    !binding &&
    legacy?.state === "ready" &&
    legacy.appId.toLowerCase() !== appId
  ) {
    throw new CliContractError(
      "MUTATION_APP_BINDING_MISMATCH",
      `This agent session belongs to app ${legacy.appId}; no mutation was started for ${appId}`,
    );
  }
  if (
    runtimeAuthority &&
    (runtimeAuthority.appId.toLowerCase() !== appId ||
      normalizeApiUrl(runtimeAuthority.apiUrl) !== apiUrl)
  ) {
    throw new CliContractError(
      "MUTATION_APP_BINDING_MISMATCH",
      "This runtime authority belongs to a different OpenCloud API or app; no mutation was started",
    );
  }
  const configuredJournalDirectory = runtimeAuthority
    ? assertAppOwnerMutationJournalDirectory(
        process.env[MUTATION_JOURNAL_ENV],
      )
    : process.env[MUTATION_JOURNAL_ENV];
  const directory = resolveMutationJournalDirectory({
    configuredDirectory: configuredJournalDirectory,
    ...(binding ? { workspaceFile: bindingFile } : {}),
    configDirectory: credentialStore.configDirectory,
    apiUrl,
    appId,
  });
  const journal = await MutationJournal.open({
    directory,
    apiUrl,
    appId,
    ...(runtimeAuthority
      ? {
          authority: {
            rootRunId: runtimeAuthority.rootRunId,
            familyId: runtimeAuthority.familyId,
          },
          rejectParentSymlinks: true,
          requireMountPoint: true,
        }
      : {}),
  });
  const control = runtimeAuthority
    ? new OpenCloudClient({
        apiUrl: runtimeAuthority.apiUrl,
        tokenProvider: runtimeSessionTokenProvider(runtimeAuthority.session, availableSession),
      })
    : client(cwd);
  await assertMutationJournalCompatibility(control);
  return { control, journal };
}

/**
 * Custom domains need the app owner, and a connected directory's app
 * credential can never change them. Domain commands therefore use the
 * person's own account login when there is one; --token and the Agent
 * runtime's owner session keep their precedence.
 */
async function ownerAccountLogin(
  cwd?: string,
): Promise<{ control: OpenCloudClient; apiUrl: string } | null> {
  const options = program.opts<{ apiUrl?: string; token?: string }>();
  if (options.token) return null;
  const session = availableSession();
  if (
    session?.state === "ready" &&
    session.schemaVersion === 2 &&
    session.authorityMode === "app_owner_v1"
  ) {
    return null;
  }
  // A connected directory still names its installation, as with its own
  // credential.
  const binding = availableWorkspace(cwd);
  if (
    binding &&
    options.apiUrl &&
    normalizeApiUrl(options.apiUrl) !== normalizeApiUrl(binding.apiUrl)
  ) {
    throw callerFailure(new Error(
      `This workspace is connected to ${binding.apiUrl}; remove --api-url or reconnect it.`,
    ));
  }
  const apiUrl = normalizeApiUrl(targetApiUrl(cwd));
  if (!(await credentialStore.loadAccount(apiUrl))) return null;
  const fresh = await freshAccountCredential(credentialStore, apiUrl);
  return {
    control: new OpenCloudClient({ apiUrl, token: fresh.credential.accessToken }),
    apiUrl,
  };
}

async function ownerMutationContext(
  appIdValue: unknown,
  cwd?: string,
): Promise<ExactAppMutationContext> {
  const login = await ownerAccountLogin(cwd);
  if (!login) return exactAppMutationContext(appIdValue, cwd);
  const appId = String(appIdValue).toLowerCase();
  // Like every exact-app mutation, refuse another app than the directory's.
  const binding = availableWorkspace(cwd);
  if (binding && binding.appId.toLowerCase() !== appId) {
    throw new CliContractError(
      "MUTATION_APP_BINDING_MISMATCH",
      `This workspace is connected to app ${binding.appId}; no mutation was started for ${appId}`,
    );
  }
  // The login, not the directory, holds this authority, so its journal stays
  // with the account's configuration wherever the command runs.
  const journal = await MutationJournal.open({
    directory: resolveMutationJournalDirectory({
      configuredDirectory: process.env[MUTATION_JOURNAL_ENV],
      configDirectory: credentialStore.configDirectory,
      apiUrl: login.apiUrl,
      appId,
    }),
    apiUrl: login.apiUrl,
    appId,
  });
  await assertMutationJournalCompatibility(login.control);
  return { control: login.control, journal };
}

interface JournalMutationInput {
  commandId: MutationCommandId;
  appId: unknown;
  safeScope: unknown;
  safeRequest: unknown;
  explicitIdempotencyKey?: string | undefined;
  retireDevStoppedWorkflow?: boolean | undefined;
  /** Owner-only commands an app credential cannot run; see ownerAccountLogin. */
  ownerAccountLogin?: boolean | undefined;
  cwd?: string | undefined;
  /**
   * Request content that may be private, such as a job's input: the journal
   * keeps only its keyed digest (see MutationJournal.keyedDigest), never a
   * plain one a guess could be tested against.
   */
  privateRequest?: unknown;
  /**
   * Settle the entry when OpenCloud definitely refuses the request (see
   * isDefiniteRefusal), so a corrected request for the same target, such as
   * a control with the generation `get` now shows, is not held behind it.
   * Only for requests that run no app code.
   */
  settleRefusals?: boolean | undefined;
}

function mutationIntent(input: JournalMutationInput): MutationIntentSpec {
  return {
    commandId: input.commandId,
    safeScope: input.safeScope,
    safeRequest: input.safeRequest,
    ...(input.explicitIdempotencyKey !== undefined
      ? { explicitIdempotencyKey: input.explicitIdempotencyKey }
      : {}),
    ...(input.retireDevStoppedWorkflow === true
      ? { retireDevStoppedWorkflow: true }
      : {}),
  };
}

async function outputReplayMutation<T>(
  input: JournalMutationInput,
  start: (control: OpenCloudClient, idempotencyKey: string) => Promise<T>,
  render: (value: T) => unknown | Promise<unknown> = (value) => value,
): Promise<void> {
  const context = input.ownerAccountLogin === true
    ? await ownerMutationContext(input.appId, input.cwd)
    : await exactAppMutationContext(input.appId, input.cwd);
  const intent = input.privateRequest === undefined
    ? mutationIntent(input)
    : mutationIntent({ ...input, safeRequest: { request: input.safeRequest, keyedSha256: await context.journal.keyedDigest(input.privateRequest) } });
  await context.journal.run(intent, async (run) => {
    run.failIfUnknown();
    await run.markAttempted();
    let result: T;
    try {
      result = await start(context.control, run.idempotencyKey);
    } catch (error) {
      // OpenCloud refused it, so nothing happened and nothing waits on it.
      if (input.settleRefusals === true && isDefiniteRefusal(error)) await run.complete();
      throw error;
    }
    await outputAsync(await render(result));
    await run.complete();
  });
}

const PLATFORM_VERIFICATION_FAILURE_CODES = new Set([
  "APP_EXECUTION_AUTHORITY_REVOKED",
  "APP_VERIFICATION_FAILED",
  "ARTIFACT_INTEGRITY_FAILED",
  "RUNTIME_SDK_MISMATCH",
  "RUNTIME_SDK_MISSING",
]);

function isObserveScopeDenial(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 403) return false;
  const code = error.code?.toUpperCase() ?? "";
  if (code === "INSUFFICIENT_SCOPE" || code === "MISSING_SCOPE" || code === "SCOPE_REQUIRED") {
    return true;
  }
  if (code !== "" && code !== "HTTP_403" && code !== "FORBIDDEN") return false;
  return /scope|observe|not authorized|cannot perform|forbidden/i.test(error.message);
}

function isCallerVerificationFailure(
  verification: {
    state: string;
    deploymentId?: string | null;
    diagnostics?: ReadonlyArray<{ level: string; code?: string | undefined; message?: string | undefined }>;
  },
  operationError?: Record<string, unknown>,
  expectedDeploymentId?: string | null,
): boolean {
  // Another release (or a rollback, or a pause) replaced this one before it
  // was verified: a conflict the caller sees, not a platform fault.
  if (expectedDeploymentId && verification.deploymentId !== expectedDeploymentId) return true;
  if (verification.state !== "failed") return false;
  const diagnostic = verification.diagnostics?.find((item) => item.level === "error");
  const code = diagnostic?.code ?? (typeof operationError?.code === "string" ? operationError.code : null);
  if (code === "ACTIVE_DEPLOYMENT_MISMATCH") return true;
  if (code === "CANONICAL_HEAD_FAILED") {
    // The app answered HEAD / itself, such as a container frontend's 404, 405
    // or 500. No answer at all (a timeout, a refused connection, a missing
    // Auth redirect) is the platform's, and so is 502, 503 or 504: the
    // platform's own router answers those when it can't reach the app.
    const message = diagnostic?.message ?? operationError?.message;
    const status = typeof message === "string" ? /\breturned HTTP (\d{3})\b/.exec(message)?.[1] : undefined;
    return status !== undefined && !["502", "503", "504"].includes(status);
  }
  if (!code || PLATFORM_VERIFICATION_FAILURE_CODES.has(code)) return false;
  if (code.startsWith("COMPUTE_")) return isExpectedComputeError(code);
  return true;
}

function isTerminalVerificationOutcome(error: unknown): boolean {
  return (
    (error instanceof CliContractError && error.code === "VERIFICATION_FAILED") ||
    isDefiniteRefusal(error)
  );
}

/** A verification that found another release live in place of this one. */
function isReplacedRelease(error: unknown): boolean {
  return error instanceof CliContractError && error.code === "VERIFICATION_FAILED" &&
    error.fields?.verificationCode === "ACTIVE_DEPLOYMENT_MISMATCH";
}

/**
 * Runs OpenCloud's production verification (verify_app) on a release that
 * just went live, as `app dev promote` does. A worker starts only after the
 * switch, so the deploy's own success can't say whether it runs; the
 * verification can. The release stays live either way: a failed
 * verification exits non-zero with its code, its reason and the ways forward.
 */
async function verifyLiveRelease(control: OpenCloudClient, input: {
  appId: string;
  idempotencyKey: string;
  options: OperationOptions;
  deploymentId: string | null;
  /** The release to go back to, when this command knows it. */
  previousDeploymentId: string | null;
  /** When the command started, for the logs window. */
  since: string;
  /** Active journal run, so verification coordinates survive interruption. */
  run?: MutationRun | undefined;
  /** The command records the release as its copy's base once verified (deploy). */
  recordsBase?: boolean | undefined;
}): Promise<unknown> {
  const { appId } = input;
  const totalBudgetMs = parseBoundedNumber(input.options.timeout, "--timeout", 1, 1_800, false) * 1_000;
  // Keep the verifyApp request timeout deterministic from --timeout rather than
  // elapsed wall-clock time; local followOperation still enforces the remaining budget.
  const verifyRequestTimeoutMs = Math.min(120_000, Math.round(totalBudgetMs));
  // Verification gets its own --timeout, as the deploy's wait did, so an
  // upload, a validation or a container build before it can't use it up.
  const deadlineMs = Date.now() + totalBudgetMs;
  const skippedVerification = {
    state: "skipped" as const,
    reason: "MISSING_OBSERVE_SCOPE" as const,
    message: "Production verification was skipped because this credential does not have the app:observe scope. Grant app:observe or pass --no-verify.",
  };
  let verificationId = input.run?.checkpoint?.verificationId;
  const checkpointOperationId = input.run?.checkpoint?.verificationOperationId;
  let started: unknown;
  if (verificationId && checkpointOperationId) {
    started = await control.get(`/v1/operations/${encoded(checkpointOperationId)}`);
  } else {
    let created;
    try {
      created = await control.call(
        "verifyApp",
        { appId },
        { idempotencyKey: input.idempotencyKey, timeoutMs: verifyRequestTimeoutMs },
      );
    } catch (error) {
      if (isObserveScopeDenial(error)) {
        process.stderr.write("The release went live, but production verification was skipped because this credential lacks app:observe scope.\n");
        return skippedVerification;
      }
      throw error;
    }
    verificationId = created.verification.id;
    started = created;
    if (input.run && created.operation?.id) {
      await input.run.checkpointStage({
        ...(input.run.checkpoint ?? {}),
        stage: "verifying_production",
        verificationId,
        verificationOperationId: created.operation.id,
      });
    }
  }
  /**
   * The release is live and OpenCloud goes on verifying it. The journal entry
   * stays open, so the same command run again rejoins this verification and
   * then settles: for a deploy, it also records the release as the copy's base.
   */
  const stillVerifying = (operation: { id: string }) => new CliContractError("OPERATION_WAIT_TIMEOUT",
    `The release is live, but OpenCloud's verification of it (operation ${operation.id}) did not finish within --timeout.`, {
      retryable: true,
      fields: {
        operationId: operation.id,
        ...(verificationId ? { verificationId } : {}),
        ...(input.deploymentId ? { deploymentId: input.deploymentId } : {}),
      },
      hint: input.run
        ? `To finish waiting for it${input.recordsBase ? " and record the release as this copy's base (.opencloud/base.json)" : ""}, run ${rerunCommand(input.run)} again: it rejoins this verification and sends nothing twice.`
        : `To keep waiting for it, run \`opencloud operation get ${operation.id} --follow\`.`,
    });
  const remainingForFollowMs = deadlineMs - Date.now();
  const startedOperation = operationFrom(started);
  if (
    startedOperation &&
    !["succeeded", "failed", "cancelled"].includes(startedOperation.state) &&
    remainingForFollowMs <= 0
  ) {
    throw stillVerifying(startedOperation);
  }
  let terminalError: OperationTerminalError | null = null;
  try {
    await followOperation({
      client: control,
      started,
      options: {
        ...input.options,
        follow: true,
        timeout: String(Math.max(1, Math.min(1_800, remainingForFollowMs / 1_000))),
      },
    });
  } catch (error) {
    if (error instanceof OperationWaitTimeoutError) throw stillVerifying(error.operation);
    if (!(error instanceof OperationTerminalError)) throw error;
    terminalError = error;
  }
  let verification;
  try {
    verification = await control.call("getVerification", { appId, verificationId });
  } catch (error) {
    if (isObserveScopeDenial(error)) {
      process.stderr.write("The release went live, but production verification was skipped because this credential lacks app:observe scope.\n");
      return skippedVerification;
    }
    throw error;
  }
  const deploymentMismatch = Boolean(input.deploymentId && verification.deploymentId !== input.deploymentId);
  if (!terminalError && !deploymentMismatch && verification.state === "passed") return verification;
  const operationError = (terminalError?.operation.error && typeof terminalError.operation.error === "object"
    ? terminalError.operation.error
    : {}) as Record<string, unknown>;
  const diagnostic = verification.diagnostics.find((item) => item.level === "error");
  const code = diagnostic?.code ?? (typeof operationError.code === "string" ? operationError.code : "APP_VERIFICATION_FAILED");
  const reason = diagnostic?.message ?? (typeof operationError.message === "string" ? operationError.message : `verification ${verification.state}`);
  const deploymentId = input.deploymentId ?? verification.deploymentId ?? null;
  if (deploymentMismatch || code === "ACTIVE_DEPLOYMENT_MISMATCH") {
    // Someone deployed, rolled back or paused the app in between: the
    // caller's conflict to look at, and a release no longer live is not the
    // copy's base (see isReplacedRelease).
    const directory = runningCommand.args.get("directory");
    throw callerFailure(new CliContractError(
      "VERIFICATION_FAILED",
      deploymentMismatch
        ? `The release went live, but it was replaced before OpenCloud verified it: OpenCloud verified deployment ${verification.deploymentId ?? "none"} instead of ${input.deploymentId}.`
        : `The release went live, but it was no longer the app's active release when OpenCloud verified it: ${reason}`,
      {
        fields: {
          verificationId: verification.id,
          verificationCode: "ACTIVE_DEPLOYMENT_MISMATCH",
          ...(deploymentId ? { deploymentId } : {}),
          ...(deploymentMismatch && verification.deploymentId ? { verifiedDeploymentId: verification.deploymentId } : {}),
        },
        hint: `Another release, a rollback or a pause changed the app meanwhile. To see what is live, run \`opencloud deployment list ${appId}\`.` +
          (input.recordsBase
            ? ` This copy's base (.opencloud/base.json) still names the release it was based on; to bring in the live one before deploying again, run \`opencloud pull ${directory === undefined ? "<directory>" : shellArgument(directory)}\`.`
            : ""),
      },
    ));
  }
  const window = `--from ${input.since} --to ${new Date().toISOString()}`;
  const logs = code.startsWith("COMPUTE_")
    ? `\`opencloud logs ${appId} --page --surface container ${window}\``
    : `\`opencloud logs ${appId} --page ${window}\``;
  const back = input.previousDeploymentId
    ? `\`opencloud deployment rollback ${appId} ${input.previousDeploymentId}\``
    : `\`opencloud deployment rollback ${appId} <release-id>\` (\`opencloud deployment list ${appId}\` names them)`;
  const failure = new CliContractError("VERIFICATION_FAILED",
    `The release went live, but OpenCloud's verification of it failed with ${code}: ${reason}`, {
      fields: {
        verificationId: verification.id,
        verificationCode: code,
        ...(deploymentId ? { deploymentId } : {}),
      },
      hint: `The release is live. To see why, run ${logs}. To check it again, run \`opencloud app verify ${appId}\`. To go back to the earlier release, run ${back}.`,
    });
  // Only app- or policy-caused verification failures are the caller's to repair; platform faults are reported.
  throw isCallerVerificationFailure(verification, operationError, input.deploymentId) ? callerFailure(failure) : failure;
}

/**
 * Follows a journaled operation. One OpenCloud ended as failed or cancelled
 * is settled: its outcome is known and nothing waits on it, so the next
 * request (with fixed source, say) is not held behind it.
 */
async function followJournaledOperation(run: MutationRun, input: Parameters<typeof followOperation>[0]): Promise<unknown> {
  try {
    return await followOperation(input);
  } catch (error) {
    if (error instanceof OperationTerminalError) await run.complete();
    throw error;
  }
}

async function outputDurableMutation(
  input: JournalMutationInput,
  options: OperationOptions,
  start: (
    control: OpenCloudClient,
    idempotencyKey: string,
  ) => Promise<unknown>,
  /**
   * After the operation succeeded, before its entry is settled: what to print
   * instead. The entry settles once this returns or fails with a definite
   * verification outcome; a timeout or a lost reply leaves it open, so the
   * same command run again replays the operation and rejoins this step.
   */
  finish?: (completed: unknown, control: OpenCloudClient, run: MutationRun) => Promise<unknown>,
): Promise<void> {
  const context = input.ownerAccountLogin === true
    ? await ownerMutationContext(input.appId, input.cwd)
    : await exactAppMutationContext(input.appId, input.cwd);
  await context.journal.run(mutationIntent(input), async (run) => {
    run.failIfUnknown();
    let started: unknown;
    if (run.operationId) {
      started = await start(context.control, run.idempotencyKey);
      const replayedOperation = operationFrom(started);
      if (!replayedOperation || replayedOperation.id !== run.operationId) {
        throw new CliContractError(
          "MUTATION_REPLAY_MISMATCH",
          "OpenCloud did not replay the journaled durable operation coordinate",
        );
      }
    } else {
      await run.markAttempted();
      started = await start(context.control, run.idempotencyKey);
      const operation = operationFrom(started);
      if (!operation) {
        throw new CliContractError(
          "INVALID_OPERATION_RESPONSE",
          "OpenCloud did not return a durable operation coordinate",
        );
      }
      await run.checkpointOperation(operation.id);
    }
    const completed = await followJournaledOperation(run, {
      client: context.control,
      started,
      options,
    });
    if (finish) {
      let finished: unknown;
      try {
        finished = await finish(completed, context.control, run);
      } catch (error) {
        if (isTerminalVerificationOutcome(error)) await run.complete();
        throw error;
      }
      await run.complete();
      await outputAsync(finished);
      return;
    }
    await outputAsync(completed);
    await run.complete();
  });
}

function callerPath(value: string): string {
  return path.resolve(process.env.INIT_CWD ?? process.cwd(), value);
}

function printBundleFiles(files: string[]): void {
  process.stderr.write(
    `Bundle files (${files.length}):\n${files
      .map((file) => `  ${file}`)
      .join("\n")}\n`,
  );
}

function printBundleWarnings(
  warnings: Array<{ code: string; path: string; message: string }>,
): void {
  if (!warnings.length) return;
  process.stderr.write(
    `Bundle warnings (${warnings.length}):\n${warnings
      .map((warning) => `  [${warning.code}] ${brandText(warning.message)}`)
      .join("\n")}\n`,
  );
}

interface LocalDevState {
  schemaVersion: 1;
  appId: string;
  draftId: string;
  sessionId: string;
  /** The local bundle digest, which detects local changes. */
  artifactSha256: string;
  /**
   * The session's artifact when its digest differs from the local bundle's:
   * an app OpenCloud builds, or the same files compressed by another zlib.
   */
  serverArtifactSha256?: string;
  updatedAt: string;
}

interface DevSessionWire {
  id: string;
  appId: string;
  draftId: string;
  status: string;
  baseDeploymentId: string | null;
  previewUrl: string;
  browserPreviewUrl: string;
  activeRevision: {
    id: string;
    draftRevision: number;
    artifactSha256: string;
  } | null;
  verification: { receiptId: string; revisionId: string } | null;
}

function devStatePath(sourceRoot: string): string {
  return path.join(sourceRoot, ".opencloud", "dev.json");
}

async function readDevState(sourceRoot: string): Promise<LocalDevState | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(devStatePath(sourceRoot), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const value = parsed as Partial<LocalDevState>;
  if (
    value.schemaVersion !== 1 ||
    !value.appId ||
    !value.draftId ||
    !value.sessionId ||
    !value.artifactSha256 ||
    !value.updatedAt
  ) {
    throw new Error(
      ".opencloud/dev.json is invalid; stop the session or repair the file",
    );
  }
  return value as LocalDevState;
}

async function requireDevState(sourceRoot: string): Promise<LocalDevState> {
  const state = await readDevState(sourceRoot);
  if (!state) {
    throw callerFailure(new Error(
      "No local development session was found. Run opencloud app dev start <directory> first.",
    ));
  }
  return state;
}

async function saveDevState(
  sourceRoot: string,
  state: LocalDevState,
): Promise<void> {
  const directory = path.dirname(devStatePath(sourceRoot));
  await mkdir(directory, { recursive: true });
  // Dev workflows always acquire .dev-workflow.lock first. This shorter lock
  // makes the state-file compare/write atomic without reversing lock order.
  await withDevStateLock(sourceRoot, async () => {
    const temporary = path.join(
      directory,
      `.dev-${process.pid}-${randomUUID()}.tmp`,
    );
    try {
      await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, {
        mode: 0o600,
      });
      await rename(temporary, devStatePath(sourceRoot));
    } finally {
      await rm(temporary, { force: true });
    }
  });
}

async function removeDevStateIfMatching(
  sourceRoot: string,
  expected: Pick<LocalDevState, "appId" | "sessionId"> &
    Partial<Pick<LocalDevState, "draftId" | "artifactSha256">>,
): Promise<"absent" | "removed" | "mismatch"> {
  return withDevStateLock(sourceRoot, async () => {
    const current = await readDevState(sourceRoot);
    if (!current) return "absent";
    if (
      current.appId !== expected.appId ||
      current.sessionId !== expected.sessionId ||
      (expected.draftId !== undefined && current.draftId !== expected.draftId) ||
      (expected.artifactSha256 !== undefined &&
        current.artifactSha256 !== expected.artifactSha256)
    ) {
      return "mismatch";
    }
    await rm(devStatePath(sourceRoot), { force: true });
    return "removed";
  });
}

/**
 * A manifest with frontend.build or containers[].build is built by OpenCloud
 * during validation, so a local bundle leaves the built frontend out and uses
 * placeholder image digests for unbuilt containers; the server's validated
 * artifact, not the local digest, identifies the release.
 */
function localBundle(sourceRoot: string) {
  return buildBundle(sourceRoot, { platformFrontend: true, allowUnbuiltContainers: true }).catch(
    (error: unknown) => {
      if (isZodError(error)) {
        // One line per problem in the author's manifest, not Zod's issue tree.
        const problems = readableIssues(error.issues);
        if (problems.length) {
          throw callerFailure(new CliContractError(
            "INVALID_MANIFEST",
            issueSummary(authorManifestName(sourceRoot), problems),
            { issues: problems },
          ));
        }
      }
      // An invalid manifest or source tree is the caller's to fix, and its
      // details describe their files; a bundler or system fault is reported.
      throw isSourceValidationError(error) ? callerFailure(error) : error;
    },
  );
}

/** The manifest the bundler reads, in its order; the YAML name when none exists. */
function authorManifestName(sourceRoot: string): string {
  return ["opencloud.yaml", "opencloud.yml", "opencloud.json"].find((name) =>
    existsSync(path.join(sourceRoot, name)),
  ) ?? "opencloud.yaml";
}

function platformBuilt(bundle: Awaited<ReturnType<typeof buildBundle>>): boolean {
  return "directory" in bundle.manifest.frontend && bundle.manifest.frontend.build !== undefined;
}

function containerSourceBuilt(bundle: Awaited<ReturnType<typeof buildBundle>>): boolean {
  return (
    bundle.authoredManifest.schemaVersion === 3 &&
    (bundle.authoredManifest.containers ?? []).some((container) => container.build !== undefined)
  );
}

function containerBuildTimeoutsSeconds(bundle: Awaited<ReturnType<typeof buildBundle>>): number[] {
  if (bundle.authoredManifest.schemaVersion !== 3) return [];
  return (bundle.authoredManifest.containers ?? []).flatMap((container) =>
    container.build ? [container.build.timeoutSeconds ?? 900] : [],
  );
}

function serverBuilt(bundle: Awaited<ReturnType<typeof buildBundle>>): boolean {
  return platformBuilt(bundle) || containerSourceBuilt(bundle);
}


type DraftFiles = Map<string, { content: Buffer; sha256: string }>;

/**
 * The files a draft receives. "source" mode sends the whole working tree so
 * the release keeps its complete source; "bundle" mode sends only the
 * canonical bundle, as before release source existed.
 */
interface DraftUpload {
  mode: "source" | "bundle";
  files: DraftFiles;
  /** Digest of the uploaded source set; null in bundle mode. */
  sourceSha256: string | null;
  /** Uploaded files the bundle does not contain; empty in bundle mode. */
  sourceOnlyFiles: string[];
}

async function bundleDraftFiles(
  sourceRoot: string,
  bundle: Awaited<ReturnType<typeof buildBundle>>,
): Promise<DraftFiles> {
  const files: DraftFiles = new Map();
  for (const file of bundle.files) {
    const content =
      file === "opencloud.json"
        ? Buffer.from(serializeBundleManifest(bundle.manifest))
        : await readFile(path.join(sourceRoot, ...file.split("/")));
    files.set(file, { content, sha256: sha256Hex(content) });
  }
  return files;
}

function printSkippedSource(skipped: SkippedSourceFile[]): void {
  if (!skipped.length) return;
  process.stderr.write(
    `Not stored with the release source (${skipped.length}):\n${skipped
      .map((file) => `  ${file.path} (${file.reason.replaceAll("_", " ")})`)
      .join("\n")}\n`,
  );
}

/** The source-only files for a JSON result; absent when only the bundle travels. */
function sourceOnlyFields(upload: DraftUpload): Partial<ReturnType<typeof sourceOnlyResult>> {
  return upload.mode === "source" ? sourceOnlyResult(upload.sourceOnlyFiles) : {};
}

const COMPUTE_CAPABILITY_NAMES: Readonly<Record<string, string>> = {
  jobs: "container jobs",
  services: "container services",
  workers: "container workers",
  containerFrontend: "a container frontend",
  persistentVolumes: "persistent container volumes",
  appNetwork: "private container app networks",
  rollingDeploys: "rolling container deployments",
  volumeBackups: "container volume backups",
  scalingRules: "declarative container scaling rules",
  imageBuilds: "hosted container image builds",
};

/**
 * A manifest with containers, sent to an installation that doesn't run them,
 * fails its validation with generic SDK-version and unknown-key diagnostics
 * (2.35.x). The public /v1/installation names what an installation runs, so
 * say it plainly first. An installation without that answer, or one this CLI
 * can't read, is left to its own validation.
 */
async function assertContainersOffered(control: OpenCloudClient, bundle: Awaited<ReturnType<typeof buildBundle>>): Promise<void> {
  const manifest = bundle.manifest;
  if (manifest.schemaVersion !== 3 || (!manifest.containers?.length && !("container" in manifest.frontend))) return;
  let installation: unknown;
  try {
    installation = await control.get("/v1/installation", { cacheControl: "no-cache" });
  } catch {
    return;
  }
  const view = installationViewSchema.safeParse(installation);
  if (!view.success) return;
  const compute = view.data.capabilities.compute;
  const unsupported = unsupportedComputeCapabilities(
    {
      containers: manifest.containers ?? [],
      ...(manifest.deploy ? { deploy: manifest.deploy } : {}),
      frontend: manifest.frontend,
    },
    compute,
  );
  if (containerSourceBuilt(bundle) && !compute.imageBuilds && !unsupported.includes("imageBuilds")) {
    unsupported.push("imageBuilds");
  }
  if (!unsupported.length) return;
  const missing = unsupported.map((name) => COMPUTE_CAPABILITY_NAMES[name] ?? name);
  throw callerFailure(new CliContractError("COMPUTE_NOT_OFFERED", Object.values(compute).some(Boolean)
    ? `This installation doesn't run ${missing.join(" or ")}. Remove them from ${bundle.sourceManifest} to use this app here.`
    : `This installation doesn't run containers. Remove the containers, and a container frontend, from ${bundle.sourceManifest} to use this app here.`));
}

/** Chooses how a draft is uploaded, from what this API supports. */
async function planDraftUpload(
  control: OpenCloudClient,
  sourceRoot: string,
  bundle: Awaited<ReturnType<typeof buildBundle>>,
): Promise<DraftUpload> {
  await assertContainersOffered(control, bundle);
  const bundleOnly = async (): Promise<DraftUpload> => ({
    mode: "bundle",
    files: await bundleDraftFiles(sourceRoot, bundle),
    sourceSha256: null,
    sourceOnlyFiles: [],
  });
  const contracts = await releaseContracts(control);
  const built = platformBuilt(bundle);
  const containerBuilt = containerSourceBuilt(bundle);
  if (built && !(contracts.platformBuilds && contracts.releaseSource)) {
    throw new CliContractError(
      "PLATFORM_BUILD_UNSUPPORTED",
      "This OpenCloud API cannot build frontends. Build the frontend locally and remove frontend.build from the manifest.",
    );
  }
  if (containerBuilt && !(contracts.containerSourceBuilds && contracts.releaseSource)) {
    throw new CliContractError(
      "CONTAINER_SOURCE_BUILD_UNSUPPORTED",
      "This OpenCloud API cannot build containers from source during validation. Build and pin the container images first with `opencloud images build`, then replace `build:` with `image:` in the manifest.",
    );
  }
  if (!contracts.releaseSource) return bundleOnly();
  const output = "directory" in bundle.manifest.frontend ? `${bundle.manifest.frontend.directory}/` : null;
  const collected = await collectSourceTree(sourceRoot);
  // OpenCloud builds this directory itself, so a local build is never sent.
  const tree = built && output !== null
    ? { ...collected, files: collected.files.filter((file) => !file.path.startsWith(output)) }
    : collected;
  const files: DraftFiles = new Map(
    tree.files.map((file) => [file.path, { content: file.content, sha256: file.sha256 }]),
  );
  // The bundle's inputs always travel, even when .gitignore hides them (such
  // as built frontend output), so OpenCloud builds the same bundle.
  for (const file of bundle.sourceFiles) {
    if (files.has(file)) continue;
    const content = await readFile(path.join(sourceRoot, ...file.split("/")));
    files.set(file, { content, sha256: sha256Hex(content) });
  }
  printSkippedSource(tree.skipped);
  const size = [...files.values()].reduce((total, file) => total + file.content.length, 0);
  if (size > SOURCE_TREE_MAX_BYTES && (built || containerBuilt)) {
    throw new CliContractError(
      "SOURCE_TOO_LARGE",
      built && containerBuilt
        ? `The working tree is ${size} bytes, over the ${SOURCE_TREE_MAX_BYTES}-byte draft limit OpenCloud needs to build the frontend and containers`
        : built
          ? `The working tree is ${size} bytes, over the ${SOURCE_TREE_MAX_BYTES}-byte draft limit OpenCloud needs to build the frontend`
          : `The working tree is ${size} bytes, over the ${SOURCE_TREE_MAX_BYTES}-byte draft limit OpenCloud needs to build containers from source; use \`opencloud images build\` for larger build contexts.`,
    );
  }
  if (size > SOURCE_TREE_MAX_BYTES) {
    process.stderr.write(
      `The working tree is ${size} bytes, over the ${SOURCE_TREE_MAX_BYTES}-byte draft limit; uploading the bundle only, without release source.\n`,
    );
    return bundleOnly();
  }
  return {
    mode: "source",
    files,
    sourceSha256: sourceTreeDigest(
      [...files].map(([file, value]) => ({ path: file, sha256: value.sha256 })),
    ),
    // The bundle's inputs include the author manifest it turns into opencloud.json.
    sourceOnlyFiles: sourceOnlyFiles(files.keys(), [...bundle.files, ...bundle.sourceFiles]),
  };
}

/**
 * The release this working copy is based on, when the API can check it.
 * --force skips the check to replace a newer release deliberately.
 */
async function expectedBaseDeployment(
  control: OpenCloudClient,
  sourceRoot: string,
  appId: string,
  force: boolean,
): Promise<string | undefined> {
  if (force) return undefined;
  const base = await readReleaseBase(sourceRoot);
  if (
    !base ||
    base.appId !== appId ||
    normalizeApiUrl(base.apiUrl) !== normalizeApiUrl(targetApiUrl(sourceRoot))
  ) {
    return undefined;
  }
  return (await releaseContracts(control)).deployPreconditions
    ? base.deploymentId
    : undefined;
}

/**
 * OpenCloud checks the base before it stores or changes anything, so a
 * stale-release refusal had no effect. Settle the journal entry so the next
 * request (after pull, or with --force) is not mistaken for a retry.
 */
async function settleStaleReleaseRefusal<T>(
  run: MutationRun,
  request: Promise<T>,
): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 409 &&
      (error.body as { code?: unknown } | null)?.code === "ACTIVE_DEPLOYMENT_CHANGED"
    ) {
      await run.complete();
    }
    throw error;
  }
}

/**
 * The way forward from a deploy OpenCloud refused with ACTIVE_DEPLOYMENT_CHANGED,
 * with this copy's directory and the release to base it on. After a
 * rollback (this copy's base is now rolled_back), recording the live release
 * as the base is enough: it is older, so this copy already has it. After
 * someone else's newer release, pull that release first.
 */
async function withStaleReleaseHint<T>(
  control: OpenCloudClient,
  appId: string,
  directory: string,
  request: Promise<T>,
  action: "deploy" | "dev-start" = "deploy",
): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.code === "ACTIVE_DEPLOYMENT_CHANGED") {
      const details = (error.details && typeof error.details === "object" ? error.details : {}) as Record<string, unknown>;
      const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value) ? value : null;
      const latest = uuid(details.latestDeploymentId) ?? uuid(details.actualActiveDeploymentId);
      const base = uuid(details.expectedActiveDeploymentId);
      if (latest) {
        const release = typeof details.latestVersion === "string" ? `release ${details.latestVersion} (${latest})` : `release ${latest}`;
        const baseState = base
          ? await control.get(`/v1/apps/${encoded(appId)}/deployments/${encoded(base)}`)
            .then((value) => (value as { state?: unknown }).state, () => null)
          : null;
        const dir = shellArgument(directory);
        if (action === "dev-start") {
          withHint(error, baseState === "rolled_back"
            ? `The release this copy is based on was rolled back, and ${release} is live. To start a dev session over it, run \`opencloud pull ${dir} --deployment ${latest} --merged\` (it records that release as this copy's base and changes no files), then run \`opencloud app dev start ${dir}\` again; or pass --force.`
            : `${release[0]!.toUpperCase()}${release.slice(1)} replaced the one this copy is based on. Run \`opencloud pull ${dir}\` to bring it in (if your edits would be overwritten, merge them by hand and run \`opencloud pull ${dir} --deployment ${latest} --merged\`), then run \`opencloud app dev start ${dir}\` again; or pass --force.`);
        } else {
          withHint(error, baseState === "rolled_back"
            ? `The release this copy is based on was rolled back, and ${release} is live. To deploy this copy over it, run \`opencloud pull ${dir} --deployment ${latest} --merged\` (it records that release as this copy's base and changes no files), then deploy again; or deploy with --force.`
            : `${release[0]!.toUpperCase()}${release.slice(1)} replaced the one this copy is based on. Run \`opencloud pull ${dir}\` to bring it in (if your edits would be overwritten, merge them by hand and run \`opencloud pull ${dir} --deployment ${latest} --merged\`), then deploy again; or deploy with --force to replace it.`);
        }
      }
    }
    throw error;
  }
}

/** The command that failed with its journal entry's key: running it again resumes that entry. */
function rerunCommand(run: MutationRun): string {
  return `\`${commandLine(runningCommand.route, [...runningCommand.args.values()])} --idempotency-key ${shellArgument(run.idempotencyKey)}\``;
}

/**
 * The draft an earlier run of this deploy validated and may already have
 * sent to deployDraft: its reply was lost (a timeout, a reset connection) or
 * the run was killed before it saved the operation. While the draft still
 * holds the revision that run validated, and is validated or deployed, the
 * deploy is sent again with its own key (see resendDeploy), never
 * synchronized again: OpenCloud refuses to update a deployed draft, which
 * used to settle the entry, and the next run then released the same source a
 * second time. The contract's `deploying` status, which OpenCloud doesn't
 * write today, is taken the same way, so it can never lead there either.
 * Null when the deploy can't have been sent, or the draft changed since, so
 * the run applies and validates as usual.
 */
async function sentDeployDraft(
  control: OpenCloudClient,
  run: MutationRun,
  appId: string,
): Promise<string | null> {
  const checkpoint = run.checkpoint;
  if (!run.attempted || checkpoint?.stage !== "validated" || !checkpoint.draftId || checkpoint.revision === undefined) {
    return null;
  }
  const draft = await control.call("getDraft", { appId, draftId: checkpoint.draftId }).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });
  return draft && draft.revision === checkpoint.revision && ["validated", "deploying", "deployed"].includes(draft.status)
    ? draft.id
    : null;
}

/**
 * Sends a deploy an earlier run may have sent (see sentDeployDraft) again
 * with the same key: OpenCloud looks the key up first and answers with the
 * release that request started, or starts it if the request never arrived.
 * The entry is not settled on the way, so no later run deploys the source a
 * second time; an answer this can't read is thrown with the entry kept, and
 * the next run sends it again. ACTIVE_DEPLOYMENT_CHANGED may come from the
 * first request still starting its release; sent again, the key answers with
 * that release, so only a second refusal of a draft that never deployed is
 * the stale copy it says, settled as any other.
 */
async function resendDeploy(
  control: OpenCloudClient,
  run: MutationRun,
  input: { appId: string; draftId: string; query?: { expectedActiveDeploymentId: string } },
  options: OperationOptions,
  directory: string,
): Promise<unknown> {
  const intervalMs = parseBoundedNumber(options.interval, "--interval", 0.05, 60, false) * 1_000;
  await run.markAttempted();
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await control.call("deployDraft", input, {
        idempotencyKey: childIdempotencyKey(run, "deploy"),
        timeoutMs: 120_000,
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      const stale = error.code === "ACTIVE_DEPLOYMENT_CHANGED";
      if (stale && attempt === 1) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
        continue;
      }
      const current = (await control.call("getDraft", { appId: input.appId, draftId: input.draftId })).status;
      if (stale && current === "validated") {
        return withStaleReleaseHint(control, input.appId, directory, settleStaleReleaseRefusal(run, Promise.reject(error)));
      }
      // A deployed draft's release is OpenCloud's to name; refused, this
      // command can't tell what that deploy did.
      if (current === "deployed" && (stale || isDefiniteRefusal(error))) await run.markUnknown("DEPLOY_OUTCOME_UNKNOWN");
      throw error;
    }
  }
}

/** Records the release a working copy now matches, after it went live. */
async function recordReleaseBase(
  control: OpenCloudClient,
  sourceRoot: string,
  appId: string,
  draftId: string,
  deployment: unknown,
): Promise<void> {
  if (!(await releaseContracts(control)).deployPreconditions) return;
  const release = deployment as {
    id?: unknown;
    version?: unknown;
    artifactSha256?: unknown;
    source?: { sha256?: unknown } | null;
  };
  if (
    typeof release.id !== "string" ||
    typeof release.version !== "string" ||
    typeof release.artifactSha256 !== "string"
  ) {
    return;
  }
  const files = await control.call("listDraftFiles", { appId, draftId });
  await writeReleaseBase(sourceRoot, {
    schemaVersion: 1,
    apiUrl: normalizeApiUrl(targetApiUrl(sourceRoot)),
    appId,
    deploymentId: release.id,
    version: release.version,
    artifactSha256: release.artifactSha256,
    sourceSha256:
      typeof release.source?.sha256 === "string" ? release.source.sha256 : null,
    files: Object.fromEntries(
      files
        .filter((file) => !file.deleted)
        .map((file) => [file.path, file.sha256]),
    ),
    recordedAt: new Date().toISOString(),
  });
}

/**
 * The development session's draft can't take changes any more: a promotion
 * deployed it (a release OpenCloud compensated leaves it deployed too) or it
 * was discarded. `app dev start` resumes the folder's session, so it can't
 * be the way out; stopping that session clears the folder, and a start then
 * begins a new session from a new draft. Start doesn't stop it by itself:
 * the folder's state is the only handle on that session, which may still be
 * running containers.
 */
function devDraftClosed(draftId: string, status: string): Error {
  const directory = runningCommand.args.get("directory");
  const dir = directory === undefined ? "<directory>" : shellArgument(directory);
  const why = status === "discarded" ? "it was discarded" : "a promotion deployed it (one whose release then failed does too)";
  return callerFailure(new CliContractError("DEV_DRAFT_CLOSED",
    `This folder's development session works on draft ${draftId}, which is ${status}, so it can't take changes: ${why}.`, {
      fields: { draftId },
      hint: `Run \`opencloud app dev stop ${dir}\` to stop that session, then \`opencloud app dev start ${dir}\` to start a new one from this copy.`,
    }));
}

async function synchronizeValidatedDraft(
  control: OpenCloudClient,
  sourceRoot: string,
  bundle: Awaited<ReturnType<typeof buildBundle>>,
  run: MutationRun,
  upload: DraftUpload,
  existingDraftId?: string,
  draftNamePrefix = "Dev",
): Promise<{
  appId: string;
  draftId: string;
  artifactSha256: string;
  revision: number;
  validation: unknown;
}> {
  run.failIfUnknown();
  // A validation OpenCloud may still be running (one it said is running, or
  // one whose reply never came) is rejoined for its exact draft and revision.
  const retainedValidation = run.checkpoint?.validation;
  let validationProgress = retainedValidation?.state === "progress" || retainedValidation?.state === "dispatched"
    ? retainedValidation : null;
  // A deploy finds its draft only through the validation it rejoins; a
  // development workflow names its own.
  const hadExplicitDraft = existingDraftId !== undefined;
  const draftFromRejoin = validationProgress !== null && !hadExplicitDraft;
  /**
   * The kept validation no longer describes the draft (edited elsewhere, or
   * holding other files): forget it and resume as an ordinary run, which
   * applies this source again and validates the new revision.
   */
  const dropKeptValidation = async () => {
    await run.dropValidation();
    validationProgress = null;
  };
  if (validationProgress) {
    if (existingDraftId && existingDraftId !== validationProgress.draftId) {
      throw new CliContractError("MUTATION_REPLAY_MISMATCH", "Validation progress belongs to a different source draft");
    }
    existingDraftId = validationProgress.draftId;
  }
  printBundleFiles(bundle.files);
  printBundleWarnings([...bundle.warnings, ...cliBundleWarnings(bundle)]);
  const note = sourceOnlyNote(upload.sourceOnlyFiles, platformBuilt(bundle), containerSourceBuilt(bundle));
  if (note) process.stderr.write(`${note}\n`);
  if (
    run.checkpoint?.artifactSha256 &&
    run.checkpoint.artifactSha256 !== bundle.sha256
  ) {
    throw new CliContractError(
      "MUTATION_INTENT_CHANGED",
      "Local source no longer matches the journaled workflow artifact",
    );
  }
  let draft: { id: string; revision: number };
  if (existingDraftId) {
    if (
      run.checkpoint?.draftId &&
      run.checkpoint.draftId !== existingDraftId
    ) {
      throw new CliContractError(
        "MUTATION_REPLAY_MISMATCH",
        "The local development draft differs from the journaled workflow",
      );
    }
    const existing = await control.call("getDraft", {
      appId: bundle.manifest.appId,
      draftId: existingDraftId,
    }).catch(async (error: unknown) => {
      if (draftFromRejoin && error instanceof ApiError && error.status === 404) {
        await run.settleValidation("refused");
        throw callerFailure(new CliContractError("DRAFT_NOT_OPEN",
          `The draft this command was waiting on (${existingDraftId}) no longer exists, so its validation can't be rejoined. Nothing was sent; run the command again to start from a new draft.`));
      }
      throw error;
    });
    if (["deploying", "deployed", "discarded"].includes(existing.status)) {
      if (draftFromRejoin) {
        // Closed elsewhere after this command stopped waiting: there is
        // nothing to rejoin, so the next run starts from a new draft.
        await run.settleValidation("refused");
        throw callerFailure(new CliContractError("DRAFT_NOT_OPEN",
          `The draft this command was waiting on (${existing.id}) is ${existing.status} now, so its validation can't be rejoined. Nothing was sent; run the command again to start from a new draft.`));
      }
      throw devDraftClosed(existing.id, existing.status);
    }
    draft = { id: existing.id, revision: existing.revision };
    if (validationProgress && draft.revision !== validationProgress.revision) await dropKeptValidation();
  } else {
    await run.markAttempted();
    const created = await control.call(
      "createDraft",
      {
        appId: bundle.manifest.appId,
        body: {
          name: `${draftNamePrefix} ${manifestReleaseLabel(bundle.manifest)}`,
          cloneActive: false,
        },
      },
      { idempotencyKey: childIdempotencyKey(run, "draft") },
    );
    if (
      run.checkpoint?.draftId &&
      run.checkpoint.draftId !== created.id
    ) {
      throw new CliContractError(
        "MUTATION_REPLAY_MISMATCH",
        "OpenCloud did not replay the journaled draft coordinate",
      );
    }
    draft = { id: created.id, revision: created.revision };
  }
  await run.checkpointStage({
    stage: "draft_ready",
    artifactSha256: bundle.sha256,
    draftId: draft.id,
    revision: draft.revision,
  });
  let revision = draft.revision;
  let appliedCount = 0;
  /**
   * The source with OpenCloud's canonical opencloud.json in place of the
   * author manifest, as stored when OpenCloud resolves that manifest
   * differently from this CLI (usually an unpinned runtime.sdk.version).
   */
  const canonicalFiles = (): DraftFiles => {
    const canonical: DraftFiles = new Map(upload.files);
    canonical.delete(bundle.sourceManifest);
    const manifest = Buffer.from(serializeBundleManifest(bundle.manifest));
    canonical.set("opencloud.json", { content: manifest, sha256: sha256Hex(manifest) });
    return canonical;
  };
  const sameFiles = (local: DraftFiles, remote: Map<string, { sha256: string }>) =>
    local.size === remote.size && [...local].every(([file, value]) => remote.get(file)?.sha256 === value.sha256);
  const applyAndValidate = async (source: DraftFiles) => {
  let local = source;
  for (let iteration = 0; iteration < 10_000; iteration += 1) {
    const current = await control.call("getDraft", {
      appId: bundle.manifest.appId,
      draftId: draft.id,
    });
    if (["deploying", "deployed", "discarded"].includes(current.status)) {
      if (!hadExplicitDraft || draftFromRejoin) {
        await run.settleValidation("refused");
        throw callerFailure(new CliContractError("DRAFT_NOT_OPEN",
          `The source draft (${draft.id}) is ${current.status} now, so it can't be updated or validated. Run the command again to start from a new draft.`));
      }
      throw devDraftClosed(draft.id, current.status);
    }
    revision = current.revision;
    const remoteFiles = await control.call("listDraftFiles", {
      appId: bundle.manifest.appId,
      draftId: draft.id,
    });
    const remote = new Map(
      remoteFiles
        .filter((file) => !file.deleted)
        .map((file) => [file.path, file]),
    );
    const changes: Array<{
      path: string;
      baseSha256?: string | null;
      contentBase64?: string;
      delete?: boolean;
    }> = [];
    for (const [file, value] of local) {
      const existing = remote.get(file);
      if (existing?.sha256 === value.sha256) continue;
      changes.push({
        path: file,
        ...(existing ? { baseSha256: existing.sha256 } : {}),
        contentBase64: value.content.toString("base64"),
      });
    }
    for (const [file, existing] of remote) {
      if (!local.has(file)) {
        changes.push({
          path: file,
          baseSha256: existing.sha256,
          delete: true,
        });
      }
    }
    changes.sort((left, right) => left.path.localeCompare(right.path));
    if (!changes.length) break;
    if (validationProgress) {
      // The kept validation is of this source's canonical manifest (a second
      // validation stopped): rejoin it as the draft holds it.
      if (upload.mode === "source" && sameFiles(canonicalFiles(), remote)) {
        local = canonicalFiles();
        break;
      }
      await dropKeptValidation();
    }
    const batch = changes.slice(0, 200);
    await run.checkpointStage({
      stage: "applying",
      artifactSha256: bundle.sha256,
      draftId: draft.id,
      revision,
      offset: appliedCount,
    });
    await run.markAttempted();
    const applied = await control.call("applyDraftChanges", {
      appId: bundle.manifest.appId,
      draftId: draft.id,
      body: {
        expectedRevision: revision,
        changes: batch,
      },
    });
    if (applied.draft.revision <= revision) {
      throw new CliContractError(
        "INVALID_DRAFT_RESPONSE",
        "OpenCloud did not advance the draft revision after applying changes",
      );
    }
    revision = applied.draft.revision;
    appliedCount += batch.length;
    await run.checkpointStage({
      stage: "applying",
      artifactSha256: bundle.sha256,
      draftId: draft.id,
      revision,
      offset: appliedCount,
    });
  }
  await run.markAttempted();
  const result = await validateDraftWithProgress(control, {
    appId: bundle.manifest.appId, draftId: draft.id, revision, journal: run,
    pinned: (await releaseContracts(control)).pinnedDraftValidation,
    manifest: {
      containerCount: bundle.manifest.schemaVersion === 3 ? bundle.manifest.containers?.length ?? 0 : 0,
      frontendBuild: platformBuilt(bundle),
      ...(containerSourceBuilt(bundle)
        ? { containerBuildTimeoutsSeconds: containerBuildTimeoutsSeconds(bundle) }
        : {}),
    },
  });
  if (validationProgress) {
    const receipt = run.checkpoint?.validation;
    if (receipt?.state !== "result" || receipt.draftId !== validationProgress.draftId ||
        receipt.revision !== validationProgress.revision || receipt.requestSha256 !== validationProgress.requestSha256 ||
        receipt.validationId !== result.id ||
        receipt.passed !== result.passed || receipt.artifactSha256 !== result.artifactSha256) {
      throw new CliContractError("MUTATION_REPLAY_MISMATCH", "Validation progress has no matching durable result; no files were overwritten");
    }
    // Canonical manifest normalization is a new deliberate edit after the
    // exact pending validation has returned and its result is durable.
    validationProgress = null;
  }
  if (!result.passed) {
    printValidationErrors(result.diagnostics);
    // A definite validation failure changed nothing live, so the next attempt,
    // usually after a fix, starts afresh instead of waiting on this one.
    await run.complete();
    throw new CliContractError(
      "DRAFT_VALIDATION_FAILED",
      "Authoritative server validation failed",
    );
  }
  return result;
  };
  let validation = await applyAndValidate(upload.files);
  if (serverBuilt(bundle)) {
    // The server built the frontend and/or containers, so its artifact is the release identity.
    await run.checkpointStage({
      stage: "validated",
      artifactSha256: bundle.sha256,
      draftId: draft.id,
      revision,
    });
    return {
      appId: bundle.manifest.appId,
      draftId: draft.id,
      artifactSha256: validation.artifactSha256!,
      revision: validation.revision,
      validation,
    };
  }
  let identity = await validatedArtifactIdentity(control, bundle, draft.id, validation);
  if (
    identity.artifactSha256 === null &&
    identity.comparison.manifestKeys.length &&
    upload.mode === "source"
  ) {
    // The server resolved the author manifest differently (usually an unpinned
    // runtime.sdk.version). Keep the source but send the canonical manifest,
    // exactly as bundle mode does.
    process.stderr.write(brandText(
      `OpenCloud resolved ${bundle.sourceManifest} differently from this CLI (${identity.comparison.manifestKeys.join(", ")}); storing the canonical opencloud.json with the release source.\n`,
    ));
    validation = await applyAndValidate(canonicalFiles());
    identity = await validatedArtifactIdentity(control, bundle, draft.id, validation);
  }
  if (identity.artifactSha256 === null) {
    // Nothing went live, and the next attempt, usually with changed source,
    // starts afresh instead of being held behind this one until a new key.
    await run.complete();
    throw new CliContractError(
      "ARTIFACT_MISMATCH",
      describeArtifactMismatch(
        identity.comparison,
        bundle.sha256,
        validation.artifactSha256,
      ) +
        (identity.draftChanged
          ? " The draft changed while OpenCloud validated it; run the command again."
          : ""),
    );
  }
  await run.checkpointStage({
    stage: "validated",
    artifactSha256: bundle.sha256,
    draftId: draft.id,
    revision,
  });
  return {
    appId: bundle.manifest.appId,
    draftId: draft.id,
    artifactSha256: identity.artifactSha256,
    revision: validation.revision,
    validation,
  };
}

/**
 * The release digest of a draft OpenCloud validated from this bundle's
 * files: the local digest when both archives match byte for byte, or
 * OpenCloud's when it built the same files and manifest but its zlib
 * compressed them differently. Otherwise the differences are returned.
 */
async function validatedArtifactIdentity(
  control: OpenCloudClient,
  bundle: Awaited<ReturnType<typeof buildBundle>>,
  draftId: string,
  validation: {
    revision: number;
    artifactSha256: string | null;
    manifest: unknown;
    artifactFiles: string[];
  },
): Promise<
  | { artifactSha256: string }
  | { artifactSha256: null; comparison: ArtifactComparison; draftChanged: boolean }
> {
  if (validation.artifactSha256 === bundle.sha256) {
    return { artifactSha256: bundle.sha256 };
  }
  const appId = bundle.manifest.appId;
  const [current, remoteFiles] = await Promise.all([
    control.call("getDraft", { appId, draftId }),
    control.call("listDraftFiles", { appId, draftId }),
  ]);
  const comparison = compareValidatedArtifact({
    localManifest: bundle.manifest,
    localFiles: bundle.files,
    localDigests: archiveFileDigests(bundle.archive),
    remoteDigests: new Map(
      remoteFiles
        .filter((file) => !file.deleted)
        .map((file) => [file.path, file.sha256]),
    ),
    validation,
  });
  // The listing describes what OpenCloud validated only if nothing changed since.
  if (
    comparison.sameContent &&
    validation.artifactSha256 &&
    current.revision === validation.revision
  ) {
    process.stderr.write(brandText(
      `OpenCloud's zlib compressed the same files differently from this runtime's (zlib ${process.versions.zlib}), so OpenCloud's digest ${validation.artifactSha256} identifies the release.\n`,
    ));
    return { artifactSha256: validation.artifactSha256 };
  }
  return {
    artifactSha256: null,
    comparison,
    draftChanged: current.revision !== validation.revision,
  };
}

function printValidationErrors(
  diagnostics: ReadonlyArray<{
    level: string;
    code?: string | undefined;
    path?: string | undefined;
    message: string;
  }>,
): void {
  const errors = diagnostics.filter((diagnostic) => diagnostic.level === "error");
  if (!errors.length) return;
  process.stderr.write(
    `Validation errors (${errors.length}):\n${errors
      .map((diagnostic) => `  [${diagnostic.code ?? "ERROR"}] ${diagnostic.path ? `${diagnostic.path}: ` : ""}${brandText(diagnostic.message)}`)
      .join("\n")}\n`,
  );
}

function childIdempotencyKey(run: MutationRun, stage: string): string {
  return `ocj1:${createHash("sha256")
    .update(run.idempotencyKey)
    .update("\0")
    .update(stage)
    .digest("hex")}`;
}

async function storeDevSession(
  sourceRoot: string,
  artifactSha256: string,
  session: DevSessionWire,
): Promise<void> {
  const serverArtifactSha256 = session.activeRevision?.artifactSha256;
  await saveDevState(sourceRoot, {
    schemaVersion: 1,
    appId: session.appId,
    draftId: session.draftId,
    sessionId: session.id,
    artifactSha256,
    ...(serverArtifactSha256 && serverArtifactSha256 !== artifactSha256
      ? { serverArtifactSha256 }
      : {}),
    updatedAt: new Date().toISOString(),
  });
}

async function terminalRetainedDevSession(
  control: OpenCloudClient,
  appId: string,
  sessionId: string,
): Promise<DevSessionWire | null | undefined> {
  try {
    const session = (await control.call("getDevSession", {
      appId,
      sessionId,
    })) as DevSessionWire;
    return ["stopped", "expired"].includes(session.status)
      ? session
      : undefined;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

async function followDurableOperation(
  control: OpenCloudClient,
  operationId: string,
  intervalMs = 2_000,
  timeoutMs = 15 * 60 * 1_000,
): Promise<NonNullable<ReturnType<typeof operationFrom>>> {
  const followed = await followOperation({
    client: control,
    started: { id: operationId, state: "queued" },
    options: {
      follow: true,
      interval: String(intervalMs / 1_000),
      timeout: String(timeoutMs / 1_000),
    },
  });
  const operation = operationFrom(followed);
  if (!operation) {
    throw new CliContractError(
      "INVALID_OPERATION_RESPONSE",
      "OpenCloud returned an invalid durable operation",
    );
  }
  return operation;
}

function idempotencyKey(options: { idempotencyKey?: string }): string {
  const key = options.idempotencyKey?.trim() ?? "";
  if (key.length < 8 || key.length > 200) {
    throw new CliContractError(
      "INVALID_IDEMPOTENCY_KEY",
      "--idempotency-key must contain 8 through 200 characters",
    );
  }
  // Sent as a header and kept by OpenCloud with the request, so a pasted
  // credential is refused here too, as the journal refuses it, never repeated.
  const credential = credentialShape(key);
  if (credential) {
    throw new CliContractError(
      "INVALID_IDEMPOTENCY_KEY",
      `This idempotency key looks like ${credential}; don't put credentials in idempotency keys. Choose a key that names the change, such as import-2026-11-20-1.`,
    );
  }
  return key;
}

async function outputOperation(
  control: OpenCloudClient,
  started: unknown,
  options: OperationOptions,
): Promise<void> {
  output(await followOperation({ client: control, started, options }));
}

function encoded(value: unknown): string {
  return encodeURIComponent(String(value));
}

interface DraftFileExpectation {
  path: string;
  deleted: boolean;
  sha256?: string | undefined;
}

function draftFileExpectations(changes: unknown): DraftFileExpectation[] {
  if (!Array.isArray(changes) || changes.length === 0) {
    throw new CliContractError(
      "INVALID_DRAFT_CHANGES",
      "Draft changes must be a non-empty array",
    );
  }
  const expected = new Map<string, DraftFileExpectation>();
  for (const item of changes) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new CliContractError(
        "INVALID_DRAFT_CHANGES",
        "Every draft change must be an object",
      );
    }
    const change = item as Record<string, unknown>;
    if (typeof change.path !== "string" || !change.path) {
      throw new CliContractError(
        "INVALID_DRAFT_CHANGES",
        "Every draft change must have a path",
      );
    }
    if (change.delete === true) {
      expected.set(change.path, { path: change.path, deleted: true });
      continue;
    }
    if (
      (typeof change.content === "string") ===
      (typeof change.contentBase64 === "string")
    ) {
      throw new CliContractError(
        "INVALID_DRAFT_CHANGES",
        `Exactly one content encoding is required for ${change.path}`,
      );
    }
    const content =
      typeof change.content === "string"
        ? Buffer.from(change.content, "utf8")
        : Buffer.from(String(change.contentBase64), "base64");
    expected.set(change.path, {
      path: change.path,
      deleted: false,
      sha256: createHash("sha256").update(content).digest("hex"),
    });
  }
  return [...expected.values()];
}

function draftFilesMatchExpectations(
  files: unknown,
  expectations: DraftFileExpectation[],
): boolean {
  if (!Array.isArray(files)) return false;
  const current = new Map<string, Record<string, unknown>>();
  for (const value of files) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      typeof (value as Record<string, unknown>).path === "string"
    ) {
      current.set(
        String((value as Record<string, unknown>).path),
        value as Record<string, unknown>,
      );
    }
  }
  return expectations.every((expected) => {
    const actual = current.get(expected.path);
    if (expected.deleted) return !actual || actual.deleted === true;
    return (
      actual?.deleted === false && actual.sha256 === expected.sha256
    );
  });
}

function manifestReleaseLabel(manifest: {
  schemaVersion: number;
  version?: string;
}): string {
  return manifest.schemaVersion === 2 && manifest.version
    ? manifest.version
    : "publisher-versioned schema 3";
}

function onboardingApiUrl(): string {
  return (
    program.opts<{ apiUrl?: string }>().apiUrl ??
    availableSession()?.apiUrl ??
    "https://api.opencloud.ai"
  );
}

function parseOnboardingResponse(value: unknown): AgentOnboardingResponse {
  if (
    !value ||
    typeof value !== "object" ||
    typeof (value as { onboardingId?: unknown }).onboardingId !== "string" ||
    typeof (value as { launchUrl?: unknown }).launchUrl !== "string" ||
    typeof (value as { state?: unknown }).state !== "string"
  ) {
    throw new Error("OpenCloud returned an invalid onboarding response");
  }
  return value as AgentOnboardingResponse;
}

async function persistOnboardingResponse(
  response: AgentOnboardingResponse,
  apiUrl: string,
  file: string,
): Promise<Record<string, unknown>> {
  const { completionToken, credential, ...safe } = response;
  if (credential?.token && response.app) {
    await saveSession(file, {
      schemaVersion: 2,
      state: "ready",
      apiUrl,
      appId: response.app.id,
      ...(response.app.appUrl ? { appUrl: response.app.appUrl } : {}),
      token: credential.token,
      credentialExpiresAt: credential.expiresAt,
    });
    return {
      ...safe,
      credential: {
        expiresAt: credential.expiresAt,
        storedIn: file,
      },
      next: "The app-scoped credential is stored locally. Continue building, give the owner launchUrl as their primary link while confirmation is pending, and do not print the session file.",
    };
  }
  if (completionToken) {
    await saveSession(file, {
      schemaVersion: 1,
      state: "awaiting_email_verification",
      apiUrl,
      onboardingId: response.onboardingId,
      completionToken,
      verificationExpiresAt: response.verification.expiresAt,
    });
    return {
      ...safe,
      credential: null,
      sessionFile: file,
      next: brandText("Give the user launchUrl, ask them to confirm the project email, then run opencloud onboard-complete. Do not print the session file."),
    };
  }
  return {
    ...safe,
    credential: null,
    sessionFile: file,
    next: brandText("Give the owner launchUrl. Email verification is still pending; run opencloud onboard-complete after they confirm."),
  };
}

program
  .command("login")
  .description("Sign in to an existing OpenCloud account in your browser")
  .option("--force", "replace and revoke the currently stored account login")
  .option("--no-browser", "print the approval URL without opening a browser")
  .action(async (options) => {
    const apiUrl = normalizeApiUrl(targetApiUrl());
    const existing = await credentialStore.loadAccount(apiUrl);
    if (existing && !options.force) {
      try {
        const fresh = await freshAccountCredential(credentialStore, apiUrl);
        output({
          state: "authenticated",
          apiUrl,
          ...(await signedInUser(
            new OpenCloudClient({ apiUrl, token: fresh.credential.accessToken }),
          )),
          credential: {
            backend: fresh.backend,
            storedIn: fresh.location,
            accessExpiresAt: fresh.credential.accessExpiresAt,
            refreshExpiresAt: fresh.credential.refreshExpiresAt,
          },
          next: brandText("Already signed in. To sign in as someone else, run opencloud login --force. Otherwise run opencloud app list, then opencloud app connect <app-id> in the app directory."),
        });
        return;
      } catch (error) {
        const refused = new Error(
          "The stored login could not be refreshed. Run opencloud login --force to replace it.",
        );
        // An expired or revoked login is the caller's to replace; an outage is not.
        throw isCallerFailure(error) ? callerFailure(refused) : refused;
      }
    }
    if (existing) {
      await revokeAccountCredential(existing.credential);
      await credentialStore.deleteAccount(apiUrl);
      const binding = availableWorkspace();
      if (binding) {
        await credentialStore.deleteWorkspace(binding.apiUrl, binding.appId);
      }
    }
    const authorization = await beginDeviceAuthorization(apiUrl);
    process.stderr.write(
      `Open this URL to approve the CLI:\n${authorization.verificationUriComplete}\n`,
    );
    const browserOpened =
      options.browser !== false
        ? openBrowser(authorization.verificationUriComplete)
        : false;
    const account = await completeDeviceAuthorization(authorization);
    const stored = await credentialStore.saveAccount(account);
    output({
      state: "authenticated",
      apiUrl,
      ...(await signedInUser(
        new OpenCloudClient({ apiUrl, token: account.accessToken }),
      )),
      browserOpened,
      credential: {
        backend: stored.backend,
        storedIn: stored.location,
        accessExpiresAt: account.accessExpiresAt,
        refreshExpiresAt: account.refreshExpiresAt,
      },
      next: brandText("Run opencloud app list, then opencloud app connect <app-id> in the app directory."),
    });
  });

const auth = program
  .command("auth")
  .description("Inspect or clear the stored OpenCloud account login");

auth
  .command("status")
  .description("Show redacted account and workspace authentication status")
  .action(async () => {
    const apiUrl = normalizeApiUrl(targetApiUrl());
    const existing = await credentialStore.loadAccount(apiUrl);
    let account:
      | {
          state: "authenticated";
          backend: string;
          storedIn: string;
          accessExpiresAt: string;
          refreshExpiresAt: string;
        }
      | { state: "needs_login"; reason: string }
      | null = null;
    let user: Awaited<ReturnType<typeof signedInUser>> = { user: null };
    if (existing) {
      try {
        const fresh = await freshAccountCredential(credentialStore, apiUrl);
        user = await signedInUser(
          new OpenCloudClient({ apiUrl, token: fresh.credential.accessToken }),
        );
        account = {
          state: "authenticated",
          backend: fresh.backend,
          storedIn: fresh.location,
          accessExpiresAt: fresh.credential.accessExpiresAt,
          refreshExpiresAt: fresh.credential.refreshExpiresAt,
        };
      } catch (error) {
        account = {
          state: "needs_login",
          reason: brandText(error instanceof Error ? error.message : String(error)),
        };
      }
    }
    const binding = availableWorkspace();
    const workspaceCredential = binding
      ? await credentialStore.loadWorkspace(binding.apiUrl, binding.appId)
      : null;
    let defaultWorkspace:
      | ResolvedWorkspacePin
      | { state: "invalid"; source: "env:OPENCLOUD_WORKSPACE" | "flag"; reason: string }
      | null = null;
    try {
      defaultWorkspace = effectiveWorkspacePin({ apiUrl });
    } catch (error) {
      defaultWorkspace = {
        state: "invalid",
        source:
          program.getOptionValueSource("workspace") === "cli"
            ? "flag"
            : "env:OPENCLOUD_WORKSPACE",
        reason: brandText(error instanceof Error ? error.message : String(error)),
      };
    }
    output({
      authenticated: account?.state === "authenticated",
      apiUrl,
      ...user,
      account,
      defaultWorkspace,
      workspace: binding
        ? {
            bindingFile: workspaceFile(),
            appId: binding.appId,
            appName: binding.appName,
            appUrl: binding.appUrl,
            credential: workspaceCredential
              ? {
                  present: true,
                  active:
                    Date.parse(workspaceCredential.credential.expiresAt) >
                    Date.now(),
                  expiresAt: workspaceCredential.credential.expiresAt,
                  backend: workspaceCredential.backend,
                  storedIn: workspaceCredential.location,
                }
              : { present: false },
          }
        : null,
      legacyOnboardingSession: availableSession()?.state ?? null,
    });
  });

async function logout(): Promise<void> {
  const apiUrl = normalizeApiUrl(targetApiUrl());
  const existing = await credentialStore.loadAccount(apiUrl);
  if (existing) await revokeAccountCredential(existing.credential);
  const binding = availableWorkspace();
  if (binding) {
    await credentialStore.deleteWorkspace(binding.apiUrl, binding.appId);
  }
  await credentialStore.deleteAccount(apiUrl);
  const legacyOnboardingSession = availableSession();
  const legacyOnboardingSessionRemoved = await deleteSession(sessionFile());
  output({
    state: "logged_out",
    apiUrl,
    remoteLoginRevoked: Boolean(existing),
    currentWorkspaceCredentialRemoved: Boolean(binding),
    workspaceBindingRetained: binding ? workspaceFile() : null,
    legacyOnboardingSessionRemoved: legacyOnboardingSessionRemoved
      ? (legacyOnboardingSession?.state ?? true)
      : false,
    next: brandText(
      binding
        ? "The non-secret app binding remains. Run opencloud login to reconnect it later."
        : "Run opencloud login to sign in again.",
    ),
  });
}

auth
  .command("logout")
  .description("Revoke and clear the CLI login")
  .action(logout);
program
  .command("logout")
  .description("Revoke and clear the CLI login")
  .action(logout);

program
  .command("whoami")
  .description("Show who the CLI is signed in as and which credential it uses")
  .action(async () => {
    const flag = explicitWorkspaceFlag();
    if (flag !== undefined) {
      parseWorkspaceId(flag, "--workspace");
    }
    const authority = await managementAuthority();
    const identity = await readIdentity(authority.control);
    if (!identity) {
      throw callerFailure(new Error(
        `${IDENTITY_UNSUPPORTED} Run opencloud auth status for the local login state.`,
      ));
    }
    const workspacePin = inspectWorkspacePin(authority.apiUrl);
    const defaultWorkspace = workspacePin.pin ?? workspacePin.invalid;
    output({
      apiUrl: authority.apiUrl,
      user: identity.user,
      credential: { ...identity.credential, source: authority.source },
      ...(defaultWorkspace ? { defaultWorkspace } : {}),
    });
  });

const workspace = program
  .command("workspace")
  .description("List or pin the default OpenCloud workspace for this CLI");

workspace
  .command("list")
  .description("List active OpenCloud workspaces accessible to the signed-in account")
  .action(async () => {
    const apiUrl = normalizeApiUrl(targetApiUrl());
    const workspacePin = inspectWorkspacePin(apiUrl);
    const views = await fetchAccessibleWorkspaces(await managementClient());
    const workspaces = summarizeWorkspaces(
      views,
      workspacePin.pin?.workspaceId ?? null,
    );
    const matched = workspacePin.pin
      ? (workspaces.find((item) => item.pinned) ?? null)
      : null;
    output({
      apiUrl,
      pinned: workspacePin.pin
        ? {
            workspaceId: workspacePin.pin.workspaceId,
            source: workspacePin.pin.source,
            ...(matched
              ? {
                  name: matched.name,
                  plan: matched.plan,
                  role: matched.role,
                  status: matched.status,
                }
              : {}),
          }
        : workspacePin.invalid,
      workspaces,
    });
  });

workspace
  .command("current")
  .description("Show the active pinned OpenCloud workspace and where it came from")
  .action(async () => {
    const apiUrl = normalizeApiUrl(targetApiUrl());
    const settingsFile = workspaceSettingsFile();
    const workspacePin = inspectWorkspacePin(apiUrl);
    const { pin: pinned, invalid, savedWorkspaceId } = workspacePin;
    let matched: ReturnType<typeof summarizeWorkspaces>[number] | null = null;
    if (pinned) {
      try {
        const control = await managementClient();
        const views = await fetchAccessibleWorkspaces(control);
        matched =
          summarizeWorkspaces(views, pinned.workspaceId).find(
            (item) => item.pinned,
          ) ?? null;
      } catch {
        // Offline or unauthenticated checks still report the local pin.
      }
    }
    output({
      apiUrl,
      pinned: pinned
        ? {
            workspaceId: pinned.workspaceId,
            source: pinned.source,
            ...(matched
              ? {
                  name: matched.name,
                  plan: matched.plan,
                  role: matched.role,
                  status: matched.status,
                }
              : {}),
          }
        : invalid,
      savedDefault: savedWorkspaceId
        ? { workspaceId: savedWorkspaceId, settingsFile }
        : null,
      environmentOverride: Boolean(
        pinned?.source === "env:OPENCLOUD_WORKSPACE" &&
          savedWorkspaceId &&
          pinned.workspaceId !== savedWorkspaceId,
      ),
    });
  });

workspace
  .command("use")
  .description("Pin a default OpenCloud workspace UUID for the current API URL")
  .argument("<workspace-id>", "workspace UUID from opencloud workspace list")
  .action(async (workspaceIdArg) => {
    const apiUrl = normalizeApiUrl(targetApiUrl());
    const workspaceId = parseWorkspaceId(workspaceIdArg, "<workspace-id>");
    const settingsFile = workspaceSettingsFile();
    let verified = false;
    let matched: ReturnType<typeof summarizeWorkspaces>[number] | null = null;
    try {
      const control = await managementClient();
      const views = await fetchAccessibleWorkspaces(control);
      const summaries = summarizeWorkspaces(views, workspaceId);
      matched = summaries.find((item) => item.pinned) ?? null;
      if (!matched) {
        throw callerFailure(
          new CliContractError(
            "WORKSPACE_NOT_FOUND",
            `Workspace ${workspaceId} is not available to this account. Run opencloud workspace list to see available workspaces.`,
            {
              details: {
                choices: summaries.map((item) => ({
                  id: item.id,
                  name: item.name,
                  plan: item.plan,
                  role: item.role,
                })),
              },
            },
          ),
        );
      }
      verified = true;
    } catch (error) {
      if (
        error instanceof CliContractError ||
        !(error instanceof ApiError) ||
        (error.status !== 403 && error.status !== 404)
      ) {
        throw error;
      }
      // Older installations that do not expose GET /v1/workspaces to CLI logins
      // can still store a validated UUID obtained from the dashboard or 409 details.
    }
    const envState = inspectEnvWorkspace();
    setSavedWorkspace(settingsFile, apiUrl, workspaceId);
    output({
      state: "pinned",
      apiUrl,
      workspaceId,
      verified,
      ...(matched
        ? {
            name: matched.name,
            plan: matched.plan,
            role: matched.role,
            status: matched.status,
          }
        : {}),
      settingsFile,
      ...(envState.state === "pinned" && envState.pin.workspaceId !== workspaceId
        ? {
            activeWorkspaceId: envState.pin.workspaceId,
            activeSource: envState.pin.source,
            note: brandText(
              "OPENCLOUD_WORKSPACE is set in this shell and takes precedence over the saved default until unset or overridden with --workspace.",
            ),
          }
        : envState.state === "invalid"
          ? {
              invalidEnvironmentVariable: {
                name: "OPENCLOUD_WORKSPACE",
                reason: envState.reason,
              },
              note: brandText(
                "OPENCLOUD_WORKSPACE is set to an invalid value in this shell and will cause workspace-aware commands to fail until unset or fixed.",
              ),
            }
          : {}),
    });
  });

workspace
  .command("clear")
  .description("Remove the saved default OpenCloud workspace for the current API URL")
  .action(() => {
    const apiUrl = normalizeApiUrl(targetApiUrl());
    const settingsFile = workspaceSettingsFile();
    const envState = inspectEnvWorkspace();
    const { cleared, previousWorkspaceId } = clearSavedWorkspace(
      settingsFile,
      apiUrl,
    );
    output({
      state: "cleared",
      apiUrl,
      cleared,
      previousWorkspaceId,
      settingsFile,
      ...(envState.state === "pinned"
        ? {
            activeWorkspaceId: envState.pin.workspaceId,
            activeSource: envState.pin.source,
            note: brandText(
              "OPENCLOUD_WORKSPACE is still set in this shell and will remain active until unset.",
            ),
          }
        : envState.state === "invalid"
          ? {
              invalidEnvironmentVariable: {
                name: "OPENCLOUD_WORKSPACE",
                reason: envState.reason,
              },
              note: brandText(
                "OPENCLOUD_WORKSPACE is set to an invalid value in this shell and will cause workspace-aware commands to fail until unset or fixed.",
              ),
            }
          : {}),
    });
  });

program
  .command("onboard")
  .description(
    "Create an email-based OpenCloud identity and automatically addressed project",
  )
  .requiredOption("--email <email>", "user email address")
  .requiredOption("--name <name>", "project title")
  .addOption(
    new Option("--visibility <visibility>", "public or private")
      .choices(["public", "private"])
      .default("private"),
  )
  .option("--idempotency-key <uuid>", "safe retry key")
  .action(async (options) => {
    const apiUrl = onboardingApiUrl();
    const file = sessionFile();
    const stored = loadSession(file);
    if (stored?.state === "ready") {
      throw callerFailure(new Error(
        `This workspace is already connected to ${stored.appId}. Use another --session-file for a new project.`,
      ));
    }
    if (stored?.state === "awaiting_email_verification") {
      throw callerFailure(new Error(
        "Email verification is already pending. Confirm it and run opencloud onboard-complete.",
      ));
    }
    const request = {
      email: String(options.email).trim().toLowerCase(),
      projectName: String(options.name).trim(),
      visibility: options.visibility as "public" | "private",
    };
    if (
      stored?.state === "starting" &&
      (stored.apiUrl !== apiUrl ||
        stored.email !== request.email ||
        stored.projectName !== request.projectName ||
        stored.visibility !== request.visibility)
    ) {
      throw callerFailure(new Error(
        "A different onboarding request is already pending in this session file. Re-run the original request or use another --session-file.",
      ));
    }
    if (
      stored?.state === "starting" &&
      options.idempotencyKey &&
      options.idempotencyKey !== stored.idempotencyKey
    ) {
      throw callerFailure(new Error(
        "The pending onboarding request already has a retry key. Omit --idempotency-key or use another --session-file.",
      ));
    }
    const idempotencyKey =
      options.idempotencyKey ??
      (stored?.state === "starting" ? stored.idempotencyKey : randomUUID());
    await saveSession(file, {
      schemaVersion: 1,
      state: "starting",
      apiUrl,
      idempotencyKey,
      ...request,
    });
    const response = parseOnboardingResponse(
      await new OpenCloudClient({ apiUrl }).post(
        "/v1/onboarding/agent",
        request,
        idempotencyKey,
      ),
    );
    output(await persistOnboardingResponse(response, apiUrl, file));
  });

program
  .command("onboard-complete")
  .description("Finish onboarding after an existing user confirms by email")
  .action(async () => {
    const file = sessionFile();
    const stored = loadSession(file);
    if (!stored) {
      throw callerFailure(new Error("No OpenCloud onboarding session was found"));
    }
    if (stored.state === "ready") {
      output({
        state: "ready",
        appId: stored.appId,
        appUrl: stored.appUrl,
        credential: {
          expiresAt: stored.credentialExpiresAt,
          storedIn: file,
        },
      });
      return;
    }
    if (stored.state === "starting") {
      throw callerFailure(new Error(
        "The initial onboarding request has not completed. Re-run the same opencloud onboard command.",
      ));
    }
    const response = parseOnboardingResponse(
      await new OpenCloudClient({ apiUrl: stored.apiUrl }).post(
        `/v1/onboarding/agent/${encodeURIComponent(stored.onboardingId)}/complete`,
        { completionToken: stored.completionToken },
      ),
    );
    output(await persistOnboardingResponse(response, stored.apiUrl, file));
  });

program
  .command("doctor")
  .description(
    "Print redacted CLI, identity, endpoint, and platform diagnostics",
  )
  .action(async () => {
    const options = program.opts<{ apiUrl?: string; token?: string }>();
    const file = sessionFile();
    const stored = availableSession();
    const binding = availableWorkspace();
    const account = await credentialStore.loadAccount(
      normalizeApiUrl(
        options.apiUrl ?? binding?.apiUrl ?? stored?.apiUrl ?? DEFAULT_API_URL,
      ),
    );
    const workspaceCredential = binding
      ? await credentialStore.loadWorkspace(binding.apiUrl, binding.appId)
      : null;
    const apiUrl =
      options.apiUrl ??
      binding?.apiUrl ??
      account?.credential.apiUrl ??
      stored?.apiUrl ??
      null;
    const token =
      options.token ??
      workspaceCredential?.credential.token ??
      account?.credential.accessToken ??
      (stored?.state === "ready" ? stored.token : null);
    output(
      await doctorDiagnostics({
        apiUrl,
        token,
        cliVersion: CLI_VERSION,
        currentDirectory: process.cwd(),
        sessionFile: file,
        identitySource: options.token
          ? "environment-or-flag"
          : workspaceCredential
            ? "workspace-credential"
            : account
              ? "account-login"
              : stored
                ? "session-file"
                : "none",
        sessionState: binding ? "connected" : (stored?.state ?? null),
        appId:
          binding?.appId ?? (stored?.state === "ready" ? stored.appId : null),
        credentialExpiresAt:
          workspaceCredential?.credential.expiresAt ??
          (stored?.state === "ready" ? stored.credentialExpiresAt : null),
        workspaceBindingFile: binding ? workspaceFile() : null,
        accountLogin: account
          ? {
              backend: account.backend,
              storedIn: account.location,
              accessExpiresAt: account.credential.accessExpiresAt,
              refreshExpiresAt: account.credential.refreshExpiresAt,
            }
          : null,
      }),
    );
  });

const telemetry = program
  .command("telemetry")
  .description("Inspect or change automatic error reports to OpenCloud");

telemetry
  .command("status")
  .description("Show whether error reports are sent, and which setting decides")
  .action(() => output(errorReporter.status()));

telemetry
  .command("enable")
  .description("Send error reports to OpenCloud (the default)")
  .action(() => {
    errorReporter.configure(true);
    output(errorReporter.status());
  });

telemetry
  .command("disable")
  .description("Stop sending error reports")
  .action(() => {
    errorReporter.configure(false);
    output(errorReporter.status());
  });

const issue = program
  .command("issue")
  .description("Submit and track OpenCloud platform issues");

issue
  .command("submit")
  .description("Submit a platform issue and receive a unique issue number for status tracking")
  .requiredOption("--title <title>", "short summary of the platform issue (1-300 characters)")
  .option("--details <text>", "reproduction steps, expected vs. actual behavior, or extra context")
  .option("--details-file <path>", "read issue details from a UTF-8 file instead of --details")
  .option("--error <text>", "error output or stack trace to attach (redacted on the server)")
  .option("--app <app-id>", "associated OpenCloud app UUID")
  .option("--request-id <id>", "x-request-id from a failing OpenCloud API call")
  .option("--operation-id <uuid>", "failing OpenCloud operation UUID")
  .option("--command <name>", "command or workflow being run when the issue happened")
  .option("--idempotency-key <key>", "optional stable key (8-200 characters) to safely retry submission without creating duplicates")
  .option("--follow", "wait until the issue reaches resolved or wont_fix", false)
  .option("--interval <seconds>", "poll interval while waiting with --follow", "10")
  .option("--timeout <seconds>", "maximum follow time in seconds with --follow", "900")
  .action(async (options) => {
    if (options.details !== undefined && options.detailsFile !== undefined) {
      throw callerFailure(
        new CliContractError(
          "INVALID_OPTIONS",
          "Pass --details or --details-file, not both.",
        ),
      );
    }
    const details =
      options.detailsFile !== undefined
        ? await readFile(callerPath(String(options.detailsFile)), "utf8").catch(
            (error: unknown) => {
              throw callerFailure(error);
            },
          )
        : options.details !== undefined
          ? String(options.details)
          : undefined;
    const idempotencyKey = parseOptionalIssueIdempotencyKey(options.idempotencyKey);
    const intervalMs = options.follow
      ? parseBoundedNumber(options.interval, "--interval", 0.05, 300, false) * 1_000
      : 0;
    const timeoutMs = options.follow
      ? parseBoundedNumber(options.timeout, "--timeout", 0.1, 86_400, false) * 1_000
      : 0;
    const input = computeInput("submitPlatformIssue", {
      body: {
        title: String(options.title),
        ...(details !== undefined ? { details } : {}),
        ...(options.error !== undefined ? { errorText: String(options.error) } : {}),
        ...(options.app !== undefined ? { appId: String(options.app) } : {}),
        ...(options.requestId !== undefined ? { requestId: String(options.requestId) } : {}),
        ...(options.operationId !== undefined ? { operationId: String(options.operationId) } : {}),
        ...(options.command !== undefined ? { command: String(options.command) } : {}),
        client: {
          name: "opencloud-cli",
          version: CLI_VERSION,
          platform: process.platform,
          arch: process.arch,
          runtime: runtimeDescription(),
        },
      },
    });
    const { control, apiUrl } = await managementAuthority();
    let submitted: UserPlatformIssue;
    try {
      submitted = await control.call(
        "submitPlatformIssue",
        input,
        idempotencyKey ? { idempotencyKey } : {},
      );
    } catch (error) {
      return mapPlatformIssueError(error);
    }
    if (!isTerminalIssueStatus(submitted.status) || submitted.notificationPending) {
      try {
        recordTrackedIssue(trackedIssuesFile(), apiUrl, submitted.issueNumber);
      } catch {
        // Local notification tracking never fails an accepted issue submission.
      }
    }
    if (!options.follow) {
      output(submitted);
      return;
    }
    const followed = await followPlatformIssue({
      issueNumber: String(submitted.issueNumber),
      initial: submitted,
      readIssue: (number) => readPlatformIssue(control, number),
      acknowledge: (items) => ackPlatformIssueNotifications(control, items),
      intervalMs,
      timeoutMs,
    });
    if (isTerminalIssueStatus(followed.status) && !followed.notificationPending) {
      try {
        removeTrackedIssues(trackedIssuesFile(), apiUrl, [followed.issueNumber]);
      } catch {
        // Best-effort local cleanup.
      }
    }
    output(followed);
  });

issue
  .command("list")
  .description("List platform issues you submitted")
  .addOption(
    new Option("--status <status>", "filter by status (open is new + in_progress)")
      .choices([...USER_PLATFORM_ISSUE_LIST_STATUSES])
      .default("all"),
  )
  .option("--unseen", "show only issues with unacknowledged resolution notifications", false)
  .option("--limit <number>", "maximum issues per page (1-100)", "50")
  .option("--cursor <cursor>", "pagination cursor from a previous issue list response")
  .option("--ack", "acknowledge pending resolution notifications in the returned page", false)
  .action(async (options) => {
    const limit = parseDecimalInteger(options.limit, "--limit", 1, 100);
    const input = computeInput("listPlatformIssues", {
      query: {
        status: options.status,
        ...(options.unseen ? { unseen: "true" } : {}),
        limit,
        ...(options.cursor !== undefined ? { cursor: String(options.cursor) } : {}),
      },
    });
    const { control, apiUrl } = await managementAuthority();
    let page;
    try {
      page = await control.call("listPlatformIssues", input);
    } catch (error) {
      return mapPlatformIssueError(error);
    }
    const alreadyCleared = page.issues
      .filter((item) => isTerminalIssueStatus(item.status) && !item.notificationPending)
      .map((item) => item.issueNumber);
    if (!options.ack) {
      if (alreadyCleared.length > 0) {
        try {
          removeTrackedIssues(trackedIssuesFile(), apiUrl, alreadyCleared);
        } catch {
          // Best-effort local cleanup.
        }
      }
      output(page);
      return;
    }
    const ackItems = buildAckPayload(page.issues);
    if (ackItems.length === 0) {
      if (alreadyCleared.length > 0) {
        try {
          removeTrackedIssues(trackedIssuesFile(), apiUrl, alreadyCleared);
        } catch {
          // Best-effort local cleanup.
        }
      }
      output({ ...page, acknowledged: 0 });
      return;
    }
    const result = await ackPlatformIssueNotifications(control, ackItems);
    const ackedNumbers = ackItems.map((item) => item.issueNumber);
    const ackedSet = new Set(ackedNumbers);
    const allCleared =
      result.acknowledged === ackItems.length
        ? [...alreadyCleared, ...ackedNumbers]
        : alreadyCleared;
    if (allCleared.length > 0) {
      try {
        removeTrackedIssues(trackedIssuesFile(), apiUrl, allCleared);
      } catch {
        // Best-effort local cleanup.
      }
    }
    output({
      ...page,
      ...(result.acknowledged === ackItems.length
        ? {
            issues: page.issues.map((item) =>
              ackedSet.has(item.issueNumber)
                ? { ...item, notificationPending: false }
                : item,
            ),
            pendingNotificationCount: Math.max(
              0,
              page.pendingNotificationCount - result.acknowledged,
            ),
          }
        : {}),
      acknowledged: result.acknowledged,
    });
  });

issue
  .command("get")
  .description("Inspect one platform issue you submitted by its issue number")
  .argument("<issue-number>", "unique positive integer issue number (for example 42 or #42)")
  .option("--follow", "wait until the issue reaches resolved or wont_fix", false)
  .option("--interval <seconds>", "poll interval while waiting with --follow", "10")
  .option("--timeout <seconds>", "maximum follow time in seconds with --follow", "900")
  .option("--ack", "acknowledge a pending resolution notification for this issue", false)
  .action(async (rawIssueNumber, options) => {
    const issueNumber = parseIssueNumberArg(String(rawIssueNumber));
    const intervalMs = options.follow
      ? parseBoundedNumber(options.interval, "--interval", 0.05, 300, false) * 1_000
      : 0;
    const timeoutMs = options.follow
      ? parseBoundedNumber(options.timeout, "--timeout", 0.1, 86_400, false) * 1_000
      : 0;
    const { control, apiUrl } = await managementAuthority();
    let current = await readPlatformIssue(control, issueNumber);
    if (options.follow) {
      current = await followPlatformIssue({
        issueNumber,
        initial: current,
        readIssue: (number) => readPlatformIssue(control, number),
        acknowledge: (items) => ackPlatformIssueNotifications(control, items),
        intervalMs,
        timeoutMs,
      });
    } else if (options.ack) {
      const ackItems = buildAckPayload([current]);
      if (ackItems.length > 0) {
        const result = await ackPlatformIssueNotifications(control, ackItems);
        if (result.acknowledged > 0) {
          current = { ...current, notificationPending: false };
        }
      }
    }
    if (isTerminalIssueStatus(current.status) && !current.notificationPending) {
      try {
        removeTrackedIssues(trackedIssuesFile(), apiUrl, [current.issueNumber]);
      } catch {
        // Best-effort local cleanup.
      }
    }
    output(current);
  });

issue
  .command("ack")
  .description("Acknowledge pending resolution notifications for tracked platform issues")
  .argument("[issue-numbers...]", "issue numbers to acknowledge (for example 42 or #42)")
  .option("--all", "acknowledge all pending resolution notifications", false)
  .action(async (rawIssueNumbers: string[], options) => {
    const numbers = [
      ...new Set(rawIssueNumbers.map((value) => parseIssueNumberArg(String(value)))),
    ];
    if (options.all && numbers.length > 0) {
      throw callerFailure(
        new CliContractError(
          "INVALID_OPTIONS",
          "Pass issue numbers or --all, not both.",
        ),
      );
    }
    if (!options.all && numbers.length === 0) {
      throw callerFailure(
        new CliContractError(
          "INVALID_OPTIONS",
          "Pass one or more issue numbers or --all.",
        ),
      );
    }
    if (numbers.length > 100) {
      throw callerFailure(
        new CliContractError(
          "INVALID_OPTION",
          "At most 100 issue numbers can be acknowledged in one command.",
        ),
      );
    }
    const { control, apiUrl } = await managementAuthority();
    if (options.all) {
      let totalAcknowledged = 0;
      const ackedIssueNumbers: number[] = [];
      for (let round = 0; round < 20; round += 1) {
        let page;
        try {
          page = await control.call("listPlatformIssues", {
            query: { status: "all", unseen: "true", limit: 100 },
          });
        } catch (error) {
          return mapPlatformIssueError(error);
        }
        const ackItems = buildAckPayload(page.issues);
        if (ackItems.length === 0) break;
        const result = await ackPlatformIssueNotifications(control, ackItems);
        if (result.acknowledged === 0) break;
        totalAcknowledged += result.acknowledged;
        const confirmed = await confirmedAcknowledgedNumbers(
          control,
          ackItems,
          result.acknowledged,
        );
        for (const issueNumber of confirmed) {
          if (!ackedIssueNumbers.includes(issueNumber)) {
            ackedIssueNumbers.push(issueNumber);
          }
        }
        if (result.acknowledged === ackItems.length && page.nextCursor === null) {
          break;
        }
        if (confirmed.length === 0) break;
      }
      if (ackedIssueNumbers.length > 0) {
        try {
          removeTrackedIssues(trackedIssuesFile(), apiUrl, ackedIssueNumbers);
        } catch {
          // Best-effort local cleanup.
        }
      }
      output({ acknowledged: totalAcknowledged, issueNumbers: ackedIssueNumbers });
      return;
    }

    const fetched: UserPlatformIssue[] = [];
    for (const number of numbers) {
      fetched.push(await readPlatformIssue(control, number));
    }
    const ackItems = buildAckPayload(fetched);
    const alreadyCleared = fetched
      .filter((item) => isTerminalIssueStatus(item.status) && !item.notificationPending)
      .map((item) => item.issueNumber);
    if (ackItems.length === 0) {
      if (alreadyCleared.length > 0) {
        try {
          removeTrackedIssues(trackedIssuesFile(), apiUrl, alreadyCleared);
        } catch {
          // Best-effort local cleanup.
        }
      }
      output({ acknowledged: 0, issueNumbers: [] });
      return;
    }
    const result = await ackPlatformIssueNotifications(control, ackItems);
    const confirmed = await confirmedAcknowledgedNumbers(
      control,
      ackItems,
      result.acknowledged,
    );
    const cleared = [...alreadyCleared, ...confirmed];
    if (cleared.length > 0) {
      try {
        removeTrackedIssues(trackedIssuesFile(), apiUrl, cleared);
      } catch {
        // Best-effort local cleanup.
      }
    }
    output({
      acknowledged: result.acknowledged,
      issueNumbers: confirmed,
    });
  });

const app = program.command("app").description("Manage OpenCloud apps");

// Upload + validation or install may each take several transfer windows.
const packageTimeoutMs = 45 * 60 * 1_000;
const appExport = app.command("export").description("Export complete app source, database and managed files");
addOperationOptions(appExport.command("create").argument("<app-id>")
  .option("--example", "export a separately prepared fictional example", false))
  .action(async (appId, options: OperationOptions & { example: boolean }) => {
    const body = { example: options.example };
    await outputDurableMutation({
      commandId: "opencloud app export create", appId, safeScope: { appId }, safeRequest: body,
      explicitIdempotencyKey: options.idempotencyKey, ownerAccountLogin: true,
    }, options, (control, key) => control.call("exportApp", { appId, body }, { idempotencyKey: key }));
  });
appExport.command("get").argument("<app-id>").argument("<export-id>")
  .description("Get a ready export's checksum, expiry and authenticated download link")
  .action(async (appId, exportId) => {
    const control = (await ownerAccountLogin())?.control ?? client();
    output(await control.call("getAppExport", { appId, exportId }));
  });
appExport.command("download").argument("<app-id>").argument("<export-id>")
  .requiredOption("--output <path>", "save the ZIP to this private local file")
  .option("--force", "replace an existing output only after verifying the full download", false)
  .description("Stream a ZIP to disk and verify its size and SHA-256 before saving")
  .action(async (appId, exportId, options) => {
    const destination = callerPath(String(options.output));
    if (options.force !== true) await assertPathAbsent(destination, "OUTPUT_FILE_EXISTS");
    const control = (await ownerAccountLogin())?.control ?? client();
    const info = await control.call("getAppExport", { appId, exportId });
    // Use the authenticated API coordinate, never credentials on a returned URL.
    const response = await control.download(`/v1/apps/${appId}/exports/${exportId}/content`, packageTimeoutMs);
    output(await downloadToFile({ response, destination, force: options.force,
      expected: { bytes: info.bytes, sha256: info.sha256 } }));
  });
appExport.command("discard").argument("<app-id>").argument("<export-id>")
  .description("Discard the temporary export ZIP")
  .option("--idempotency-key <key>", "override the journal's stable retry key")
  .action(async (appId, exportId, options) => {
    await outputReplayMutation({ commandId: "opencloud app export discard", appId,
      safeScope: { appId, exportId }, safeRequest: { action: "discard-export" },
      explicitIdempotencyKey: options.idempotencyKey, ownerAccountLogin: true,
    }, (control, key) => control.call("deleteAppExport", { appId, exportId }, { idempotencyKey: key }));
  });

const appImport = app.command("import").description("Import a complete app into the signed-in account; install, publish and enable are separate actions");
appImport.command("upload").argument("<zip-path>")
  .requiredOption("--idempotency-key <key>", "stable retry key for this package")
  .description("Stream a local ZIP (up to 2 GiB) into private review; creates no app")
  .action(async (file, options) => {
    const key = idempotencyKey(options);
    const filename = callerPath(file);
    const metadata = await stat(filename);
    if (!metadata.isFile() || metadata.size <= 0 || metadata.size > portabilityLimits.archiveBytes) {
      throw new CliContractError("INVALID_APP_PACKAGE", "Choose a non-empty ZIP file of at most 2 GiB");
    }
    const result = await (await managementClient()).uploadFile("POST", "/v1/app-imports", filename, {
      contentType: "application/zip", idempotencyKey: key, timeoutMs: packageTimeoutMs,
    });
    output(appImportReviewSchema.parse(result));
  });
appImport.command("from-url").argument("<url>")
  .requiredOption("--sha256 <digest>", "expected SHA-256 of the ZIP")
  .requiredOption("--bytes <bytes>", "expected ZIP size in bytes")
  .requiredOption("--idempotency-key <key>", "stable retry key for this package")
  .description("Stage a reachable HTTPS ZIP with a pinned size and checksum")
  .action(async (url, options) => {
    const key = idempotencyKey(options);
    output(await (await managementClient()).call("importAppFromUrl", {
      body: { url, sha256: options.sha256, bytes: Number(options.bytes) },
    }, { idempotencyKey: key, timeoutMs: packageTimeoutMs }));
  });
appImport.command("from-export")
  .requiredOption("--source-app <app-id>", "source app UUID whose export is being copied")
  .requiredOption("--export <export-id>", "temporary export UUID on the source app")
  .requiredOption("--idempotency-key <key>", "stable retry key for this package")
  .description("Stage a new import directly from a completed export on an app you own in the same installation")
  .action(async (options) => {
    const key = idempotencyKey(options);
    output(await (await managementClient()).call("importAppFromExport", {
      body: { sourceAppId: String(options.sourceApp), exportId: String(options.export) },
    }, { idempotencyKey: key, timeoutMs: packageTimeoutMs }));
  });
appImport.command("inspect").argument("<manifest-url>")
  .description("Review and pin a shared example's manifest without creating an app")
  .action(async (url) => output(await (await managementClient()).call("inspectAppInstall", { body: { url } })));
appImport.command("stage").argument("<intent-id>")
  .requiredOption("--idempotency-key <key>", "stable retry key for this package")
  .description("Download and validate the exact reviewed example package")
  .action(async (intentId, options) => {
    const key = idempotencyKey(options);
    output(await (await managementClient()).call("stageAppInstall", { intentId }, {
      idempotencyKey: key, timeoutMs: packageTimeoutMs,
    }));
  });
appImport.command("get").argument("<import-id>")
  .description("Read package review, identity mappings and install progress")
  .action(async (importId) => output(await (await managementClient()).call("getAppImport", { importId })));
appImport.command("install").argument("<import-id>")
  .requiredOption("--name <name>", "name of the new private app")
  .option("--mappings <json-file>", "JSON object mapping every source user UUID to a destination user UUID")
  .option("--workspace <workspace-id>", "workspace UUID to install into (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .requiredOption("--idempotency-key <key>", "stable retry key for this installation")
  .description("Install a reviewed full copy as a new private draft with staged data")
  .action(async (importId, options) => {
    const key = idempotencyKey(options);
    const pinnedWorkspace = effectiveWorkspacePin({ flagValue: options.workspace });
    const body = installAppPackageRequestSchema.parse({
      name: options.name,
      identityMappings: options.mappings ? JSON.parse(await readFile(callerPath(options.mappings), "utf8")) : {},
      ...(pinnedWorkspace ? { workspaceId: pinnedWorkspace.workspaceId } : {}),
    });
    output(await (await managementClient()).call("installAppImport", { importId, body }, {
      idempotencyKey: key, timeoutMs: packageTimeoutMs,
    }));
  });
appImport.command("publish").argument("<import-id>")
  .description("Publish the private app with all staged data; Functions and automation remain held")
  .requiredOption("--idempotency-key <key>", "stable retry key for this publication")
  .option("--no-follow", "return after the durable operation is accepted")
  .option("--interval <seconds>", "poll interval", "2")
  .option("--timeout <seconds>", "maximum follow time", "900")
  .action(async (importId, options: OperationOptions) => {
    const key = idempotencyKey(options);
    const control = await managementClient();
    const started = await control.call("publishAppImport", { importId }, {
      idempotencyKey: key, timeoutMs: packageTimeoutMs,
    });
    await outputOperation(control, started, options);
  });
appImport.command("discard").argument("<import-id>")
  .description("Discard an uninstalled package; installed apps use normal app deletion")
  .action(async (importId) => output(await (await managementClient()).call("deleteAppImport", { importId })));

const appPortability = app.command("portability").description("Inspect and release an imported app's execution hold");
appPortability.command("get").argument("<app-id>")
  .action(async (appId) => output(await (await managementClient()).call("getAppPortability", { appId })));
addOperationOptions(appPortability.command("enable").argument("<app-id>")
  .description("Explicitly enable Functions and automation after reviewing the imported app"))
  .action(async (appId, options: OperationOptions) => {
    await outputDurableMutation({ commandId: "opencloud app portability enable", appId,
      safeScope: { appId }, safeRequest: { action: "enable-imported-app" },
      explicitIdempotencyKey: options.idempotencyKey, ownerAccountLogin: true,
    }, options, (control, key) => control.call("enableImportedApp", { appId }, { idempotencyKey: key }));
  });

const domain = app.command("domain").description("Manage the app's single custom apex domain or subdomain");

domain.command("get").argument("<app-id>")
  .description("Read domain setup and DNS instructions without starting checks")
  .action(async (appId) => {
    const control = (await ownerAccountLogin())?.control ?? client();
    output(await control.call("getAppDomain", { appId }));
  });

domain.command("add").argument("<app-id>").argument("<hostname>")
  .description("Claim one custom hostname and return TXT and traffic DNS instructions")
  .option("--idempotency-key <key>", "override the journal's stable retry key")
  .action(async (appId, hostname, options) => {
    const body = appDomainAddSchema.parse({ hostname });
    await outputReplayMutation({
      commandId: "opencloud app domain add", appId,
      safeScope: { appId }, safeRequest: body,
      explicitIdempotencyKey: options.idempotencyKey,
      ownerAccountLogin: true,
    }, (control, key) => control.call("addAppDomain", { appId, body }, { idempotencyKey: key }));
  });

domain.command("check").argument("<app-id>")
  .description("Request an ownership, HTTPS and routing check; inspect current status")
  .option("--idempotency-key <key>", "override the journal's stable retry key")
  .action(async (appId, options) => {
    await outputReplayMutation({
      commandId: "opencloud app domain check", appId,
      safeScope: { appId }, safeRequest: { action: "check-domain" },
      explicitIdempotencyKey: options.idempotencyKey,
      ownerAccountLogin: true,
    }, (control, key) => control.call("checkAppDomain", { appId }, { idempotencyKey: key }));
  });

domain.command("remove").argument("<app-id>")
  .description("Disconnect the custom domain and restore the canonical browser URL")
  .option("--idempotency-key <key>", "override the journal's stable retry key")
  .action(async (appId, options) => {
    await outputReplayMutation({
      commandId: "opencloud app domain remove", appId,
      safeScope: { appId }, safeRequest: { action: "remove-domain" },
      explicitIdempotencyKey: options.idempotencyKey,
      ownerAccountLogin: true,
    }, (control, key) => control.call("removeAppDomain", { appId }, { idempotencyKey: key }));
  });

app
  .command("create")
  .requiredOption("--name <name>")
  .option("--visibility <visibility>", "public or private", "private")
  .option(
    "--workspace <workspace-id>",
    "workspace UUID to create the app in (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)",
  )
  .option(
    "--owner-user-id <uuid>",
    "required when using the platform operator credential",
  )
  .requiredOption(
    "--idempotency-key <key>",
    "stable retry key required before the app-scoped journal exists",
  )
  .action(async (options) => {
    const pinnedWorkspace = effectiveWorkspacePin({ flagValue: options.workspace });
    output(
      await (
        await managementClient()
      ).call(
        "createApp",
        {
          body: {
            name: options.name,
            visibility: options.visibility,
            ...(pinnedWorkspace
              ? { organisationId: pinnedWorkspace.workspaceId }
              : {}),
            ...(options.ownerUserId
              ? { ownerUserId: options.ownerUserId }
              : {}),
          },
        },
        {
          idempotencyKey: options.idempotencyKey,
        },
      ),
    );
  });

app
  .command("list")
  .description("List apps available to the signed-in account")
  .option(
    "--workspace <workspace-id>",
    "filter apps to one workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)",
  )
  .option(
    "--all-workspaces",
    "list apps across all workspaces, ignoring any pinned workspace",
    false,
  )
  .action(async (options) => {
    const explicitFlag = explicitWorkspaceFlag(options.workspace);
    if (options.allWorkspaces && explicitFlag !== undefined) {
      throw callerFailure(
        new CliContractError(
          "INVALID_OPTIONS",
          "Pass either --workspace or --all-workspaces, not both.",
        ),
      );
    }
    const pinnedWorkspace = options.allWorkspaces
      ? null
      : effectiveWorkspacePin({ flagValue: options.workspace });
    const apps = (await (await managementClient()).get("/v1/apps")) as Array<{
      workspaceId?: string;
      organisationId?: string;
    }>;
    output(
      pinnedWorkspace
        ? filterAppsByWorkspace(apps, pinnedWorkspace.workspaceId)
        : apps,
    );
  });

app
  .command("get")
  .argument("<app-id>")
  .action(async (appId) =>
    output(await (await managementClient()).get(`/v1/apps/${appId}`)),
  );

app
  .command("connect")
  .description("Connect this directory to an app with an expiring credential")
  .argument("<app-id>")
  .action(async (appId) => {
    const account = await requiredAccountCredential();
    const connected = await connectWorkspace({
      store: credentialStore,
      bindingFile: workspaceFile(),
      apiUrl: account.credential.apiUrl,
      accessToken: account.credential.accessToken,
      appId,
    });
    output({
      state: "connected",
      app: connected.binding,
      workspaceFile: workspaceFile(),
      credential: {
        backend: connected.stored.backend,
        storedIn: connected.stored.location,
        expiresAt: connected.stored.credential.expiresAt,
      },
      // People and every kind of agent run this command; name neither.
      next: brandText("This folder is connected. OpenCloud CLI commands run here can now build, validate, preview, and deploy this app."),
    });
  });

app
  .command("sdk-inspect")
  .description("Show the SDK pinned to the active deployment")
  .argument("<app-id>")
  .action(async (appId) => {
    const control = client();
    const appValue = (await control.get(`/v1/apps/${appId}`)) as {
      activeDeploymentId?: string | null;
    };
    if (!appValue.activeDeploymentId) {
      throw callerFailure(new Error("App has no active deployment"));
    }
    const deployment = (await control.get(
      `/v1/apps/${appId}/deployments/${appValue.activeDeploymentId}`,
    )) as {
      id?: string;
      version?: string;
      sdkVersion?: string;
    };
    if (!deployment.id || !deployment.version || !deployment.sdkVersion) {
      throw new Error(
        "The active deployment does not expose an OpenCloud SDK pin",
      );
    }
    output({
      appId,
      deploymentId: deployment.id,
      deploymentVersion: deployment.version,
      sdk: {
        package: "@opencloud/js",
        version: deployment.sdkVersion,
        module: "/_opencloud/sdk.js",
        types: "/_opencloud/sdk.d.ts",
      },
    });
  });

app
  .command("origin")
  .description("Print the canonical public origins for an app")
  .argument("<app-id>")
  .action(async (appId) => {
    const value = (await client().get(`/v1/apps/${appId}`)) as {
      id?: string;
      appUrl?: string;
      authUrl?: string;
      apiUrl?: string;
    };
    if (!value.id || !value.appUrl || !value.authUrl || !value.apiUrl) {
      throw new Error("The control plane did not return canonical app origins");
    }
    output({
      appId: value.id,
      appUrl: value.appUrl,
      authUrl: value.authUrl,
      apiUrl: value.apiUrl,
    });
  });

const email = app
  .command("email")
  .description("Inspect retained application email");

email
  .command("list")
  .description("List declared addresses and retained email message metadata")
  .argument("<app-id>")
  .option("--cursor <cursor>", "opaque cursor from the previous page")
  .option("--limit <number>", "maximum records", "100")
  .option("--alias <alias>", "filter by a manifest-declared alias")
  .addOption(
    new Option(
      "--direction <direction>",
      "filter by message direction",
    ).choices(["inbound", "outbound"]),
  )
  .option("--from <iso>", "messages created at or after this ISO timestamp")
  .option("--to <iso>", "messages created at or before this ISO timestamp")
  .action(async (appId, options) => {
    output(
      await (
        await managementClient()
      ).call("getAppEmail", {
        appId: String(appId),
        query: emailHistoryQuery(options),
      }),
    );
  });

email
  .command("get")
  .description("Get one retained email message, including available content")
  .argument("<app-id>")
  .argument("<message-id>")
  .action(async (appId, messageId) => {
    output(
      await (
        await managementClient()
      ).call("getAppEmailMessage", {
        appId: String(appId),
        messageId: String(messageId),
      }),
    );
  });

email
  .command("capture-get")
  .description(
    "Get one legacy development email capture by exact app and message",
  )
  .argument("<app-id>")
  .argument("<message-id>")
  .action(async (appId, messageId) => {
    output(
      await client().get(
        `/v1/apps/${encoded(appId)}/email/captures/${encoded(messageId)}`,
      ),
    );
  });

const dev = app
  .command("dev")
  .description(
    "Develop against an isolated preview before production deployment",
  );

dev
  .command("start")
  .description("Validate, sync, and start or resume an isolated dev preview")
  .argument("<directory>")
  .option("--idempotency-key <key>")
  .option(
    "--force",
    "Start even if a newer release replaced the one this copy is based on",
  )
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    await withDevWorkflowLock(sourceRoot, async () => {
    const previous = await readDevState(sourceRoot);
    const bundle = await localBundle(sourceRoot);
    if (previous && previous.appId !== bundle.manifest.appId) {
      throw callerFailure(new Error("The app manifest no longer matches .opencloud/dev.json"));
    }
    const appId = bundle.manifest.appId;
    const context = await exactAppMutationContext(appId, sourceRoot);
    const upload = await planDraftUpload(context.control, sourceRoot, bundle);
    const expectedActiveDeploymentId = await expectedBaseDeployment(
      context.control,
      sourceRoot,
      appId,
      options.force === true,
    );
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud app dev start",
        appId,
        safeScope: { appId },
        safeRequest: {
          action: "dev-start",
          artifactSha256: bundle.sha256,
          ...(upload.sourceSha256 ? { sourceSha256: upload.sourceSha256 } : {}),
          ...(expectedActiveDeploymentId ? { expectedActiveDeploymentId } : {}),
        },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      }),
      async (run) => {
        const hints = { directory: String(directory), command: "start" } as const;
        /**
         * After a refused or unconfirmed apply, the session this start made
         * stays usable. Keep it in the folder, which named none, so the next
         * start retries with it instead of leaving it behind, and status,
         * containers, logs and stop reach it. Never while an apply may still
         * be running: only once the journal settled it or its time ran out.
         */
        const keepSession = async (error: unknown) => {
          const sessionId = run.checkpoint?.sessionId;
          const settled = run.completed || (error instanceof MutationJournalError && error.code === "DEV_APPLY_OUTCOME_UNKNOWN");
          if (previous || !sessionId || !settled) return;
          try {
            const kept = (await context.control.call("getDevSession", { appId, sessionId })) as DevSessionWire;
            if (kept.appId === appId && kept.id === sessionId) await storeDevSession(sourceRoot, bundle.sha256, kept);
          } catch {
            // Best effort: the failure being reported matters more.
          }
        };
        try {
        const recovered = await resumeDevApply(context.control, run, { appId, artifactSha256: bundle.sha256, ...hints });
        if (recovered) {
          await storeDevSession(sourceRoot, bundle.sha256, recovered);
          await outputAsync({ session: recovered, validation: null, reconciled: true, localState: devStatePath(sourceRoot), ...sourceOnlyFields(upload) });
          await run.complete();
          return;
        }
        run.failIfUnknown();
        const retained = run.checkpoint;
        let synchronized: {
          appId: string;
          draftId: string;
          artifactSha256: string;
          revision: number;
          validation: unknown;
        };
        if (
          !serverBuilt(bundle) &&
          retained?.sessionId &&
          retained.draftId &&
          retained.artifactSha256 === bundle.sha256
        ) {
          const validation = await validateDraftWithProgress(context.control, {
            appId, draftId: retained.draftId, pinned: (await releaseContracts(context.control)).pinnedDraftValidation,
            revision: retained.revision ?? (await context.control.call("getDraft", { appId, draftId: retained.draftId })).revision,
            journal: run,
            manifest: { containerCount: bundle.manifest.schemaVersion === 3 ? bundle.manifest.containers?.length ?? 0 : 0, frontendBuild: false },
          });
          const identity = validation.passed
            ? await validatedArtifactIdentity(
                context.control,
                bundle,
                retained.draftId,
                validation,
              )
            : null;
          if (!identity?.artifactSha256) {
            throw new CliContractError(
              "MUTATION_REPLAY_MISMATCH",
              "The journaled development draft no longer validates to the exact local artifact",
            );
          }
          synchronized = {
            appId,
            draftId: retained.draftId,
            artifactSha256: identity.artifactSha256,
            revision: validation.revision,
            validation,
          };
        } else {
          synchronized = await synchronizeValidatedDraft(
            context.control,
            sourceRoot,
            bundle,
            run,
            upload,
            previous?.draftId,
          );
        }
        await run.markAttempted();
        const created = (await withStaleReleaseHint(
          context.control,
          appId,
          String(directory),
          settleStaleReleaseRefusal(run, context.control.call(
            "startDevSession",
            {
              appId,
              draftId: synchronized.draftId,
              body: {
                apply: false,
                ...(expectedActiveDeploymentId ? { expectedActiveDeploymentId } : {}),
              },
            },
            { idempotencyKey: childIdempotencyKey(run, "dev-start") },
          )),
          "dev-start",
        )) as DevSessionWire;
        if (
          created.appId !== appId ||
          created.draftId !== synchronized.draftId ||
          (retained?.sessionId && retained.sessionId !== created.id)
        ) {
          throw new CliContractError(
            "MUTATION_REPLAY_MISMATCH",
            "OpenCloud did not return the exact journaled development session",
          );
        }
        await run.checkpointStage({
          stage: "dev_session_created",
          artifactSha256: bundle.sha256,
          serverArtifactSha256: synchronized.artifactSha256,
          draftId: synchronized.draftId,
          sessionId: created.id,
          baseDeploymentId: created.baseDeploymentId,
          revision: synchronized.revision,
        });
        const session = await applyDevRevisionOnce(context.control, run, {
          appId, draftId: synchronized.draftId, sessionId: created.id, revision: synchronized.revision,
          artifactSha256: bundle.sha256, serverArtifactSha256: synchronized.artifactSha256, baseDeploymentId: created.baseDeploymentId,
        }, childIdempotencyKey(run, "dev-apply"), hints);
        await storeDevSession(sourceRoot, bundle.sha256, session);
        await outputAsync({
          session,
          validation: synchronized.validation,
          localState: devStatePath(sourceRoot),
          next: [
            "Give session.browserPreviewUrl to an owner or builder for a clearly marked Not live browser review.",
            "Use `opencloud app dev request <directory> /` for agent inspection; do not give session.previewUrl to a human reviewer.",
            "After edits run `opencloud app dev sync <directory>`.",
            "Ordinary Functions remain dormant until `app dev invoke` or a deliberate preview action calls them; enqueuing a declared job wakes its system consumer.",
            "Add isolated fixtures with `app dev data`, then verify and run `app dev promote`; promotion follows production verification and reports the live URL.",
          ].map((step) => brandText(step)),
          ...sourceOnlyFields(upload),
        });
        await run.complete();
        } catch (error) {
          await keepSession(error);
          throw error;
        }
      },
    );
    });
  });

dev
  .command("sync")
  .description(
    "Validate local files and atomically replace the active dev revision",
  )
  .argument("<directory>")
  .option("--idempotency-key <key>")
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    await withDevWorkflowLock(sourceRoot, async () => {
    const state = await requireDevState(sourceRoot);
    const bundle = await localBundle(sourceRoot);
    if (state.appId !== bundle.manifest.appId) {
      throw callerFailure(new Error("The app manifest no longer matches .opencloud/dev.json"));
    }
    const context = await exactAppMutationContext(state.appId, sourceRoot);
    const upload = await planDraftUpload(context.control, sourceRoot, bundle);
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud app dev sync",
        appId: state.appId,
        safeScope: { appId: state.appId, sessionId: state.sessionId },
        safeRequest: {
          action: "dev-sync",
          artifactSha256: bundle.sha256,
          ...(upload.sourceSha256 ? { sourceSha256: upload.sourceSha256 } : {}),
        },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      }),
      async (run) => {
        const hints = { directory: String(directory), command: "sync" } as const;
        const recovered = await resumeDevApply(context.control, run, { appId: state.appId, artifactSha256: bundle.sha256,
          sessionId: state.sessionId, draftId: state.draftId, ...hints });
        if (recovered) {
          await storeDevSession(sourceRoot, bundle.sha256, recovered);
          await outputAsync({ session: recovered, validation: null, reconciled: true, ...sourceOnlyFields(upload) });
          await run.complete();
          return;
        }
        run.failIfUnknown();
        const synchronized = await synchronizeValidatedDraft(
          context.control,
          sourceRoot,
          bundle,
          run,
          upload,
          state.draftId,
        );
        const current = await context.control.call("getDevSession", { appId: state.appId, sessionId: state.sessionId });
        const session = await applyDevRevisionOnce(context.control, run, {
          appId: state.appId, draftId: state.draftId, sessionId: state.sessionId, revision: synchronized.revision,
          artifactSha256: bundle.sha256, serverArtifactSha256: synchronized.artifactSha256, baseDeploymentId: current.baseDeploymentId,
        }, childIdempotencyKey(run, "dev-apply"), hints);
        await storeDevSession(sourceRoot, bundle.sha256, session);
        await outputAsync({
          session,
          validation: synchronized.validation,
          ...sourceOnlyFields(upload),
        });
        await run.complete();
      },
    );
    });
  });

dev
  .command("status")
  .description(
    "Show the active revision, browser review link, capability URL, and verification receipt",
  )
  .argument("[directory]", "app source directory", ".")
  .action(async (directory) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    output(
      await client(sourceRoot).call("getDevSession", {
        appId: state.appId,
        sessionId: state.sessionId,
      }),
    );
  });

dev
  .command("request")
  .description(
    "Inspect a preview page or REST GET/HEAD through the trusted edge",
  )
  .argument("<directory>")
  .argument("[path]", "same-origin preview path", "/")
  .addOption(
    new Option("--method <method>", "HTTP method")
      .choices(["GET", "HEAD"])
      .default("GET"),
  )
  .action(async (directory, requestPath, options) => {
    const state = await requireDevState(callerPath(directory));
    output(
      await client(callerPath(directory)).call("requestDevApp", {
        appId: state.appId,
        sessionId: state.sessionId,
        body: {
          path: String(requestPath),
          method: options.method as "GET" | "HEAD",
        },
      }),
    );
  });

dev
  .command("data")
  .description(
    "Create, update, or delete typed fixtures in the isolated dev database",
  )
  .argument("<directory>")
  .argument("<table>", "lowercase table name")
  .addArgument(
    new Argument("<action>", "SDK-shaped fixture action").choices([
      "create",
      "createMany",
      "updateById",
      "deleteById",
    ]),
  )
  .option("--values <json>", "row object or row array, as JSON")
  .option("--id <id>", "row id for updateById or deleteById")
  .option("--idempotency-key <key>")
  .action(async (directory, table, action, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const body = devDataRequest(String(table), action as DevDataAction, {
      id: options.id === undefined ? undefined : String(options.id),
      values: options.values === undefined ? undefined : String(options.values),
    });
    await outputReplayMutation(
      {
        commandId: "opencloud app dev data",
        appId: state.appId,
        safeScope: {
          appId: state.appId,
          sessionId: state.sessionId,
          table: String(table),
          action: String(action),
        },
        safeRequest: { action: "mutate-dev-data" },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      },
      (control, key) =>
        control.call(
          "mutateDevData",
          { appId: state.appId, sessionId: state.sessionId, body },
          { idempotencyKey: key },
        ),
    );
  });

const devEmail = dev
  .command("email")
  .description("Inspect captured mail or inject synthetic inbound dev email");

devEmail
  .command("list")
  .description("List outbound email captured from the active dev session")
  .argument("[directory]", "app source directory", ".")
  .option("--limit <number>", "maximum records", "100")
  .action(async (directory, options) => {
    const state = await requireDevState(callerPath(directory));
    output(
      await client(callerPath(directory)).call("listDevEmailCaptures", {
        appId: state.appId,
        sessionId: state.sessionId,
        query: { limit: devEmailCaptureLimit(options.limit) },
      }),
    );
  });

devEmail
  .command("get")
  .description("Get one captured dev email body and attachment metadata")
  .argument("<directory>", "app source directory")
  .argument("<message-id>")
  .action(async (directory, messageId) => {
    const state = await requireDevState(callerPath(directory));
    output(
      await client(callerPath(directory)).call("getDevEmailCapture", {
        appId: state.appId,
        sessionId: state.sessionId,
        messageId: String(messageId),
      }),
    );
  });

devEmail
  .command("inject")
  .description(
    "Inject a synthetic .test message into a receive-capable dev alias",
  )
  .argument("<directory>", "app source directory")
  .requiredOption("--to <alias>", "receive-capable manifest alias")
  .requiredOption("--from <address>", "reserved .test sender address")
  .option("--from-name <name>", "synthetic sender display name")
  .option("--subject <subject>")
  .addOption(
    new Option("--text <text>", "plain-text body").conflicts("textFile"),
  )
  .addOption(
    new Option(
      "--text-file <path>",
      "read the plain-text body from a file",
    ).conflicts("text"),
  )
  .addOption(new Option("--html <html>", "HTML body").conflicts("htmlFile"))
  .addOption(
    new Option(
      "--html-file <path>",
      "read the HTML body from a file",
    ).conflicts("html"),
  )
  .option("--reply-to <address>", "reserved .test reply-to address")
  .option(
    "--header <header>",
    "repeatable raw test header without line breaks",
    collectOption,
    [],
  )
  .option(
    "--attachment <path>",
    "repeatable attachment path relative to the app directory",
    collectOption,
    [],
  )
  .option("--idempotency-key <key>")
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const body = await devEmailInjectionRequest(
      {
        to: String(options.to),
        from: String(options.from),
        fromName: options.fromName,
        subject: options.subject,
        text: options.text,
        textFile: options.textFile,
        html: options.html,
        htmlFile: options.htmlFile,
        replyTo: options.replyTo,
        headers: options.header,
        attachments: options.attachment,
      },
      (value) => path.resolve(sourceRoot, value),
    );
    await outputReplayMutation(
      {
        commandId: "opencloud app dev email inject",
        appId: state.appId,
        safeScope: { appId: state.appId, sessionId: state.sessionId },
        safeRequest: { action: "inject-dev-email" },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      },
      (control, key) =>
        control.call(
          "injectDevEmail",
          { appId: state.appId, sessionId: state.sessionId, body },
          { idempotencyKey: key },
        ),
    );
  });

const devNotifications = dev
  .command("notifications")
  .description("Inspect Web Push notifications captured in development");

devNotifications
  .command("list")
  .description("List notifications captured from the active dev session")
  .argument("[directory]", "app source directory", ".")
  .option("--limit <number>", "maximum records", "100")
  .action(async (directory, options) => {
    const state = await requireDevState(callerPath(directory));
    output(
      await client(callerPath(directory)).call("listDevNotificationCaptures", {
        appId: state.appId,
        sessionId: state.sessionId,
        query: { limit: devNotificationCaptureLimit(options.limit) },
      }),
    );
  });

const devIntegration = dev
  .command("integration")
  .description(
    "Control integration slots, provider test connections, and synthetic events in dev",
  );

devIntegration
  .command("list")
  .description(
    "Show each slot's fake or live dev mode and a provider app's test connection",
  )
  .argument("[directory]", "app source directory", ".")
  .action(async (directory) => {
    const state = await requireDevState(callerPath(directory));
    output(
      await client(callerPath(directory)).call("getDevSessionIntegrations", {
        appId: state.appId,
        sessionId: state.sessionId,
      }),
    );
  });

devIntegration
  .command("mode")
  .description(
    "Return fake output (the default) or use the app's live production binding for one dev slot",
  )
  .argument("<directory>", "app source directory")
  .argument("<integration-name>", "app-account integration slot")
  .addArgument(
    new Argument("<mode>", "development integration mode").choices([
      "fake",
      "live",
    ]),
  )
  .option("--idempotency-key <key>", "stable key for this intended mutation")
  .action(async (directory, integrationNameValue, modeValue, options) => {
    const sourceRoot = callerPath(directory);
    const integrationName = integrationSlotName(integrationNameValue);
    const body = devIntegrationModeRequest(modeValue);
    const state = await requireDevState(sourceRoot);
    await outputReplayMutation(
      {
        commandId: "opencloud app dev integration mode",
        appId: state.appId,
        safeScope: {
          appId: state.appId,
          sessionId: state.sessionId,
          integrationName,
        },
        safeRequest: { action: "set-dev-integration-mode", mode: body.mode },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      },
      (control, key) =>
        control.call(
          "setDevSessionIntegrationMode",
          {
            appId: state.appId,
            sessionId: state.sessionId,
            integrationName,
            body,
          },
          { idempotencyKey: key },
        ),
    );
  });

devIntegration
  .command("test-connection")
  .description(
    "Choose the connection whose credentials this provider app's dev Functions receive",
  )
  .argument("<directory>", "app source directory")
  .argument(
    "[connection-id]",
    "eligible connection ID from `app dev integration list`",
  )
  .option("--clear", "clear the selected test connection")
  .option("--idempotency-key <key>", "stable key for this intended mutation")
  .action(async (directory, connectionId, options) => {
    const sourceRoot = callerPath(directory);
    const body = devIntegrationTestConnectionRequest({
      connectionId:
        connectionId === undefined ? undefined : String(connectionId),
      clear: options.clear === true,
    });
    const state = await requireDevState(sourceRoot);
    await outputReplayMutation(
      {
        commandId: "opencloud app dev integration test-connection",
        appId: state.appId,
        safeScope: { appId: state.appId, sessionId: state.sessionId },
        safeRequest: {
          action: "set-dev-integration-test-connection",
          connectionId: body.connectionId,
        },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      },
      (control, key) =>
        control.call(
          "setDevSessionIntegrationTestConnection",
          { appId: state.appId, sessionId: state.sessionId, body },
          { idempotencyKey: key },
        ),
    );
  });

devIntegration
  .command("inject")
  .description(
    "Deliver one synthetic provider event to a custom slot's dev event handler",
  )
  .argument("<directory>", "app source directory")
  .argument("<integration-name>", "custom integration slot with events.function")
  .requiredOption(
    "--type <type>",
    "event type the provider declares, such as contact.created",
  )
  .addOption(
    new Option(
      "--data <json>",
      "event data object; defaults to the provider's declared fake data",
    ).conflicts("dataFile"),
  )
  .addOption(
    new Option(
      "--data-file <path>",
      "read the event data object from a JSON file relative to the app directory",
    ).conflicts("data"),
  )
  .option(
    "--id <event-id>",
    "event ID given to the handler; reuse one to test duplicate delivery",
  )
  .option("--idempotency-key <key>", "stable key for this intended mutation")
  .action(async (directory, integrationNameValue, options) => {
    const sourceRoot = callerPath(directory);
    const integrationName = integrationSlotName(integrationNameValue);
    const body = await devIntegrationEventRequest(
      {
        type: String(options.type),
        data: options.data,
        dataFile: options.dataFile,
        id: options.id,
      },
      (value) => path.resolve(sourceRoot, value),
    );
    const state = await requireDevState(sourceRoot);
    await outputReplayMutation(
      {
        commandId: "opencloud app dev integration inject",
        appId: state.appId,
        safeScope: {
          appId: state.appId,
          sessionId: state.sessionId,
          integrationName,
        },
        safeRequest: {
          action: "inject-dev-integration-event",
          type: body.type,
        },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      },
      (control, key) =>
        control.call(
          "injectDevIntegrationEvent",
          {
            appId: state.appId,
            sessionId: state.sessionId,
            integrationName,
            body,
          },
          { idempotencyKey: key },
        ),
    );
  });

dev
  .command("invoke")
  .description("Explicitly boot one dev Function without production secrets")
  .argument("<directory>")
  .argument("<function-name>")
  .option("--body <json>", "JSON request body", "{}")
  .option("--idempotency-key <key>")
  .action(async (directory, functionName, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    let body: unknown;
    try {
      body = JSON.parse(String(options.body));
    } catch {
      throw callerFailure(new Error("--body must be valid JSON"));
    }
    await outputReplayMutation(
      {
        commandId: "opencloud app dev invoke",
        appId: state.appId,
        safeScope: {
          appId: state.appId,
          sessionId: state.sessionId,
          functionName: String(functionName),
        },
        safeRequest: { action: "invoke-dev-function" },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      },
      (control, key) =>
        control.call(
          "invokeDevFunction",
          {
            appId: state.appId,
            sessionId: state.sessionId,
            functionName: String(functionName),
            body: { body },
          },
          { idempotencyKey: key },
        ),
    );
  });

dev
  .command("requests")
  .description("List correlated, redacted dev Function outcomes")
  .argument("[directory]", "app source directory", ".")
  .option("--limit <number>", "maximum records", "100")
  .action(async (directory, options) => {
    const state = await requireDevState(callerPath(directory));
    const limit = Number(options.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw callerFailure(new Error("--limit must be an integer between 1 and 200"));
    }
    output(
      await client(callerPath(directory)).call("listDevInvocations", {
        appId: state.appId,
        sessionId: state.sessionId,
        query: { limit },
      }),
    );
  });

dev
  .command("receipts")
  .description(
    "List exact-revision verification evidence, even after dev stops",
  )
  .argument("[directory]", "app source directory", ".")
  .option("--limit <number>", "maximum records", "50")
  .action(async (directory, options) => {
    const bundle = await localBundle(callerPath(directory));
    const limit = Number(options.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw callerFailure(new Error("--limit must be an integer between 1 and 200"));
    }
    output(
      await client(callerPath(directory)).call("listDevReceipts", {
        appId: bundle.manifest.appId,
        query: { limit },
      }),
    );
  });

dev
  .command("evidence")
  .description("Export redacted, machine-readable dev verification evidence")
  .argument("[directory]", "app source directory", ".")
  .action(async (directory) => {
    const sourceRoot = callerPath(directory);
    const bundle = await localBundle(sourceRoot);
    const localState = await readDevState(sourceRoot);
    const receipts = await client(sourceRoot).call("listDevReceipts", {
      appId: bundle.manifest.appId,
      query: { limit: 50 },
    });
    output({
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      cliVersion: CLI_VERSION,
      appId: bundle.manifest.appId,
      localArtifactSha256: bundle.sha256,
      e2eTest: bundle.e2eTest
        ? { path: bundle.e2eTest.path, sha256: bundle.e2eTest.sha256 }
        : null,
      localSession: localState
        ? {
            sessionId: localState.sessionId,
            artifactSha256: localState.artifactSha256,
            updatedAt: localState.updatedAt,
          }
        : null,
      warnings: bundle.warnings,
      receipts,
    });
  });

dev
  .command("verify")
  .description(
    "Run Chromium and primary-flow checks for the exact dev revision",
  )
  .argument("[directory]", "app source directory", ".")
  .option("--idempotency-key <key>")
  .option(
    "--parallelism <number>",
    "number of isolated external E2E tests to run concurrently (1-10)",
  )
  .option("--interval <seconds>", "reconciliation poll interval", "2")
  .option("--timeout <seconds>", "maximum verification request or reconciliation time", "900")
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const parallelism =
      options.parallelism === undefined
        ? undefined
        : Number(options.parallelism);
    if (
      parallelism !== undefined &&
      (!Number.isInteger(parallelism) || parallelism < 1 || parallelism > 10)
    ) {
      throw callerFailure(new Error("--parallelism must be an integer between 1 and 10"));
    }
    const intervalMs =
      parseBoundedNumber(options.interval, "--interval", 0.05, 60, false) *
      1_000;
    const timeoutMs =
      parseBoundedNumber(options.timeout, "--timeout", 1, 1_800, false) *
      1_000;
    const context = await exactAppMutationContext(state.appId, sourceRoot);
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud app dev verify",
        appId: state.appId,
        safeScope: { appId: state.appId, sessionId: state.sessionId },
        safeRequest: {
          action: "verify",
          requireInteractionContract: true,
          requireExternalE2eSpec: true,
          parallelism: parallelism ?? null,
        },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      }),
      async (run) => {
        run.failIfUnknown();
        let session = (await context.control.call("getDevSession", {
          appId: state.appId,
          sessionId: state.sessionId,
        })) as DevSessionWire;
        const checkpoint = run.checkpoint;
        if (!checkpoint && !session.activeRevision) {
          // A start whose apply was refused keeps its session for the retry.
          await run.complete();
          throw callerFailure(new CliContractError(
            "DEV_REVISION_NOT_APPLIED",
            "The development session has no applied revision yet, so there is nothing to verify. No verification was started.",
            { hint: `Run \`${commandLine(["app", "dev", "sync"], [String(directory)])}\` to apply your files, then verify.` },
          ));
        }
        const activeRevisionId =
          checkpoint?.activeRevisionId ?? session.activeRevision?.id;
        const artifactSha256 =
          checkpoint?.artifactSha256 ?? session.activeRevision?.artifactSha256;
        // The session runs OpenCloud's artifact, whose digest differs from the
        // local bundle's for an app OpenCloud builds (the local bundle leaves
        // the frontend out) or when another zlib compressed the same files.
        const sessionArtifactSha256 =
          state.serverArtifactSha256 ?? state.artifactSha256;
        if (
          !activeRevisionId ||
          !artifactSha256 ||
          session.activeRevision?.id !== activeRevisionId ||
          session.activeRevision.artifactSha256 !== artifactSha256 ||
          sessionArtifactSha256 !== artifactSha256
        ) {
          throw new CliContractError(
            "DEV_VERIFICATION_TARGET_CHANGED",
            "The active development revision no longer matches the journaled exact artifact; no verification was started",
          );
        }
        if (!checkpoint) {
          await run.checkpointStage({
            stage: "verification_ready",
            sessionId: state.sessionId,
            activeRevisionId,
            artifactSha256,
          });
        }

        const matchingReceipt = async () => {
          const receipts = await context.control.call("listDevReceipts", {
            appId: state.appId,
            query: { limit: 200 },
          });
          return receipts.find(
            (receipt) =>
              receipt.sessionId === state.sessionId &&
              receipt.revisionId === activeRevisionId &&
              receipt.artifactSha256 === artifactSha256,
          );
        };
        {
          const deadline = Date.now() + timeoutMs;
          while (true) {
            const receipt = await matchingReceipt();
            if (receipt) {
              if (receipt.summary.passed !== true) {
                await run.complete();
                throw new CliContractError(
                  "DEV_VERIFICATION_FAILED",
                  `Development verification ${receipt.id} did not pass`,
                );
              }
              await outputAsync({
                session,
                receipt,
                reconciled: run.attempted || session.status === "verified",
              });
              await run.complete();
              return;
            }
            if (session.status !== "verifying") break;
            if (Date.now() >= deadline) {
              throw new CliContractError(
                "DEV_VERIFICATION_WAIT_TIMEOUT",
                "Timed out waiting for the active development verification; rerun the same command to continue reconciliation",
                { retryable: true },
              );
            }
            await new Promise<void>((resolve) =>
              setTimeout(resolve, intervalMs),
            );
            session = (await context.control.call("getDevSession", {
              appId: state.appId,
              sessionId: state.sessionId,
            })) as DevSessionWire;
            if (
              session.activeRevision?.id !== activeRevisionId ||
              session.activeRevision.artifactSha256 !== artifactSha256
            ) {
              throw new CliContractError(
                "DEV_VERIFICATION_TARGET_CHANGED",
                "The development revision changed while verification was being reconciled",
              );
            }
          }
        }

        if (session.status !== "active") {
          throw new CliContractError(
            "DEV_VERIFICATION_STATE_UNSAFE",
            `Development session is ${session.status}; no new verification attempt was started`,
          );
        }
        await run.markAttempted();
        let result: Awaited<ReturnType<typeof context.control.call<"verifyDevSession">>>;
        try {
          result = await context.control.call("verifyDevSession", {
            appId: state.appId,
            sessionId: state.sessionId,
            body: {
              requireInteractionContract: true,
              requireExternalE2eSpec: true,
              ...(parallelism === undefined ? {} : { parallelism }),
            },
          }, { timeoutMs });
        } catch (error) {
          // OpenCloud definitively refused or failed this verification attempt,
          // so nothing is still running and the journal entry must not block
          // verifying a newly synced revision later. Leave
          // DEV_VERIFICATION_IN_PROGRESS unsettled so a retry reconciles it.
          if (
            error instanceof ApiError &&
            error.status !== 429 &&
            isDefiniteRefusal(error) &&
            error.code !== "DEV_VERIFICATION_IN_PROGRESS"
          ) {
            await run.complete();
          }
          throw error;
        }
        if (
          result.receipt.revisionId !== activeRevisionId ||
          result.receipt.artifactSha256 !== artifactSha256
        ) {
          throw new CliContractError(
            "DEV_VERIFICATION_TARGET_CHANGED",
            "OpenCloud returned verification evidence for a different development revision",
          );
        }
        if (!result.receipt.summary.passed) {
          await run.complete();
          throw new CliContractError(
            "DEV_VERIFICATION_FAILED",
            `Development verification ${result.receipt.id} did not pass`,
          );
        }
        await outputAsync(result);
        await run.complete();
      },
    );
  });

dev
  .command("promote")
  .description(
    "Deploy only the exact dev revision covered by the current receipt",
  )
  .argument("[directory]", "app source directory", ".")
  .option("--idempotency-key <key>")
  .option("--no-follow", "return after starting the production deployment")
  .option("--interval <seconds>", "operation poll interval", "2")
  .option("--timeout <seconds>", "maximum wait per operation", "900")
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    await withDevWorkflowLock(sourceRoot, async () => {
    const localState = await readDevState(sourceRoot);
    const bundle = await localBundle(sourceRoot);
    if (!bundle.e2eTest) {
      throw callerFailure(new Error(
        `${OPEN_CLOUD_E2E_TEST_PATH} is required before promotion. Add the external E2E specification, sync, exercise every Function through its intended path (including enqueueing queue consumers), and verify the exact revision.`,
      ));
    }
    if (localState && bundle.manifest.appId !== localState.appId) {
      throw callerFailure(new Error("The app manifest no longer matches .opencloud/dev.json"));
    }
    const intervalMs =
      parseBoundedNumber(options.interval, "--interval", 0.05, 60, false) *
      1_000;
    const timeoutMs =
      parseBoundedNumber(options.timeout, "--timeout", 1, 1_800, false) *
      1_000;
    const appId = bundle.manifest.appId;
    const context = await exactAppMutationContext(appId, sourceRoot);
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud app dev promote",
        appId,
        safeScope: { appId },
        safeRequest: {
          action: "promote-dev",
          artifactSha256: bundle.sha256,
        },
        explicitIdempotencyKey: options.idempotencyKey,
        retireDevStoppedWorkflow: true,
        cwd: sourceRoot,
      }),
      async (run) => {
        run.failIfUnknown();
        const retained = run.checkpoint;
        if (retained?.devStopped) {
          if (!retained.sessionId) {
            throw new CliContractError(
              "CORRUPT_MUTATION_JOURNAL",
              "The stopped development-session checkpoint is incomplete",
            );
          }
          const localStateDisposition = await removeDevStateIfMatching(
            sourceRoot,
            {
              appId,
              sessionId: retained.sessionId,
              ...(retained.draftId ? { draftId: retained.draftId } : {}),
              ...(retained.artifactSha256
                ? { artifactSha256: retained.artifactSha256 }
                : {}),
            },
          );
          await outputAsync({
            completed: true,
            appId,
            productionVerificationId: retained.verificationId ?? null,
            devStopped: true,
            localStateRemoved: localStateDisposition !== "mismatch",
            recovered: true,
          });
          await run.complete();
          return;
        }
        const retainedTargetChanged =
          retained?.sessionId !== undefined &&
          ((localState !== null &&
            (localState.sessionId !== retained.sessionId ||
              (retained.draftId !== undefined &&
                localState.draftId !== retained.draftId) ||
              localState.artifactSha256 !== bundle.sha256)) ||
            (retained.artifactSha256 !== undefined &&
              retained.artifactSha256 !== bundle.sha256));
        if (retainedTargetChanged && retained?.sessionId) {
          const terminal = await terminalRetainedDevSession(
            context.control,
            appId,
            retained.sessionId,
          );
          if (terminal !== undefined) {
            await outputAsync({
              completed: true,
              appId,
              retiredSessionId: retained.sessionId,
              retiredSessionStatus: terminal?.status ?? "absent",
              devStopped: true,
              localStateRemoved: false,
              recovered: true,
            });
            await run.complete();
            return;
          }
          throw new CliContractError(
            "DEV_SESSION_REPLAY_MISMATCH",
            "The local development target differs from the unresolved promotion and the retained session is still active; no mutation was started",
          );
        }
        if (localState && localState.artifactSha256 !== bundle.sha256) {
          throw callerFailure(new Error(
            "Local source differs from the active development revision. Run app dev sync, exercise every Function through its intended path, and verify again before promotion.",
          ));
        }
        const sessionId = retained?.sessionId ?? localState?.sessionId;
        const draftId = retained?.draftId ?? localState?.draftId;
        if (!sessionId || !draftId) {
          await run.complete();
          throw new CliContractError(
            "DEV_SESSION_NOT_FOUND",
            "No local or journaled development session was found",
          );
        }
        const state: LocalDevState =
          localState ?? {
            schemaVersion: 1,
            appId,
            sessionId,
            draftId,
            artifactSha256: bundle.sha256,
            updatedAt: new Date(0).toISOString(),
          };
        if (!retained?.sessionId) {
          await run.checkpointStage({
            stage: "promotion_ready",
            artifactSha256: bundle.sha256,
            draftId: state.draftId,
            sessionId: state.sessionId,
          });
        }

        await run.markAttempted();
        const result = await context.control.call(
          "promoteDevRevision",
          { appId: state.appId, sessionId: state.sessionId },
          {
            idempotencyKey: childIdempotencyKey(run, "promote"),
            timeoutMs: 120_000,
          },
        );
        const promotionOperation = operationFrom(result);
        if (
          !promotionOperation ||
          result.draft.id !== state.draftId ||
          result.deployment.appId !== state.appId ||
          result.deployment.artifactSha256 !==
            (state.serverArtifactSha256 ??
              (serverBuilt(bundle)
                ? result.deployment.artifactSha256
                : bundle.sha256))
        ) {
          throw new CliContractError(
            "MUTATION_REPLAY_MISMATCH",
            "OpenCloud did not return the exact journaled promotion target",
          );
        }
        const retainedPromotionOperation =
          run.checkpoint?.deploymentOperationId ?? run.operationId;
        if (
          retainedPromotionOperation &&
          retainedPromotionOperation !== promotionOperation.id
        ) {
          throw new CliContractError(
            "MUTATION_REPLAY_MISMATCH",
            "OpenCloud did not replay the journaled promotion operation",
          );
        }
        if (!retainedPromotionOperation) {
          await run.checkpointStage({
            stage: "promoting",
            artifactSha256: bundle.sha256,
            draftId: state.draftId,
            sessionId: state.sessionId,
            operationId: promotionOperation.id,
            deploymentOperationId: promotionOperation.id,
          });
        }
        if (options.follow === false) {
          await outputAsync({ promotion: result });
          return;
        }

        let deploymentOperation: NonNullable<ReturnType<typeof operationFrom>>;
        try {
          deploymentOperation = await followDurableOperation(
            context.control,
            promotionOperation.id,
            intervalMs,
            timeoutMs,
          );
        } catch (error) {
          if (error instanceof OperationTerminalError) await run.complete();
          throw error;
        }
        await run.checkpointStage({
          stage: "promoted",
          artifactSha256: bundle.sha256,
          draftId: state.draftId,
          sessionId: state.sessionId,
          operationId: promotionOperation.id,
          deploymentOperationId: promotionOperation.id,
          ...(run.checkpoint?.verificationId
            ? { verificationId: run.checkpoint.verificationId }
            : {}),
          ...(run.checkpoint?.verificationOperationId
            ? {
                verificationOperationId:
                  run.checkpoint.verificationOperationId,
              }
            : {}),
        });

        const retainedVerificationId = run.checkpoint?.verificationId;
        const retainedVerificationOperationId =
          run.checkpoint?.verificationOperationId;
        if (
          (retainedVerificationId === undefined) !==
          (retainedVerificationOperationId === undefined)
        ) {
          throw new CliContractError(
            "CORRUPT_MUTATION_JOURNAL",
            "The production verification checkpoint is incomplete",
          );
        }
        await run.markAttempted();
        const verification = await context.control.call(
          "verifyApp",
          { appId: state.appId },
          {
            idempotencyKey: childIdempotencyKey(run, "production-verify"),
            timeoutMs: 120_000,
          },
        );
        if (
          (retainedVerificationId &&
            retainedVerificationId !== verification.verification.id) ||
          (retainedVerificationOperationId &&
            retainedVerificationOperationId !== verification.operation.id) ||
          verification.verification.deploymentId !== result.deployment.id
        ) {
          throw new CliContractError(
            "MUTATION_REPLAY_MISMATCH",
            "OpenCloud did not replay verification for the journaled production deployment",
          );
        }
        if (!retainedVerificationId) {
          await run.checkpointStage({
            stage: "verifying_production",
            artifactSha256: bundle.sha256,
            draftId: state.draftId,
            sessionId: state.sessionId,
            operationId: promotionOperation.id,
            deploymentOperationId: promotionOperation.id,
            verificationId: verification.verification.id,
            verificationOperationId: verification.operation.id,
          });
        }
        const verificationOperation = await followDurableOperation(
          context.control,
          verification.operation.id,
          intervalMs,
          timeoutMs,
        );
        const finalVerification = await context.control.call(
          "getVerification",
          {
            appId: state.appId,
            verificationId: verification.verification.id,
          },
        );
        if (
          verificationOperation.state !== "succeeded" ||
          finalVerification.state !== "passed" ||
          finalVerification.deploymentId !== result.deployment.id
        ) {
          const failure = new CliContractError(
            "VERIFICATION_FAILED",
            "Production verification failed; dev remains available for repair",
          );
          // Only app- or policy-caused verification failures are the caller's to repair; platform faults are reported.
          throw isCallerVerificationFailure(finalVerification, undefined, result.deployment.id)
            ? callerFailure(failure)
            : failure;
        }
        await run.checkpointStage({
          stage: "production_verified",
          artifactSha256: bundle.sha256,
          draftId: state.draftId,
          sessionId: state.sessionId,
          operationId: promotionOperation.id,
          deploymentOperationId: promotionOperation.id,
          verificationId: verification.verification.id,
          verificationOperationId: verification.operation.id,
        });

        const appValue = await context.control.call("getApp", {
          appId: state.appId,
        });
        if (appValue.activeDeploymentId !== result.deployment.id) {
          throw new CliContractError(
            "ACTIVE_DEPLOYMENT_CHANGED",
            "Production changed after verification; the development session was retained",
          );
        }
        let stopped: DevSessionWire;
        if (run.checkpoint?.devStopped) {
          stopped = (await context.control.call("getDevSession", {
            appId: state.appId,
            sessionId: state.sessionId,
          })) as DevSessionWire;
        } else {
          await run.checkpointStage({
            stage: "stopping_dev",
            artifactSha256: bundle.sha256,
            draftId: state.draftId,
            sessionId: state.sessionId,
            operationId: promotionOperation.id,
            deploymentOperationId: promotionOperation.id,
            verificationId: verification.verification.id,
            verificationOperationId: verification.operation.id,
            devStopped: false,
          });
          await run.markAttempted();
          stopped = (await context.control.call("stopDevSession", {
            appId: state.appId,
            sessionId: state.sessionId,
            query: {
              expectedActiveDeploymentId: result.deployment.id,
            },
          })) as DevSessionWire;
          if (stopped.id !== state.sessionId || stopped.status !== "stopped") {
            throw new CliContractError(
              "DEV_SESSION_REPLAY_MISMATCH",
              "OpenCloud did not stop the exact promoted development session",
            );
          }
          await run.checkpointStage({
            stage: "dev_stopped",
            artifactSha256: bundle.sha256,
            draftId: state.draftId,
            sessionId: state.sessionId,
            operationId: promotionOperation.id,
            deploymentOperationId: promotionOperation.id,
            verificationId: verification.verification.id,
            verificationOperationId: verification.operation.id,
            devStopped: true,
          });
        }
        const localStateDisposition = await removeDevStateIfMatching(
          sourceRoot,
          {
            appId: state.appId,
            sessionId: state.sessionId,
            draftId: state.draftId,
            artifactSha256: bundle.sha256,
          },
        );
        if (localStateDisposition === "mismatch") {
          await outputAsync({
            completed: true,
            appId: state.appId,
            productionVerificationId: finalVerification.id,
            devStopped: true,
            localStateRemoved: false,
            recovered: run.recovered,
          });
          await run.complete();
          return;
        }
        await run.checkpointStage({
          stage: "cleanup_complete",
          artifactSha256: bundle.sha256,
          draftId: state.draftId,
          sessionId: state.sessionId,
          operationId: promotionOperation.id,
          deploymentOperationId: promotionOperation.id,
          verificationId: verification.verification.id,
          verificationOperationId: verification.operation.id,
          devStopped: true,
          localStateStored: false,
        });
        await recordReleaseBase(
          context.control,
          sourceRoot,
          state.appId,
          state.draftId,
          result.deployment,
        );
        await outputAsync({
          completed: true,
          appId: state.appId,
          liveUrl: appValue.appUrl ?? null,
          productionVerificationId: finalVerification.id,
          devStopped: stopped.status === "stopped",
          localStateRemoved: true,
          promotion: { ...result, operation: deploymentOperation },
          verification: { ...verification, operation: verificationOperation },
          finalVerification,
        });
        await run.complete();
      },
    );
    });
  });

dev
  .command("stop")
  .description("Destroy the preview artifacts, Function links, and dev schema")
  .argument("[directory]", "app source directory", ".")
  .option("--idempotency-key <key>")
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    await withDevWorkflowLock(sourceRoot, async () => {
    const state = await readDevState(sourceRoot);
    const appId =
      state?.appId ?? (await localBundle(sourceRoot)).manifest.appId;
    const context = await exactAppMutationContext(appId, sourceRoot);
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud app dev stop",
        appId,
        safeScope: { appId },
        safeRequest: { action: "stop-dev" },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      }),
      async (run) => {
        run.failIfUnknown();
        const retainedSessionId = run.checkpoint?.sessionId;
        if (run.completed && !retainedSessionId) {
          throw new CliContractError(
            "DEV_SESSION_NOT_FOUND",
            "No local or journaled development session was found",
          );
        }
        if (
          retainedSessionId &&
          state &&
          state.sessionId !== retainedSessionId
        ) {
          const terminal = await terminalRetainedDevSession(
            context.control,
            appId,
            retainedSessionId,
          );
          if (terminal !== undefined) {
            await outputAsync({
              session: terminal,
              retiredSessionId: retainedSessionId,
              retiredSessionStatus: terminal?.status ?? "absent",
              localStateRemoved: false,
              recovered: true,
            });
            await run.complete();
            return;
          }
          throw new CliContractError(
            "DEV_SESSION_REPLAY_MISMATCH",
            "The local development session changed while an earlier active stop remains unresolved; no session was stopped",
          );
        }
        const sessionId = retainedSessionId ?? state?.sessionId;
        if (!sessionId) {
          await run.complete();
          throw new CliContractError(
            "DEV_SESSION_NOT_FOUND",
            "No local or journaled development session was found",
          );
        }
        if (!run.checkpoint) {
          await run.checkpointStage({ stage: "stopping", sessionId });
        }
        await run.markAttempted();
        const result = await context.control.call(
          "stopDevSession",
          { appId, sessionId },
          { idempotencyKey: run.idempotencyKey },
        );
        const localStateDisposition = await removeDevStateIfMatching(
          sourceRoot,
          { appId, sessionId },
        );
        if (localStateDisposition === "mismatch") {
          await outputAsync({ session: result, localStateRemoved: false });
          await run.complete();
          return;
        }
        await outputAsync({ session: result, localStateRemoved: true });
        await run.complete();
      },
    );
    });
  });

/** The most a request body read for `app request` may hold: a container route's limit. */
const APP_REQUEST_BODY_LIMIT = 32 * 1024 * 1024;

app
  .command("request")
  .description(
    "Send one request to the live app through the edge, signed out or with an app access token; the response body is printed only with --show-body",
  )
  .argument("<app-id>")
  .argument("[path]", "same-origin app path", "/")
  .addOption(
    new Option("--method <method>", "HTTP method")
      .choices([...APP_REQUEST_METHODS])
      .default("GET"),
  )
  .option("--body <text>", "request body; not with GET or HEAD")
  .option("--body-file <path>", "read the request body from this file instead")
  .option("--content-type <type>", "request body type (default application/json for JSON, otherwise text/plain)")
  .option(
    "--access-token-env <name>",
    "name of an environment variable holding an app access token (oc_app_…) the owner revealed in the browser; the request then acts as the owner. Never pass the token itself",
  )
  .option("--show-body", "print up to 64 KiB of the response body")
  .option("--timeout <seconds>", "maximum wait for the response", "30")
  .action(async (appId, requestPath, options) => {
    const method = options.method as AppRequestMethod;
    if (options.body !== undefined && options.bodyFile !== undefined) {
      throw new CliContractError("INVALID_OPTION", "Pass --body or --body-file, not both");
    }
    const hasBody = options.body !== undefined || options.bodyFile !== undefined;
    if (hasBody && (method === "GET" || method === "HEAD")) {
      throw new CliContractError("INVALID_OPTION", `A ${method} request has no body; choose another --method`);
    }
    if (options.contentType !== undefined && !hasBody) {
      throw new CliContractError("INVALID_OPTION", "--content-type needs --body or --body-file");
    }
    const timeoutMs = parseBoundedNumber(options.timeout, "--timeout", 1, 600) * 1_000;
    let body: { content: Buffer; contentType: string } | undefined;
    if (hasBody) {
      const content = options.body !== undefined
        ? Buffer.from(String(options.body))
        : await readFile(callerPath(String(options.bodyFile))).catch((error: unknown) => {
          throw callerFailure(error);
        });
      if (content.length > APP_REQUEST_BODY_LIMIT) {
        throw new CliContractError("INVALID_OPTION", `The request body exceeds ${APP_REQUEST_BODY_LIMIT} bytes`);
      }
      body = { content, contentType: options.contentType ?? (isJsonText(content) ? "application/json" : "text/plain; charset=utf-8") };
    }
    // Read from the environment the person named, never from an argument, so
    // it stays out of process listings, shell history and this command's output.
    let accessToken: string | undefined;
    if (options.accessTokenEnv !== undefined) {
      const name = String(options.accessTokenEnv);
      // A token given here by mistake is refused without being repeated. Only
      // a value shaped like one is taken for it: OC_FOO is a variable's name.
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) || credentialShape(name)) {
        throw new CliContractError("INVALID_OPTION", "--access-token-env takes the name of an environment variable, not the token");
      }
      accessToken = process.env[name]?.trim() || undefined;
      if (!accessToken) {
        throw new CliContractError("ACCESS_TOKEN_MISSING", `The environment variable ${name} is not set. Put the app access token the owner revealed in the browser there; never on the command line.`);
      }
      if (!/^oc_app_[A-Za-z0-9_-]{16,500}$/.test(accessToken)) {
        throw new CliContractError("ACCESS_TOKEN_INVALID", `The environment variable ${name} does not hold an app access token (oc_app_…); only those are sent to the app.`);
      }
      // Kept out of an error report too, whatever a message might quote.
      invocation.privateValues = [...invocation.privateValues, accessToken];
    }
    const value = await client().get(`/v1/apps/${appId}`);
    const edgeUrl = process.env.OPENCLOUD_EDGE_URL;
    const publicEdgeHost = process.env.OPENCLOUD_PUBLIC_EDGE_HOST;
    output(
      await requestApp(value, requestPath, {
        method,
        ...(body ? { body } : {}),
        ...(accessToken ? { accessToken } : {}),
        showBody: options.showBody === true,
        timeoutMs,
        ...(edgeUrl ? { edgeUrl } : {}),
        ...(publicEdgeHost ? { publicEdgeHost } : {}),
      }),
    );
  });

function isJsonText(content: Buffer): boolean {
  try {
    JSON.parse(content.toString("utf8"));
    return true;
  } catch {
    return false;
  }
}

addOperationOptions(
  app
    .command("verify")
    .description("Run the authoritative OpenCloud release verification gate")
    .argument("<app-id>"),
).action(async (appId, options: OperationOptions) => {
  const context = await exactAppMutationContext(appId);
  await context.journal.run(
    mutationIntent({
      commandId: "opencloud app verify",
      appId,
      safeScope: { appId },
      safeRequest: { action: "verify" },
      explicitIdempotencyKey: options.idempotencyKey,
    }),
    async (run) => {
      run.failIfUnknown();
      let started: unknown;
      let verificationId = run.checkpoint?.verificationId;
      if (run.operationId) {
        const replayed = (await context.control.call(
          "verifyApp",
          { appId },
          { idempotencyKey: run.idempotencyKey, timeoutMs: 120_000 },
        )) as {
          verification?: { id?: string };
          operation?: { id?: string; state?: string };
        };
        const replayedOperation = operationFrom(replayed);
        if (
          !replayedOperation ||
          replayedOperation.id !== run.operationId ||
          !verificationId ||
          replayed.verification?.id !== verificationId
        ) {
          throw new CliContractError(
            "MUTATION_REPLAY_MISMATCH",
            "OpenCloud did not replay the journaled verification coordinates",
          );
        }
        started = replayed;
      } else {
        await run.markAttempted();
        const response = (await context.control.call(
          "verifyApp",
          { appId },
          { idempotencyKey: run.idempotencyKey, timeoutMs: 120_000 },
        )) as {
          verification?: { id?: string };
          operation?: { id?: string; state?: string };
        };
        const operation = operationFrom(response);
        verificationId = response.verification?.id;
        if (!operation || !verificationId) {
          throw new CliContractError(
            "INVALID_VERIFICATION_RESPONSE",
            "OpenCloud did not return durable operation and verification coordinates",
          );
        }
        await run.checkpointStage({
          stage: "verification",
          operationId: operation.id,
          verificationId,
        });
        started = response;
      }
      const completed = await followJournaledOperation(run, {
        client: context.control,
        started,
        options,
      });
      if (!options.follow) {
        await outputAsync(completed);
        await run.complete();
        return;
      }
      if (!verificationId) {
        throw new CliContractError(
          "INVALID_VERIFICATION_RESPONSE",
          "The mutation journal has no verification coordinate",
        );
      }
      const result = await context.control.call("getVerification", {
        appId,
        verificationId,
      });
      if (result.state !== "passed") {
        await run.complete();
        const failure = new CliContractError(
          "VERIFICATION_FAILED",
          `OpenCloud verification ${result.id} finished in state ${result.state}`,
        );
        // Only app- or policy-caused verification failures are the caller's to repair; platform faults are reported.
        throw isCallerVerificationFailure(result) ? callerFailure(failure) : failure;
      }
      await outputAsync({
        ...(completed as Record<string, unknown>),
        verification: result,
      });
      await run.complete();
    },
  );
});

addOperationOptions(
  app
    .command("configure")
    .argument("<app-id>")
    .option("--name <name>")
    .option("--visibility <visibility>"),
).action(
  async (
    appId,
    options: OperationOptions & {
      name?: string;
      visibility?: string;
    },
  ) => {
    const patch = Object.fromEntries(
      Object.entries({
        name: options.name,
        visibility: options.visibility,
      }).filter(([, value]) => value !== undefined),
    );
    await outputDurableMutation(
      {
        commandId: "opencloud app configure",
        appId,
        safeScope: { appId },
        safeRequest: { action: "configure" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.patch(`/v1/apps/${encoded(appId)}`, patch, key),
    );
  },
);

for (const lifecycle of [
  ["restart", "restart", "Restart the active app runtime"],
  ["archive", "archive", "Archive the app"],
  ["unarchive", "unarchive", "Restore an archived app"],
] as const) {
  addOperationOptions(
    app.command(lifecycle[0]).description(lifecycle[2]).argument("<app-id>"),
  ).action(async (appId, options: OperationOptions) => {
    await outputDurableMutation(
      {
        commandId: `opencloud app ${lifecycle[0]}` as MutationCommandId,
        appId,
        safeScope: { appId },
        safeRequest: { action: lifecycle[1] },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/${lifecycle[1]}`,
          {},
          key,
        ),
    );
  });
}

addOperationOptions(
  app
    .command("delete")
    .description("Delete the exact app after durable resource containment")
    .argument("<app-id>"),
).action(async (appId, options: OperationOptions) => {
  await outputDurableMutation(
    {
      commandId: "opencloud app delete",
      appId,
      safeScope: { appId },
      safeRequest: { action: "delete" },
      explicitIdempotencyKey: options.idempotencyKey,
    },
    options,
    (control, key) => control.delete(`/v1/apps/${encoded(appId)}`, key),
  );
});

app
  .command("members")
  .description("List app dashboard members")
  .argument("<app-id>")
  .action(async (appId) => {
    output(await client().get(`/v1/apps/${encoded(appId)}/members`));
  });

const access = app
  .command("access")
  .description("Inspect and change exact-app access");

access
  .command("list")
  .argument("<app-id>")
  .action(async (appId) => {
    output(await client().get(`/v1/apps/${encoded(appId)}/access`));
  });

addOperationOptions(
  access
    .command("add")
    .argument("<app-id>")
    .requiredOption("--email <email>")
    .addOption(
      new Option("--role <role>")
        .choices(["builder", "app_user"])
        .makeOptionMandatory(),
    ),
).action(
  async (
    appId,
    options: OperationOptions & { email: string; role: string },
  ) => {
    await outputDurableMutation(
      {
        commandId: "opencloud app access add",
        appId,
        safeScope: { appId },
        safeRequest: { action: "add-member" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/access`,
          { email: options.email, role: options.role },
          key,
        ),
    );
  },
);

for (const mutation of [
  ["grant", "access", "PUT"],
  ["revoke", "access", "DELETE"],
  ["builder-add", "builders", "PUT"],
  ["builder-remove", "builders", "DELETE"],
] as const) {
  addOperationOptions(
    access.command(mutation[0]).argument("<app-id>").argument("<user-id>"),
  ).action(async (appId, userId, options: OperationOptions) => {
    const target = `/v1/apps/${encoded(appId)}/${mutation[1]}/${encoded(userId)}`;
    await outputDurableMutation(
      {
        commandId: `opencloud app access ${mutation[0]}` as MutationCommandId,
        appId,
        safeScope: { appId, userId },
        safeRequest: { action: mutation[0] },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        mutation[2] === "PUT"
          ? control.put(target, {}, key)
          : control.delete(target, key),
    );
  });
}

const accessToken = app
  .command("access-token")
  .description("Manage exact-app runtime access tokens");

accessToken
  .command("list")
  .argument("<app-id>")
  .action(async (appId) => {
    output(await client().get(`/v1/apps/${encoded(appId)}/access-tokens`));
  });

accessToken
  .command("create")
  .argument("<app-id>")
  .requiredOption("--name <name>")
  .option("--expires-in-days <days>", "token lifetime", "90")
  .option("--idempotency-key <key>")
  .action(async (appId, options) => {
    const expiresInDays = parseBoundedNumber(
      options.expiresInDays,
      "--expires-in-days",
      1,
      365,
    );
    await outputReplayMutation(
      {
        commandId: "opencloud app access-token create",
        appId,
        safeScope: { appId },
        safeRequest: { action: "create-access-token" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/access-tokens`,
          {
            name: options.name,
            expiresInDays,
            delivery: "reveal_link",
          },
          key,
        ) as Promise<Record<string, unknown>>,
      (response) => {
        const { accessToken: _secret, ...safe } = response;
        return safe;
      },
    );
  });

accessToken
  .command("request")
  .argument("<app-id>")
  .requiredOption("--name <name>")
  .option("--expires-in-days <days>", "token lifetime", "90")
  .option("--idempotency-key <key>")
  .action(async (appId, options) => {
    const expiresInDays = parseBoundedNumber(
      options.expiresInDays,
      "--expires-in-days",
      1,
      365,
    );
    await outputReplayMutation(
      {
        commandId: "opencloud app access-token request",
        appId,
        safeScope: { appId },
        safeRequest: { action: "request-access-token" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.call(
          "requestAppAccessTokenApproval",
          {
            appId: String(appId),
            body: { name: String(options.name), expiresInDays },
          },
          { idempotencyKey: key },
        ),
    );
  });

accessToken
  .command("revoke")
  .argument("<app-id>")
  .argument("<token-id>")
  .option("--idempotency-key <key>")
  .action(async (appId, tokenId, options) => {
    await outputReplayMutation(
      {
        commandId: "opencloud app access-token revoke",
        appId,
        safeScope: { appId, tokenId },
        safeRequest: { action: "revoke" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.delete(
          `/v1/apps/${encoded(appId)}/access-tokens/${encoded(tokenId)}`,
          key,
        ),
    );
  });

app
  .command("credential-list")
  .argument("<app-id>")
  .action(async (appId) =>
    output(await client().get(`/v1/apps/${appId}/credentials`)),
  );

app
  .command("credential-revoke")
  .argument("<app-id>")
  .argument("<credential-id>")
  .option("--idempotency-key <key>")
  .action(async (appId, credentialId, options) => {
    await outputReplayMutation(
      {
        commandId: "opencloud app credential-revoke",
        appId,
        safeScope: { appId, credentialId },
        safeRequest: { action: "revoke" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.delete(
          `/v1/apps/${encoded(appId)}/credentials/${encoded(credentialId)}`,
          key,
        ),
    );
  });

app
  .command("credential-create")
  .argument("<app-id>")
  .requiredOption("--name <name>")
  .requiredOption(
    "--token-file <path>",
    "new mode-0600 file for the one-time credential",
  )
  .requiredOption(
    "--idempotency-key <key>",
    "stable key for retrying this exact credential request",
  )
  .option("--expires-in-hours <hours>", "credential lifetime", "24")
  .option(
    "--scopes <scopes>",
    "comma-separated app scopes",
    "app:read,app:deploy,app:configure,app:observe,app:rollback,app:restart",
  )
  .action(async (appId, options) => {
    const tokenFile = callerPath(String(options.tokenFile));
    const expiresInHours = parseBoundedNumber(
      options.expiresInHours,
      "--expires-in-hours",
      1,
      168,
    );
    const scopes = parseCommaList(options.scopes, "--scopes");
    await outputReplayMutation(
      {
        commandId: "opencloud app credential-create",
        appId,
        safeScope: { appId },
        safeRequest: { action: "create-credential" },
        explicitIdempotencyKey: String(options.idempotencyKey),
      },
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/credentials`,
          { name: options.name, expiresInHours, scopes },
          key,
        ),
      (response) =>
        persistCredentialToken({ response, destination: tokenFile }),
    );
  });

const draft = program
  .command("draft")
  .description("Manage server-side app source drafts");

draft
  .command("create")
  .argument("<app-id>")
  .option("--name <name>")
  .option("--empty", "start without cloning the active release")
  .option("--idempotency-key <key>")
  .action(async (appId, options) => {
    await outputReplayMutation(
      {
        commandId: "opencloud draft create",
        appId,
        safeScope: { appId },
        safeRequest: { action: "create-draft" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/drafts`,
          {
            ...(options.name ? { name: String(options.name) } : {}),
            cloneActive: options.empty !== true,
          },
          key,
        ),
    );
  });

draft
  .command("list")
  .argument("<app-id>")
  .action(async (appId) => {
    output(await client().get(`/v1/apps/${encoded(appId)}/drafts`));
  });

draft
  .command("get")
  .argument("<app-id>")
  .argument("<draft-id>")
  .action(async (appId, draftId) => {
    output(
      await client().get(
        `/v1/apps/${encoded(appId)}/drafts/${encoded(draftId)}`,
      ),
    );
  });

draft
  .command("files")
  .argument("<app-id>")
  .argument("<draft-id>")
  .action(async (appId, draftId) => {
    output(
      await client().get(
        `/v1/apps/${encoded(appId)}/drafts/${encoded(draftId)}/files`,
      ),
    );
  });

draft
  .command("read")
  .argument("<app-id>")
  .argument("<draft-id>")
  .requiredOption(
    "--path <path>",
    "draft-relative path (repeat for more)",
    collectOption,
  )
  .action(async (appId, draftId, options) => {
    output(
      await client().post(
        `/v1/apps/${encoded(appId)}/drafts/${encoded(draftId)}/files/read`,
        { paths: options.path },
      ),
    );
  });

draft
  .command("apply")
  .argument("<app-id>")
  .argument("<draft-id>")
  .requiredOption("--expected-revision <revision>")
  .requiredOption("--changes-file <path>")
  .option("--idempotency-key <key>")
  .action(async (appId, draftId, options) => {
    const changes = await jsonOption({
      file: String(options.changesFile),
      resolvePath: callerPath,
      kind: "array",
    });
    const expectedRevision = parseBoundedNumber(
      options.expectedRevision,
      "--expected-revision",
      1,
      Number.MAX_SAFE_INTEGER,
    );
    const expectations = draftFileExpectations(changes);
    const context = await exactAppMutationContext(appId);
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud draft apply",
        appId,
        safeScope: { appId, draftId },
        safeRequest: {
          expectedRevision,
          changesSha256: mutationDigest(changes),
        },
        explicitIdempotencyKey: options.idempotencyKey,
      }),
      async (run) => {
        run.failIfUnknown();
        if (run.attempted) {
          const currentDraft = await context.control.call("getDraft", {
            appId: String(appId),
            draftId: String(draftId),
          });
          if (currentDraft.revision === expectedRevision + 1) {
            const files = await context.control.call("listDraftFiles", {
              appId: String(appId),
              draftId: String(draftId),
            });
            if (!draftFilesMatchExpectations(files, expectations)) {
              throw new CliContractError(
                "MUTATION_REPLAY_MISMATCH",
                "The draft advanced once, but its files do not match the unresolved apply request",
              );
            }
            await outputAsync({ draft: currentDraft, files });
            await run.complete();
            return;
          }
          if (currentDraft.revision !== expectedRevision) {
            throw new CliContractError(
              "MUTATION_REPLAY_MISMATCH",
              "The draft revision changed beyond the unresolved apply request; no request was replayed",
            );
          }
        }
        await run.checkpointStage({
          stage: "applying",
          revision: expectedRevision,
        });
        await run.markAttempted();
        const result = await context.control.patch(
          `/v1/apps/${encoded(appId)}/drafts/${encoded(draftId)}/files`,
          { expectedRevision, changes },
        );
        const resultDraft =
          result && typeof result === "object" && "draft" in result
            ? (result as { draft?: unknown }).draft
            : null;
        if (
          !resultDraft ||
          typeof resultDraft !== "object" ||
          (resultDraft as { revision?: unknown }).revision !==
            expectedRevision + 1
        ) {
          throw new CliContractError(
            "INVALID_DRAFT_RESPONSE",
            "OpenCloud did not advance the draft by exactly one revision",
          );
        }
        await outputAsync(result);
        await run.complete();
      },
    );
  });

draft
  .command("diff")
  .argument("<app-id>")
  .argument("<draft-id>")
  .action(async (appId, draftId) => {
    output(
      await client().get(
        `/v1/apps/${encoded(appId)}/drafts/${encoded(draftId)}/diff`,
      ),
    );
  });

draft
  .command("validate")
  .argument("<app-id>")
  .argument("<draft-id>")
  .option("--legacy-version <version>")
  .option("--idempotency-key <key>")
  .action(async (appId, draftId, options) => {
    const legacyVersion = options.legacyVersion
      ? String(options.legacyVersion)
      : null;
    const context = await exactAppMutationContext(appId);
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud draft validate",
        appId,
        safeScope: { appId, draftId },
        safeRequest: { action: "validate", legacyVersion },
        explicitIdempotencyKey: options.idempotencyKey,
      }),
      async (run) => {
        run.failIfUnknown();
        const currentDraft = await context.control.call("getDraft", {
          appId: String(appId),
          draftId: String(draftId),
        });
        const retainedRevision = run.checkpoint?.revision;
        if (
          retainedRevision !== undefined &&
          currentDraft.revision !== retainedRevision
        ) {
          throw new CliContractError(
            "MUTATION_REPLAY_MISMATCH",
            "The draft revision changed after validation was journaled; no validation was replayed",
          );
        }
        const revision = retainedRevision ?? currentDraft.revision;
        if (retainedRevision === undefined) {
          await run.checkpointStage({ stage: "validating", revision });
        }
        await run.markAttempted();
        const result = await validateDraftWithProgress(context.control, {
          appId: String(appId), draftId: String(draftId), revision, journal: run,
          pinned: (await releaseContracts(context.control)).pinnedDraftValidation,
          ...(legacyVersion ? { version: legacyVersion } : {}), idempotencyKey: run.idempotencyKey,
        });
        if (
          !result ||
          typeof result !== "object" ||
          (result as { revision?: unknown }).revision !== revision
        ) {
          throw new CliContractError(
            "MUTATION_REPLAY_MISMATCH",
            "OpenCloud returned validation evidence for a different draft revision",
          );
        }
        await outputAsync(result);
        await run.complete();
      },
    );
  });

addOperationOptions(
  draft.command("deploy").argument("<app-id>").argument("<draft-id>"),
).action(async (appId, draftId, options: OperationOptions) => {
  await outputDurableMutation(
    {
      commandId: "opencloud draft deploy",
      appId,
      safeScope: { appId, draftId },
      safeRequest: { action: "deploy" },
      explicitIdempotencyKey: options.idempotencyKey,
    },
    options,
    (control, key) =>
      control.post(
        `/v1/apps/${encoded(appId)}/drafts/${encoded(draftId)}/deploy`,
        undefined,
        key,
      ),
  );
});

draft
  .command("discard")
  .argument("<app-id>")
  .argument("<draft-id>")
  .option("--idempotency-key <key>")
  .action(async (appId, draftId, options) => {
    await outputReplayMutation(
      {
        commandId: "opencloud draft discard",
        appId,
        safeScope: { appId, draftId },
        safeRequest: { action: "discard" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.delete(
        `/v1/apps/${encoded(appId)}/drafts/${encoded(draftId)}`,
        key,
      ),
    );
  });

program
  .command("init")
  .description("Create a minimal app bundle")
  .argument("<directory>")
  .option("--app-id <uuid>", "defaults to the connected workspace app")
  .option(
    "--version <version>",
    "legacy schema-2 deployment version (omit for schema 3)",
  )
  .action(async (directory, options) => {
    const root = callerPath(directory);
    const binding = loadWorkspaceBinding(resolveWorkspaceFile(undefined, root));
    const stored = availableSession();
    const appId =
      options.appId ??
      binding?.appId ??
      (stored?.state === "ready" ? stored.appId : undefined);
    if (!appId) {
      throw callerFailure(new Error(
        "Pass --app-id or run opencloud app connect <app-id> in the target directory.",
      ));
    }
    await mkdir(path.join(root, "frontend"), { recursive: true });
    await mkdir(path.join(root, "migrations"), { recursive: true });
    await mkdir(path.join(root, "tests"), { recursive: true });
    await writeFile(
      path.join(root, "frontend", "index.html"),
      `<!doctype html>
<html lang="en">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>OpenCloud app</title>
  <link rel="icon" type="image/png" sizes="32x32" href="${OPEN_CLOUD_FAVICON_DATA_URI}">
  <style>
    body { margin: 0; padding: 3rem 1.5rem; color: #eaf4ff; background: #071019; font: 1rem/1.6 Inter, ui-sans-serif, system-ui, sans-serif; }
    main { width: min(40rem, 100%); margin: auto; }
    .opencloud-logo { display: block; width: 4rem; height: 4rem; object-fit: contain; }
    h1 { margin: 1.25rem 0 .5rem; }
    p { color: #a9bdcb; }
  </style>
  <main>
    <img class="opencloud-logo" src="${OPEN_CLOUD_LOGO_DATA_URI}" alt="" aria-hidden="true" width="64" height="64" decoding="async">
    <h1>Your OpenCloud app is running</h1>
    <p id="runtime-status" role="status">Connecting to the OpenCloud runtime…</p>
    <p>Edit frontend/index.html and deploy again with a new version.</p>
  </main>
  <script type="module">
    import { opencloud, OPEN_CLOUD_SDK_VERSION } from "/_opencloud/sdk.js";

    const app = await opencloud.app.info();
    document.querySelector("#runtime-status").textContent =
      "Connected to " + app.id + " with SDK " + OPEN_CLOUD_SDK_VERSION + ".";
  </script>
</html>
`,
      { flag: "wx" },
    );
    await writeFile(
      path.join(root, "opencloud.yaml"),
      YAML.stringify({
        schemaVersion: options.version ? 2 : 3,
        appId,
        ...(options.version ? { version: String(options.version) } : {}),
        frontend: { directory: "frontend", spa: true },
        runtime: {
          sdk: {
            version: DEFAULT_SDK_VERSION,
          },
        },
        files: { access: "user", maxUploadBytes: 50 * 1024 * 1024 },
        migrations: [],
        functions: [],
        queues: [],
        cron: [],
        health: { path: "/" },
        secrets: {},
      }),
      { flag: "wx" },
    );
    await writeFile(
      path.join(root, ...OPEN_CLOUD_E2E_TEST_PATH.split("/")),
      `import { test, expect } from "@opencloud/test";

test("REQ-001 replace this with the app's primary outcome", async ({
  page,
  uniqueValue,
  clickIfVisible,
}) => {
  const value = uniqueValue("Primary outcome", 60);
  const scope = page.getByRole("main");
  try {
    await scope
      .getByRole("button", { name: "Replace this test", exact: true })
      .click();
    await expect(scope.getByText(value, { exact: true })).toBeVisible();
  } finally {
    await clickIfVisible(
      page.getByRole("button", { name: "Cancel", exact: true }),
    );
  }
});
`,
      { flag: "wx" },
    );
    output({ directory: root, manifest: path.join(root, "opencloud.yaml") });
  });

addOperationOptions(
  program
    .command("deploy")
    .argument("<directory>")
    .option(
      "--force",
      "Deploy even if a newer release replaced the one this copy is based on",
    )
    .option("--no-verify", "skip OpenCloud's verification after the release goes live"),
).action(
  async (directory, options: OperationOptions & { force?: boolean; verify?: boolean }) => {
    const since = new Date().toISOString();
    const sourceRoot = callerPath(directory);
    const bundle = await localBundle(sourceRoot);
    process.stderr.write(
      `Syncing ${manifestReleaseLabel(bundle.manifest)} (${bundle.sha256.slice(0, 12)})\n`,
    );
    const appId = bundle.manifest.appId;
    const context = await exactAppMutationContext(appId, sourceRoot);
    const upload = await planDraftUpload(context.control, sourceRoot, bundle);
    const expectedActiveDeploymentId = await expectedBaseDeployment(
      context.control,
      sourceRoot,
      appId,
      options.force === true,
    );
    const deployInput = (draftId: string) => ({
      appId,
      draftId,
      ...(expectedActiveDeploymentId
        ? { query: { expectedActiveDeploymentId } }
        : {}),
    });
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud deploy",
        appId,
        safeScope: { appId },
        safeRequest: {
          action: "deploy",
          artifactSha256: bundle.sha256,
          ...(upload.sourceSha256 ? { sourceSha256: upload.sourceSha256 } : {}),
          ...(expectedActiveDeploymentId ? { expectedActiveDeploymentId } : {}),
        },
        explicitIdempotencyKey: options.idempotencyKey,
        cwd: sourceRoot,
      }),
      async (run) => {
        run.failIfUnknown();
        let draftId = run.checkpoint?.draftId;
        let started: unknown;
        if (run.operationId) {
          if (!draftId) {
            throw new CliContractError(
              "CORRUPT_MUTATION_JOURNAL",
              "The deployment checkpoint is missing its source draft",
            );
          }
          started = await withStaleReleaseHint(context.control, appId, String(directory), settleStaleReleaseRefusal(
            run,
            context.control.call(
              "deployDraft",
              deployInput(draftId),
              {
                idempotencyKey: childIdempotencyKey(run, "deploy"),
                timeoutMs: 120_000,
              },
            ),
          ));
          if (operationFrom(started)?.id !== run.operationId) {
            throw new CliContractError(
              "MUTATION_REPLAY_MISMATCH",
              "OpenCloud did not replay the journaled deployment operation",
            );
          }
        } else {
          const sentDraftId = await sentDeployDraft(context.control, run, appId);
          if (sentDraftId) {
            draftId = sentDraftId;
            started = await resendDeploy(context.control, run, deployInput(draftId), options, String(directory));
          } else {
            const synchronized = await synchronizeValidatedDraft(
              context.control,
              sourceRoot,
              bundle,
              run,
              upload,
              undefined,
              "CLI",
            );
            draftId = synchronized.draftId;
            await run.markAttempted();
            started = await withStaleReleaseHint(context.control, appId, String(directory), settleStaleReleaseRefusal(
              run,
              context.control.call(
                "deployDraft",
                deployInput(draftId),
                {
                  idempotencyKey: childIdempotencyKey(run, "deploy"),
                  timeoutMs: 120_000,
                },
              ),
            ));
          }
          const operation = operationFrom(started);
          if (!operation) {
            throw new CliContractError(
              "INVALID_OPERATION_RESPONSE",
              "OpenCloud did not return a durable deployment operation",
            );
          }
          await run.checkpointStage({
            stage: "deploying",
            artifactSha256: bundle.sha256,
            draftId,
            operationId: operation.id,
          });
        }
        const completed = await followJournaledOperation(run, {
          client: context.control,
          started,
          options,
        });
        const live = operationFrom(completed)?.state === "succeeded";
        const settleDeployedRelease = async () => {
          if (live && draftId) {
            await recordReleaseBase(
              context.control,
              sourceRoot,
              appId,
              draftId,
              (started as { deployment?: unknown }).deployment,
            );
          }
          await run.complete();
        };
        const deployed =
          (started as { deployment?: { id?: unknown } }).deployment?.id ??
          operationFrom(completed)?.deploymentId;
        let verification: unknown;
        if (live && options.follow !== false && options.verify !== false) {
          try {
            verification = await verifyLiveRelease(context.control, {
              appId, idempotencyKey: childIdempotencyKey(run, "production-verify"), options, since, recordsBase: true,
              deploymentId: typeof deployed === "string" ? deployed : null,
              previousDeploymentId: expectedActiveDeploymentId ?? null,
              run,
            });
          } catch (error) {
            // The release is already live; settle base.json and the journal once
            // verification reaches a definite outcome, while leaving them unsettled
            // across timeouts, transport failures, or SIGKILL so replay rejoins cleanly.
            if (isReplacedRelease(error)) {
              // No longer live, so not this copy's base: the next deploy is
              // refused as stale and says to pull the live release.
              await run.complete();
            } else if (isTerminalVerificationOutcome(error)) {
              await settleDeployedRelease();
            }
            throw error;
          }
        }
        await settleDeployedRelease();
        await outputAsync(
          completed && typeof completed === "object" && !Array.isArray(completed)
            ? { ...completed, ...sourceOnlyFields(upload), ...(verification ? { verification } : {}) }
            : completed,
        );
      },
    );
  },
);

program
  .command("validate")
  .description("Run local artifact validation without contacting OpenCloud")
  .argument("<directory>")
  .option("--write-archive <path>", "write the canonical .tgz artifact")
  .action(async (directory, options) => {
    const bundle = await localBundle(callerPath(directory));
    const archivePath = options.writeArchive
      ? callerPath(String(options.writeArchive))
      : null;
    if (archivePath) await writeFile(archivePath, bundle.archive);
    output({
      valid: true,
      scope: "local-artifact",
      authoritative: false,
      appId: bundle.manifest.appId,
      ...(bundle.manifest.schemaVersion === 2
        ? { version: bundle.manifest.version }
        : {}),
      artifactSha256: bundle.sha256,
      artifactBytes: bundle.archive.byteLength,
      migrations: bundle.manifest.migrations.length,
      functions: bundle.manifest.functions.length,
      queues: bundle.manifest.queues.length,
      cron: bundle.manifest.cron.filter((item) => item.enabled).length,
      // Named, so authors can see their containers and routes were read.
      containers:
        bundle.authoredManifest.schemaVersion === 3
          ? (bundle.authoredManifest.containers ?? []).map((container) =>
              container.build
                ? { name: container.name, kind: container.kind, build: container.build }
                : { name: container.name, kind: container.kind, image: container.image },
            )
          : [],
      routes: bundle.manifest.schemaVersion === 3 ? (bundle.manifest.routes ?? []) : [],
      ...(bundle.manifest.schemaVersion === 3 && bundle.manifest.storage !== undefined
        ? { storage: bundle.manifest.storage }
        : {}),
      secrets: bundle.manifest.secrets,
      files: bundle.files,
      e2eTest: bundle.e2eTest
        ? { path: bundle.e2eTest.path, sha256: bundle.e2eTest.sha256 }
        : null,
      warnings: [...bundle.warnings, ...cliBundleWarnings(bundle)],
      archivePath,
      next: archivePath
        ? "Use app dev start/sync for authoritative server validation."
        : "Use --write-archive <path> to persist this artifact, or app dev start/sync for authoritative server validation.",
    });
  });

program
  .command("artifact-check")
  .description(
    "Run a fast local early-artifact check; this is not server validation",
  )
  .argument("<directory>")
  .option("--expect-app-id <uuid>")
  .option("--max-files <count>")
  .action(async (directory, options) => {
    const bundle = await localBundle(callerPath(directory));
    if (options.expectAppId && bundle.manifest.appId !== options.expectAppId) {
      throw callerFailure(new Error(
        `Manifest appId ${bundle.manifest.appId} does not match ${options.expectAppId}`,
      ));
    }
    const maxFiles =
      options.maxFiles === undefined ? undefined : Number(options.maxFiles);
    if (
      maxFiles !== undefined &&
      (!Number.isSafeInteger(maxFiles) || maxFiles < 2)
    ) {
      throw callerFailure(new Error("--max-files must be an integer of at least 2"));
    }
    if (maxFiles !== undefined && bundle.files.length > maxFiles) {
      throw callerFailure(new Error(
        `Early checkpoint has ${bundle.files.length} files, above --max-files ${maxFiles}`,
      ));
    }
    output({
      valid: true,
      checkpoint: "early-agent-artifact-v1",
      appId: bundle.manifest.appId,
      ...(bundle.manifest.schemaVersion === 2
        ? { version: bundle.manifest.version }
        : {}),
      fileCount: bundle.files.length,
      artifactSha256: bundle.sha256,
      artifactBytes: bundle.archive.byteLength,
      files: bundle.files,
      e2eTest: bundle.e2eTest
        ? { path: bundle.e2eTest.path, sha256: bundle.e2eTest.sha256 }
        : null,
      warnings: bundle.warnings,
    });
  });

const appNotifications = app
  .command("notifications")
  .description("Inspect retained production Web Push history");

appNotifications
  .command("list")
  .argument("<app-id>")
  .description("Read one filtered page of Web Push messages (30-day retention)")
  .option("--cursor <cursor>", "nextCursor from the preceding page")
  .option("--limit <number>", "page size, 1–200", "100")
  .option("--user-id <user-id>", "recipient user ID")
  .addOption(new Option("--status <status>").choices(["queued", "no_subscribers", "accepted", "partial", "failed"]))
  .option("--from <timestamp>", "inclusive ISO 8601 start")
  .option("--to <timestamp>", "inclusive ISO 8601 end")
  .action(async (appId, options) => {
    output(await client().call("listWebPushMessages", {
      appId,
      query: notificationHistoryQuery(options),
    }));
  });

appNotifications
  .command("get")
  .argument("<app-id>")
  .argument("<message-id>")
  .description("Read a retained Web Push payload and anonymous delivery outcomes")
  .action(async (appId, messageId) => {
    output(await client().call("getWebPushMessage", { appId, messageId }));
  });

const operation = program
  .command("operation")
  .description("Inspect durable operations");

operation
  .command("get")
  .argument("<operation-id>")
  .option("--follow")
  .option("--interval <seconds>", "poll interval", "2")
  .option("--timeout <seconds>", "maximum follow time", "900")
  .action(async (operationId, options) => {
    const { control, started } = await readOperation(String(operationId));
    output(
      await followOperation({
        client: control,
        started,
        options: {
          follow: options.follow === true,
          interval: String(options.interval),
          timeout: String(options.timeout),
        },
      }),
    );
  });

operation
  .command("list")
  .argument("<app-id>")
  .option("--limit <number>", "result limit", "50")
  .option("--page", "return a cursor page with asOf, operations, and nextCursor")
  .option("--cursor <cursor>", "continue a page with the same filters and limit")
  .option("--type <type>", "filter a cursor page by operation type")
  .option("--state <state>", "filter a cursor page by operation state")
  .action(async (appId, options) => {
    if (options.page || options.cursor !== undefined || options.type !== undefined || options.state !== undefined) {
      const query = appOperationsPageQuerySchema.parse({
        limit: options.limit, cursor: options.cursor,
        type: options.type, state: options.state,
      });
      output(await (await appReadClient(appId)).call("listAppOperationsPage", { appId, query }));
      return;
    }
    const limit = parseBoundedNumber(options.limit, "--limit", 1, 100);
    output(
      await (await appReadClient(appId)).get(
        `/v1/apps/${encoded(appId)}/operations?limit=${limit}`,
      ),
    );
  });

/** Downloads a release's source, or its artifact when it has no source. */
async function downloadReleaseArchive(
  control: OpenCloudClient,
  appId: string,
  deploymentId: string,
): Promise<{ directory: string; file: string; kind: ReleaseKind }> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "opencloud-release-"));
  const file = path.join(directory, "release.tgz");
  const release = `/v1/apps/${encodeURIComponent(appId)}/deployments/${encodeURIComponent(deploymentId)}`;
  try {
    let kind: ReleaseKind = "source";
    let response: Response;
    try {
      response = await control.download(`${release}/source`);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      kind = "artifact";
      response = await control.download(`${release}/artifact`);
    }
    if (!response.body) throw new Error("OpenCloud returned an empty release archive");
    await pipeline(
      Readable.fromWeb(response.body as import("node:stream/web").ReadableStream),
      createWriteStream(file, { mode: 0o600 }),
    );
    return { directory, file, kind };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

program
  .command("pull")
  .description(
    "Download a release into a directory and record it as that copy's base",
  )
  .argument("[directory]", "Target directory", ".")
  .option(
    "--app <app-id>",
    "App to pull; defaults to the directory's recorded release or connected app",
  )
  .option("--deployment <deployment-id>", "Release to pull; defaults to the live one")
  .option("--force", "Overwrite local changes to files the release includes")
  .option(
    "--merged",
    "Record --deployment as this copy's base without changing files, after merging that release's changes yourself",
  )
  .action(
    async (
      directory: string,
      options: { app?: string; deployment?: string; force?: boolean; merged?: boolean },
    ) => {
      const target = callerPath(directory);
      if (options.merged === true && !options.deployment) {
        throw new CliContractError(
          "DEPLOYMENT_REQUIRED",
          "Pass --deployment <deployment-id> with --merged, naming exactly the release you merged",
        );
      }
      if (options.merged === true && options.force === true) {
        throw new CliContractError(
          "INVALID_OPTIONS",
          "--merged records a base without changing files, so it cannot be combined with --force",
        );
      }
      const base = await readReleaseBase(target);
      const appId = (
        options.app ??
        base?.appId ??
        availableWorkspace(target)?.appId
      )?.toLowerCase();
      if (!appId) {
        throw new CliContractError(
          "APP_REQUIRED",
          "Pass --app <app-id>; this directory has no recorded release or connected app",
        );
      }
      if (base && base.appId !== appId && options.force !== true) {
        throw new CliContractError(
          "APP_MISMATCH",
          `This directory is a copy of app ${base.appId}; pass --force to replace it with ${appId}`,
        );
      }
      const control = await directoryOrAccountClient(target);
      if (!(await releaseContracts(control)).releaseSource) {
        throw new CliContractError(
          "RELEASE_SOURCE_UNSUPPORTED",
          "This OpenCloud API cannot download releases yet",
        );
      }
      const deploymentId =
        options.deployment ??
        (await control.call("getApp", { appId })).activeDeploymentId;
      if (!deploymentId) {
        throw new CliContractError(
          "NO_LIVE_RELEASE",
          "This app has no live release to pull",
        );
      }
      const release = await control.call("getDeployment", { appId, deploymentId });
      const archive = await downloadReleaseArchive(control, appId, deploymentId);
      try {
        const files = await readReleaseArchive(archive.file);
        const tracked = base?.appId === appId ? base : null;
        const disk = new Map<string, string>();
        for (const file of new Set([
          ...files.map((value) => value.path),
          ...Object.keys(tracked?.files ?? {}),
        ])) {
          const absolute = path.join(target, ...file.split("/"));
          try {
            if ((await lstat(absolute)).isFile()) {
              disk.set(file, sha256Hex(await readFile(absolute)));
            }
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
          }
        }
        // A merged copy keeps its files; only its base moves to the merged release.
        const plan = options.merged === true
          ? {
              write: [],
              remove: [],
              unchanged: files.filter((file) => disk.get(file.path) === file.sha256).length,
            }
          : planPull({
              release: files,
              kind: archive.kind,
              base: tracked,
              disk,
              force: options.force === true,
            });
        for (const file of plan.write) {
          const absolute = path.join(target, ...file.path.split("/"));
          await mkdir(path.dirname(absolute), { recursive: true });
          await writeFile(absolute, file.content);
        }
        for (const file of plan.remove) {
          await rm(path.join(target, ...file.split("/")), { force: true });
        }
        await writeReleaseBase(target, {
          schemaVersion: 1,
          apiUrl: normalizeApiUrl(targetApiUrl(target)),
          appId,
          deploymentId: release.id,
          version: release.version,
          artifactSha256: release.artifactSha256,
          sourceSha256:
            archive.kind === "source" ? (release.source?.sha256 ?? null) : null,
          files: Object.fromEntries(files.map((file) => [file.path, file.sha256])),
          recordedAt: new Date().toISOString(),
        });
        output({
          appId,
          deploymentId: release.id,
          version: release.version,
          kind: archive.kind,
          directory: target,
          written: plan.write.length,
          removed: plan.remove.length,
          unchanged: plan.unchanged,
          ...(options.merged === true
            ? { merged: true, differing: files.length - plan.unchanged }
            : {}),
          ...(archive.kind === "artifact"
            ? {
                warning:
                  "This release has no recorded source, so only its artifact was written: the canonical manifest, frontend output, migrations, and Function source.",
              }
            : {}),
        });
      } finally {
        await rm(archive.directory, { recursive: true, force: true });
      }
    },
  );

const deployment = program
  .command("deployment")
  .description("Inspect and roll back releases");

deployment
  .command("list")
  .argument("<app-id>")
  .action(async (appId) =>
    output(await (await appReadClient(appId)).get(`/v1/apps/${encoded(appId)}/deployments`)),
  );

deployment
  .command("get")
  .argument("<app-id>")
  .argument("<deployment-id>")
  .action(async (appId, deploymentId) =>
    output(await (await appReadClient(appId)).get(`/v1/apps/${encoded(appId)}/deployments/${encoded(deploymentId)}`)),
  );

addOperationOptions(
  deployment
    .command("rollback")
    .argument("<app-id>")
    .argument("<deployment-id>")
    .option("--no-verify", "skip OpenCloud's verification after the release goes live"),
).action(async (appId, deploymentId, options: OperationOptions & { verify?: boolean }) => {
  const since = new Date().toISOString();
  await outputDurableMutation(
    {
      commandId: "opencloud deployment rollback",
      appId,
      safeScope: { appId, deploymentId },
      safeRequest: { action: "rollback" },
      explicitIdempotencyKey: options.idempotencyKey,
    },
    options,
    (control, key) =>
      control.post(
        `/v1/apps/${encoded(appId)}/deployments/${encoded(deploymentId)}/rollback`,
        {},
        key,
      ),
    // The release that went live gets OpenCloud's verification, as a deploy's does.
    async (completed, control, run) => {
      if (options.follow === false || options.verify === false || operationFrom(completed)?.state !== "succeeded") return completed;
      const verification = await verifyLiveRelease(control, {
        appId: String(appId), idempotencyKey: childIdempotencyKey(run, "production-verify"), options, since,
        deploymentId: String(deploymentId), previousDeploymentId: null, run,
      });
      return completed && typeof completed === "object" && !Array.isArray(completed) ? { ...completed, verification } : completed;
    },
  );
});

deployment
  .command("delete")
  .argument("<app-id>")
  .argument("<deployment-id>")
  .option("--idempotency-key <key>")
  .action(async (appId, deploymentId, options) => {
    await outputReplayMutation(
      {
        commandId: "opencloud deployment delete",
        appId,
        safeScope: { appId, deploymentId },
        safeRequest: { action: "delete" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.delete(
        `/v1/apps/${encoded(appId)}/deployments/${encoded(deploymentId)}`,
        key,
      ),
    );
  });

const cron = program
  .command("cron")
  .description("Inspect durable cron invocation history");

cron
  .command("history")
  .argument("<app-id>")
  .option("--name <name>")
  .option("--state <state>", "running, succeeded, failed, or skipped")
  .option("--after <iso>", "only runs started, and skipped runs scheduled, at or after this time")
  .option("--limit <number>", "result limit", "50")
  .action(async (appId, options) => {
    const query = new URLSearchParams({
      limit: String(Number(options.limit)),
      ...(options.name ? { name: String(options.name) } : {}),
      ...(options.state ? { state: String(options.state) } : {}),
      ...(options.after ? { after: String(options.after) } : {}),
    });
    output(await client().get(`/v1/apps/${appId}/cron/invocations?${query}`));
  });

addOperationOptions(
  cron
    .command("invoke")
    .description(
      "Trigger an enabled cron on the active deployment as a durable operation",
    )
    .argument("<app-id>")
    .argument("<cron-name>"),
).action(async (appId, cronName, options: OperationOptions) => {
  await outputDurableMutation(
    {
      commandId: "opencloud cron invoke",
      appId,
      safeScope: { appId, cronName },
      safeRequest: { action: "invoke" },
      explicitIdempotencyKey: options.idempotencyKey,
    },
    options,
    (control, key) =>
      control.post(
        `/v1/apps/${encoded(appId)}/cron/${encoded(cronName)}/operations`,
        undefined,
        key,
      ),
  );
});

const jobs = program
  .command("jobs")
  .description("Inspect retained production background jobs and queue depth");

jobs
  .command("list")
  .argument("<app-id>")
  .option("--queue <name>", "filter recent jobs by declared queue")
  .option(
    "--state <state>",
    "queued, running, retry_wait, succeeded, or dead_lettered",
  )
  .option("--from <iso>", "include jobs created at or after this time")
  .option("--to <iso>", "include jobs created at or before this time")
  .option("--cursor <cursor>", "continue a retained history page")
  .option("--limit <number>", "result limit", "50")
  .action(async (appId, options) => {
    const query = backgroundJobsQuery(options);
    output(
      await client().get(`/v1/apps/${encodeURIComponent(appId)}/jobs?${query}`),
    );
  });

jobs
  .command("get")
  .argument("<app-id>")
  .argument("<job-id>")
  .action(async (appId, jobId) => {
    output(await client().get(backgroundJobPath(appId, jobId)));
  });

const secret = program
  .command("secret")
  .description("Manage app-scoped secrets");

secret
  .command("set")
  .description("Replace a secret using standard input only")
  .argument("<app-id>")
  .argument("<name>")
  .option("--idempotency-key <key>")
  .action(async (appId, name, options) => {
    const context = await exactAppMutationContext(appId);
    const value = await secretFromStdin();
    // Kept out of an error report, whatever a message might quote.
    invocation.privateValues = [...invocation.privateValues, value];
    await context.journal.run(
      mutationIntent({
        commandId: "opencloud secret set",
        appId,
        safeScope: { appId, name },
        safeRequest: { action: "set-from-stdin" },
        explicitIdempotencyKey: options.idempotencyKey,
      }),
      async (run) => {
        run.failIfUnknown();
        await run.markAttempted();
        const result = await context.control.call(
          "putSecret",
          { appId, name, body: { value } },
          { idempotencyKey: run.idempotencyKey },
        );
        await outputAsync(result);
        await run.complete();
      },
    );
  });

secret
  .command("rotate")
  .description("Rotate a manifest-generated secret without returning its value")
  .argument("<app-id>")
  .argument("<name>")
  .option("--bytes <number>", "random byte count", "32")
  .option("--encoding <encoding>", "base64url or hex", "base64url")
  .option("--idempotency-key <key>")
  .action(async (appId, name, options) => {
    const bytes = parseBoundedNumber(options.bytes, "--bytes", 16, 64);
    await outputReplayMutation(
      {
        commandId: "opencloud secret rotate",
        appId,
        safeScope: { appId, name },
        safeRequest: { action: "rotate" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.call(
          "generateSecret",
          {
            appId,
            name,
            body: { bytes, encoding: options.encoding },
          },
          { idempotencyKey: key },
        ),
    );
  });

secret
  .command("configure")
  .description(
    "Create a one-time browser link for configuring a required or optional secret",
  )
  .argument("<app-id>")
  .argument("<name>")
  .option("--idempotency-key <key>")
  .action(async (appId, name, options) => {
    await outputReplayMutation(
      {
        commandId: "opencloud secret configure",
        appId,
        safeScope: { appId, name },
        safeRequest: { action: "configure" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.call(
          "createSecretEntryLink",
          { appId, name },
          { idempotencyKey: key },
        ),
    );
  });

secret
  .command("list")
  .argument("<app-id>")
  .action(async (appId) =>
    output(await client().get(`/v1/apps/${appId}/secrets`)),
  );

secret
  .command("delete")
  .argument("<app-id>")
  .argument("<name>")
  .option("--idempotency-key <key>")
  .action(async (appId, name, options) => {
    await outputReplayMutation(
      {
        commandId: "opencloud secret delete",
        appId,
        safeScope: { appId, name },
        safeRequest: { action: "delete" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.delete(
          `/v1/apps/${encoded(appId)}/secrets/${encoded(name)}`,
          key,
        ),
    );
  });

const backup = program.command("backup").description("Manage app backups");

backup
  .command("list")
  .argument("<app-id>")
  .action(async (appId) =>
    output(await client().get(`/v1/apps/${appId}/backups`)),
  );

backup
  .command("get")
  .argument("<app-id>")
  .argument("<backup-id>")
  .action(async (appId, backupId) => {
    const backups = await client().get(`/v1/apps/${encoded(appId)}/backups`);
    if (!Array.isArray(backups)) {
      throw new CliContractError(
        "INVALID_BACKUP_RESPONSE",
        "OpenCloud returned an invalid backup list",
      );
    }
    const selected = backups.find(
      (candidate) =>
        candidate &&
        typeof candidate === "object" &&
        "id" in candidate &&
        candidate.id === backupId,
    );
    if (!selected) {
      throw new CliContractError(
        "BACKUP_NOT_FOUND",
        `Backup ${backupId} was not found for app ${appId}`,
      );
    }
    output(selected);
  });

addOperationOptions(backup.command("create").argument("<app-id>")).action(
  async (appId, options: OperationOptions) => {
    await outputDurableMutation(
      {
        commandId: "opencloud backup create",
        appId,
        safeScope: { appId },
        safeRequest: { action: "create" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.post(`/v1/apps/${encoded(appId)}/backups`, {}, key),
    );
  },
);

const BACKUP_RESTORE_SCOPES = new Set(["all", "database", "volumes"]);

addOperationOptions(
  backup
    .command("restore")
    .argument("<app-id>")
    .argument("<backup-id>")
    .option(
      "--scope <scope>",
      "restore scope: all, database, or volumes (defaults to all)",
    ),
).action(
  async (
    appId,
    backupId,
    options: OperationOptions & { scope?: string },
  ) => {
    const scope = options.scope?.trim();
    if (scope !== undefined && !BACKUP_RESTORE_SCOPES.has(scope)) {
      throw new CliContractError(
        "INVALID_OPTION",
        "--scope must be one of: all, database, volumes",
      );
    }
    const body = scope && scope !== "all" ? { scope } : {};
    await outputDurableMutation(
      {
        commandId: "opencloud backup restore",
        appId,
        safeScope: { appId, backupId },
        safeRequest: {
          action: "restore",
          ...(scope && scope !== "all" ? { scope } : {}),
        },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/backups/${encoded(backupId)}/restore`,
          body,
          key,
        ),
    );
  },
);

addOperationOptions(
  backup
    .command("schedule")
    .argument("<app-id>")
    .argument("<schedule>", "none, daily, or weekly"),
).action(async (appId, schedule, options: OperationOptions) => {
  await outputDurableMutation(
    {
      commandId: "opencloud backup schedule",
      appId,
      safeScope: { appId },
      safeRequest: { action: "schedule" },
      explicitIdempotencyKey: options.idempotencyKey,
    },
    options,
    (control, key) =>
      control.put(
        `/v1/apps/${encoded(appId)}/backups/schedule`,
        { schedule },
        key,
      ),
  );
});

const data = program
  .command("data")
  .description("Inspect and mutate exact-app production data");

data
  .command("tables")
  .argument("<app-id>")
  .action(async (appId) => {
    output(await client().get(`/v1/apps/${encoded(appId)}/data/tables`));
  });

data
  .command("list")
  .argument("<app-id>")
  .argument("<table>")
  .option("--limit <number>", "result limit", "50")
  .option("--cursor <cursor>")
  .action(async (appId, table, options) => {
    const query = new URLSearchParams({
      limit: String(parseBoundedNumber(options.limit, "--limit", 1, 100)),
      ...(options.cursor ? { cursor: String(options.cursor) } : {}),
    });
    output(
      await client().get(
        `/v1/apps/${encoded(appId)}/data/${encoded(table)}/rows?${query}`,
      ),
    );
  });

data
  .command("get")
  .argument("<app-id>")
  .argument("<table>")
  .argument("<row-id>")
  .action(async (appId, table, rowId) => {
    output(
      await client().get(
        `/v1/apps/${encoded(appId)}/data/${encoded(table)}/rows/${encoded(rowId)}`,
      ),
    );
  });

for (const mutation of [
  ["create", "create", "object", {}],
  ["create-many", "createMany", "array", [{}]],
] as const) {
  addOperationOptions(
    data
      .command(mutation[0])
      .argument("<app-id>")
      .argument("<table>")
      .option("--values <json>")
      .option("--values-file <path>"),
  ).action(
    async (
      appId,
      table,
      options: OperationOptions & {
        values?: string;
        valuesFile?: string;
      },
    ) => {
      const values = await jsonOption({
        inline: options.values,
        file: options.valuesFile,
        resolvePath: callerPath,
        kind: mutation[2],
        defaultValue: mutation[3],
      });
      await outputDurableMutation(
        {
          commandId: `opencloud data ${mutation[0]}` as MutationCommandId,
          appId,
          safeScope: { appId, table },
          safeRequest: { action: mutation[1] },
          explicitIdempotencyKey: options.idempotencyKey,
        },
        options,
        (control, key) =>
          control.post(
            `/v1/apps/${encoded(appId)}/data/${encoded(table)}/mutations`,
            { action: mutation[1], values },
            key,
          ),
      );
    },
  );
}

addOperationOptions(
  data
    .command("update")
    .argument("<app-id>")
    .argument("<table>")
    .argument("<row-id>")
    .option("--values <json>")
    .option("--values-file <path>"),
).action(
  async (
    appId,
    table,
    rowId,
    options: OperationOptions & {
      values?: string;
      valuesFile?: string;
    },
  ) => {
    const values = await jsonOption({
      inline: options.values,
      file: options.valuesFile,
      resolvePath: callerPath,
      kind: "object",
      defaultValue: {},
    });
    await outputDurableMutation(
      {
        commandId: "opencloud data update",
        appId,
        safeScope: { appId, table, rowId },
        safeRequest: { action: "updateById" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/data/${encoded(table)}/mutations`,
          { action: "updateById", id: rowId, values },
          key,
        ),
    );
  },
);

addOperationOptions(
  data
    .command("delete")
    .argument("<app-id>")
    .argument("<table>")
    .argument("<row-id>"),
).action(async (appId, table, rowId, options: OperationOptions) => {
  await outputDurableMutation(
    {
      commandId: "opencloud data delete",
      appId,
      safeScope: { appId, table, rowId },
      safeRequest: { action: "deleteById" },
      explicitIdempotencyKey: options.idempotencyKey,
    },
    options,
    (control, key) =>
      control.post(
        `/v1/apps/${encoded(appId)}/data/${encoded(table)}/mutations`,
        { action: "deleteById", id: rowId },
        key,
      ),
  );
});

const functionCommand = program
  .command("function")
  .description("Invoke production Functions as durable operations");

addOperationOptions(
  functionCommand
    .command("invoke")
    .argument("<app-id>")
    .argument("<function-name>")
    .option("--input <json>")
    .option("--input-file <path>"),
).action(
  async (
    appId,
    functionName,
    options: OperationOptions & {
      input?: string;
      inputFile?: string;
    },
  ) => {
    const input = await jsonOption({
      inline: options.input,
      file: options.inputFile,
      resolvePath: callerPath,
      kind: "object",
      defaultValue: {},
    });
    await outputDurableMutation(
      {
        commandId: "opencloud function invoke",
        appId,
        safeScope: { appId, functionName },
        safeRequest: { action: "invoke" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/functions/${encoded(functionName)}/invocations`,
          { input },
          key,
        ),
    );
  },
);

const file = program
  .command("file")
  .description("Manage exact-app production files");

file
  .command("list")
  .argument("<app-id>")
  .option("--limit <number>", "result limit", "50")
  .option("--cursor <cursor>")
  .action(async (appId, options) => {
    const query = new URLSearchParams({
      limit: String(parseBoundedNumber(options.limit, "--limit", 1, 100)),
      ...(options.cursor ? { cursor: String(options.cursor) } : {}),
    });
    output(await client().get(`/v1/apps/${encoded(appId)}/files?${query}`));
  });

file
  .command("get")
  .argument("<app-id>")
  .argument("<file-id>")
  .action(async (appId, fileId) => {
    output(
      await client().get(`/v1/apps/${encoded(appId)}/files/${encoded(fileId)}`),
    );
  });

file
  .command("download")
  .argument("<app-id>")
  .argument("<file-id>")
  .requiredOption("--output <path>")
  .option("--force", "replace an existing output file")
  .action(async (appId, fileId, options) => {
    const destination = callerPath(String(options.output));
    if (options.force !== true) {
      await assertPathAbsent(destination, "OUTPUT_FILE_EXISTS");
    }
    const response = await client().download(
      `/v1/apps/${encoded(appId)}/files/${encoded(fileId)}/content`,
    );
    output(
      await downloadToFile({
        response,
        destination,
        force: options.force === true,
      }),
    );
  });

addOperationOptions(
  file
    .command("upload")
    .argument("<app-id>")
    .argument("<path>")
    .option("--name <name>")
    .option("--content-type <type>"),
).action(
  async (
    appId,
    sourceValue,
    options: OperationOptions & {
      name?: string;
      contentType?: string;
    },
  ) => {
    const source = callerPath(String(sourceValue));
    const query = new URLSearchParams({
      name: options.name ? String(options.name) : path.basename(source),
    });
    await outputDurableMutation(
      {
        commandId: "opencloud file upload",
        appId,
        safeScope: { appId },
        safeRequest: { action: "upload" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.uploadFile(
          "POST",
          `/v1/apps/${encoded(appId)}/files?${query}`,
          source,
          {
            ...(options.contentType
              ? { contentType: options.contentType }
              : {}),
            idempotencyKey: key,
          },
        ),
    );
  },
);

addOperationOptions(
  file
    .command("replace")
    .argument("<app-id>")
    .argument("<file-id>")
    .argument("<path>")
    .option("--name <name>")
    .option("--content-type <type>"),
).action(
  async (
    appId,
    fileId,
    sourceValue,
    options: OperationOptions & {
      name?: string;
      contentType?: string;
    },
  ) => {
    const source = callerPath(String(sourceValue));
    const query = options.name
      ? `?${new URLSearchParams({ name: String(options.name) })}`
      : "";
    await outputDurableMutation(
      {
        commandId: "opencloud file replace",
        appId,
        safeScope: { appId, fileId },
        safeRequest: { action: "replace" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      options,
      (control, key) =>
        control.uploadFile(
          "PUT",
          `/v1/apps/${encoded(appId)}/files/${encoded(fileId)}${query}`,
          source,
          {
            ...(options.contentType
              ? { contentType: options.contentType }
              : {}),
            idempotencyKey: key,
          },
        ),
    );
  },
);

addOperationOptions(
  file.command("delete").argument("<app-id>").argument("<file-id>"),
).action(async (appId, fileId, options: OperationOptions) => {
  await outputDurableMutation(
    {
      commandId: "opencloud file delete",
      appId,
      safeScope: { appId, fileId },
      safeRequest: { action: "delete" },
      explicitIdempotencyKey: options.idempotencyKey,
    },
    options,
    (control, key) =>
      control.delete(
        `/v1/apps/${encoded(appId)}/files/${encoded(fileId)}`,
        key,
      ),
  );
});

const integration = program
  .command("integration")
  .description(
    "Manage exact-app integration bindings and inspect organisation-built integrations",
  );

integration
  .command("list")
  .argument("<app-id>")
  .action(async (appId) => {
    output(await client().get(`/v1/apps/${encoded(appId)}/integrations`));
  });

integration
  .command("resources")
  .argument("<app-id>")
  .argument("<integration-name>")
  .requiredOption("--connection-id <uuid>")
  .action(async (appId, integrationName, options) => {
    output(
      await client().get(
        `/v1/apps/${encoded(appId)}/integrations/${encoded(integrationName)}/connections/${encoded(options.connectionId)}/resources`,
      ),
    );
  });

integration
  .command("bind")
  .argument("<app-id>")
  .argument("<integration-name>")
  .requiredOption("--connection-id <uuid>")
  .option("--resource-id <id>")
  .option("--label <label>", "binding label", "Connected account")
  .option("--trigger-mode <mode>")
  .option("--idempotency-key <key>")
  .action(async (appId, integrationName, options) => {
    const operationOptions: OperationOptions = {
      follow: true,
      interval: "2",
      timeout: "900",
      idempotencyKey: options.idempotencyKey,
    };
    await outputDurableMutation(
      {
        commandId: "opencloud integration bind",
        appId,
        safeScope: { appId, integrationName },
        safeRequest: { action: "bind" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      operationOptions,
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/integrations/${encoded(integrationName)}/binding-operations`,
          {
            connectionId: options.connectionId,
            ...(options.resourceId
              ? { resourceId: String(options.resourceId) }
              : {}),
            label: options.label,
            ...(options.triggerMode
              ? { triggerMode: String(options.triggerMode) }
              : {}),
          },
          key,
        ),
    );
  });

integration
  .command("unbind")
  .argument("<app-id>")
  .argument("<integration-name>")
  .argument("<binding-id>")
  .option("--idempotency-key <key>")
  .action(async (appId, integrationName, bindingId, options) => {
    const operationOptions: OperationOptions = {
      follow: true,
      interval: "2",
      timeout: "900",
      idempotencyKey: options.idempotencyKey,
    };
    await outputDurableMutation(
      {
        commandId: "opencloud integration unbind",
        appId,
        safeScope: { appId, integrationName, bindingId },
        safeRequest: { action: "unbind" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      operationOptions,
      (control, key) =>
        control.post(
          `/v1/apps/${encoded(appId)}/integrations/${encoded(integrationName)}/bindings/${encoded(bindingId)}/delete-operations`,
          undefined,
          key,
        ),
    );
  });

integration
  .command("custom-list")
  .description(
    "List organisation-built integration contracts this app may declare with provider: custom",
  )
  .argument("<app-id>")
  .action(async (appId) => {
    // Sharing is evaluated for a person, so prefer the signed-in account or
    // owner session over a workspace app credential.
    output(
      await (
        await managementClient()
      ).call("listAppCustomIntegrations", { appId: String(appId) }),
    );
  });

integration
  .command("events")
  .description(
    "List recent production deliveries of custom integration events to this app",
  )
  .argument("<app-id>")
  .option("--limit <number>", "maximum deliveries, 1-100", "50")
  .action(async (appId, options) => {
    output(
      await client().call("listAppIntegrationEventDeliveries", {
        appId: String(appId),
        query: integrationEventDeliveriesQuery(options.limit),
      }),
    );
  });

async function computePayerClient(): Promise<OpenCloudClient> {
  const login = await ownerAccountLogin();
  if (!login) throw callerFailure(new Error("Compute payer reads require your account login. Run opencloud login and remove --token; an app credential grants no billing authority."));
  return login.control;
}

const compute = program.command("compute")
  .description("Read compute payer settings and usage with your account login");

compute.command("settings")
  .description("Read rates, limits and funding for your authorized payer")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (options) => {
    const pinnedWorkspace = effectiveWorkspacePin({ flagValue: options.workspace });
    const input = computeInput(
      "getComputeSettings",
      pinnedWorkspace ? { query: { workspaceId: pinnedWorkspace.workspaceId } } : {},
    );
    output(await (await computePayerClient()).call("getComputeSettings", input));
  });

compute.command("prices")
  .description("Read immutable rates available for explicit compute consent")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (options) => {
    const pinnedWorkspace = effectiveWorkspacePin({ flagValue: options.workspace });
    const input = computeInput(
      "getComputePrices",
      pinnedWorkspace ? { query: { workspaceId: pinnedWorkspace.workspaceId } } : {},
    );
    output(await (await computePayerClient()).call("getComputePrices", input));
  });

compute.command("usage")
  .description("Read ledger quantities, costs, credits and reservations for your payer")
  .requiredOption("--from <iso>")
  .requiredOption("--to <iso>", "exclusive end, at most 31 days after from")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (options) => {
    const pinnedWorkspace = effectiveWorkspacePin({ flagValue: options.workspace });
    const input = computeInput("getComputePayerUsage", {
      query: {
        from: options.from,
        to: options.to,
        ...(pinnedWorkspace ? { workspaceId: pinnedWorkspace.workspaceId } : {}),
      },
    });
    output(await (await computePayerClient()).call("getComputePayerUsage", input));
  });

const containers = program.command("containers")
  .description("Manage production jobs, services, and workers");

containers
  .command("list")
  .description("List workload revisions, instances, and ledger usage")
  .argument("<app-id>")
  .option("--workload <name>", "exact workload name")
  .option("--kind <kind>", "job, service, or worker")
  .option("--state <state>", "exact state")
  .option("--from <iso>")
  .option("--to <iso>")
  .option("--cursor <cursor>")
  .option("--limit <number>", "page size, 1-100", "50")
  .action(async (appId, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("listContainers", { ...scope, query: computeQuery(options) });
    output(await client().call("listContainers", input));
  });

containers
  .command("executions")
  .description("List job executions without input or credentials")
  .argument("<app-id>")
  .option("--workload <name>", "exact workload name")
  .option("--kind <kind>", "job, service, or worker")
  .option("--state <state>", "exact state")
  .option("--from <iso>")
  .option("--to <iso>")
  .option("--cursor <cursor>")
  .option("--limit <number>", "page size, 1-100", "50")
  .action(async (appId, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("listContainerExecutions", { ...scope, query: computeQuery(options) });
    output(await client().call("listContainerExecutions", input));
  });

containers
  .command("get")
  .description("Inspect limits, controls, instances, and usage")
  .argument("<app-id>")
  .argument("<name>")
  .action(async (appId, name) => {
    const scope = { appId: String(appId) };
    const input = computeInput("getContainer", { ...scope, name: String(name) });
    output(await client().call("getContainer", input));
  });

containers
  .command("execution")
  .description("Inspect an execution, safe error, outputs, and completion delivery")
  .argument("<app-id>")
  .argument("<execution-id>")
  .action(async (appId, executionId) => {
    const scope = { appId: String(appId) };
    const input = computeInput("getContainerExecution", { ...scope, executionId: String(executionId) });
    output(await client().call("getContainerExecution", input));
  });

containers
  .command("run")
  .description("Accept one declared job; reuse the key to recover the same execution")
  .argument("<app-id>")
  .argument("<name>")
  .option("--input <json>", "JSON input, at most 64 KiB", "{}")
  .option("--input-file <id>", "declared input File ID; repeat at most 16 times", collectOption, [])
  .requiredOption("--idempotency-key <key>", "stable key for this logical submission (required)")
  .action(async (appId, name, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("submitContainerJob", { ...scope, name: String(name),
      body: { input: computeJson(options.input), inputFileIds: options.inputFile } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers run", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: { action: "run-job" }, privateRequest: input.body,
      explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("submitContainerJob", input, { idempotencyKey }));
  });

containers
  .command("cancel")
  .description("Request cancellation; inspect the execution for confirmed stop")
  .argument("<app-id>")
  .argument("<execution-id>")
  .option("--idempotency-key <key>")
  .action(async (appId, executionId, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("cancelContainerExecution", { ...scope, executionId: String(executionId) });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers cancel", appId: scope.appId, settleRefusals: true,
      safeScope: input, safeRequest: { action: "cancel" }, explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("cancelContainerExecution", input, { idempotencyKey }));
  });

containers
  .command("pause")
  .description("Pause a workload at its observed control generation")
  .argument("<app-id>")
  .argument("<name>")
  .requiredOption("--generation <number>", "expected control generation from containers get")
  .option("--idempotency-key <key>")
  .action(async (appId, name, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("pauseContainer", { ...scope, name: String(name),
      body: { expectedGeneration: controlGeneration(options.generation) } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers pause", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: input.body, explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("pauseContainer", input, { idempotencyKey }));
  });

containers
  .command("resume")
  .description("Resume a workload at its observed control generation")
  .argument("<app-id>")
  .argument("<name>")
  .requiredOption("--generation <number>", "expected control generation from containers get")
  .option("--idempotency-key <key>")
  .action(async (appId, name, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("resumeContainer", { ...scope, name: String(name),
      body: { expectedGeneration: controlGeneration(options.generation) } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers resume", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: input.body, explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("resumeContainer", input, { idempotencyKey }));
  });

containers
  .command("restart")
  .description("Restart a workload at its observed control generation")
  .argument("<app-id>")
  .argument("<name>")
  .requiredOption("--generation <number>", "expected control generation from containers get")
  .option("--idempotency-key <key>")
  .action(async (appId, name, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("restartContainer", { ...scope, name: String(name),
      body: { expectedGeneration: controlGeneration(options.generation) } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers restart", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: input.body, explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("restartContainer", input, { idempotencyKey }));
  });

containers
  .command("scale")
  .description("Set worker replicas within the declared ceiling")
  .argument("<app-id>")
  .argument("<name>")
  .requiredOption("--replicas <number>", "worker replicas, 0-20")
  .requiredOption("--generation <number>", "expected control generation from containers get")
  .option("--idempotency-key <key>")
  .action(async (appId, name, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("scaleContainer", { ...scope, name: String(name),
      body: { expectedGeneration: controlGeneration(options.generation), replicas: workerReplicas(options.replicas) } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers scale", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: input.body, explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("scaleContainer", input, { idempotencyKey }));
  });

containers
  .command("events")
  .description("Read a bounded lifecycle event timeline")
  .argument("<app-id>")
  .argument("<name>")
  .option("--from <iso>")
  .option("--to <iso>")
  .option("--cursor <cursor>")
  .option("--limit <number>", "page size, 1-100", "50")
  .action(async (appId, name, options) => {
    const scope = { appId: String(appId) };
    const input = computeInput("listContainerEvents", { ...scope, name: String(name), query: computeQuery(options) });
    output(await client().call("listContainerEvents", input));
  });

const devContainers = dev.command("containers")
  .description("Manage containers in the saved development session");

devContainers
  .command("list")
  .description("List workload revisions, instances, and ledger usage")
  .argument("<directory>")
  .option("--workload <name>", "exact workload name")
  .option("--kind <kind>", "job, service, or worker")
  .option("--state <state>", "exact state")
  .option("--from <iso>")
  .option("--to <iso>")
  .option("--cursor <cursor>")
  .option("--limit <number>", "page size, 1-100", "50")
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("listDevContainers", { ...scope, query: computeQuery(options) });
    output(await client(sourceRoot).call("listDevContainers", input));
  });

devContainers
  .command("executions")
  .description("List job executions without input or credentials")
  .argument("<directory>")
  .option("--workload <name>", "exact workload name")
  .option("--kind <kind>", "job, service, or worker")
  .option("--state <state>", "exact state")
  .option("--from <iso>")
  .option("--to <iso>")
  .option("--cursor <cursor>")
  .option("--limit <number>", "page size, 1-100", "50")
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("listDevContainerExecutions", { ...scope, query: computeQuery(options) });
    output(await client(sourceRoot).call("listDevContainerExecutions", input));
  });

devContainers
  .command("get")
  .description("Inspect limits, controls, instances, and usage")
  .argument("<directory>")
  .argument("<name>")
  .action(async (directory, name) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("getDevContainer", { ...scope, name: String(name) });
    output(await client(sourceRoot).call("getDevContainer", input));
  });

devContainers
  .command("execution")
  .description("Inspect an execution, safe error, outputs, and completion delivery")
  .argument("<directory>")
  .argument("<execution-id>")
  .action(async (directory, executionId) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("getDevContainerExecution", { ...scope, executionId: String(executionId) });
    output(await client(sourceRoot).call("getDevContainerExecution", input));
  });

devContainers
  .command("run")
  .description("Accept one declared job; reuse the key to recover the same execution")
  .argument("<directory>")
  .argument("<name>")
  .option("--input <json>", "JSON input, at most 64 KiB", "{}")
  .option("--input-file <id>", "declared input File ID; repeat at most 16 times", collectOption, [])
  .requiredOption("--idempotency-key <key>", "stable key for this logical submission (required)")
  .action(async (directory, name, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("submitDevContainerJob", { ...scope, name: String(name),
      body: { input: computeJson(options.input), inputFileIds: options.inputFile } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud app dev containers run", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: { action: "run-job" }, privateRequest: input.body,
      explicitIdempotencyKey: key, cwd: sourceRoot,
    }, (control, idempotencyKey) => control.call("submitDevContainerJob", input, { idempotencyKey }));
  });

devContainers
  .command("cancel")
  .description("Request cancellation; inspect the execution for confirmed stop")
  .argument("<directory>")
  .argument("<execution-id>")
  .option("--idempotency-key <key>")
  .action(async (directory, executionId, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("cancelDevContainerExecution", { ...scope, executionId: String(executionId) });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud app dev containers cancel", appId: scope.appId, settleRefusals: true,
      safeScope: input, safeRequest: { action: "cancel" }, explicitIdempotencyKey: key, cwd: sourceRoot,
    }, (control, idempotencyKey) => control.call("cancelDevContainerExecution", input, { idempotencyKey }));
  });

devContainers
  .command("pause")
  .description("Pause a workload at its observed control generation")
  .argument("<directory>")
  .argument("<name>")
  .requiredOption("--generation <number>", "expected control generation from containers get")
  .option("--idempotency-key <key>")
  .action(async (directory, name, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("pauseDevContainer", { ...scope, name: String(name),
      body: { expectedGeneration: controlGeneration(options.generation) } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud app dev containers pause", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: input.body, explicitIdempotencyKey: key, cwd: sourceRoot,
    }, (control, idempotencyKey) => control.call("pauseDevContainer", input, { idempotencyKey }));
  });

devContainers
  .command("resume")
  .description("Resume a workload at its observed control generation")
  .argument("<directory>")
  .argument("<name>")
  .requiredOption("--generation <number>", "expected control generation from containers get")
  .option("--idempotency-key <key>")
  .action(async (directory, name, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("resumeDevContainer", { ...scope, name: String(name),
      body: { expectedGeneration: controlGeneration(options.generation) } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud app dev containers resume", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: input.body, explicitIdempotencyKey: key, cwd: sourceRoot,
    }, (control, idempotencyKey) => control.call("resumeDevContainer", input, { idempotencyKey }));
  });

devContainers
  .command("restart")
  .description("Restart a workload at its observed control generation")
  .argument("<directory>")
  .argument("<name>")
  .requiredOption("--generation <number>", "expected control generation from containers get")
  .option("--idempotency-key <key>")
  .action(async (directory, name, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("restartDevContainer", { ...scope, name: String(name),
      body: { expectedGeneration: controlGeneration(options.generation) } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud app dev containers restart", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: input.body, explicitIdempotencyKey: key, cwd: sourceRoot,
    }, (control, idempotencyKey) => control.call("restartDevContainer", input, { idempotencyKey }));
  });

devContainers
  .command("scale")
  .description("Set worker replicas within the declared ceiling")
  .argument("<directory>")
  .argument("<name>")
  .requiredOption("--replicas <number>", "worker replicas, 0-20")
  .requiredOption("--generation <number>", "expected control generation from containers get")
  .option("--idempotency-key <key>")
  .action(async (directory, name, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("scaleDevContainer", { ...scope, name: String(name),
      body: { expectedGeneration: controlGeneration(options.generation), replicas: workerReplicas(options.replicas) } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud app dev containers scale", appId: scope.appId, settleRefusals: true,
      safeScope: { ...scope, name: input.name }, safeRequest: input.body, explicitIdempotencyKey: key, cwd: sourceRoot,
    }, (control, idempotencyKey) => control.call("scaleDevContainer", input, { idempotencyKey }));
  });

devContainers
  .command("events")
  .description("Read a bounded lifecycle event timeline")
  .argument("<directory>")
  .argument("<name>")
  .option("--from <iso>")
  .option("--to <iso>")
  .option("--cursor <cursor>")
  .option("--limit <number>", "page size, 1-100", "50")
  .action(async (directory, name, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const scope = { appId: state.appId, sessionId: state.sessionId };
    const input = computeInput("listDevContainerEvents", { ...scope, name: String(name), query: computeQuery(options) });
    output(await client(sourceRoot).call("listDevContainerEvents", input));
  });

const containerRegistry = containers.command("registry")
  .description("Manage app-bound registry credentials used only by trusted image fetching");

containerRegistry.command("list").argument("<app-id>")
  .action(async (appId) => {
    const input = computeInput("listContainerRegistries", { appId: String(appId) });
    output(await client().call("listContainerRegistries", input));
  });

containerRegistry.command("create").argument("<app-id>")
  .requiredOption("--name <name>")
  .requiredOption("--host <host>", "exact lowercase registry host, optionally with port")
  .requiredOption("--username <username>")
  .requiredOption("--password-stdin", "read the registry password from standard input")
  .option("--idempotency-key <key>")
  .action(async (appId, options) => {
    const password = await secretFromStdin();
    // Kept out of an error report, whatever a message might quote.
    invocation.privateValues = [...invocation.privateValues, password];
    const input = computeInput("createContainerRegistry", { appId: String(appId), body: {
      name: options.name, registryHost: options.host, username: options.username, password,
    } });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers registry create", appId: input.appId, settleRefusals: true,
      // Each registry is its own target. The journal digests only what names
      // the connection, never the password: an unsalted digest of a weak one
      // could be guessed offline. OpenCloud compares the password itself when
      // the same key is sent again.
      safeScope: { appId: input.appId, name: input.body.name },
      safeRequest: { action: "create-registry", registryHost: input.body.registryHost, username: input.body.username },
      explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("createContainerRegistry", input, { idempotencyKey }));
  });

containerRegistry.command("remove").argument("<app-id>").argument("<connection-id>")
  .description("Revoke future resolutions; already-pinned images remain retained")
  .option("--idempotency-key <key>")
  .action(async (appId, connectionId, options) => {
    const input = computeInput("deleteContainerRegistry", { appId: String(appId), connectionId: String(connectionId) });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers registry remove", appId: input.appId, settleRefusals: true,
      safeScope: input, safeRequest: { action: "revoke-registry" }, explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("deleteContainerRegistry", input, { idempotencyKey }));
  });

const containerVolumes = containers.command("volumes")
  .description("Inspect and delete persistent volumes attached to production containers");

containerVolumes
  .command("list")
  .description("List persistent volumes for an app")
  .argument("<app-id>")
  .action(async (appId) => {
    const input = computeInput("listContainerVolumes", { appId: String(appId) });
    output(await client().call("listContainerVolumes", input));
  });

containerVolumes
  .command("delete")
  .description("Permanently delete a detached, paused, or lost persistent volume")
  .argument("<app-id>")
  .argument("<volume-id>")
  .option("--idempotency-key <key>")
  .action(async (appId, volumeId, options) => {
    const input = computeInput("deleteContainerVolume", { appId: String(appId), volumeId: String(volumeId) });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud containers volumes delete", appId: input.appId, settleRefusals: true,
      safeScope: input, safeRequest: { action: "delete-volume" }, explicitIdempotencyKey: key,
    }, (control, idempotencyKey) => control.call("deleteContainerVolume", input, { idempotencyKey }));
  });

const devContainerVolumes = devContainers.command("volumes")
  .description("Inspect and delete persistent volumes in the saved development session");

devContainerVolumes
  .command("list")
  .description("List persistent volumes in the saved development session")
  .argument("<directory>")
  .action(async (directory) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const input = computeInput("listDevContainerVolumes", { appId: state.appId, sessionId: state.sessionId });
    output(await client(sourceRoot).call("listDevContainerVolumes", input));
  });

devContainerVolumes
  .command("delete")
  .description("Permanently delete a detached, paused, or lost development persistent volume")
  .argument("<directory>")
  .argument("<volume-id>")
  .option("--idempotency-key <key>")
  .action(async (directory, volumeId, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const input = computeInput("deleteDevContainerVolume", {
      appId: state.appId,
      sessionId: state.sessionId,
      volumeId: String(volumeId),
    });
    const key = computeKey(options.idempotencyKey);
    await outputReplayMutation({
      commandId: "opencloud app dev containers volumes delete", appId: state.appId, settleRefusals: true,
      safeScope: input, safeRequest: { action: "delete-dev-volume" }, explicitIdempotencyKey: key, cwd: sourceRoot,
    }, (control, idempotencyKey) => control.call("deleteDevContainerVolume", input, { idempotencyKey }));
  });

function resolveImageTarget(options: { app?: string; workspace?: string }):
  | { kind: "app"; appId: string }
  | { kind: "workspace"; workspaceId: string } {
  if (options.app && options.workspace) {
    throw callerFailure(new CliContractError("CONFLICTING_TARGET", "Pass either --app or --workspace, not both"));
  }
  if (options.app) {
    return { kind: "app", appId: String(options.app) };
  }
  const pinned = effectiveWorkspacePin({ flagValue: options.workspace });
  if (!pinned) {
    throw callerFailure(
      new CliContractError(
        "TARGET_REQUIRED",
        "Pass --app <app-id> or --workspace <workspace-id> (or pin a workspace with opencloud workspace use <id>)",
      ),
    );
  }
  return { kind: "workspace", workspaceId: pinned.workspaceId };
}

function resolveWorkspaceImageScope(options: { workspace?: string }): string {
  const pinned = effectiveWorkspacePin({ flagValue: options.workspace });
  if (!pinned) {
    throw callerFailure(
      new CliContractError(
        "WORKSPACE_REQUIRED",
        "Pass --workspace <workspace-id> or pin a default workspace with opencloud workspace use <id>",
      ),
    );
  }
  return pinned.workspaceId;
}

const images = program.command("images")
  .description("Build, inspect, and manage custom container images hosted on OpenCloud");

images
  .command("list")
  .description("List hosted container image repositories, tags, verified digests, and storage quota")
  .option("--app <app-id>", "app UUID (uses the app-scoped apps/<appId>/* namespace)")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (options) => {
    const target = resolveImageTarget(options);
    if (target.kind === "app") {
      const input = computeInput("listContainerImages", { appId: target.appId });
      output(await client().call("listContainerImages", input));
      return;
    }
    const input = computeInput("listWorkspaceImages", { workspaceId: target.workspaceId });
    output(await (await managementClient()).call("listWorkspaceImages", input));
  });

images
  .command("delete")
  .description("Delete a hosted container image tag (active release pins remain protected)")
  .argument("<repository>", "repository path within the selected namespace (for example apps/<appId>/worker or w-<hex>/worker)")
  .argument("<tag>", "image tag to remove")
  .option("--app <app-id>", "app UUID (uses the app-scoped apps/<appId>/* namespace)")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .option("--idempotency-key <key>")
  .action(async (repository, tag, options) => {
    const target = resolveImageTarget(options);
    if (target.kind === "app") {
      const input = computeInput("deleteContainerImageTag", {
        appId: target.appId,
        body: { repository: String(repository), tag: String(tag) },
      });
      const key = computeKey(options.idempotencyKey);
      await outputReplayMutation({
        commandId: "opencloud images delete", appId: input.appId, settleRefusals: true,
        safeScope: { appId: input.appId, repository: input.body.repository, tag: input.body.tag },
        safeRequest: { action: "delete-image-tag" },
        explicitIdempotencyKey: key,
      }, (control) => control.call("deleteContainerImageTag", input));
      return;
    }
    const input = computeInput("deleteWorkspaceImageTag", {
      workspaceId: target.workspaceId,
      body: { repository: String(repository), tag: String(tag) },
    });
    output(await (await managementClient()).call("deleteWorkspaceImageTag", input));
  });

images
  .command("build")
  .description("Build a Linux amd64 container image on OpenCloud from a local Dockerfile and context directory")
  .argument("<directory>", "build context directory containing the Dockerfile")
  .requiredOption("--name <name>", "image name within the selected namespace (lowercase segments)")
  .option("--tag <tag>", "image tag", "latest")
  .option("--file <dockerfile>", "Dockerfile path relative to <directory>", "Dockerfile")
  .option("--build-arg <KEY=VALUE>", "build argument (repeatable, at most 32)", collectOption, [])
  .option("--app <app-id>", "app UUID (builds into cr.<domain>/apps/<appId>/<name>:<tag>)")
  .option("--workspace <workspace-id>", "workspace UUID (builds into cr.<domain>/w-<hex>/<name>:<tag>)")
  .option("--idempotency-key <key>", "stable idempotency key for this build request")
  .option("--no-wait", "return immediately after admission and context upload without polling for completion")
  .option("--timeout <seconds>", "maximum seconds to wait for build completion", "1200")
  .action(async (directory, options) => {
    const target = resolveImageTarget(options);
    const sourceRoot = callerPath(directory);
    const buildArgs = parseImageBuildArgs(options.buildArg ?? []);
    const timeoutSeconds = parseDecimalInteger(options.timeout, "--timeout", 5, 7200);
    const key = computeKey(options.idempotencyKey);
    const packed = await packImageBuildContext(sourceRoot, String(options.file));
    try {
      const inlineContext = packed.compressedBytes <= IMAGE_BUILD_INLINE_MAX_COMPRESSED_BYTES
        ? (await readFile(packed.archivePath)).toString("base64")
        : undefined;
      const baseBody = {
        name: String(options.name),
        tag: String(options.tag),
        dockerfilePath: String(options.file),
        ...(Object.keys(buildArgs).length > 0 ? { buildArgs } : {}),
        ...(inlineContext !== undefined ? { contextTarGzBase64: inlineContext } : {}),
      };
      let completedBuild;
      if (target.kind === "app") {
        const input = computeInput("buildContainerImage", { appId: target.appId, body: baseBody });
        let admittedBuildId: string | null = null;
        await outputReplayMutation(
          {
            commandId: "opencloud images build",
            appId: input.appId,
            settleRefusals: true,
            safeScope: { appId: input.appId, name: input.body.name, tag: input.body.tag, dockerfilePath: input.body.dockerfilePath },
            safeRequest: { action: "build-image", compressedBytes: packed.compressedBytes, fileCount: packed.fileCount },
            explicitIdempotencyKey: key,
          },
          async (control, idempotencyKey) => {
            let build = await control.call("buildContainerImage", input, { idempotencyKey, timeoutMs: packageTimeoutMs });
            if (inlineContext === undefined && build.status === "awaiting_context") {
              const uploaded = await control.uploadFile(
                "PUT",
                `/v1/apps/${encoded(input.appId)}/images/builds/${encoded(build.id)}/context`,
                packed.archivePath,
                { contentType: "application/gzip", timeoutMs: packageTimeoutMs },
              );
              build = computeInput("getContainerImageBuild", { appId: input.appId, buildId: build.id })
                ? (uploaded && typeof uploaded === "object" && "status" in uploaded ? uploaded as typeof build : await control.call("getContainerImageBuild", { appId: input.appId, buildId: build.id }))
                : build;
            }
            admittedBuildId = build.id;
            if (options.wait !== false) {
              build = await pollImageBuild(
                () => control.call("getContainerImageBuild", { appId: input.appId, buildId: build.id }),
                { timeoutMs: timeoutSeconds * 1_000 },
              );
            }
            completedBuild = build;
            return build;
          },
          (build) => build,
        );
        if (options.wait !== false && completedBuild && (completedBuild as { status: string }).status !== "succeeded") {
          const failed = completedBuild as { id: string; status: string; errorCode?: string | null; errorMessage?: string | null };
          throw new CliContractError(
            failed.errorCode ?? "IMAGE_BUILD_FAILED",
            failed.errorMessage ?? `Container image build ${admittedBuildId ?? failed.id} ended with status ${failed.status}`,
            { details: { buildId: failed.id, status: failed.status } },
          );
        }
        return;
      }

      const input = computeInput("createWorkspaceImageBuild", { workspaceId: target.workspaceId, body: baseBody });
      const control = await managementClient();
      let build = await control.call("createWorkspaceImageBuild", input, {
        idempotencyKey: key ?? randomUUID(),
        timeoutMs: packageTimeoutMs,
      });
      if (inlineContext === undefined && build.status === "awaiting_context") {
        await control.uploadFile(
          "PUT",
          `/v1/workspaces/${encoded(input.workspaceId)}/images/builds/${encoded(build.id)}/context`,
          packed.archivePath,
          { contentType: "application/gzip", timeoutMs: packageTimeoutMs },
        );
        build = await control.call("getWorkspaceImageBuild", { workspaceId: input.workspaceId, buildId: build.id });
      }
      if (options.wait !== false) {
        build = await pollImageBuild(
          () => control.call("getWorkspaceImageBuild", { workspaceId: input.workspaceId, buildId: build.id }),
          { timeoutMs: timeoutSeconds * 1_000 },
        );
      }
      output(build);
      if (options.wait !== false && build.status !== "succeeded") {
        throw new CliContractError(
          build.errorCode ?? "IMAGE_BUILD_FAILED",
          build.errorMessage ?? `Workspace container image build ${build.id} ended with status ${build.status}`,
          { details: { buildId: build.id, status: build.status } },
        );
      }
    } finally {
      await packed.cleanup();
    }
  });

images
  .command("builds")
  .description("List recent container image builds")
  .option("--app <app-id>", "app UUID")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (options) => {
    const target = resolveImageTarget(options);
    if (target.kind === "app") {
      const input = computeInput("listContainerImageBuilds", { appId: target.appId });
      output(await client().call("listContainerImageBuilds", input));
      return;
    }
    const input = computeInput("listWorkspaceImageBuilds", { workspaceId: target.workspaceId });
    output(await (await managementClient()).call("listWorkspaceImageBuilds", input));
  });

images
  .command("build-get")
  .description("Inspect a container image build's status, verified imageDigest, and log tail")
  .argument("<build-id>")
  .option("--app <app-id>", "app UUID")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (buildId, options) => {
    const target = resolveImageTarget(options);
    if (target.kind === "app") {
      const input = computeInput("getContainerImageBuild", { appId: target.appId, buildId: String(buildId) });
      output(await client().call("getContainerImageBuild", input));
      return;
    }
    const input = computeInput("getWorkspaceImageBuild", { workspaceId: target.workspaceId, buildId: String(buildId) });
    output(await (await managementClient()).call("getWorkspaceImageBuild", input));
  });

images
  .command("build-logs")
  .description("Read the rolling log tail of a container image build")
  .argument("<build-id>")
  .option("--app <app-id>", "app UUID")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (buildId, options) => {
    const target = resolveImageTarget(options);
    if (target.kind === "app") {
      const input = computeInput("getContainerImageBuildLogs", { appId: target.appId, buildId: String(buildId) });
      output(await client().call("getContainerImageBuildLogs", input));
      return;
    }
    const input = computeInput("getWorkspaceImageBuildLogs", { workspaceId: target.workspaceId, buildId: String(buildId) });
    output(await (await managementClient()).call("getWorkspaceImageBuildLogs", input));
  });

images
  .command("build-cancel")
  .description("Cancel a queued or running container image build")
  .argument("<build-id>")
  .option("--app <app-id>", "app UUID")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .option("--idempotency-key <key>")
  .action(async (buildId, options) => {
    const target = resolveImageTarget(options);
    const key = computeKey(options.idempotencyKey);
    if (target.kind === "app") {
      const input = computeInput("cancelContainerImageBuild", { appId: target.appId, buildId: String(buildId) });
      await outputReplayMutation({
        commandId: "opencloud images build-cancel", appId: input.appId, settleRefusals: true,
        safeScope: input, safeRequest: { action: "cancel-image-build" }, explicitIdempotencyKey: key,
      }, (control, idempotencyKey) => control.call("cancelContainerImageBuild", input, { idempotencyKey }));
      return;
    }
    const input = computeInput("cancelWorkspaceImageBuild", { workspaceId: target.workspaceId, buildId: String(buildId) });
    output(await (await managementClient()).call("cancelWorkspaceImageBuild", input, { idempotencyKey: key ?? randomUUID() }));
  });

images
  .command("login")
  .description("Mint a revocable workspace registry token and authenticate the local docker CLI via stdin")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .option("--name <name>", "registry token name", "cli-docker-login")
  .option("--scope <scope>", "token scope: pull or pull,push", "pull,push")
  .option("--expires-in-days <days>", "token expiry in days (1-365)", "30")
  .action(async (options) => {
    const workspaceId = resolveWorkspaceImageScope(options);
    const expiresInDays = parseDecimalInteger(options.expiresInDays, "--expires-in-days", 1, 365);
    const input = computeInput("createWorkspaceRegistryToken", {
      workspaceId,
      body: { name: String(options.name), scope: String(options.scope), expiresInDays },
    });
    const created = await (await managementClient()).call("createWorkspaceRegistryToken", input);
    invocation.privateValues = [...invocation.privateValues, created.secret];
    const registryHost = created.registryHost;
    if (!registryHost) {
      throw new CliContractError(
        "REGISTRY_HOST_UNAVAILABLE",
        "OpenCloud did not return a registryHost for docker login.",
      );
    }
    await runDockerLogin(registryHost, created.username, created.secret);
    output({
      loggedIn: true,
      workspaceId,
      registryHost,
      username: created.username,
      token: created.token,
    });
  });

const imageTokens = images.command("tokens")
  .description("Manage revocable workspace container registry tokens");

imageTokens
  .command("list")
  .description("List workspace registry tokens without returning secret values")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (options) => {
    const workspaceId = resolveWorkspaceImageScope(options);
    const input = computeInput("listWorkspaceRegistryTokens", { workspaceId });
    output(await (await managementClient()).call("listWorkspaceRegistryTokens", input));
  });

imageTokens
  .command("create")
  .description("Create a revocable workspace registry token (secret is returned once)")
  .requiredOption("--name <name>", "descriptive token name")
  .option("--scope <scope>", "token scope: pull or pull,push", "pull,push")
  .option("--expires-in-days <days>", "token expiry in days (1-365)", "90")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (options) => {
    const workspaceId = resolveWorkspaceImageScope(options);
    const expiresInDays = parseDecimalInteger(options.expiresInDays, "--expires-in-days", 1, 365);
    const input = computeInput("createWorkspaceRegistryToken", {
      workspaceId,
      body: { name: String(options.name), scope: String(options.scope), expiresInDays },
    });
    const created = await (await managementClient()).call("createWorkspaceRegistryToken", input);
    invocation.privateValues = [...invocation.privateValues, created.secret];
    output(created);
  });

imageTokens
  .command("revoke")
  .description("Immediately revoke a workspace registry token")
  .argument("<token-id>")
  .option("--workspace <workspace-id>", "workspace UUID (defaults to OPENCLOUD_WORKSPACE or opencloud workspace use)")
  .action(async (tokenId, options) => {
    const workspaceId = resolveWorkspaceImageScope(options);
    const input = computeInput("revokeWorkspaceRegistryToken", { workspaceId, tokenId: String(tokenId) });
    output(await (await managementClient()).call("revokeWorkspaceRegistryToken", input));
  });


/** Both log commands filter by the platform's surface names; see logSurface. */
const LOG_SURFACE_HELP =
  "where the lines came from: function (the app's Functions), container, http (the edge), ai (the AI gateway) or platform; functions and containers also work, page, rest and storage select http, and runtime is the older name for function and the only one an older OpenCloud knows";

program
  .command("logs")
  .description("Read the app's production logs: a normalized page with --page or any page filter, otherwise the raw query answer earlier CLIs printed")
  .argument("<app-id>")
  .option("--page", "return a normalized page with cursor and source freshness, as app dev logs always does")
  .option("--surface <surface>", LOG_SURFACE_HELP)
  .option("--workload <name>", "container workload name")
  .option("--kind <kind>", "job, service, or worker")
  .option("--execution <id>", "container execution ID")
  .option("--instance <id>", "container instance ID")
  .option("--cursor <cursor>", "continue the exact same filters and time range")
  .option(
    "--from <iso>",
    "ISO time",
    new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  )
  .option("--to <iso>", "ISO time", new Date().toISOString())
  .option("--contains <text>")
  .option("--level <level>")
  .option("--limit <number>", "result limit", "200")
  .action(async (appId, options) => {
    if (options.page || [options.surface, options.workload, options.kind, options.execution, options.instance, options.cursor].some(value => value !== undefined)) {
      const input = computeInput("queryLogsPage", { appId: String(appId), body: computeLogBody(options) });
      output(await client().call("queryLogsPage", input));
      return;
    }
    output(await client().post(`/v1/apps/${encoded(appId)}/logs/query`, {
        from: options.from,
        to: options.to,
        contains: options.contains,
        level: options.level,
        limit: Number(options.limit),
      }));
  });

dev.command("logs")
  .description("Read logs only from the development session saved in this directory, always as a normalized page with cursor and source freshness")
  .argument("<directory>")
  .option("--page", "accepted, as logs takes it: this command always returns a page")
  .option("--from <iso>", "ISO time", new Date(Date.now() - 60 * 60 * 1000).toISOString())
  .option("--to <iso>", "ISO time", new Date().toISOString())
  .option("--contains <text>")
  .option("--level <level>")
  .option("--surface <surface>", LOG_SURFACE_HELP)
  .option("--workload <name>")
  .option("--kind <kind>", "job, service, or worker")
  .option("--execution <id>")
  .option("--instance <id>")
  .option("--cursor <cursor>", "continue the exact same filters and time range")
  .option("--limit <number>", "page size, 1-200", "200")
  .action(async (directory, options) => {
    const sourceRoot = callerPath(directory);
    const state = await requireDevState(sourceRoot);
    const input = computeInput("queryDevLogsPage", { appId: state.appId, sessionId: state.sessionId, body: computeLogBody(options) });
    output(await client(sourceRoot).call("queryDevLogsPage", input));
  });

program
  .command("metrics")
  .description("Read one metric's production series")
  .argument("<app-id>")
  .requiredOption(
    "--metric <name>",
    "a platform series, or custom.<name> for a metric the app records (a container's recordMetric or the browser SDK)",
  )
  .option(
    "--from <iso>",
    "ISO time",
    new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  )
  .option("--to <iso>", "ISO time", new Date().toISOString())
  .option("--aggregation <name>", "none, sum, avg, max, min, or rate (per second: a counter's increments, a gauge's change between steps)", "none")
  .option("--step <seconds>", "query step", "60")
  .addHelpText("after", `
The answer is OpenCloud's, in Prometheus's matrix shape:
  {"status":"success","data":{"resultType":"matrix","result":[
    {"metric":{"<label>":"<value>"},             one series per label set
     "values":[[<unix seconds>,"<value>"], ...]}  at most one point per step, at its start
  ]}}
A step is --step seconds, or longer when a long window would need too many points.
A custom.<name> metric has one series per dimension set (a gauge's latest value,
or a counter's sum, in each step); --aggregation combines the series into one.`)
  .action(async (appId, options) =>
    output(
      await client().post(`/v1/apps/${appId}/metrics/query`, {
        metric: options.metric,
        from: options.from,
        to: options.to,
        aggregation: options.aggregation,
        stepSeconds: Number(options.step),
        filters: {},
        groupBy: [],
      }),
    ),
  );

program
  .command("usage")
  .argument("<app-id>")
  .action(async (appId) =>
    output(await client().get(`/v1/apps/${appId}/usage`)),
  );

program
  .command("visitors")
  .description("Read privacy-preserving app visitor analytics")
  .argument("<app-id>")
  .option("--from <iso>")
  .option("--to <iso>")
  .action(async (appId, options) => {
    const query = new URLSearchParams({
      ...(options.from ? { from: String(options.from) } : {}),
      ...(options.to ? { to: String(options.to) } : {}),
    });
    output(
      await client().get(
        `/v1/apps/${encoded(appId)}/visitors${query.size ? `?${query}` : ""}`,
      ),
    );
  });

program
  .command("agent-feed")
  .description("Read the stable app health and alert contract for agents")
  .argument("<app-id>")
  .option("--since <iso>", "return events and resolved alerts after this time")
  .addOption(new Option("--contract-version <version>", "opt into compute sources with version 2").choices(["1", "2"]))
  .action(async (appId, options) => {
    const input = computeInput("getAgentFeed", { appId: String(appId), query: {
      ...(options.since ? { since: String(options.since) } : {}),
      ...(options.contractVersion ? { contractVersion: options.contractVersion } : {}),
    } });
    // Printed as OpenCloud sends it, as before 3.21: a value this CLI does not
    // know yet, such as a new signal or alert state, is no reason to fail the
    // read (API_CONTRACT_MISMATCH and an error report). The input is checked.
    const query = new URLSearchParams(Object.entries(input.query ?? {}).flatMap(([name, value]) => value === undefined ? [] : [[name, String(value)]]));
    output(await client().get(`/v1/apps/${encodeURIComponent(input.appId)}/agent-feed${query.size ? `?${query}` : ""}`));
  });

const alertRule = program
  .command("alert-rule")
  .description("Manage app-scoped custom metric alert rules");

alertRule
  .command("list")
  .argument("<app-id>")
  .action(async (appId) =>
    output(await client().get(`/v1/apps/${appId}/alert-rules`)),
  );

alertRule
  .command("put")
  .argument("<app-id>")
  .argument("<rule-id>")
  .requiredOption("--name <name>", "human-readable alert name")
  .requiredOption("--metric <metric>", "declared custom metric")
  .addOption(
    new Option("--aggregation <aggregation>")
      .choices(["sum", "rate", "latest", "min", "max", "avg"])
      .makeOptionMandatory(),
  )
  .addOption(
    new Option("--operator <operator>")
      .choices(["gt", "gte", "lt", "lte", "eq"])
      .makeOptionMandatory(),
  )
  .requiredOption("--threshold <number>")
  .addOption(
    new Option("--window <window>")
      .choices(["5m", "15m", "1h", "24h"])
      .makeOptionMandatory(),
  )
  .option("--minimum-samples <number>", "minimum points before evaluation", "1")
  .addOption(
    new Option("--severity <severity>")
      .choices(["info", "warning", "critical"])
      .default("warning"),
  )
  .option("--disabled", "create the rule in a disabled state")
  .option("--idempotency-key <key>")
  .action(async (appId, ruleId, options) => {
    const body = {
      name: options.name,
      metric: options.metric,
      aggregation: options.aggregation,
      operator: options.operator,
      threshold: Number(options.threshold),
      window: options.window,
      minimumSamples: Number(options.minimumSamples),
      severity: options.severity,
      enabled: options.disabled !== true,
    };
    await outputReplayMutation(
      {
        commandId: "opencloud alert-rule put",
        appId,
        safeScope: { appId, ruleId },
        safeRequest: { action: "put", rule: body },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control.put(
          `/v1/apps/${encoded(appId)}/alert-rules/${encoded(ruleId)}`,
          body,
          key,
        ),
    );
  });

alertRule
  .command("delete")
  .argument("<app-id>")
  .argument("<rule-id>")
  .option("--idempotency-key <key>")
  .action(async (appId, ruleId, options) => {
    await outputReplayMutation(
      {
        commandId: "opencloud alert-rule delete",
        appId,
        safeScope: { appId, ruleId },
        safeRequest: { action: "delete" },
        explicitIdempotencyKey: options.idempotencyKey,
      },
      (control, key) =>
        control
          .delete(
            `/v1/apps/${encoded(appId)}/alert-rules/${encoded(ruleId)}`,
            key,
          )
          .catch((error: unknown) => {
            if (error instanceof ApiError && error.status === 404) {
              return { id: ruleId, deleted: true, reconciled: true };
            }
            throw error;
          }),
    );
  });

if (asksForVersion(process.argv.slice(2))) {
  // The same output as --cli-version.
  process.stdout.write(`${CLI_VERSION}\n`);
} else {
  program.parseAsync().catch(async (error: unknown) => {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      ["commander.helpDisplayed", "commander.version"].includes(
        String(error.code),
      )
    ) {
      return;
    }
    if (error instanceof WorkspaceNotConnectedError) await error.describe();
    if (error instanceof MutationJournalError && error.pending && !hintOf(error)) {
      const hint = journalHint(error.code, error.pending, runningCommand);
      if (hint) withHint(error, hint);
    }
    // Only the message and hint follow the brand; the report keeps the original.
    process.stderr.write(`${JSON.stringify(brandCliError(structuredCliError(error)))}\n`);
    // Ctrl-C while waiting for a validation exits as an interrupt does.
    process.exitCode = (error as { code?: unknown } | null)?.code === "VALIDATION_INTERRUPTED" ? 130 : 1;
    // After the output, without changing it or the exit code; at most 2.5 s.
    await errorReporter.reportFailure(error).catch(() => undefined);
  });
}
