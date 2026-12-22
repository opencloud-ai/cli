/**
 * OpenCloud's same-origin browser SDK.
 *
 * Applications import the deployment-pinned singleton from
 * `/_opencloud/sdk.js`. Runtime credentials, buckets, protocol paths and raw
 * HTTP responses deliberately stay behind this module.
 */

export const OPEN_CLOUD_SDK_VERSION = "2.10.0";

export type OpenCloudEnvironment = "dev" | "production";
export type OpenCloudVisibility = "public" | "private";
export type OpenCloudErrorSurface =
  | "app"
  | "auth"
  | "data"
  | "files"
  | "functions"
  | "notifications"
  | "realtime"
  | "telemetry";

export interface OpenCloudErrorOptions {
  code: string;
  surface: OpenCloudErrorSurface;
  status?: number | null;
  requestId?: string | null;
  retryable?: boolean;
  details?: unknown;
  cause?: unknown;
}

/** A bounded, structured failure from an OpenCloud capability. */
export class OpenCloudError extends Error {
  readonly code: string;
  readonly surface: OpenCloudErrorSurface;
  readonly status: number | null;
  readonly requestId: string | null;
  readonly retryable: boolean;
  readonly details?: unknown;
  override readonly cause?: unknown;

  constructor(message: string, options: OpenCloudErrorOptions) {
    super(message);
    this.name = "OpenCloudError";
    this.code = options.code;
    this.surface = options.surface;
    this.status = options.status ?? null;
    this.requestId = options.requestId ?? null;
    this.retryable = options.retryable ?? false;
    if (options.details !== undefined) this.details = options.details;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

export function isOpenCloudError(value: unknown): value is OpenCloudError {
  return value instanceof OpenCloudError;
}

export interface OpenCloudUser {
  id: string;
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface OpenCloudCapabilities {
  auth: boolean;
  data: boolean;
  files: boolean;
  functions: boolean;
  notifications: boolean;
  realtime: boolean;
  telemetry: boolean;
}

export interface OpenCloudAppInfo {
  id: string;
  version: string | null;
  environment: OpenCloudEnvironment;
  visibility: OpenCloudVisibility;
  capabilities: OpenCloudCapabilities;
}

export type OpenCloudScalar = string | number | boolean | null;

export interface OpenCloudListOptions {
  select?: string[];
  where?: Record<string, OpenCloudScalar>;
  orderBy?: {
    column: string;
    direction?: "asc" | "desc";
  };
  limit?: number;
  offset?: number;
}

export interface OpenCloudGetOptions {
  select?: string[];
}

export interface OpenCloudFileRef {
  id: string;
}

export interface OpenCloudFile extends OpenCloudFileRef {
  name: string;
  contentType: string;
  size: number;
  createdAt: string;
  updatedAt: string;
}

export interface OpenCloudFileInput {
  data: Blob;
  name?: string;
  contentType?: string;
  maxBytes?: number;
  onProgress?: (progress: OpenCloudFileUploadProgress) => void;
}

export interface OpenCloudFileUploadProgress {
  loaded: number;
  total: number;
  percent: number;
}

export interface OpenCloudFileDownload {
  data: Blob;
  name: string;
  contentType: string;
  size: number;
}

/** Resumable input upload, bounded by one declared container job. */
export interface OpenCloudFileUploadInput {
  workloadName: string;
  name: string;
  contentType: string;
  sizeBytes: string;
  sha256: string;
  idempotencyKey: string;
}
export interface OpenCloudFileUploadSession {
  uploadSessionId: string;
  fileId: string;
  path: string;
  sizeBytes: string;
  sha256: string;
  offsetBytes: string;
  chunkBytes: number;
  state: "uploading" | "complete" | "published" | "aborted";
  expiresAt: string;
}
export interface OpenCloudFileStreamDownload {
  data: ReadableStream<Uint8Array>;
  name: string;
  contentType: string;
  size: number;
}

export interface OpenCloudFileAttachmentColumns {
  id?: string;
  name?: string;
  contentType?: string;
  size?: string;
}

export interface OpenCloudFileAttachmentInput extends OpenCloudFileInput {
  table: string;
  values?: Record<string, unknown>;
  columns?: OpenCloudFileAttachmentColumns;
}

export interface OpenCloudRealtimeMessage {
  event: string;
  payload: unknown;
}

export type OpenCloudRealtimeState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting";

export interface OpenCloudRealtimeSubscribeOptions {
  onStateChange?: (state: OpenCloudRealtimeState) => void;
  onRecoveryGap?: () => void;
}

export interface OpenCloudRealtimePublishOptions {
  ephemeral?: boolean;
}

export interface OpenCloudRealtimePresenceClient {
  clientId: string;
  userId: string;
  info?: Record<string, unknown>;
}

export interface OpenCloudRealtimePresenceEvent {
  type: "join" | "leave";
  client: OpenCloudRealtimePresenceClient;
}

export type OpenCloudTelemetrySurface =
  | "page"
  | "rest"
  | "storage"
  | "realtime"
  | "function"
  | "cron";

export interface OpenCloudTelemetrySurfaceActivity {
  lastActivityAt: string | null;
  requests24h: number;
  errors24h: number;
  lastStatus: number | null;
}

export interface OpenCloudTelemetryRollup {
  windowStart: string;
  windowEnd: string;
  calculationVersion: string;
  completeness: "complete" | "partial" | "corrected";
  metrics: Record<string, unknown>;
  createdAt: string;
}

export interface OpenCloudTelemetryActivity {
  window: { from: string; to: string; seconds: number };
  telemetry: {
    status: "available" | "unavailable";
    latestIngestedAt: string | null;
    ingestionLagSeconds: number | null;
    sampledEntries: number;
    truncated: boolean;
  };
  surfaces: Record<
    OpenCloudTelemetrySurface,
    OpenCloudTelemetrySurfaceActivity
  >;
}

export interface OpenCloudTelemetrySummary {
  appId: string;
  asOf: string;
  usage: OpenCloudTelemetryRollup | null;
  activity: OpenCloudTelemetryActivity;
}

export type OpenCloudMetricDimensions = Record<string, string>;

export interface OpenCloudMetricWriteOptions {
  dimensions?: OpenCloudMetricDimensions;
}

export interface OpenCloudMetricWriteResult {
  accepted: number;
  duplicates: number;
  recordedAt: string;
}

export interface OpenCloudAppClient {
  info(): Promise<OpenCloudAppInfo>;
}

export interface OpenCloudAuthClient {
  currentUser(): Promise<OpenCloudUser | null>;
  requireUser(): Promise<OpenCloudUser>;
  /** A safe same-origin URL that signs in and returns to the current page. */
  signInUrl(): string;
}

export interface OpenCloudDataTable<Row> {
  list(options?: OpenCloudListOptions): Promise<Row[]>;
  getById(id: string, options?: OpenCloudGetOptions): Promise<Row | null>;
  create(values: Record<string, unknown>): Promise<Row>;
  createMany(values: Record<string, unknown>[]): Promise<Row[]>;
  updateById(id: string, patch: Record<string, unknown>): Promise<Row | null>;
  deleteById(id: string): Promise<boolean>;
}

export interface OpenCloudDataClient {
  table<Row = Record<string, unknown>>(name: string): OpenCloudDataTable<Row>;
}

export interface OpenCloudFilesClient {
  upload(input: OpenCloudFileInput): Promise<OpenCloudFile>;
  beginUpload(input: OpenCloudFileUploadInput): Promise<OpenCloudFileUploadSession>;
  uploadStatus(uploadSessionId: string): Promise<OpenCloudFileUploadSession>;
  uploadChunk(uploadSessionId: string, input: { offsetBytes: string; data: Blob; sha256: string }): Promise<OpenCloudFileUploadSession>;
  completeUpload(uploadSessionId: string): Promise<OpenCloudFileUploadSession>;
  abortUpload(uploadSessionId: string): Promise<void>;
  info(value: OpenCloudFileRef | string): Promise<OpenCloudFile>;
  download(value: OpenCloudFileRef | string): Promise<OpenCloudFileDownload>;
  downloadStream(value: OpenCloudFileRef | string): Promise<OpenCloudFileStreamDownload>;
  save(value: OpenCloudFileRef | string): Promise<void>;
  replace(
    value: OpenCloudFileRef | string,
    input: OpenCloudFileInput,
  ): Promise<OpenCloudFile>;
  remove(value: OpenCloudFileRef | string): Promise<void>;
  attach<Row = Record<string, unknown>>(
    input: OpenCloudFileAttachmentInput,
  ): Promise<{ file: OpenCloudFile; record: Row }>;
}

export interface OpenCloudFunctionsClient {
  call<Input = undefined, Output = unknown>(
    name: string,
    input?: Input,
  ): Promise<Output>;
  stream<Input = undefined>(
    name: string,
    input?: Input,
  ): Promise<ReadableStream<Uint8Array>>;
}

export type OpenCloudNotificationState =
  | "unsupported"
  | "prompt"
  | "denied"
  | "unsubscribed"
  | "subscribed";

export interface OpenCloudNotificationStatus {
  state: OpenCloudNotificationState;
  permission: NotificationPermission | "unsupported";
  subscribed: boolean;
}

export interface OpenCloudNotificationsClient {
  /** Inspect support and permission without prompting the user. */
  status(): Promise<OpenCloudNotificationStatus>;
  /** Request permission and subscribe this signed-in browser. Call from a user gesture. */
  subscribe(): Promise<OpenCloudNotificationStatus>;
  /** Remove this signed-in browser's push subscription. */
  unsubscribe(): Promise<OpenCloudNotificationStatus>;
}

export interface OpenCloudRealtimeClient {
  subscribe(
    topic: string,
    handler: (message: OpenCloudRealtimeMessage) => void,
    options?: OpenCloudRealtimeSubscribeOptions,
  ): Promise<() => void>;
  publish(
    topic: string,
    event: string,
    payload: unknown,
    options?: OpenCloudRealtimePublishOptions,
  ): Promise<void>;
  presence(topic: string): Promise<OpenCloudRealtimePresenceClient[]>;
  subscribePresence(
    topic: string,
    handler: (event: OpenCloudRealtimePresenceEvent) => void,
  ): Promise<() => void>;
}

export interface OpenCloudTelemetryClient {
  summary(): Promise<OpenCloudTelemetrySummary>;
  increment(
    name: string,
    value?: number,
    options?: OpenCloudMetricWriteOptions,
  ): Promise<OpenCloudMetricWriteResult>;
  gauge(
    name: string,
    value: number,
    options?: OpenCloudMetricWriteOptions,
  ): Promise<OpenCloudMetricWriteResult>;
}

export interface OpenCloudClient {
  readonly app: OpenCloudAppClient;
  readonly auth: OpenCloudAuthClient;
  readonly data: OpenCloudDataClient;
  readonly files: OpenCloudFilesClient;
  readonly functions: OpenCloudFunctionsClient;
  readonly notifications: OpenCloudNotificationsClient;
  readonly realtime: OpenCloudRealtimeClient;
  readonly telemetry: OpenCloudTelemetryClient;
  dispose(): void;
}

type AuthMode = "user" | "public" | "optional";

interface SdkConfig {
  package: "@opencloud/js";
  version: string;
  module: string;
  types: string;
  docs: string;
}

interface RuntimeFunction {
  name: string;
  access: "user" | "public" | "system";
}

interface RuntimeConfig {
  appId: string;
  deploymentVersion: string | null;
  visibility: OpenCloudVisibility;
  environment: OpenCloudEnvironment;
  runtimeOrigin: string;
  sdk: SdkConfig;
  capabilities: OpenCloudCapabilities;
  files: { access: "app" | "user"; maxUploadBytes: number } | null;
  notifications: {
    worker: string;
    scope: string;
    applicationServerKey: string;
  } | null;
  functions: RuntimeFunction[];
  devSessionId?: string;
}

interface WireSession {
  appId: string;
  userId: string;
  profile: {
    email: string | null;
    displayName: string | null;
    avatarUrl: string | null;
  };
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshAfter: string;
  sessionExpiresAt: string;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;
const FUNCTION_NAME = /^[a-z][a-z0-9-]{0,62}$/;
const REALTIME_NAME = /^[a-z][a-z0-9-]{0,62}$/;
const EVENT_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,79}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw invalidResponse(`Invalid OpenCloud response field: ${field}`, "app");
  }
  return value as Record<string, unknown>;
}

function string(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && value.length === 0)) {
    throw invalidResponse(`Invalid OpenCloud response field: ${field}`, "app");
  }
  return value;
}

function nullableString(value: unknown, field: string): string | null {
  return value === null ? null : string(value, field, true);
}

function number(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw invalidResponse(`Invalid OpenCloud response field: ${field}`, "app");
  }
  return value;
}

function integer(value: unknown, field: string): number {
  const parsed = number(value, field);
  if (!Number.isInteger(parsed)) {
    throw invalidResponse(`Invalid OpenCloud response field: ${field}`, "app");
  }
  return parsed;
}

function bool(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw invalidResponse(`Invalid OpenCloud response field: ${field}`, "app");
  }
  return value;
}

function iso(value: unknown, field: string): string {
  const parsed = string(value, field);
  if (!Number.isFinite(Date.parse(parsed))) {
    throw invalidResponse(`Invalid OpenCloud response field: ${field}`, "app");
  }
  return parsed;
}

function invalidResponse(
  message: string,
  surface: OpenCloudErrorSurface,
  cause?: unknown,
): OpenCloudError {
  return new OpenCloudError(message, {
    code: "INVALID_RESPONSE",
    surface,
    ...(cause === undefined ? {} : { cause }),
  });
}

function invalidArgument(
  message: string,
  surface: OpenCloudErrorSurface,
): OpenCloudError {
  return new OpenCloudError(message, { code: "INVALID_ARGUMENT", surface });
}

function capabilityUnavailable(
  capability: keyof OpenCloudCapabilities,
  surface: OpenCloudErrorSurface,
): OpenCloudError {
  return new OpenCloudError(
    `OpenCloud ${capability} is unavailable in this environment`,
    { code: "CAPABILITY_UNAVAILABLE", surface },
  );
}

function assertIdentifier(value: string, field: string): string {
  if (!IDENTIFIER.test(value)) {
    throw invalidArgument(`${field} must be a lowercase SQL identifier`, "data");
  }
  return value;
}

function assertFunctionName(value: string): string {
  if (!FUNCTION_NAME.test(value)) {
    throw invalidArgument("OpenCloud Function name is invalid", "functions");
  }
  return value;
}

function normalizedOrigin(explicit?: string): string {
  const source =
    explicit ??
    (typeof globalThis.location === "object"
      ? globalThis.location.origin
      : undefined);
  if (!source) {
    throw invalidArgument(
      "OpenCloud requires a browser origin",
      "app",
    );
  }
  const parsed = new URL(source);
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw invalidArgument("OpenCloud origin must not contain a path", "app");
  }
  return parsed.origin;
}

function currentLocationPath(): string {
  if (typeof globalThis.location !== "object") return "/";
  const pathname =
    typeof globalThis.location.pathname === "string" &&
    globalThis.location.pathname.startsWith("/") &&
    !globalThis.location.pathname.startsWith("//")
      ? globalThis.location.pathname
      : "/";
  const search =
    typeof globalThis.location.search === "string" &&
    (globalThis.location.search === "" || globalThis.location.search.startsWith("?"))
      ? globalThis.location.search
      : "";
  const hash =
    typeof globalThis.location.hash === "string" &&
    (globalThis.location.hash === "" || globalThis.location.hash.startsWith("#"))
      ? globalThis.location.hash
      : "";
  return `${pathname}${search}${hash}`;
}

function sameOriginPath(basePath: string, relativePath: string): string {
  const cleanBase = basePath.replace(/\/+$/, "");
  const cleanRelative = relativePath.replace(/^\/+/, "");
  if (
    !cleanRelative ||
    cleanRelative.includes("\\") ||
    cleanRelative.split("/").some((segment) => {
      try {
        const decoded = decodeURIComponent(segment);
        return decoded === "." || decoded === "..";
      } catch {
        return true;
      }
    })
  ) {
    throw invalidArgument("OpenCloud runtime path is invalid", "app");
  }
  return `${cleanBase}/${cleanRelative}`;
}

function exactFields(
  source: Record<string, unknown>,
  fields: readonly string[],
  scope: string,
): void {
  const allowed = new Set(fields);
  for (const field of Object.keys(source)) {
    if (!allowed.has(field)) {
      throw invalidResponse(
        `Invalid OpenCloud response field: ${scope}.${field}`,
        "app",
      );
    }
  }
}

function parseRuntimeConfig(value: unknown, expectedOrigin: string): RuntimeConfig {
  const input = object(value, "config");
  exactFields(
    input,
    [
      "appId",
      "deploymentVersion",
      "visibility",
      "environment",
      "sdk",
      "capabilities",
      "files",
      "notifications",
      "functions",
      "devSessionId",
      "devRevisionId",
    ],
    "config",
  );
  const appId = string(input.appId, "appId");
  const visibility = input.visibility;
  if (visibility !== "public" && visibility !== "private") {
    throw invalidResponse("Invalid OpenCloud response field: visibility", "app");
  }
  const environment = string(input.environment, "environment");
  if (environment !== "dev" && environment !== "production") {
    throw invalidResponse("Invalid OpenCloud response field: environment", "app");
  }
  const rawSdk = object(input.sdk, "sdk");
  exactFields(rawSdk, ["package", "version", "module", "types", "docs"], "sdk");
  const sdk: SdkConfig = {
    package: string(rawSdk.package, "sdk.package") as "@opencloud/js",
    version: string(rawSdk.version, "sdk.version"),
    module: string(rawSdk.module, "sdk.module"),
    types: string(rawSdk.types, "sdk.types"),
    docs: string(rawSdk.docs, "sdk.docs"),
  };
  if (
    sdk.package !== "@opencloud/js" ||
    sdk.version !== OPEN_CLOUD_SDK_VERSION
  ) {
    throw invalidResponse(
      "OpenCloud runtime and JavaScript SDK versions do not match",
      "app",
    );
  }
  if (sdk.module !== "/_opencloud/sdk.js") {
    throw invalidResponse("Invalid OpenCloud response field: sdk.module", "app");
  }
  if (sdk.types !== "/_opencloud/sdk.d.ts") {
    throw invalidResponse("Invalid OpenCloud response field: sdk.types", "app");
  }
  try {
    if (new URL(sdk.docs).protocol !== "https:") throw new Error();
  } catch {
    throw invalidResponse(
      "OpenCloud SDK documentation must use HTTPS",
      "app",
    );
  }

  const rawCapabilities = object(input.capabilities, "capabilities");
  exactFields(
    rawCapabilities,
    [
      "auth",
      "data",
      "files",
      "functions",
      "notifications",
      "realtime",
      "telemetry",
    ],
    "capabilities",
  );
  const capabilities: OpenCloudCapabilities = {
    auth: bool(rawCapabilities.auth, "capabilities.auth"),
    data: bool(rawCapabilities.data, "capabilities.data"),
    files: bool(rawCapabilities.files, "capabilities.files"),
    functions: bool(rawCapabilities.functions, "capabilities.functions"),
    notifications: bool(
      rawCapabilities.notifications,
      "capabilities.notifications",
    ),
    realtime: bool(rawCapabilities.realtime, "capabilities.realtime"),
    telemetry: bool(rawCapabilities.telemetry, "capabilities.telemetry"),
  };

  let files: RuntimeConfig["files"] = null;
  if (capabilities.files) {
    const rawFiles = object(input.files, "files");
    exactFields(rawFiles, ["access", "maxUploadBytes"], "files");
    const access = rawFiles.access;
    if (access !== "app" && access !== "user") {
      throw invalidResponse("Invalid OpenCloud response field: files.access", "app");
    }
    const maxUploadBytes = integer(rawFiles.maxUploadBytes, "files.maxUploadBytes");
    if (maxUploadBytes < 1) {
      throw invalidResponse(
        "Invalid OpenCloud response field: files.maxUploadBytes",
        "app",
      );
    }
    files = { access, maxUploadBytes };
  } else if (input.files !== undefined) {
    throw invalidResponse(
      "OpenCloud config declared Files settings without the Files capability",
      "app",
    );
  }

  let notifications: RuntimeConfig["notifications"] = null;
  if (capabilities.notifications) {
    const rawNotifications = object(input.notifications, "notifications");
    exactFields(
      rawNotifications,
      ["worker", "scope", "applicationServerKey"],
      "notifications",
    );
    const worker = string(rawNotifications.worker, "notifications.worker");
    const scope = string(rawNotifications.scope, "notifications.scope");
    const applicationServerKey = string(
      rawNotifications.applicationServerKey,
      "notifications.applicationServerKey",
    );
    if (
      worker !== "/_opencloud/push-worker.js" ||
      scope !== "/_opencloud/" ||
      !/^[A-Za-z0-9_-]{80,100}$/.test(applicationServerKey)
    ) {
      throw invalidResponse(
        "Invalid OpenCloud response field: notifications",
        "notifications",
      );
    }
    notifications = { worker, scope, applicationServerKey };
  } else if (input.notifications !== undefined) {
    throw invalidResponse(
      "OpenCloud config declared notification settings without the notifications capability",
      "notifications",
    );
  }

  if (!Array.isArray(input.functions)) {
    throw invalidResponse("Invalid OpenCloud response field: functions", "app");
  }
  const functions: RuntimeFunction[] = input.functions.map((entry, index) => {
    const raw = object(entry, `functions[${index}]`);
    exactFields(raw, ["name", "access"], `functions[${index}]`);
    const name = assertFunctionName(string(raw.name, `functions[${index}].name`));
    const access = raw.access;
    if (access !== "user" && access !== "public" && access !== "system") {
      throw invalidResponse(
        `Invalid OpenCloud response field: functions[${index}].access`,
        "app",
      );
    }
    return { name, access };
  });

  return {
    appId,
    deploymentVersion:
      input.deploymentVersion === null
        ? null
        : string(input.deploymentVersion, "deploymentVersion"),
    visibility,
    environment,
    runtimeOrigin: expectedOrigin,
    sdk,
    capabilities,
    files,
    notifications,
    functions,
    ...(typeof input.devSessionId === "string" ? { devSessionId: input.devSessionId } : {}),
  };
}

function parseWireSession(value: unknown): WireSession | null {
  const envelope = object(value, "session envelope");
  if (envelope.session === null) return null;
  const input = object(envelope.session, "session");
  const profile = object(input.profile, "profile");
  return {
    appId: string(input.appId, "appId"),
    userId: string(input.userId, "userId"),
    profile: {
      email: nullableString(profile.email, "profile.email"),
      displayName: nullableString(profile.displayName, "profile.displayName"),
      avatarUrl: nullableString(profile.avatarUrl, "profile.avatarUrl"),
    },
    accessToken: string(input.accessToken, "accessToken"),
    accessTokenExpiresAt: iso(input.accessTokenExpiresAt, "accessTokenExpiresAt"),
    refreshAfter: iso(input.refreshAfter, "refreshAfter"),
    sessionExpiresAt: iso(input.sessionExpiresAt, "sessionExpiresAt"),
  };
}

function publicUser(session: WireSession): OpenCloudUser {
  return {
    id: session.userId,
    email: session.profile.email,
    displayName: session.profile.displayName,
    avatarUrl: session.profile.avatarUrl,
  };
}

function statusCode(status: number): string {
  if (status === 400 || status === 422) return "INVALID_ARGUMENT";
  if (status === 401) return "AUTH_REQUIRED";
  if (status === 403) return "PERMISSION_DENIED";
  if (status === 404) return "NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status === 429) return "RATE_LIMITED";
  return status >= 500 ? "PLATFORM_ERROR" : "REQUEST_FAILED";
}

function retryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

function bounded(value: string, maximum = 500): string {
  const compact = value.replace(/\s+/g, " ").trim();
  return compact.length > maximum ? `${compact.slice(0, maximum - 1)}…` : compact;
}

function responseMessage(parsed: unknown, fallback: string): string {
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const value = parsed as Record<string, unknown>;
    if (typeof value.message === "string") return bounded(value.message);
    if (typeof value.error === "string") return bounded(value.error);
    if (value.error && typeof value.error === "object") {
      const nested = value.error as Record<string, unknown>;
      if (typeof nested.message === "string") return bounded(nested.message);
    }
  }
  if (typeof parsed === "string" && parsed.trim()) return bounded(parsed);
  return fallback;
}

async function responseError(
  response: Response,
  surface: OpenCloudErrorSurface,
): Promise<OpenCloudError> {
  let source = "";
  try {
    source = await response.text();
  } catch {
    source = "";
  }
  let parsed: unknown = source;
  if (source) {
    try {
      parsed = JSON.parse(source);
    } catch {
      parsed = source;
    }
  }
  const parsedObject =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  const nestedError =
    parsedObject?.error && typeof parsedObject.error === "object" &&
    !Array.isArray(parsedObject.error)
      ? parsedObject.error as Record<string, unknown>
      : undefined;
  // Functions serialize typed failures under `error`; other platform APIs
  // return the same fields at the top level.
  const errorFields = typeof parsedObject?.code === "string"
    ? parsedObject
    : nestedError ?? parsedObject;
  const requestId =
    response.headers.get("x-request-id") ??
    response.headers.get("x-opencloud-request-id") ??
    (typeof errorFields?.requestId === "string" ? bounded(errorFields.requestId, 128) : null);
  const platformCode =
    typeof errorFields?.code === "string" &&
    /^[A-Z][A-Z0-9_]{1,79}$/.test(errorFields.code)
      ? errorFields.code
      : undefined;
  const rawDetails =
    errorFields?.details &&
    typeof errorFields.details === "object" &&
    !Array.isArray(errorFields.details)
      ? (errorFields.details as Record<string, unknown>)
      : undefined;
  return new OpenCloudError(
    responseMessage(parsed, `OpenCloud ${surface} returned HTTP ${response.status}`),
    {
      code: platformCode ?? statusCode(response.status),
      surface,
      status: response.status,
      requestId,
      retryable:
        typeof errorFields?.retryable === "boolean"
          ? errorFields.retryable
          : retryableStatus(response.status) || rawDetails?.retryable === true,
      ...(errorFields === nestedError
        ? (errorFields?.details === undefined ? {} : { details: errorFields.details })
        : parsed && typeof parsed === "object" ? { details: parsed } : {}),
    },
  );
}

async function requireOk(
  response: Response,
  surface: OpenCloudErrorSurface,
): Promise<Response> {
  if (!response.ok) throw await responseError(response, surface);
  return response;
}

async function parsedBody(
  response: Response,
  surface: OpenCloudErrorSurface,
): Promise<unknown> {
  if (response.status === 204) return undefined;
  const source = await response.text();
  if (!source) return undefined;
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("json")) return source;
  try {
    return JSON.parse(source) as unknown;
  } catch (cause) {
    throw invalidResponse(`OpenCloud ${surface} returned invalid JSON`, surface, cause);
  }
}

class RuntimeCore {
  private configValue: RuntimeConfig | undefined;
  private configPromise: Promise<RuntimeConfig> | undefined;
  private sessionValue: WireSession | null | undefined;
  private sessionPromise: Promise<WireSession | null> | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;

  async config(): Promise<RuntimeConfig> {
    if (this.configValue) return this.configValue;
    if (!this.configPromise) {
      const origin = normalizedOrigin();
      this.configPromise = this.fetch(new URL("/_opencloud/config", origin), {
        credentials: "same-origin",
        headers: { accept: "application/json" },
      }, "app")
        .then((response) => requireOk(response, "app"))
        .then((response) => response.json())
        .then((value) => {
          const config = parseRuntimeConfig(value, origin);
          this.configValue = config;
          return config;
        })
        .finally(() => {
          this.configPromise = undefined;
        });
    }
    return this.configPromise;
  }

  async user(refresh = false): Promise<OpenCloudUser | null> {
    const session = await this.session(refresh);
    return session ? publicUser(session) : null;
  }

  async requireUser(): Promise<OpenCloudUser> {
    const session = await this.session(false);
    if (!session) {
      throw new OpenCloudError("An OpenCloud user session is required", {
        code: "AUTH_REQUIRED",
        surface: "auth",
        status: 401,
      });
    }
    return publicUser(session);
  }

  async session(forceRefresh: boolean): Promise<WireSession | null> {
    const now = Date.now();
    if (
      !forceRefresh &&
      this.sessionValue &&
      now < Date.parse(this.sessionValue.refreshAfter)
    ) {
      return this.sessionValue;
    }
    if (!forceRefresh && this.sessionValue === null) return null;
    if (!this.sessionPromise) {
      const origin = normalizedOrigin();
      this.sessionPromise = this.fetch(
        new URL("/_opencloud/session", origin),
        {
          cache: "no-store",
          credentials: "same-origin",
          headers: { accept: "application/json" },
        },
        "auth",
      )
        .then(async (response) => {
          if (response.status === 401) return null;
          await requireOk(response, "auth");
          return parseWireSession(await response.json());
        })
        .then(async (session) => {
          if (session) {
            const config = await this.config();
            if (session.appId !== config.appId) {
              throw invalidResponse(
                "OpenCloud session belongs to a different app",
                "auth",
              );
            }
          }
          this.sessionValue = session;
          this.scheduleRefresh(session);
          return session;
        })
        .finally(() => {
          this.sessionPromise = undefined;
        });
    }
    return this.sessionPromise;
  }

  async request(
    path: string,
    init: RequestInit,
    auth: AuthMode,
    surface: OpenCloudErrorSurface,
  ): Promise<Response> {
    const config = await this.config();
    const target = new URL(path, normalizedOrigin());
    if (
      !path.startsWith("/") ||
      path.startsWith("//") ||
      target.origin !== config.runtimeOrigin
    ) {
      throw invalidArgument(
        "OpenCloud runtime requests must remain same-origin",
        surface,
      );
    }
    const headers = new Headers(init.headers);
    headers.delete("apikey");
    if (auth === "public") {
      headers.delete("authorization");
    } else {
      const session = await this.session(false);
      if (!session && auth === "user") {
        throw new OpenCloudError("An OpenCloud user session is required", {
          code: "AUTH_REQUIRED",
          surface,
          status: 401,
        });
      }
      if (session?.accessToken) {
        headers.set("authorization", `Bearer ${session.accessToken}`);
      } else {
        headers.delete("authorization");
      }
    }
    return this.fetch(
      target,
      { ...init, credentials: "same-origin", headers },
      surface,
    );
  }

  async hostRequest(
    path: string,
    init: RequestInit,
    surface: OpenCloudErrorSurface,
  ): Promise<Response> {
    const target = new URL(path, normalizedOrigin());
    return this.fetch(
      target,
      { ...init, credentials: "same-origin" },
      surface,
    );
  }

  async hostUpload(
    path: string,
    method: "POST" | "PUT",
    source: Blob,
    headers: HeadersInit,
    surface: OpenCloudErrorSurface,
    onProgress?: (progress: OpenCloudFileUploadProgress) => void,
  ): Promise<Response> {
    if (!onProgress || typeof globalThis.XMLHttpRequest !== "function") {
      onProgress?.({ loaded: 0, total: source.size, percent: 0 });
      const response = await this.hostRequest(
        path,
        { method, headers, body: source },
        surface,
      );
      onProgress?.({ loaded: source.size, total: source.size, percent: 100 });
      return response;
    }
    const target = new URL(path, normalizedOrigin());
    return new Promise<Response>((resolve, reject) => {
      const request = new globalThis.XMLHttpRequest();
      let lastLoaded = -1;
      const report = (loaded: number, total = source.size) => {
        const boundedTotal = Math.max(0, total || source.size);
        const boundedLoaded = Math.max(0, Math.min(loaded, boundedTotal));
        if (boundedLoaded === lastLoaded) return;
        lastLoaded = boundedLoaded;
        onProgress({
          loaded: boundedLoaded,
          total: boundedTotal,
          percent: boundedTotal === 0 ? 100 : Math.round((boundedLoaded / boundedTotal) * 100),
        });
      };
      const fail = (cause: unknown) =>
        reject(
          new OpenCloudError("OpenCloud files request could not be completed", {
            code: "NETWORK_ERROR",
            surface,
            retryable: true,
            cause,
          }),
        );
      request.open(method, target.toString());
      request.withCredentials = true;
      request.responseType = "arraybuffer";
      new Headers(headers).forEach((value, name) => {
        request.setRequestHeader(name, value);
      });
      request.upload.addEventListener("progress", (event) => {
        report(event.loaded, event.lengthComputable ? event.total : source.size);
      });
      request.addEventListener("load", () => {
        report(source.size, source.size);
        const responseHeaders = new Headers();
        for (const line of request.getAllResponseHeaders().trim().split(/\r?\n/)) {
          if (!line) continue;
          const separator = line.indexOf(":");
          if (separator > 0) {
            responseHeaders.append(
              line.slice(0, separator).trim(),
              line.slice(separator + 1).trim(),
            );
          }
        }
        resolve(
          new Response(request.response, {
            status: request.status,
            statusText: request.statusText,
            headers: responseHeaders,
          }),
        );
      });
      request.addEventListener("error", fail);
      request.addEventListener("abort", fail);
      request.addEventListener("timeout", fail);
      report(0, source.size);
      request.send(source);
    });
  }

  reset(): void {
    if (this.refreshTimer !== undefined) clearTimeout(this.refreshTimer);
    this.refreshTimer = undefined;
    this.configValue = undefined;
    this.configPromise = undefined;
    this.sessionValue = undefined;
    this.sessionPromise = undefined;
  }

  private async fetch(
    input: URL,
    init: RequestInit,
    surface: OpenCloudErrorSurface,
  ): Promise<Response> {
    if (typeof globalThis.fetch !== "function") {
      throw capabilityUnavailable("data", surface);
    }
    try {
      return await globalThis.fetch(input, init);
    } catch (cause) {
      if (cause instanceof OpenCloudError) throw cause;
      throw new OpenCloudError(`OpenCloud ${surface} request could not be completed`, {
        code: "NETWORK_ERROR",
        surface,
        retryable: true,
        cause,
      });
    }
  }

  private scheduleRefresh(session: WireSession | null): void {
    if (this.refreshTimer !== undefined) clearTimeout(this.refreshTimer);
    this.refreshTimer = undefined;
    if (!session) return;
    const delay = Math.max(0, Date.parse(session.refreshAfter) - Date.now());
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      void this.session(true).catch(() => undefined);
    }, Math.min(delay, 2_147_483_647));
  }
}

class AppClient {
  constructor(private readonly runtime: RuntimeCore) {}

  async info(): Promise<OpenCloudAppInfo> {
    const config = await this.runtime.config();
    return {
      id: config.appId,
      version: config.deploymentVersion,
      environment: config.environment,
      visibility: config.visibility,
      capabilities: { ...config.capabilities },
    };
  }
}

class AuthClient {
  constructor(private readonly runtime: RuntimeCore) {}
  currentUser(): Promise<OpenCloudUser | null> {
    return this.runtime.user(false);
  }
  requireUser(): Promise<OpenCloudUser> {
    return this.runtime.requireUser();
  }
  signInUrl(): string {
    const target = new URL("/_opencloud/sign-in", normalizedOrigin());
    target.searchParams.set("return_to", currentLocationPath());
    return target.toString();
  }
}

function selectValue(select: string[] | undefined): string {
  if (!select?.length) return "*";
  return select.map((column) => assertIdentifier(column, "column")).join(",");
}

function filterValue(value: OpenCloudScalar): string {
  if (value === null) return "is.null";
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw invalidArgument("OpenCloud data filters must be finite", "data");
  }
  return `eq.${String(value)}`;
}

class DataTable<Row> {
  constructor(
    private readonly runtime: RuntimeCore,
    private readonly tableName: string,
  ) {
    assertIdentifier(tableName, "table");
  }

  async list(options: OpenCloudListOptions = {}): Promise<Row[]> {
    const config = await this.runtime.config();
    if (!config.capabilities.data) throw capabilityUnavailable("data", "data");
    const query = new URLSearchParams({ select: selectValue(options.select) });
    for (const [column, value] of Object.entries(options.where ?? {})) {
      query.set(assertIdentifier(column, "filter column"), filterValue(value));
    }
    if (options.orderBy) {
      const direction = options.orderBy.direction ?? "asc";
      query.set(
        "order",
        `${assertIdentifier(options.orderBy.column, "order column")}.${direction}`,
      );
    }
    if (options.limit !== undefined) {
      if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 1000) {
        throw invalidArgument("OpenCloud data limit must be between 1 and 1000", "data");
      }
      query.set("limit", String(options.limit));
    }
    if (options.offset !== undefined) {
      if (!Number.isInteger(options.offset) || options.offset < 0) {
        throw invalidArgument("OpenCloud data offset must be a non-negative integer", "data");
      }
      query.set("offset", String(options.offset));
    }
    const response = await this.runtime.request(
      `/rest/v1/${this.tableName}?${query.toString()}`,
      { headers: { accept: "application/json" } },
      "optional",
      "data",
    );
    await requireOk(response, "data");
    const rows = await parsedBody(response, "data");
    if (!Array.isArray(rows)) throw invalidResponse("OpenCloud data did not return rows", "data");
    return rows as Row[];
  }

  async getById(id: string, options: OpenCloudGetOptions = {}): Promise<Row | null> {
    if (!id) throw invalidArgument("OpenCloud row id is required", "data");
    const rows = await this.list({
      ...(options.select ? { select: options.select } : {}),
      where: { id },
      limit: 1,
    });
    return rows[0] ?? null;
  }

  async create(values: Record<string, unknown>): Promise<Row> {
    const rows = await this.write("POST", "", values);
    const row = rows[0];
    if (!row) throw invalidResponse("OpenCloud data create returned no row", "data");
    return row;
  }

  async createMany(values: Record<string, unknown>[]): Promise<Row[]> {
    if (!values.length) throw invalidArgument("OpenCloud createMany needs at least one row", "data");
    return this.write("POST", "", values);
  }

  async updateById(id: string, patch: Record<string, unknown>): Promise<Row | null> {
    if (!id) throw invalidArgument("OpenCloud row id is required", "data");
    if (!Object.keys(patch).length) throw invalidArgument("OpenCloud update patch is empty", "data");
    const query = new URLSearchParams({ id: `eq.${id}` });
    const rows = await this.write("PATCH", `?${query.toString()}`, patch);
    return rows[0] ?? null;
  }

  async deleteById(id: string): Promise<boolean> {
    if (!id) throw invalidArgument("OpenCloud row id is required", "data");
    const config = await this.runtime.config();
    if (!config.capabilities.data) throw capabilityUnavailable("data", "data");
    const query = new URLSearchParams({ id: `eq.${id}` });
    const response = await this.runtime.request(
      `/rest/v1/${this.tableName}?${query.toString()}`,
      { method: "DELETE", headers: { accept: "application/json", prefer: "return=representation" } },
      "user",
      "data",
    );
    await requireOk(response, "data");
    const result = await parsedBody(response, "data");
    return result === undefined || (Array.isArray(result) && result.length > 0);
  }

  private async write(
    method: "POST" | "PATCH",
    suffix: string,
    body: Record<string, unknown> | Record<string, unknown>[],
  ): Promise<Row[]> {
    const config = await this.runtime.config();
    if (!config.capabilities.data) throw capabilityUnavailable("data", "data");
    const response = await this.runtime.request(
      `/rest/v1/${this.tableName}${suffix}`,
      {
        method,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          prefer: "return=representation",
        },
        body: JSON.stringify(body),
      },
      "user",
      "data",
    );
    await requireOk(response, "data");
    const result = await parsedBody(response, "data");
    if (!Array.isArray(result)) throw invalidResponse("OpenCloud data did not return rows", "data");
    return result as Row[];
  }
}

class DataClient {
  constructor(private readonly runtime: RuntimeCore) {}
  table<Row = Record<string, unknown>>(name: string): DataTable<Row> {
    return new DataTable<Row>(this.runtime, name);
  }
}

function argumentObject(
  value: unknown,
  allowedFields: readonly string[],
  scope: string,
): Record<string, unknown> {
  const input = plainArgumentObject(value, scope);
  const allowed = new Set(allowedFields);
  for (const field of Object.keys(input)) {
    if (!allowed.has(field)) {
      throw invalidArgument(`${scope}.${field} is not supported`, "files");
    }
  }
  return input;
}

function plainArgumentObject(
  value: unknown,
  scope: string,
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw invalidArgument(`${scope} must be an object`, "files");
  }
  return value as Record<string, unknown>;
}

function fileInput(
  value: unknown,
  extraFields: readonly string[] = [],
  scope = "file input",
): OpenCloudFileInput {
  const input = argumentObject(
    value,
    ["data", "name", "contentType", "maxBytes", "onProgress", ...extraFields],
    scope,
  );
  if (!(input.data instanceof Blob)) {
    throw invalidArgument(`${scope}.data must be a File or Blob`, "files");
  }
  if (input.name !== undefined && typeof input.name !== "string") {
    throw invalidArgument(`${scope}.name must be a string`, "files");
  }
  if (
    input.contentType !== undefined &&
    typeof input.contentType !== "string"
  ) {
    throw invalidArgument(
      `${scope}.contentType must be a string`,
      "files",
    );
  }
  if (
    input.onProgress !== undefined &&
    typeof input.onProgress !== "function"
  ) {
    throw invalidArgument(
      `${scope}.onProgress must be a function`,
      "files",
    );
  }
  return input as unknown as OpenCloudFileInput;
}

function fileName(source: Blob, explicit?: string): string {
  const candidate = explicit ??
    ("name" in source && typeof source.name === "string" ? source.name : "file");
  const safe = candidate
    .replace(/[\/\\\u0000-\u001f\u007f]/g, "_")
    .trim()
    .slice(0, 220);
  return safe || "file";
}

function operationUuid(capability: "files" | "telemetry"): string {
  const value = globalThis.crypto?.randomUUID?.();
  if (!value || !UUID.test(value)) {
    throw capabilityUnavailable(capability, capability);
  }
  return value;
}

function fileReference(value: OpenCloudFileRef | string): OpenCloudFileRef {
  const reference = typeof value === "string"
    ? { id: value }
    : value;
  if (!UUID.test(reference.id)) {
    throw invalidArgument("OpenCloud file id is invalid", "files");
  }
  return reference;
}

function parseFile(value: unknown): OpenCloudFile {
  const input = object(value, "file");
  const id = string(input.id, "file.id");
  if (!UUID.test(id)) {
    throw invalidResponse("OpenCloud Files returned an invalid file id", "files");
  }
  const size = integer(input.size, "file.size");
  if (size < 0) {
    throw invalidResponse("OpenCloud Files returned an invalid file size", "files");
  }
  return {
    id,
    name: string(input.name, "file.name", true),
    contentType: string(input.contentType, "file.contentType"),
    size,
    createdAt: iso(input.createdAt, "file.createdAt"),
    updatedAt: iso(input.updatedAt, "file.updatedAt"),
  };
}

class FilesClient {
  constructor(
    private readonly runtime: RuntimeCore,
    private readonly data: DataClient,
  ) {}

  private async uploadSessionRequest(suffix: string, init: RequestInit = {}): Promise<OpenCloudFileUploadSession> {
    await this.assertAvailable();
    await this.runtime.requireUser();
    const response = await this.runtime.hostRequest(`/_opencloud/files/uploads${suffix}`, init, "files");
    await requireOk(response, "files");
    const value = await response.json() as OpenCloudFileUploadSession;
    if (!value || !UUID.test(value.uploadSessionId) || !UUID.test(value.fileId)
      || !/^(0|[1-9][0-9]*)$/.test(value.offsetBytes) || !/^(0|[1-9][0-9]*)$/.test(value.sizeBytes)
      || BigInt(value.offsetBytes) > BigInt(value.sizeBytes) || BigInt(value.sizeBytes) > 10n * 1024n ** 3n
      || value.chunkBytes !== 8 * 1024 ** 2 || !/^[a-f0-9]{64}$/.test(value.sha256)
      || !["uploading", "complete", "published", "aborted"].includes(value.state)) {
      throw invalidResponse("OpenCloud Files returned an invalid upload session", "files");
    }
    return value;
  }

  beginUpload(input: OpenCloudFileUploadInput): Promise<OpenCloudFileUploadSession> {
    if (!input || !UUID.test(input.idempotencyKey) || !/^[a-z][a-z0-9-]{0,62}$/.test(input.workloadName)
      || !/^(0|[1-9][0-9]*)$/.test(input.sizeBytes) || BigInt(input.sizeBytes) > 10n * 1024n ** 3n
      || !/^[a-f0-9]{64}$/.test(input.sha256)) throw invalidArgument("Upload declaration is invalid", "files");
    return this.uploadSessionRequest("", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  }

  uploadStatus(uploadSessionId: string): Promise<OpenCloudFileUploadSession> {
    return this.uploadSessionRequest(`/${fileReference(uploadSessionId).id}`);
  }

  uploadChunk(uploadSessionId: string, input: { offsetBytes: string; data: Blob; sha256: string }): Promise<OpenCloudFileUploadSession> {
    if (!input || !(input.data instanceof Blob) || input.data.size < 1 || input.data.size > 8 * 1024 ** 2
      || !/^(0|[1-9][0-9]*)$/.test(input.offsetBytes) || BigInt(input.offsetBytes) > 10n * 1024n ** 3n
      || !/^[a-f0-9]{64}$/.test(input.sha256)) throw invalidArgument("Upload chunk is invalid", "files");
    return this.uploadSessionRequest(`/${fileReference(uploadSessionId).id}/chunks`, {
      method: "PUT", headers: { "content-type": "application/octet-stream", "x-opencloud-upload-offset": input.offsetBytes,
        "x-opencloud-chunk-sha256": input.sha256 }, body: input.data,
    });
  }

  completeUpload(uploadSessionId: string): Promise<OpenCloudFileUploadSession> {
    return this.uploadSessionRequest(`/${fileReference(uploadSessionId).id}/complete`, { method: "POST" });
  }

  async abortUpload(uploadSessionId: string): Promise<void> {
    await this.assertAvailable();
    await this.runtime.requireUser();
    const response = await this.runtime.hostRequest(`/_opencloud/files/uploads/${fileReference(uploadSessionId).id}`, { method: "DELETE" }, "files");
    await requireOk(response, "files");
  }

  async upload(input: OpenCloudFileInput): Promise<OpenCloudFile> {
    const checkedInput = fileInput(input);
    const source = checkedInput.data;
    const metadata = await this.uploadMetadata(source, checkedInput);
    await this.runtime.requireUser();
    const idempotencyKey = operationUuid("files");
    const response = await this.uploadRequest(
      "/_opencloud/files",
      "POST",
      source,
      {
        accept: "application/json",
        "content-type": metadata.contentType,
        "x-opencloud-file-name": encodeURIComponent(metadata.name),
        "idempotency-key": idempotencyKey,
      },
      checkedInput.onProgress,
    );
    await requireOk(response, "files");
    return parseFile(await response.json());
  }

  async info(value: OpenCloudFileRef | string): Promise<OpenCloudFile> {
    const file = fileReference(value);
    await this.assertAvailable();
    const response = await this.runtime.hostRequest(
      `/_opencloud/files/${encodeURIComponent(file.id)}/metadata`,
      { headers: { accept: "application/json" } },
      "files",
    );
    await requireOk(response, "files");
    return parseFile(await response.json());
  }

  async download(value: OpenCloudFileRef | string): Promise<OpenCloudFileDownload> {
    const file = fileReference(value);
    await this.assertAvailable();
    const response = await this.runtime.hostRequest(
      `/_opencloud/files/${encodeURIComponent(file.id)}`,
      { headers: { accept: "*/*" } },
      "files",
    );
    await requireOk(response, "files");
    const blob = await response.blob();
    const encodedName = response.headers.get("x-opencloud-file-name");
    let responseName: string | null = null;
    if (encodedName) {
      try {
        responseName = decodeURIComponent(encodedName);
      } catch {
        throw invalidResponse("OpenCloud Files returned an invalid file name", "files");
      }
    }
    return {
      data: blob,
      name: responseName ?? "file",
      contentType: response.headers.get("content-type") || blob.type || "application/octet-stream",
      size: blob.size,
    };
  }

  async downloadStream(value: OpenCloudFileRef | string): Promise<OpenCloudFileStreamDownload> {
    const file = fileReference(value);
    await this.assertAvailable();
    const response = await this.runtime.hostRequest(`/_opencloud/files/${file.id}`, { headers: { accept: "*/*" } }, "files");
    await requireOk(response, "files");
    const size = Number(response.headers.get("content-length"));
    if (!response.body || !Number.isSafeInteger(size) || size < 0) throw invalidResponse("File stream is unavailable", "files");
    let name = "file";
    try { name = decodeURIComponent(response.headers.get("x-opencloud-file-name") ?? "file"); }
    catch { throw invalidResponse("File name is invalid", "files"); }
    return { data: response.body, name, size, contentType: response.headers.get("content-type") ?? "application/octet-stream" };
  }

  async save(value: OpenCloudFileRef | string): Promise<void> {
    if (
      typeof document !== "object" ||
      typeof URL.createObjectURL !== "function" ||
      typeof URL.revokeObjectURL !== "function"
    ) {
      throw capabilityUnavailable("files", "files");
    }
    const result = await this.download(value);
    const url = URL.createObjectURL(result.data);
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.name;
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    }
  }

  async replace(
    value: OpenCloudFileRef | string,
    input: OpenCloudFileInput,
  ): Promise<OpenCloudFile> {
    const current = fileReference(value);
    const checkedInput = fileInput(input);
    const source = checkedInput.data;
    const metadata = await this.uploadMetadata(source, checkedInput);
    await this.runtime.requireUser();
    const idempotencyKey = operationUuid("files");
    const response = await this.uploadRequest(
      `/_opencloud/files/${encodeURIComponent(current.id)}`,
      "PUT",
      source,
      {
        accept: "application/json",
        "content-type": metadata.contentType,
        "x-opencloud-file-name": encodeURIComponent(metadata.name),
        "idempotency-key": idempotencyKey,
      },
      checkedInput.onProgress,
    );
    await requireOk(response, "files");
    return parseFile(await response.json());
  }

  async remove(value: OpenCloudFileRef | string): Promise<void> {
    const file = fileReference(value);
    await this.assertAvailable();
    await this.runtime.requireUser();
    const response = await this.runtime.hostRequest(
      `/_opencloud/files/${encodeURIComponent(file.id)}`,
      { method: "DELETE" },
      "files",
    );
    if (response.status !== 404) await requireOk(response, "files");
  }

  async attach<Row = Record<string, unknown>>(
    input: OpenCloudFileAttachmentInput,
  ): Promise<{ file: OpenCloudFile; record: Row }> {
    const checkedInput = fileInput(
      input,
      ["table", "values", "columns"],
      "file attachment input",
    ) as OpenCloudFileAttachmentInput;
    if (typeof checkedInput.table !== "string") {
      throw invalidArgument(
        "file attachment input.table must be a string",
        "files",
      );
    }
    if (checkedInput.values !== undefined) {
      plainArgumentObject(checkedInput.values, "file attachment input.values");
    }
    if (checkedInput.columns) {
      argumentObject(
        checkedInput.columns,
        ["id", "name", "contentType", "size"],
        "file attachment input.columns",
      );
    }
    const columns = {
      id: checkedInput.columns?.id ?? "file_id",
      name: checkedInput.columns?.name ?? "file_name",
      contentType: checkedInput.columns?.contentType ?? "file_type",
      size: checkedInput.columns?.size ?? "file_size",
    };
    for (const column of Object.values(columns)) assertIdentifier(column, "attachment column");
    const file = await this.upload({
      data: checkedInput.data,
      ...(checkedInput.name ? { name: checkedInput.name } : {}),
      ...(checkedInput.contentType ? { contentType: checkedInput.contentType } : {}),
      ...(checkedInput.maxBytes !== undefined
        ? { maxBytes: checkedInput.maxBytes }
        : {}),
      ...(checkedInput.onProgress ? { onProgress: checkedInput.onProgress } : {}),
    });
    const values = {
      ...(checkedInput.values ?? {}),
      [columns.id]: file.id,
      [columns.name]: file.name,
      [columns.contentType]: file.contentType,
      [columns.size]: file.size,
    };
    const table = this.data.table<Row>(checkedInput.table);
    try {
      const record = await table.create(values);
      return { file, record };
    } catch (cause) {
      const ambiguous =
        cause instanceof OpenCloudError &&
        (cause.code === "NETWORK_ERROR" || cause.retryable);
      if (ambiguous) {
        try {
          const rows = await table.list({ where: { [columns.id]: file.id }, limit: 1 });
          if (rows[0]) return { file, record: rows[0] };
        } catch (reconciliationCause) {
          throw this.incomplete(file, cause, reconciliationCause);
        }
      }
      try {
        await this.remove(file);
      } catch (cleanupCause) {
        throw this.incomplete(file, cause, cleanupCause);
      }
      throw cause;
    }
  }

  private incomplete(
    file: OpenCloudFile,
    cause: unknown,
    cleanupCause: unknown,
  ): OpenCloudError {
    return new OpenCloudError(
      "OpenCloud could not confirm file attachment cleanup",
      {
        code: "FILE_ATTACHMENT_INCOMPLETE",
        surface: "files",
        retryable: true,
        details: { file, cleanupRequired: true, cleanupError: String(cleanupCause) },
        cause,
      },
    );
  }

  private async uploadRequest(
    path: string,
    method: "POST" | "PUT",
    source: Blob,
    headers: HeadersInit,
    onProgress?: (progress: OpenCloudFileUploadProgress) => void,
  ): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await this.runtime.hostUpload(
          path,
          method,
          source,
          headers,
          "files",
          onProgress,
        );
        if (attempt === 0 && retryableStatus(response.status)) {
          await response.arrayBuffer().catch(() => undefined);
          continue;
        }
        return response;
      } catch (error) {
        if (
          attempt === 0 &&
          error instanceof OpenCloudError &&
          error.retryable
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new OpenCloudError("OpenCloud files request could not be completed", {
      code: "NETWORK_ERROR",
      surface: "files",
      retryable: true,
    });
  }

  private async uploadMetadata(
    source: Blob,
    input: OpenCloudFileInput,
  ): Promise<Pick<OpenCloudFile, "name" | "contentType" | "size">> {
    const config = await this.runtime.config();
    if (!config.capabilities.files) throw capabilityUnavailable("files", "files");
    if (
      typeof source !== "object" ||
      source === null ||
      typeof source.size !== "number" ||
      typeof source.type !== "string"
    ) {
      throw invalidArgument("OpenCloud file source must be a Blob or File", "files");
    }
    if (!config.files) throw capabilityUnavailable("files", "files");
    const requestedLimit = input.maxBytes ?? config.files.maxUploadBytes;
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
      throw invalidArgument("OpenCloud file maxBytes must be a positive integer", "files");
    }
    const maximum = Math.min(requestedLimit, config.files.maxUploadBytes);
    if (source.size > maximum) {
      throw new OpenCloudError(`File exceeds the ${maximum}-byte upload limit`, {
        code: "FILE_TOO_LARGE",
        surface: "files",
        details: { size: source.size, maxBytes: maximum },
      });
    }
    return {
      name: fileName(source, input.name),
      contentType: input.contentType || source.type || "application/octet-stream",
      size: source.size,
    };
  }

  private async assertAvailable(): Promise<RuntimeConfig> {
    const config = await this.runtime.config();
    if (!config.capabilities.files) throw capabilityUnavailable("files", "files");
    return config;
  }
}

class FunctionsClient {
  constructor(private readonly runtime: RuntimeCore) {}

  async call<Input = undefined, Output = unknown>(
    name: string,
    input?: Input,
  ): Promise<Output> {
    const { config, auth } = await this.definition(name);
    const headers = new Headers({ accept: "application/json" });
    const init: RequestInit = { method: "POST", headers };
    if (input !== undefined) {
      headers.set("content-type", "application/json");
      init.body = JSON.stringify(input);
    }
    const response = await this.runtime.request(
      sameOriginPath(
        config.environment === "dev"
          ? "/_opencloud/dev/functions"
          : "/functions/v1",
        name,
      ),
      init,
      auth,
      "functions",
    );
    await requireOk(response, "functions");
    return (await parsedBody(response, "functions")) as Output;
  }

  async stream<Input = undefined>(
    name: string,
    input?: Input,
  ): Promise<ReadableStream<Uint8Array>> {
    const { config, auth } = await this.definition(name);
    const headers = new Headers({ accept: "application/octet-stream" });
    const init: RequestInit = { method: "POST", headers };
    if (input !== undefined) {
      headers.set("content-type", "application/json");
      init.body = JSON.stringify(input);
    }
    const response = await this.runtime.request(
      sameOriginPath(
        config.environment === "dev"
          ? "/_opencloud/dev/functions"
          : "/functions/v1",
        name,
      ),
      init,
      auth,
      "functions",
    );
    await requireOk(response, "functions");
    if (!response.body) throw invalidResponse("OpenCloud Function returned no stream", "functions");
    return response.body;
  }

  private async definition(
    name: string,
  ): Promise<{ config: RuntimeConfig; auth: AuthMode }> {
    assertFunctionName(name);
    const config = await this.runtime.config();
    if (!config.capabilities.functions) {
      throw capabilityUnavailable("functions", "functions");
    }
    const definition = config.functions.find((item) => item.name === name);
    if (!definition) {
      throw new OpenCloudError(`OpenCloud Function ${name} is not declared`, {
        code: "FUNCTION_NOT_DECLARED",
        surface: "functions",
      });
    }
    if (definition?.access === "system") {
      throw new OpenCloudError(
        `OpenCloud Function ${name} is available only to platform invocations`,
        {
          code: "FUNCTION_SYSTEM_ONLY",
          surface: "functions",
          details: { name },
        },
      );
    }
    return {
      config,
      auth: definition.access === "user" ? "user" : "public",
    };
  }
}

function supportsWebPush(): boolean {
  return (
    typeof globalThis.navigator === "object" &&
    "serviceWorker" in globalThis.navigator &&
    typeof globalThis.Notification === "function" &&
    typeof globalThis.Notification.requestPermission === "function" &&
    typeof globalThis.PushManager === "function"
  );
}

function notificationStatus(
  permission: NotificationPermission | "unsupported",
  subscribed: boolean,
): OpenCloudNotificationStatus {
  return {
    state:
      permission === "unsupported"
        ? "unsupported"
        : permission === "denied"
          ? "denied"
          : subscribed
            ? "subscribed"
            : permission === "default"
              ? "prompt"
              : "unsubscribed",
    permission,
    subscribed,
  };
}

function applicationServerKey(value: string): Uint8Array<ArrayBuffer> {
  try {
    const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const binary = globalThis.atob(padded);
    const result = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      result[index] = binary.charCodeAt(index);
    }
    return result;
  } catch (cause) {
    throw invalidResponse(
      "OpenCloud notifications returned an invalid application server key",
      "notifications",
      cause,
    );
  }
}

async function waitForActiveWorker(
  registration: ServiceWorkerRegistration,
): Promise<void> {
  if (registration.active) return;
  const worker = registration.installing ?? registration.waiting;
  if (!worker) {
    throw new OpenCloudError(
      "The OpenCloud notification worker did not install",
      { code: "WORKER_INSTALL_FAILED", surface: "notifications", retryable: true },
    );
  }
  await new Promise<void>((resolve, reject) => {
    const timeout = globalThis.setTimeout(() => {
      reject(
        new OpenCloudError(
          "The OpenCloud notification worker did not become active",
          { code: "WORKER_INSTALL_TIMEOUT", surface: "notifications", retryable: true },
        ),
      );
    }, 15_000);
    const changed = () => {
      if (worker.state === "activated") {
        globalThis.clearTimeout(timeout);
        resolve();
      } else if (worker.state === "redundant") {
        globalThis.clearTimeout(timeout);
        reject(
          new OpenCloudError(
            "The OpenCloud notification worker installation was replaced",
            { code: "WORKER_INSTALL_FAILED", surface: "notifications", retryable: true },
          ),
        );
      }
    };
    worker.addEventListener("statechange", changed);
    changed();
  });
}

class NotificationsClient implements OpenCloudNotificationsClient {
  constructor(private readonly runtime: RuntimeCore) {}

  async status(): Promise<OpenCloudNotificationStatus> {
    const config = await this.configuration();
    if (!supportsWebPush()) return notificationStatus("unsupported", false);
    const registration = await globalThis.navigator.serviceWorker.getRegistration(
      new URL(config.scope, normalizedOrigin()).toString(),
    );
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) {
      return notificationStatus(globalThis.Notification.permission, false);
    }
    const session = await this.runtime.session(false);
    if (!session) {
      return notificationStatus(globalThis.Notification.permission, false);
    }
    const response = await this.runtime.hostRequest(
      "/_opencloud/notifications/subscription/status",
      {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      },
      "notifications",
    );
    await requireOk(response, "notifications");
    const result = object(await response.json(), "notification status");
    exactFields(result, ["subscribed"], "notification status");
    return notificationStatus(
      globalThis.Notification.permission,
      bool(result.subscribed, "notification status.subscribed"),
    );
  }

  async subscribe(): Promise<OpenCloudNotificationStatus> {
    if (!supportsWebPush()) {
      throw new OpenCloudError(
        "Web Push is not supported in this browser context",
        { code: "WEB_PUSH_UNSUPPORTED", surface: "notifications" },
      );
    }
    const activation = globalThis.navigator.userActivation;
    if (activation && !activation.isActive) {
      throw new OpenCloudError(
        "Notification permission must be requested from a user action",
        { code: "USER_GESTURE_REQUIRED", surface: "notifications" },
      );
    }
    // Invoke the browser prompt in the original click/tap task. Config and
    // session discovery may need network I/O and must not consume the gesture.
    const permissionPromise = globalThis.Notification.requestPermission();
    const [permission, config] = await Promise.all([
      permissionPromise,
      this.configuration(),
      this.runtime.requireUser(),
    ]);
    if (permission !== "granted") {
      return notificationStatus(permission, false);
    }
    const registration = await globalThis.navigator.serviceWorker.register(
      config.worker,
      { scope: config.scope, updateViaCache: "none" },
    );
    await waitForActiveWorker(registration);
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(config.applicationServerKey),
      }));
    const serialized = subscription.toJSON();
    if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys.auth) {
      if (!existing) await subscription.unsubscribe().catch(() => false);
      throw invalidResponse(
        "The browser returned an incomplete Web Push subscription",
        "notifications",
      );
    }
    try {
      const response = await this.runtime.hostRequest(
        "/_opencloud/notifications/subscription",
        {
          method: "PUT",
          headers: { accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({
            endpoint: serialized.endpoint,
            expirationTime: serialized.expirationTime ?? null,
            keys: serialized.keys,
          }),
        },
        "notifications",
      );
      await requireOk(response, "notifications");
    } catch (error) {
      if (!existing) await subscription.unsubscribe().catch(() => false);
      throw error;
    }
    return notificationStatus("granted", true);
  }

  async unsubscribe(): Promise<OpenCloudNotificationStatus> {
    const config = await this.configuration();
    await this.runtime.requireUser();
    if (!supportsWebPush()) return notificationStatus("unsupported", false);
    const registration = await globalThis.navigator.serviceWorker.getRegistration(
      new URL(config.scope, normalizedOrigin()).toString(),
    );
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) {
      return notificationStatus(globalThis.Notification.permission, false);
    }
    const response = await this.runtime.hostRequest(
      "/_opencloud/notifications/subscription",
      {
        method: "DELETE",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      },
      "notifications",
    );
    await requireOk(response, "notifications");
    await subscription.unsubscribe();
    return notificationStatus(globalThis.Notification.permission, false);
  }

  private async configuration(): Promise<NonNullable<RuntimeConfig["notifications"]>> {
    const config = await this.runtime.config();
    if (!config.capabilities.notifications || !config.notifications) {
      throw capabilityUnavailable("notifications", "notifications");
    }
    return config.notifications;
  }
}

interface RealtimeTokenResponse {
  token: string;
  expiresAt: string;
  refreshAfter: string;
  websocketPath: string;
  appId: string;
  environment: "production" | "dev";
  devSessionId?: string;
}

interface RealtimeTopicEntry {
  readonly topic: string;
  channel: string;
  readonly handlers: Set<{
    fn: (message: OpenCloudRealtimeMessage) => void;
    onStateChange?: ((state: OpenCloudRealtimeState) => void) | undefined;
    onRecoveryGap?: (() => void) | undefined;
  }>;
  readonly presenceHandlers: Set<(event: OpenCloudRealtimePresenceEvent) => void>;
  subscribed: boolean;
  epoch: string | undefined;
  offset: number | undefined;
  lastSeenOffset: number | undefined;
  subscribePromise: Promise<void> | undefined;
  bufferedPushes: Array<{ offset?: number; data?: { event?: unknown; payload?: unknown } }>;
  presenceHolds: number;
}

interface PendingRealtimeCommand {
  resolve: (message: Record<string, unknown>) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

const REALTIME_MAX_PAYLOAD_BYTES = 49_152;
const REALTIME_COMMAND_TIMEOUT_MS = 10_000;

function parseRealtimePresenceClient(raw: unknown): OpenCloudRealtimePresenceClient | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const clientId = typeof record.client === "string" ? record.client : "";
  const userId = typeof record.user === "string" ? record.user : "";
  if (!clientId) return null;
  const info =
    record.conn_info && typeof record.conn_info === "object" && !Array.isArray(record.conn_info)
      ? (record.conn_info as Record<string, unknown>)
      : record.chan_info && typeof record.chan_info === "object" && !Array.isArray(record.chan_info)
        ? (record.chan_info as Record<string, unknown>)
        : undefined;
  return info ? { clientId, userId, info } : { clientId, userId };
}

function parseRealtimeTokenResponse(value: unknown): RealtimeTokenResponse {
  const input = object(value, "realtime");
  const environment = input.environment;
  if (environment !== "production" && environment !== "dev") {
    throw invalidResponse("Invalid OpenCloud response field: environment", "realtime");
  }
  return {
    token: string(input.token, "token"),
    expiresAt: iso(input.expiresAt, "expiresAt"),
    refreshAfter: iso(input.refreshAfter, "refreshAfter"),
    websocketPath: string(input.websocketPath, "websocketPath"),
    appId: string(input.appId, "appId"),
    environment,
    ...(typeof input.devSessionId === "string" ? { devSessionId: input.devSessionId } : {}),
  };
}

class RealtimeClient {
  private readonly topics = new Map<string, RealtimeTopicEntry>();
  private readonly pendingEntries = new Map<string, Promise<RealtimeTopicEntry>>();
  private readonly channelToTopic = new Map<string, string>();
  private readonly pending = new Map<number, PendingRealtimeCommand>();
  private socket: WebSocket | undefined;
  private socketConnected = false;
  private connectPromise: Promise<void> | undefined;
  private cancelHandshake: ((error: unknown) => void) | undefined;
  private connectionGeneration = 0;
  private refreshPromise: Promise<void> | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private resubscribeTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectAttempt = 0;
  private resubscribeAttempt = 0;
  private nextId = 0;
  private lastToken: RealtimeTokenResponse | undefined;
  private state: OpenCloudRealtimeState = "disconnected";
  private lifecycleInstalled = false;
  private disposed = false;

  constructor(private readonly runtime: RuntimeCore) {}

  async subscribe(
    topic: string,
    handler: (message: OpenCloudRealtimeMessage) => void,
    options?: OpenCloudRealtimeSubscribeOptions,
  ): Promise<() => void> {
    this.assertTopic(topic);
    this.disposed = false;
    this.installLifecycle();
    const entry = await this.getOrCreateEntry(topic);
    let notifiedConnected = false;
    const onStateChange = options?.onStateChange
      ? (next: OpenCloudRealtimeState) => {
          if (next === "connected") notifiedConnected = true;
          options.onStateChange!(next);
        }
      : undefined;
    const registration = {
      fn: handler,
      onStateChange,
      onRecoveryGap: options?.onRecoveryGap,
    };
    entry.handlers.add(registration);
    if (this.socketConnected && entry.subscribed) {
      onStateChange?.("connected");
    }
    try {
      await this.ensureTopicSubscribed(entry);
    } catch (cause) {
      entry.handlers.delete(registration);
      this.cleanupTopicIfEmpty(entry);
      throw cause;
    }
    if (!notifiedConnected && this.socketConnected && entry.subscribed) {
      onStateChange?.("connected");
    }
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      entry.handlers.delete(registration);
      this.cleanupTopicIfEmpty(entry);
    };
  }

  async publish(
    topic: string,
    event: string,
    payload: unknown,
    options?: OpenCloudRealtimePublishOptions,
  ): Promise<void> {
    this.assertTopic(topic);
    if (!EVENT_NAME.test(event)) {
      throw invalidArgument("OpenCloud Realtime event is invalid", "realtime");
    }
    const config = await this.runtime.config();
    if (!config.capabilities.realtime) {
      throw capabilityUnavailable("realtime", "realtime");
    }
    const value = payload === undefined ? null : payload;
    let body: string;
    try {
      body = JSON.stringify({
        topic,
        event,
        payload: value,
        ...(options?.ephemeral ? { ephemeral: true } : {}),
      });
    } catch {
      throw invalidArgument("OpenCloud Realtime payload must be JSON-serializable", "realtime");
    }
    if (new TextEncoder().encode(JSON.stringify(value)).byteLength > REALTIME_MAX_PAYLOAD_BYTES) {
      throw invalidArgument("OpenCloud Realtime payload must be 48 KiB or smaller", "realtime");
    }
    const response = await this.runtime.hostRequest(
      "/_opencloud/realtime/publish",
      {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        body,
      },
      "realtime",
    );
    await requireOk(response, "realtime");
  }

  async presence(topic: string): Promise<OpenCloudRealtimePresenceClient[]> {
    this.assertTopic(topic);
    this.disposed = false;
    this.installLifecycle();
    const entry = await this.getOrCreateEntry(topic);
    entry.presenceHolds += 1;
    try {
      await this.ensureTopicSubscribed(entry);
      const reply = await this.sendCommand({ presence: { channel: entry.channel } });
      if (reply.error) {
        const err = reply.error as { message?: unknown };
        throw new OpenCloudError(
          typeof err.message === "string" ? err.message : "Realtime presence failed",
          { code: "REALTIME_PRESENCE_FAILED", surface: "realtime" },
        );
      }
      const presenceObj = reply.presence as
        | { presence?: Record<string, unknown> }
        | undefined;
      const clients = presenceObj?.presence ?? {};
      const result: OpenCloudRealtimePresenceClient[] = [];
      for (const rawClient of Object.values(clients)) {
        const parsed = parseRealtimePresenceClient(rawClient);
        if (parsed) result.push(parsed);
      }
      return result;
    } finally {
      entry.presenceHolds -= 1;
      this.cleanupTopicIfEmpty(entry);
    }
  }

  async subscribePresence(
    topic: string,
    handler: (event: OpenCloudRealtimePresenceEvent) => void,
  ): Promise<() => void> {
    this.assertTopic(topic);
    this.disposed = false;
    this.installLifecycle();
    const entry = await this.getOrCreateEntry(topic);
    entry.presenceHandlers.add(handler);
    try {
      await this.ensureTopicSubscribed(entry);
    } catch (cause) {
      entry.presenceHandlers.delete(handler);
      this.cleanupTopicIfEmpty(entry);
      throw cause;
    }
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      entry.presenceHandlers.delete(handler);
      this.cleanupTopicIfEmpty(entry);
    };
  }

  dispose(): void {
    this.disposed = true;
    this.connectionGeneration += 1;
    this.clearTimers();
    const closedErr = new OpenCloudError("OpenCloud Realtime client was disposed", {
      code: "SUBSCRIPTION_CLOSED",
      surface: "realtime",
    });
    const cancel = this.cancelHandshake;
    this.cancelHandshake = undefined;
    cancel?.(closedErr);
    this.rejectAllPending(closedErr);
    this.topics.clear();
    this.pendingEntries.clear();
    this.channelToTopic.clear();
    this.connectPromise = undefined;
    this.refreshPromise = undefined;
    this.lastToken = undefined;
    this.socketConnected = false;
    if (this.socket) {
      const ws = this.socket;
      this.socket = undefined;
      this.safeCloseSocket(ws, 1000, "client disposed");
    }
    this.setState("disconnected");
  }

  private safeCloseSocket(ws: WebSocket, code: number, reason: string): void {
    const validCode = code === 1000 || (code >= 3000 && code <= 4999) ? code : 4001;
    try {
      ws.close(validCode, reason);
    } catch {
      try {
        ws.close();
      } catch {}
    }
  }

  private assertTopic(topic: string): void {
    if (!REALTIME_NAME.test(topic)) {
      throw invalidArgument("OpenCloud Realtime topic is invalid", "realtime");
    }
  }

  private setState(next: OpenCloudRealtimeState): void {
    if (this.state === next) return;
    this.state = next;
    for (const entry of this.topics.values()) {
      for (const reg of entry.handlers) {
        reg.onStateChange?.(next);
      }
    }
  }

  private getOrCreateEntry(topic: string): Promise<RealtimeTopicEntry> {
    const existing = this.topics.get(topic);
    if (existing) return Promise.resolve(existing);
    const inflight = this.pendingEntries.get(topic);
    if (inflight) return inflight;
    const creation = this.runtime
      .config()
      .then((config) => {
        if (!config.capabilities.realtime) {
          throw capabilityUnavailable("realtime", "realtime");
        }
        const already = this.topics.get(topic);
        if (already) return already;
        const channel =
          config.environment === "dev" && config.devSessionId
            ? `app_dev:${config.appId}:${config.devSessionId}:${topic}`
            : `app_prod:${config.appId}:${topic}`;
        const entry: RealtimeTopicEntry = {
          topic,
          channel,
          handlers: new Set(),
          presenceHandlers: new Set(),
          subscribed: false,
          epoch: undefined,
          offset: undefined,
          lastSeenOffset: undefined,
          subscribePromise: undefined,
          bufferedPushes: [],
          presenceHolds: 0,
        };
        this.topics.set(topic, entry);
        this.channelToTopic.set(channel, topic);
        return entry;
      })
      .finally(() => {
        if (this.pendingEntries.get(topic) === creation) {
          this.pendingEntries.delete(topic);
        }
      });
    this.pendingEntries.set(topic, creation);
    return creation;
  }

  private cleanupTopicIfEmpty(entry: RealtimeTopicEntry): void {
    if (entry.handlers.size > 0 || entry.presenceHandlers.size > 0 || entry.presenceHolds > 0) return;
    if (this.topics.get(entry.topic) !== entry) return;
    this.topics.delete(entry.topic);
    this.channelToTopic.delete(entry.channel);
    entry.bufferedPushes.length = 0;
    if (entry.subscribed && this.socketConnected) {
      entry.subscribed = false;
      void this.sendCommand({ unsubscribe: { channel: entry.channel } }).catch(() => {});
    }
    if (this.topics.size === 0) {
      this.clearTimers();
      this.socketConnected = false;
      this.connectPromise = undefined;
      if (this.socket) {
        const ws = this.socket;
        this.socket = undefined;
        ws.close(1000, "no active subscriptions");
      }
      this.setState("disconnected");
    }
  }

  private async fetchToken(continuationToken?: string): Promise<RealtimeTokenResponse> {
    const config = await this.runtime.config();
    if (!config.capabilities.realtime) {
      throw capabilityUnavailable("realtime", "realtime");
    }
    const headers: Record<string, string> = { accept: "application/json" };
    if (continuationToken) {
      headers["x-opencloud-realtime-continuation"] = continuationToken;
    }
    const response = await this.runtime.hostRequest(
      "/_opencloud/realtime/token",
      { cache: "no-store", headers },
      "realtime",
    );
    if (response.status === 401) {
      throw new OpenCloudError("An OpenCloud user session is required", {
        code: "AUTH_REQUIRED",
        surface: "realtime",
        status: 401,
      });
    }
    await requireOk(response, "realtime");
    const token = parseRealtimeTokenResponse(await response.json());
    this.lastToken = token;
    return token;
  }

  private ensureConnected(reconnecting = false): Promise<void> {
    if (this.socketConnected && this.socket?.readyState === 1) {
      return Promise.resolve();
    }
    if (this.connectPromise) return this.connectPromise;
    this.setState(reconnecting ? "reconnecting" : "connecting");
    const attempt = this.openSocket()
      .then(() => {
        if (this.connectPromise === attempt && !this.socketConnected) {
          this.connectPromise = undefined;
        }
      })
      .catch((cause) => {
        if (this.connectPromise === attempt) {
          this.socketConnected = false;
          this.connectPromise = undefined;
        }
        throw cause;
      });
    this.connectPromise = attempt;
    return attempt;
  }

  private async openSocket(): Promise<void> {
    const gen = ++this.connectionGeneration;
    const assertActive = () => {
      if (this.disposed || gen !== this.connectionGeneration || this.topics.size === 0) {
        throw new OpenCloudError("OpenCloud Realtime client was disposed", {
          code: "SUBSCRIPTION_CLOSED",
          surface: "realtime",
        });
      }
    };
    const config = await this.runtime.config();
    assertActive();
    if (!config.capabilities.realtime) {
      throw capabilityUnavailable("realtime", "realtime");
    }
    if (typeof globalThis.WebSocket !== "function") {
      throw capabilityUnavailable("realtime", "realtime");
    }
    const tokenInfo = await this.fetchToken(this.lastToken?.token);
    assertActive();

    const target = new URL(config.runtimeOrigin);
    target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
    target.pathname = tokenInfo.websocketPath || "/_opencloud/realtime/connection/websocket";
    target.search = "";

    const socket = new globalThis.WebSocket(target);
    this.socket = socket;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        if (this.cancelHandshake === fail) this.cancelHandshake = undefined;
        reject(error);
      };
      this.cancelHandshake = fail;
      socket.addEventListener("open", () => {
        if (socket !== this.socket || gen !== this.connectionGeneration || this.disposed) {
          fail(new OpenCloudError("Realtime socket replaced", { code: "SUBSCRIPTION_CLOSED", surface: "realtime" }));
          return;
        }
        void this.sendCommandOnSocket(socket, { connect: { token: tokenInfo.token } })
          .then((reply) => {
            if (reply.error) {
              const err = reply.error as { message?: unknown };
              this.safeCloseSocket(socket, 4001, "connect denied");
              fail(
                new OpenCloudError(
                  typeof err.message === "string" ? err.message : "Realtime connect denied",
                  { code: "AUTH_REQUIRED", surface: "realtime", status: 401 },
                ),
              );
              return;
            }
            if (socket !== this.socket || gen !== this.connectionGeneration || this.disposed) {
              fail(new OpenCloudError("Realtime socket closed", { code: "SUBSCRIPTION_CLOSED", surface: "realtime" }));
              return;
            }
            settled = true;
            if (this.cancelHandshake === fail) this.cancelHandshake = undefined;
            this.socketConnected = true;
            this.reconnectAttempt = 0;
            this.scheduleRefresh(tokenInfo);
            resolve();
          })
          .catch(fail);
      });
      socket.addEventListener("message", (event) => {
        if (gen !== this.connectionGeneration) return;
        this.handleMessage(socket, event.data);
      });
      socket.addEventListener("error", () => {
        if (socket === this.socket && gen === this.connectionGeneration) {
          this.safeCloseSocket(socket, 1000, "socket error");
        }
      });
      socket.addEventListener("close", () => {
        if (socket !== this.socket || gen !== this.connectionGeneration) return;
        this.socket = undefined;
        this.socketConnected = false;
        this.connectPromise = undefined;
        this.stopRefreshTimer();
        if (this.resubscribeTimer !== undefined) {
          clearTimeout(this.resubscribeTimer);
          this.resubscribeTimer = undefined;
        }
        for (const entry of this.topics.values()) {
          entry.subscribed = false;
          entry.subscribePromise = undefined;
          entry.bufferedPushes.length = 0;
        }
        const closeErr = new OpenCloudError("Realtime connection closed", {
          code: "CONNECTION_CLOSED",
          surface: "realtime",
          retryable: true,
        });
        this.rejectAllPending(closeErr);
        fail(closeErr);
        if (!this.disposed && this.topics.size > 0) {
          this.scheduleReconnect();
        } else {
          this.setState("disconnected");
        }
      });
    });
  }

  private async ensureTopicSubscribed(entry: RealtimeTopicEntry): Promise<void> {
    await this.ensureConnected(false);
    if (this.topics.get(entry.topic) !== entry) {
      throw new OpenCloudError("OpenCloud Realtime subscription is closed", {
        code: "SUBSCRIPTION_CLOSED",
        surface: "realtime",
      });
    }
    if (entry.subscribed) return;
    if (!entry.subscribePromise) {
      const wasRecovering = Boolean(entry.epoch && entry.offset !== undefined);
      const subPayload: Record<string, unknown> = { channel: entry.channel };
      if (wasRecovering) {
        subPayload.recover = true;
        subPayload.epoch = entry.epoch;
        subPayload.offset = entry.offset;
      }
      entry.subscribePromise = this.sendCommand({ subscribe: subPayload })
        .then((reply) => {
          if (reply.error) {
            const err = reply.error as { message?: unknown; temporary?: unknown };
            throw new OpenCloudError(
              typeof err.message === "string" ? err.message : "Realtime subscribe denied",
              {
                code: "REALTIME_SUBSCRIBE_DENIED",
                surface: "realtime",
                status: err.temporary === true ? 503 : 403,
                retryable: err.temporary === true,
              },
            );
          }
          if (this.topics.get(entry.topic) !== entry) {
            void this.sendCommand({ unsubscribe: { channel: entry.channel } }).catch(() => {});
            return;
          }
          const sub = (reply.subscribe ?? {}) as {
            epoch?: string;
            offset?: number;
            recovered?: boolean;
            publications?: Array<{ offset?: number; data?: { event?: unknown; payload?: unknown } }>;
          };
          const previousEpoch = entry.epoch;
          const nextEpoch = typeof sub.epoch === "string" ? sub.epoch : undefined;
          const epochChanged =
            previousEpoch !== undefined && nextEpoch !== undefined && nextEpoch !== previousEpoch;
          const nextOffset =
            typeof sub.offset === "number"
              ? sub.offset
              : nextEpoch !== undefined
                ? 0
                : undefined;
          const recoveryFailed = wasRecovering && sub.recovered !== true;
          if (nextEpoch !== undefined) entry.epoch = nextEpoch;
          if (nextOffset !== undefined) entry.offset = nextOffset;
          if (epochChanged || (recoveryFailed && nextEpoch === undefined)) {
            entry.lastSeenOffset = undefined;
          }
          entry.subscribed = true;
          if (recoveryFailed) {
            for (const reg of entry.handlers) reg.onRecoveryGap?.();
          }
          const hasPublications = Array.isArray(sub.publications) && sub.publications.length > 0;
          if (hasPublications) {
            for (const pub of sub.publications!) {
              this.deliverPublication(entry, pub);
            }
          } else if (nextOffset !== undefined) {
            entry.lastSeenOffset = nextOffset;
            entry.offset = nextOffset;
          }
          if (entry.bufferedPushes.length > 0) {
            const queued = entry.bufferedPushes.splice(0);
            for (const pub of queued) {
              this.deliverPublication(entry, pub);
            }
          }
          if (this.socketConnected && this.allTopicsSubscribed()) {
            this.resubscribeAttempt = 0;
            this.setState("connected");
          }
        })
        .finally(() => {
          entry.bufferedPushes.length = 0;
          entry.subscribePromise = undefined;
        });
    }
    return entry.subscribePromise;
  }

  private deliverPublication(
    entry: RealtimeTopicEntry,
    pub: { offset?: number; data?: { event?: unknown; payload?: unknown } },
  ): void {
    if (typeof pub.offset === "number") {
      if (entry.lastSeenOffset !== undefined && pub.offset <= entry.lastSeenOffset) {
        return;
      }
      entry.lastSeenOffset = pub.offset;
      entry.offset = pub.offset;
    }
    const eventName = pub.data?.event;
    if (typeof eventName !== "string") return;
    const msg: OpenCloudRealtimeMessage = {
      event: eventName,
      payload: pub.data?.payload ?? null,
    };
    for (const reg of entry.handlers) reg.fn(msg);
  }

  private handleMessage(socket: WebSocket, source: unknown): void {
    if (socket !== this.socket) return;
    const text =
      typeof source === "string"
        ? source
        : source instanceof ArrayBuffer
          ? new TextDecoder().decode(source)
          : String(source);
    const lines = text.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (Object.keys(msg).length === 0) {
        if (socket.readyState === 1) socket.send("{}");
        continue;
      }
      if (typeof msg.id === "number") {
        const waiter = this.pending.get(msg.id);
        if (waiter) {
          this.pending.delete(msg.id);
          clearTimeout(waiter.timer);
          waiter.resolve(msg);
        }
        continue;
      }
      const push = msg.push as
        | {
            channel?: string;
            pub?: { offset?: number; data?: { event?: unknown; payload?: unknown } };
            join?: { info?: unknown };
            leave?: { info?: unknown };
          }
        | undefined;
      if (!push?.channel) continue;
      const topic = this.channelToTopic.get(push.channel);
      if (!topic) continue;
      const entry = this.topics.get(topic);
      if (!entry) continue;
      if (push.pub) {
        if (!entry.subscribed && entry.subscribePromise !== undefined) {
          entry.bufferedPushes.push(push.pub);
        } else {
          this.deliverPublication(entry, push.pub);
        }
      } else if (push.join) {
        const client = parseRealtimePresenceClient(push.join.info);
        if (client) {
          for (const h of entry.presenceHandlers) h({ type: "join", client });
        }
      } else if (push.leave) {
        const client = parseRealtimePresenceClient(push.leave.info);
        if (client) {
          for (const h of entry.presenceHandlers) h({ type: "leave", client });
        }
      }
    }
  }

  private sendCommand(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.socket || !this.socketConnected || this.socket.readyState !== 1) {
      return Promise.reject(
        new OpenCloudError("Realtime socket is not connected", {
          code: "CONNECTION_CLOSED",
          surface: "realtime",
          retryable: true,
        }),
      );
    }
    return this.sendCommandOnSocket(this.socket, payload);
  }

  private sendCommandOnSocket(
    socket: WebSocket,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new OpenCloudError("Realtime command timed out", {
            code: "TIMEOUT",
            surface: "realtime",
            retryable: true,
          }),
        );
      }, REALTIME_COMMAND_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ id, ...payload }));
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  private scheduleRefresh(tokenInfo: RealtimeTokenResponse): void {
    this.stopRefreshTimer();
    const delay = Math.max(1_000, Date.parse(tokenInfo.refreshAfter) - Date.now());
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      void this.refreshConnectionToken();
    }, delay);
  }

  private refreshConnectionToken(): Promise<void> {
    if (this.disposed || !this.socketConnected || this.topics.size === 0) {
      return Promise.resolve();
    }
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = (async () => {
      try {
        const nextToken = await this.fetchToken(this.lastToken?.token);
        if (this.disposed || !this.socketConnected) return;
        const reply = await this.sendCommand({ refresh: { token: nextToken.token } });
        if (reply.error) {
          this.stopRefreshTimer();
          if (this.socket) this.safeCloseSocket(this.socket, 4001, "refresh denied");
          return;
        }
        this.scheduleRefresh(nextToken);
      } catch (error) {
        if (
          error instanceof OpenCloudError &&
          (error.status === 401 || error.status === 403)
        ) {
          this.stopRefreshTimer();
          if (this.socket) this.safeCloseSocket(this.socket, 4001, "refresh denied");
          return;
        }
        // Retry shortly via reconnect if socket closes or refresh fails transiently.
        if (!this.disposed && this.socketConnected && this.topics.size > 0) {
          this.refreshTimer = setTimeout(() => {
            this.refreshTimer = undefined;
            void this.refreshConnectionToken();
          }, 2_000);
        }
      } finally {
        this.refreshPromise = undefined;
      }
    })();
    return this.refreshPromise;
  }

  private allTopicsSubscribed(): boolean {
    for (const entry of this.topics.values()) {
      if (!entry.subscribed) return false;
    }
    return true;
  }

  private async restoreSubscriptions(): Promise<void> {
    if (this.disposed || !this.socketConnected || this.topics.size === 0) return;
    let hadTransientFailure = false;
    for (const entry of [...this.topics.values()]) {
      if (entry.subscribed || this.topics.get(entry.topic) !== entry) continue;
      try {
        await this.ensureTopicSubscribed(entry);
      } catch (error) {
        if (
          error instanceof OpenCloudError &&
          error.code === "REALTIME_SUBSCRIBE_DENIED" &&
          !error.retryable
        ) {
          const handlers = [...entry.handlers];
          this.topics.delete(entry.topic);
          this.channelToTopic.delete(entry.channel);
          for (const reg of handlers) {
            reg.onStateChange?.("disconnected");
            reg.onRecoveryGap?.();
          }
        } else {
          hadTransientFailure = true;
        }
      }
    }
    if (this.disposed || !this.socketConnected) return;
    if (this.topics.size === 0) {
      this.cleanupDisconnectedSocketIfEmpty();
      return;
    }
    if (hadTransientFailure || !this.allTopicsSubscribed()) {
      this.setState("reconnecting");
      this.scheduleResubscribe();
    } else {
      this.resubscribeAttempt = 0;
      this.setState("connected");
    }
  }

  private cleanupDisconnectedSocketIfEmpty(): void {
    if (this.topics.size > 0) return;
    this.clearTimers();
    this.socketConnected = false;
    this.connectPromise = undefined;
    if (this.socket) {
      const ws = this.socket;
      this.socket = undefined;
      ws.close(1000, "no active subscriptions");
    }
    this.setState("disconnected");
  }

  private scheduleResubscribe(): void {
    if (this.disposed || this.resubscribeTimer || !this.socketConnected || this.topics.size === 0) return;
    const base = Math.min(10_000, 500 * 2 ** this.resubscribeAttempt);
    const jitter = Math.floor(Math.random() * Math.min(500, base * 0.25));
    this.resubscribeAttempt += 1;
    this.resubscribeTimer = setTimeout(() => {
      this.resubscribeTimer = undefined;
      void this.restoreSubscriptions();
    }, base + jitter);
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer || this.topics.size === 0) return;
    this.setState("reconnecting");
    const base = Math.min(10_000, 500 * 2 ** this.reconnectAttempt);
    const jitter = Math.floor(Math.random() * Math.min(500, base * 0.25));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (this.disposed || this.topics.size === 0) return;
      void this.ensureConnected(true)
        .then(() => this.restoreSubscriptions())
        .catch(() => {
          this.scheduleReconnect();
        });
    }, base + jitter);
  }

  private rejectAllPending(error: unknown): void {
    for (const [, waiter] of this.pending) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.pending.clear();
  }

  private stopRefreshTimer(): void {
    if (this.refreshTimer !== undefined) clearTimeout(this.refreshTimer);
    this.refreshTimer = undefined;
  }

  private clearTimers(): void {
    this.stopRefreshTimer();
    if (this.reconnectTimer !== undefined) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    if (this.resubscribeTimer !== undefined) clearTimeout(this.resubscribeTimer);
    this.resubscribeTimer = undefined;
  }

  private installLifecycle(): void {
    if (this.lifecycleInstalled || typeof globalThis.addEventListener !== "function") return;
    this.lifecycleInstalled = true;
    globalThis.addEventListener("pagehide", () => this.dispose(), { once: true });
    if (typeof globalThis.document?.addEventListener === "function") {
      globalThis.document.addEventListener("visibilitychange", () => {
        if (this.disposed || this.topics.size === 0) return;
        if (globalThis.document.visibilityState !== "visible") return;
        if (!this.socketConnected) {
          if (this.reconnectTimer !== undefined) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = undefined;
          }
          void this.ensureConnected(true)
            .then(() => this.restoreSubscriptions())
            .catch(() => this.scheduleReconnect());
        } else if (
          this.lastToken &&
          Date.now() >= Date.parse(this.lastToken.refreshAfter)
        ) {
          void this.refreshConnectionToken();
        }
      });
    }
  }
}

function parseTelemetrySummary(value: unknown): OpenCloudTelemetrySummary {
  const input = object(value, "telemetry");
  const activity = object(input.activity, "activity");
  const window = object(activity.window, "activity.window");
  const freshness = object(activity.telemetry, "activity.telemetry");
  const status = freshness.status;
  if (status !== "available" && status !== "unavailable") {
    throw invalidResponse("Invalid OpenCloud response field: activity.telemetry.status", "telemetry");
  }
  const rawSurfaces = object(activity.surfaces, "activity.surfaces");
  const surfaces = {} as Record<OpenCloudTelemetrySurface, OpenCloudTelemetrySurfaceActivity>;
  for (const surface of ["page", "rest", "storage", "realtime", "function", "cron"] as const) {
    const raw = object(rawSurfaces[surface], `activity.surfaces.${surface}`);
    surfaces[surface] = {
      lastActivityAt: raw.lastActivityAt === null ? null : iso(raw.lastActivityAt, `${surface}.lastActivityAt`),
      requests24h: integer(raw.requests24h, `${surface}.requests24h`),
      errors24h: integer(raw.errors24h, `${surface}.errors24h`),
      lastStatus: raw.lastStatus === null ? null : integer(raw.lastStatus, `${surface}.lastStatus`),
    };
  }
  let usage: OpenCloudTelemetryRollup | null = null;
  if (input.usage !== null) {
    const raw = object(input.usage, "usage");
    usage = {
      windowStart: iso(raw.windowStart, "usage.windowStart"),
      windowEnd: iso(raw.windowEnd, "usage.windowEnd"),
      calculationVersion: string(raw.calculationVersion, "usage.calculationVersion"),
      completeness: string(raw.completeness, "usage.completeness") as OpenCloudTelemetryRollup["completeness"],
      metrics: object(raw.metrics, "usage.metrics"),
      createdAt: iso(raw.createdAt, "usage.createdAt"),
    };
  }
  return {
    appId: string(input.appId, "appId"),
    asOf: iso(input.asOf, "asOf"),
    usage,
    activity: {
      window: {
        from: iso(window.from, "activity.window.from"),
        to: iso(window.to, "activity.window.to"),
        seconds: number(window.seconds, "activity.window.seconds"),
      },
      telemetry: {
        status,
        latestIngestedAt: freshness.latestIngestedAt === null ? null : iso(freshness.latestIngestedAt, "activity.telemetry.latestIngestedAt"),
        ingestionLagSeconds: freshness.ingestionLagSeconds === null ? null : number(freshness.ingestionLagSeconds, "activity.telemetry.ingestionLagSeconds"),
        sampledEntries: integer(freshness.sampledEntries, "activity.telemetry.sampledEntries"),
        truncated: bool(freshness.truncated, "activity.telemetry.truncated"),
      },
      surfaces,
    },
  };
}

class TelemetryClient {
  constructor(private readonly runtime: RuntimeCore) {}

  async summary(): Promise<OpenCloudTelemetrySummary> {
    const config = await this.runtime.config();
    if (!config.capabilities.telemetry) {
      throw capabilityUnavailable("telemetry", "telemetry");
    }
    const response = await this.runtime.hostRequest(
      "/_opencloud/telemetry/summary",
      { headers: { accept: "application/json" } },
      "telemetry",
    );
    await requireOk(response, "telemetry");
    return parseTelemetrySummary(await response.json());
  }

  increment(
    name: string,
    value = 1,
    options: OpenCloudMetricWriteOptions = {},
  ): Promise<OpenCloudMetricWriteResult> {
    if (!Number.isFinite(value) || value < 0) {
      throw invalidArgument("OpenCloud counter increments must be finite and non-negative", "telemetry");
    }
    return this.write(name, value, options);
  }

  gauge(
    name: string,
    value: number,
    options: OpenCloudMetricWriteOptions = {},
  ): Promise<OpenCloudMetricWriteResult> {
    if (!Number.isFinite(value)) {
      throw invalidArgument("OpenCloud gauge values must be finite", "telemetry");
    }
    return this.write(name, value, options);
  }

  private async write(
    name: string,
    value: number,
    options: OpenCloudMetricWriteOptions,
  ): Promise<OpenCloudMetricWriteResult> {
    const config = await this.runtime.config();
    if (!config.capabilities.telemetry) {
      throw capabilityUnavailable("telemetry", "telemetry");
    }
    const idempotencyKey = operationUuid("telemetry");
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await this.runtime.hostRequest(
          "/_opencloud/telemetry/metrics",
          {
            method: "POST",
            headers: { accept: "application/json", "content-type": "application/json" },
            body: JSON.stringify({
              measurements: [{
                name,
                value,
                dimensions: options.dimensions ?? {},
                idempotencyKey,
              }],
            }),
          },
          "telemetry",
        );
        await requireOk(response, "telemetry");
        const result = object(await response.json(), "metric result");
        return {
          accepted: integer(result.accepted, "accepted"),
          duplicates: integer(result.duplicates, "duplicates"),
          recordedAt: iso(result.recordedAt, "recordedAt"),
        };
      } catch (error) {
        if (
          attempt === 0 &&
          error instanceof OpenCloudError &&
          error.retryable
        ) {
          continue;
        }
        throw error;
      }
    }
    throw invalidResponse("OpenCloud telemetry retry ended unexpectedly", "telemetry");
  }
}

class OpenCloudClientImplementation implements OpenCloudClient {
  readonly app: AppClient;
  readonly auth: AuthClient;
  readonly data: DataClient;
  readonly files: FilesClient;
  readonly functions: FunctionsClient;
  readonly notifications: NotificationsClient;
  readonly realtime: RealtimeClient;
  readonly telemetry: TelemetryClient;
  private readonly runtime = new RuntimeCore();

  constructor() {
    this.app = new AppClient(this.runtime);
    this.auth = new AuthClient(this.runtime);
    this.data = new DataClient(this.runtime);
    this.files = new FilesClient(this.runtime, this.data);
    this.functions = new FunctionsClient(this.runtime);
    this.notifications = new NotificationsClient(this.runtime);
    this.realtime = new RealtimeClient(this.runtime);
    this.telemetry = new TelemetryClient(this.runtime);
  }

  /** Close subscriptions and clear cached runtime/session state. */
  dispose(): void {
    this.realtime.dispose();
    this.runtime.reset();
  }
}

/** The same-origin, deployment-pinned OpenCloud client for this app. */
export const opencloud: OpenCloudClient = new OpenCloudClientImplementation();
