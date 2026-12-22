import { z } from "zod";
import { dataSearchDeclarationsSchema } from "./data-search.js";
import { CronExpressionParser } from "cron-parser";
import { agentTaskDefinitionSchema } from "./agent-tasks.js";
import {
  authoredContainerDefinitionsSchema,
  containerDefinitionsSchema,
  containerDeployStrategySchema,
  containerNameSchema,
} from "./containers.js";
import {
  manifestStorageSchema,
  normalizeManifestStorageS3,
  S3_AWS_ENVIRONMENT_NAMES,
} from "./object-storage.js";
import { appRoutesSchema, compileAppRoutes, matchAppRoute, parseAppRouteRequest, AppRouteError } from "./app-routes.js";
import {
  alertAggregationSchema,
  alertOperatorSchema,
  alertRuleIdSchema,
  alertSeveritySchema,
  alertWindowSchema,
  customMetricNameSchema,
  manifestAlertRuleSchema,
} from "./api-core.js";
import {
  builtInIntegrationDefinitionSchema,
  customIntegrationDefinitionSchema,
  integrationAccountSchema,
  integrationCapabilitySchema,
  integrationCardinalitySchema,
  integrationDefinitionSchema,
  integrationEventsSchema,
  integrationProviderSchema,
  providedIntegrationSchema,
} from "./integration-manifest.js";

export {
  alertAggregationSchema,
  alertOperatorSchema,
  alertRuleIdSchema,
  alertSeveritySchema,
  alertWindowSchema,
  customMetricNameSchema,
  manifestAlertRuleSchema,
} from "./api-core.js";
export {
  builtInIntegrationDefinitionSchema,
  customIntegrationDefinitionSchema,
  integrationAccountSchema,
  integrationCapabilitySchema,
  integrationCardinalitySchema,
  integrationDefinitionSchema,
  integrationEventsSchema,
  integrationProviderSchema,
  providedIntegrationSchema,
};
export {
  customIntegrationCapabilitySchema,
  customIntegrationCredentialNameSchema,
  customIntegrationEventTypeSchema,
  customIntegrationNameSchema,
  customIntegrationOperationNameSchema,
  providedIntegrationAuthorizationSchema,
  providedIntegrationCapabilitySchema,
  providedIntegrationCredentialSchema,
  providedIntegrationEventSchema,
  providedIntegrationOperationSchema,
  providedIntegrationSyncSchema,
  type BuiltInIntegrationDefinition,
  type CustomIntegrationDefinition,
  type ProvidedIntegration,
  type ProvidedIntegrationAuthorization,
  type ProvidedIntegrationCredential,
  type ProvidedIntegrationEvent,
  type ProvidedIntegrationOperation,
} from "./integration-manifest.js";

const relativePath = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (value) => !value.startsWith("/") && !value.includes("\\"),
    "path must be relative and use forward slashes",
  )
  .refine(
    (value) => value.split("/").every((part) => part !== ".." && part !== ""),
    "path must not traverse outside the bundle",
  );

const sameOriginAbsolutePath = z
  .string()
  .min(1)
  .max(2_048)
  .refine(
    (value) =>
      value.startsWith("/") &&
      !value.startsWith("//") &&
      !value.includes("\\") &&
      !/[\u0000-\u001f\u007f]/.test(value),
    "path must be a same-origin absolute path",
  );

const appHealthPath = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (value) => isAppOwnedHealthPath(value),
    "health path must be a same-origin app path outside the reserved /_opencloud namespace",
  );

function isAppOwnedHealthPath(value: string): boolean {
  const origin = "https://opencloud-app-health.invalid";
  try {
    const target = new URL(value, `${origin}/`);
    if (
      target.origin !== origin ||
      !value.startsWith("/") ||
      value.startsWith("//") ||
      value.includes("\\") ||
      target.hash ||
      /[\u0000-\u001f\u007f]/.test(value)
    ) {
      return false;
    }
    let pathname = target.pathname;
    for (let pass = 0; pass < 4; pass += 1) {
      const decoded = decodeURIComponent(pathname);
      if (decoded === pathname) break;
      pathname = decoded;
    }
    if (pathname.split("/").some((part) => part === "." || part === "..")) {
      return false;
    }
    const normalized = pathname.toLowerCase();
    return (
      normalized !== "/_opencloud" && !normalized.startsWith("/_opencloud/")
    );
  } catch {
    return false;
  }
}

const digest = z.string().regex(/^[a-f0-9]{64}$/, "expected a SHA-256 digest");

/** Exact immutable SDK artifacts installed by this platform release. */
const INSTALLED_SDK_VERSIONS = ["2.0.0", "2.1.0", "2.2.0", "2.3.0", "2.4.0", "2.5.0", "2.6.0", "2.7.0", "2.8.0", "2.9.0", "2.10.0"] as const;

export const sdkVersionSchema = z.enum(INSTALLED_SDK_VERSIONS, {
  error: "expected an installed SDK version: 2.0.0, 2.1.0, 2.2.0, 2.3.0, 2.4.0, 2.5.0, 2.6.0, 2.7.0, 2.8.0, 2.9.0, or 2.10.0",
});

/** The next occurrence of a manifest cron schedule after `after`. */
export function nextCronOccurrence(
  schedule: string,
  timezone: string | undefined,
  after: Date = new Date(),
): Date {
  return CronExpressionParser.parse(schedule, {
    tz: timezone ?? "Etc/UTC",
    currentDate: after,
  })
    .next()
    .toDate();
}

/** Installed SDK versions are ordered; each includes every earlier capability. */
export function sdkVersionAtLeast(
  version: (typeof INSTALLED_SDK_VERSIONS)[number],
  minimum: (typeof INSTALLED_SDK_VERSIONS)[number],
): boolean {
  return INSTALLED_SDK_VERSIONS.indexOf(version) >= INSTALLED_SDK_VERSIONS.indexOf(minimum);
}

/**
 * Functions that run only for an integration connection: the published
 * contract's operations, sync, webhook, and OAuth exchange and refresh.
 */
export function integrationContractFunctionNames(
  manifest: OpenCloudManifest,
): ReadonlySet<string> {
  const contract =
    manifest.schemaVersion === 3 ? manifest.provides?.integration : undefined;
  if (!contract) return new Set();
  const authorization = contract.authorization;
  return new Set([
    ...contract.operations.map((operation) => operation.function),
    ...(contract.sync ? [contract.sync.function] : []),
    ...(contract.webhook ? [contract.webhook.function] : []),
    ...(authorization.type === "oauth2"
      ? [authorization.exchange, ...(authorization.refresh ? [authorization.refresh] : [])]
      : []),
  ]);
}

export const migrationSchema = z
  .object({
    id: z.string().regex(/^[0-9]{4,14}_[a-z0-9][a-z0-9_-]*$/),
    file: relativePath,
    sha256: digest,
  })
  .strict();

export const functionAccessSchema = z.enum(["user", "public", "system"]);

/** Latest scheduled UTC instant at or before the clock, including the exact
 * minute boundary. Managed daily schedules retain their separate DST policy. */
export function latestCronOccurrence(expression: string, now: Date, timezone = "Etc/UTC"): Date {
  return CronExpressionParser.parse(expression, { currentDate: new Date(now.getTime() + 1), tz: timezone }).prev().toDate();
}

export const functionSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
    entrypoint: relativePath,
    access: functionAccessSchema.default("user"),
  })
  .strict();

export const cronSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
    schedule: z.string().min(5).max(100),
    timezone: z.string().min(1).max(100).refine(value => {
      try { new Intl.DateTimeFormat("en", { timeZone: value }).format(); return true; } catch { return false; }
    }, "expected an IANA timezone").optional(),
    function: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
    enabled: z.boolean().default(true),
  })
  .strict();

export const queueSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
    function: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
    concurrency: z.number().int().min(1).max(20).default(1),
    maxAttempts: z.number().int().min(1).max(10).default(3),
    retryDelaySeconds: z.number().int().min(1).max(3_600).default(5),
    retryBackoff: z.boolean().default(true),
    timeoutSeconds: z
      .number()
      .int()
      .min(1)
      .max(15 * 60)
      .default(15 * 60),
  })
  .strict();

export const filesAccessSchema = z.enum(["user", "app"]);

export const secretModeSchema = z.enum(["generated", "required", "optional"]);

const integrationNameSchema = z
  .string()
  .min(1)
  .max(63)
  .regex(
    /^[a-z][a-z0-9_]*$/,
    "integration names must use lowercase snake_case",
  );

const secretNameSchema = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]{0,127}$/)
  .refine(
    (name) => !name.startsWith("OPENCLOUD_") && !name.startsWith("SUPABASE_"),
    "secret uses a reserved OpenCloud runtime prefix",
  );

export const emailAddressSchema = z
  .object({
    name: z
      .string()
      .min(1)
      .max(30)
      .regex(
        /^[a-z][a-z0-9-]*$/,
        "email address names must be lowercase aliases",
      ),
    displayName: z.string().trim().min(1).max(120).optional(),
    replyTo: z.string().trim().max(320).pipe(z.email()).optional(),
    function: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,62}$/)
      .optional(),
  })
  .strict();

export const customMetricDimensionNameSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(
    /^[a-z][a-z0-9_]*$/,
    "metric dimension names must use lowercase snake_case",
  );

export const customMetricDimensionValueSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    "metric dimension values must be bounded identifiers",
  );

export const customMetricDefinitionSchema = z
  .object({
    name: customMetricNameSchema,
    type: z.enum(["counter", "gauge"]),
    unit: z
      .string()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_./%*-]*$/)
      .optional(),
    description: z.string().min(1).max(240).optional(),
    dimensions: z
      .record(
        customMetricDimensionNameSchema,
        z
          .object({
            values: z.array(customMetricDimensionValueSchema).min(1).max(20),
          })
          .strict(),
      )
      .refine((dimensions) => Object.keys(dimensions).length <= 3, {
        message: "custom metrics may declare at most three dimensions",
      })
      .default({}),
  })
  .strict();

export const deploymentVersionSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

const openCloudManifestFields = {
  data: z.object({ search: dataSearchDeclarationsSchema }).strict().optional(),
  frontend: z
    .object({
      directory: relativePath,
      spa: z.boolean().default(true),
      /**
       * OpenCloud builds the frontend during validation: a clean
       * `npm ci` in the app root, then `npm run <script>`, whose output is
       * `directory`. Uploaded files in `directory` are ignored.
       */
      build: z
        .object({
          script: z
            .string()
            .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$/),
        })
        .strict()
        .optional(),
    })
    .strict(),
  runtime: z
    .object({
      sdk: z
        .object({
          version: sdkVersionSchema,
        })
        .strict(),
    })
    .strict(),
  files: z
    .object({
      access: filesAccessSchema.default("user"),
      maxUploadBytes: z
        .number()
        .int()
        .min(1)
        .max(100 * 1024 * 1024)
        .default(50 * 1024 * 1024),
    })
    .strict()
    .optional(),
  migrations: z.array(migrationSchema).max(500).default([]),
  functions: z.array(functionSchema).max(100).default([]),
  cron: z.array(cronSchema).max(100).default([]),
  queues: z.array(queueSchema).max(50).default([]),
  agentTasks: z.array(agentTaskDefinitionSchema).max(20).optional(),
  email: z
    .object({
      addresses: z.array(emailAddressSchema).max(25).default([]),
    })
    .strict()
    .optional(),
  notifications: z
    .object({
      webPush: z.literal(true),
      icon: sameOriginAbsolutePath.optional(),
    })
    .strict()
    .optional(),
  health: z
    .object({ path: appHealthPath.default("/") })
    .strict()
    .default({ path: "/" }),
  secrets: z
    .record(secretNameSchema, secretModeSchema)
    .refine((secrets) => Object.keys(secrets).length <= 100, {
      message: "apps may declare at most 100 secrets",
    })
    .default({}),
  integrations: z
    .record(integrationNameSchema, integrationDefinitionSchema)
    .refine((integrations) => Object.keys(integrations).length <= 20, {
      message: "apps may declare at most 20 integrations",
    })
    .default({}),
  observability: z
    .object({
      metrics: z.array(customMetricDefinitionSchema).max(20).default([]),
      alertRules: z.array(manifestAlertRuleSchema).max(20).optional(),
    })
    .strict()
    .optional(),
};

export const openCloudManifestV2Schema = z
  .object({
    schemaVersion: z.literal(2),
    appId: z.uuid(),
    version: deploymentVersionSchema,
    ...openCloudManifestFields,
  })
  .strict();

function normalizeV3RealtimeDefault<
  T extends { realtime?: { publicAccess: "none" | "subscribe" } | undefined },
>(manifest: T): T {
  if (manifest.realtime && manifest.realtime.publicAccess === "none") {
    const { realtime: _realtime, ...rest } = manifest;
    return rest as T;
  }
  return manifest;
}

export const openCloudManifestV3Schema = z
  .object({
    schemaVersion: z.literal(3),
    appId: z.uuid(),
    ...openCloudManifestFields,
    frontend: z.union([
      openCloudManifestFields.frontend,
      z.object({ container: containerNameSchema }).strict(),
    ]),
    containers: containerDefinitionsSchema.optional(),
    deploy: z
      .object({
        containerStrategy: containerDeployStrategySchema.default("replace"),
      })
      .strict()
      .optional(),
    routes: appRoutesSchema.optional(),
    storage: manifestStorageSchema.optional(),
    realtime: z
      .object({
        publicAccess: z.enum(["none", "subscribe"]).default("none"),
      })
      .strict()
      .optional(),
    provides: z
      .object({ integration: providedIntegrationSchema })
      .strict()
      .optional(),
  })
  .strict()
  .transform(normalizeV3RealtimeDefault);

export const authoredOpenCloudManifestV3Schema = z
  .object({
    schemaVersion: z.literal(3),
    appId: z.uuid(),
    ...openCloudManifestFields,
    frontend: z.union([
      openCloudManifestFields.frontend,
      z.object({ container: containerNameSchema }).strict(),
    ]),
    containers: authoredContainerDefinitionsSchema.optional(),
    deploy: z
      .object({
        containerStrategy: containerDeployStrategySchema.default("replace"),
      })
      .strict()
      .optional(),
    routes: appRoutesSchema.optional(),
    storage: manifestStorageSchema.optional(),
    realtime: z
      .object({
        publicAccess: z.enum(["none", "subscribe"]).default("none"),
      })
      .strict()
      .optional(),
    provides: z
      .object({ integration: providedIntegrationSchema })
      .strict()
      .optional(),
  })
  .strict()
  .transform(normalizeV3RealtimeDefault);

const rawOpenCloudManifestSchema = z.discriminatedUnion("schemaVersion", [
  openCloudManifestV2Schema,
  openCloudManifestV3Schema,
]);

const rawAuthoredOpenCloudManifestSchema = z.discriminatedUnion("schemaVersion", [
  openCloudManifestV2Schema,
  authoredOpenCloudManifestV3Schema,
]);

function refineOpenCloudManifest(
  manifest:
    | z.infer<typeof rawOpenCloudManifestSchema>
    | z.infer<typeof rawAuthoredOpenCloudManifestSchema>,
  context: z.RefinementCtx,
): void {
    if (manifest.schemaVersion === 3) {
      const containers = manifest.containers ?? [];
      const serviceNames = new Set(containers.filter(definition => definition.kind === "service").map(definition => definition.name));
      if ("container" in manifest.frontend && !serviceNames.has(manifest.frontend.container)) {
        context.addIssue({ code: "custom", path: ["frontend", "container"], message: "Container frontend must reference a declared service" });
      }
      const systemFunctions = new Set(manifest.functions.filter(definition => definition.access === "system").map(definition => definition.name));
      const metricTypes = new Map(manifest.observability?.metrics.map(metric => [metric.name, metric.type]) ?? []);
      const metrics = new Set(metricTypes.keys());
      const queueNames = new Set(manifest.queues.map(queue => queue.name));
      containers.forEach((definition, index) => {
        for (const [position, name] of definition.permissions.functions.entries()) {
          if (!systemFunctions.has(name)) context.addIssue({ code: "custom", path: ["containers", index, "permissions", "functions", position], message: "Container capabilities must reference declared system Functions" });
        }
        for (const [position, name] of definition.permissions.metrics.entries()) {
          if (!metrics.has(name)) context.addIssue({ code: "custom", path: ["containers", index, "permissions", "metrics", position], message: "Container metrics must reference declarations in this manifest" });
        }
        const scalingRules =
          definition.kind === "service"
            ? definition.service.scaling.rules ?? []
            : definition.kind === "worker"
              ? definition.worker.scaling?.rules ?? []
              : [];
        const scalingRulesPath =
          definition.kind === "service"
            ? ["containers", index, "service", "scaling", "rules"]
            : ["containers", index, "worker", "scaling", "rules"];
        scalingRules.forEach((rule, ruleIndex) => {
          if (rule.type === "queue_backlog" && !queueNames.has(rule.queue)) {
            context.addIssue({ code: "custom", path: [...scalingRulesPath, ruleIndex, "queue"], message: `Scaling rule references unknown queue: ${rule.queue}` });
          }
          if (rule.type === "custom_metric") {
            const metricType = metricTypes.get(rule.metric);
            if (!metricType) {
              context.addIssue({ code: "custom", path: [...scalingRulesPath, ruleIndex, "metric"], message: `Scaling rule references unknown metric: ${rule.metric}` });
            } else if (metricType !== "gauge") {
              context.addIssue({ code: "custom", path: [...scalingRulesPath, ruleIndex, "metric"], message: `Scaling rule custom_metric "${rule.metric}" must be a gauge metric` });
            }
          }
        });
        if (definition.kind === "job" && definition.job.onComplete && !systemFunctions.has(definition.job.onComplete)) {
          context.addIssue({ code: "custom", path: ["containers", index, "job", "onComplete"], message: "Completion must reference a declared system Function" });
        }
        for (const [name, reference] of Object.entries(definition.secrets)) {
          if (!Object.hasOwn(manifest.secrets, reference)) context.addIssue({ code: "custom", path: ["containers", index, "secrets", name], message: "Container secret must reference a declared app secret" });
        }
      });
      manifest.routes?.forEach((route, index) => {
        if ("container" in route && !serviceNames.has(route.container)) context.addIssue({ code: "custom", path: ["routes", index, "container"], message: "Container route must reference a declared service" });
        if ("asset" in route && "container" in manifest.frontend) context.addIssue({ code: "custom", path: ["routes", index, "asset"], message: "Asset routes require a static frontend directory" });
      });
      const storageS3 = normalizeManifestStorageS3(manifest.storage);
      if (storageS3.enabled) {
        const seenBuckets = new Set<string>();
        storageS3.buckets.forEach((logicalName, index) => {
          if (seenBuckets.has(logicalName)) {
            context.addIssue({
              code: "custom",
              path: ["storage", "s3", "buckets", index],
              message: `Duplicate logical S3 bucket name: ${logicalName}`,
            });
          }
          seenBuckets.add(logicalName);
        });
        if (storageS3.awsEnvironment) {
          const reservedAws = new Set<string>(S3_AWS_ENVIRONMENT_NAMES);
          containers.forEach((definition, index) => {
            for (const envName of Object.keys(definition.env ?? {})) {
              if (reservedAws.has(envName)) {
                context.addIssue({
                  code: "custom",
                  path: ["containers", index, "env", envName],
                  message: `Container env ${envName} conflicts with storage.s3.awsEnvironment`,
                });
              }
            }
            for (const secretEnvName of Object.keys(definition.secrets ?? {})) {
              if (reservedAws.has(secretEnvName)) {
                context.addIssue({
                  code: "custom",
                  path: ["containers", index, "secrets", secretEnvName],
                  message: `Container secret ${secretEnvName} conflicts with storage.s3.awsEnvironment`,
                });
              }
            }
          });
        }
      }
    }
    if (manifest.data?.search.length && !sdkVersionAtLeast(manifest.runtime.sdk.version, "2.4.0")) {
      context.addIssue({ code: "custom", path: ["data", "search"], message: "Data search requires runtime SDK version 2.4.0" });
    }
    if (
      manifest.schemaVersion === 3 &&
      manifest.realtime?.publicAccess === "subscribe" &&
      !sdkVersionAtLeast(manifest.runtime.sdk.version, "2.10.0")
    ) {
      context.addIssue({
        code: "custom",
        path: ["realtime", "publicAccess"],
        message: "Public Realtime subscribe access requires runtime SDK version 2.10.0 or later",
      });
    }
    if (manifest.schemaVersion === 3 && manifest.routes) {
      manifest.routes.forEach((route, index) => {
        if ("asset" in route) return;
        if ("function" in route) {
          const target = manifest.functions.find((definition) => definition.name === route.function);
          if (!target || target.access === "system") {
            context.addIssue({ code: "custom", path: ["routes", index, "function"], message: "Route must reference a declared user or public Function" });
          }
          if (!sdkVersionAtLeast(manifest.runtime.sdk.version, "2.3.0")) {
            context.addIssue({ code: "custom", path: ["routes", index, "function"], message: "Function routes require runtime SDK version 2.3.0 or later" });
          }
        }
        try {
          const healthUrl = new URL(manifest.health.path, "https://opencloud-health.invalid");
          const health = parseAppRouteRequest(`${healthUrl.pathname}${healthUrl.search}`, "GET");
          const matched = matchAppRoute(compileAppRoutes([route]), health);
          if (matched.kind === "matched" || matched.kind === "method-not-allowed") {
            context.addIssue({ code: "custom", path: ["routes", index, "path"], message: "Function and container routes must not match the manifest health path" });
          }
        } catch (error) {
          if (!(error instanceof AppRouteError)) throw error;
          // Old health paths keep their accepted normalization contract. New
          // route patterns have already received indexed schema validation.
          if (error.code === "INVALID_ROUTE_REQUEST") return;
          context.addIssue({ code: "custom", path: ["routes", index, ...error.path], message: error.message });
        }
      });
    }
    if (
      manifest.notifications?.webPush &&
      manifest.runtime.sdk.version === "2.0.0"
    ) {
      context.addIssue({
        code: "custom",
        path: ["notifications", "webPush"],
        message:
          "Web Push notifications require runtime SDK version 2.1.0 or later",
      });
    }
    if (manifest.schemaVersion === 3 && manifest.provides?.integration) {
      const contract = manifest.provides.integration;
      const requireSystemFunction = (
        name: string,
        path: (string | number)[],
        purpose: string,
      ) => {
        const target = manifest.functions.find(
          (definition) => definition.name === name,
        );
        if (!target) {
          context.addIssue({
            code: "custom",
            path,
            message: `${purpose} references unknown function: ${name}`,
          });
        } else if (target.access !== "system") {
          context.addIssue({
            code: "custom",
            path,
            message: `${purpose} function ${name} must declare access: system`,
          });
        }
      };
      contract.operations.forEach((operation, index) => {
        requireSystemFunction(
          operation.function,
          ["provides", "integration", "operations", index, "function"],
          `integration operation ${operation.name}`,
        );
      });
      if (contract.authorization.type === "oauth2") {
        requireSystemFunction(
          contract.authorization.exchange,
          ["provides", "integration", "authorization", "exchange"],
          "integration OAuth exchange",
        );
        if (contract.authorization.refresh) {
          requireSystemFunction(
            contract.authorization.refresh,
            ["provides", "integration", "authorization", "refresh"],
            "integration OAuth refresh",
          );
        }
      }
      if (contract.sync) {
        requireSystemFunction(
          contract.sync.function,
          ["provides", "integration", "sync", "function"],
          "integration sync",
        );
        try {
          CronExpressionParser.parse(contract.sync.schedule, {
            tz: contract.sync.timezone ?? "Etc/UTC",
          });
        } catch {
          context.addIssue({
            code: "custom",
            path: ["provides", "integration", "sync", "schedule"],
            message: `invalid cron schedule: ${contract.sync.schedule}`,
          });
        }
      }
      if (contract.webhook) {
        requireSystemFunction(
          contract.webhook.function,
          ["provides", "integration", "webhook", "function"],
          "integration webhook",
        );
      }
      if (
        (contract.sync || contract.webhook || contract.events.length) &&
        !sdkVersionAtLeast(manifest.runtime.sdk.version, "2.6.0")
      ) {
        context.addIssue({
          code: "custom",
          path: ["runtime", "sdk", "version"],
          message:
            "integration sync, webhooks, and events require runtime SDK version 2.6.0",
        });
      }
      contract.credentials.forEach((credential, index) => {
        if (Object.hasOwn(manifest.secrets, credential.name)) {
          context.addIssue({
            code: "custom",
            path: ["provides", "integration", "credentials", index, "name"],
            message: `integration credential ${credential.name} must not reuse an app secret name`,
          });
        }
      });
    }
    for (const [name, integration] of Object.entries(manifest.integrations)) {
      if (
        integration.provider === "custom" &&
        ["2.0.0", "2.1.0"].includes(manifest.runtime.sdk.version)
      ) {
        context.addIssue({
          code: "custom",
          path: ["integrations", name, "provider"],
          message: "custom integrations require runtime SDK version 2.2.0 or later",
        });
      }
      if (
        ["google-analytics", "google-search-console", "google-ads"].includes(
          integration.provider,
        ) &&
        (manifest.runtime.sdk.version === "2.0.0" ||
          manifest.runtime.sdk.version === "2.1.0")
      ) {
        context.addIssue({
          code: "custom",
          path: ["integrations", name, "provider"],
          message: `${integration.provider} requires runtime SDK version 2.2.0 or later`,
        });
      }
    }
    const assertUnique = (
      values: string[],
      path:
        | "migrations"
        | "functions"
        | "cron"
        | "queues"
        | "agentTasks"
        | "email"
        | "observability",
    ) => {
      const seen = new Set<string>();
      values.forEach((value, index) => {
        if (seen.has(value)) {
          context.addIssue({
            code: "custom",
            path: [path, index],
            message: `${path} entries must be unique: ${value}`,
          });
        }
        seen.add(value);
      });
    };
    assertUnique(
      manifest.migrations.map((migration) => migration.id),
      "migrations",
    );
    assertUnique(
      manifest.functions.map((definition) => definition.name),
      "functions",
    );
    assertUnique(
      manifest.cron.map((cron) => cron.name),
      "cron",
    );
    assertUnique(
      manifest.queues.map((queue) => queue.name),
      "queues",
    );
    assertUnique((manifest.agentTasks ?? []).map(task => task.name), "agentTasks");
    for (const [index, task] of (manifest.agentTasks ?? []).entries()) {
      if (!sdkVersionAtLeast(manifest.runtime.sdk.version, "2.5.0")) {
        context.addIssue({ code: "custom", path: ["agentTasks", index], message: "Agent tasks require runtime SDK 2.5.0" });
      }
      if (!manifest.functions.some(fn => fn.name === task.resultFunction)) {
        context.addIssue({ code: "custom", path: ["agentTasks", index, "resultFunction"],
          message: "Agent task result Function must be declared" });
      }
      if (task.entrypoint) {
        const functions = manifest.functions.filter(fn => fn.entrypoint === task.entrypoint);
        if (functions.length !== 1 || functions[0]?.access !== "system") {
          context.addIssue({ code: "custom", path: ["agentTasks", index, "entrypoint"],
            message: "Task entrypoint must match exactly one declared Function with access: system" });
        }
      }
    }
    assertUnique(
      (manifest.email?.addresses ?? []).map((address) => address.name),
      "email",
    );
    assertUnique(
      (manifest.observability?.metrics ?? []).map((metric) => metric.name),
      "observability",
    );
    const alertRuleIds = new Set<string>();
    (manifest.observability?.alertRules ?? []).forEach((rule, index) => {
      if (alertRuleIds.has(rule.id)) {
        context.addIssue({
          code: "custom",
          path: ["observability", "alertRules", index, "id"],
          message: `observability alert rule IDs must be unique: ${rule.id}`,
        });
      }
      alertRuleIds.add(rule.id);
      const metric = manifest.observability?.metrics.find(
        (definition) => definition.name === rule.metric,
      );
      if (!metric) {
        context.addIssue({
          code: "custom",
          path: ["observability", "alertRules", index, "metric"],
          message: `alert rule references unknown metric: ${rule.metric}`,
        });
        return;
      }
      const aggregationIsValid =
        metric.type === "counter"
          ? rule.aggregation === "sum" || rule.aggregation === "rate"
          : ["latest", "min", "max", "avg"].includes(rule.aggregation);
      if (!aggregationIsValid) {
        context.addIssue({
          code: "custom",
          path: ["observability", "alertRules", index, "aggregation"],
          message: `${rule.aggregation} is not valid for a ${metric.type} metric`,
        });
      }
    });
    const orderedMigrations = [...manifest.migrations]
      .map((migration) => migration.id)
      .sort();
    manifest.migrations.forEach((migration, index) => {
      if (migration.id !== orderedMigrations[index]) {
        context.addIssue({
          code: "custom",
          path: ["migrations", index, "id"],
          message: "migrations must be ordered by their immutable ID",
        });
      }
    });

    const functions = new Set(
      manifest.functions.map((definition) => definition.name),
    );
    manifest.cron.forEach((cron, index) => {
      const target = manifest.functions.find(
        (definition) => definition.name === cron.function,
      );
      if (!functions.has(cron.function)) {
        context.addIssue({
          code: "custom",
          path: ["cron", index, "function"],
          message: `cron references unknown function: ${cron.function}`,
        });
      } else if (target?.access !== "system") {
        context.addIssue({
          code: "custom",
          path: ["cron", index, "function"],
          message: `cron function ${cron.function} must declare access: system`,
        });
      }
      try {
        CronExpressionParser.parse(cron.schedule, { tz: cron.timezone ?? "Etc/UTC" });
      } catch {
        context.addIssue({
          code: "custom",
          path: ["cron", index, "schedule"],
          message: `invalid cron schedule: ${cron.schedule}`,
        });
      }
    });
    manifest.queues.forEach((queue, index) => {
      const target = manifest.functions.find(
        (definition) => definition.name === queue.function,
      );
      if (!target) {
        context.addIssue({
          code: "custom",
          path: ["queues", index, "function"],
          message: `queue references unknown function: ${queue.function}`,
        });
      } else if (target.access !== "system") {
        context.addIssue({
          code: "custom",
          path: ["queues", index, "function"],
          message: `queue function ${queue.function} must declare access: system`,
        });
      }
    });
    (manifest.email?.addresses ?? []).forEach((address, index) => {
      if (!address.function) return;
      const target = manifest.functions.find(
        (definition) => definition.name === address.function,
      );
      if (!target) {
        context.addIssue({
          code: "custom",
          path: ["email", "addresses", index, "function"],
          message: `email address references unknown function: ${address.function}`,
        });
      } else if (target.access !== "system") {
        context.addIssue({
          code: "custom",
          path: ["email", "addresses", index, "function"],
          message: `email function ${address.function} must declare access: system`,
        });
      }
    });
    Object.entries(manifest.integrations).forEach(
      ([integrationName, integration]) => {
        if (integration.provider === "custom") {
          const handler = integration.events?.function;
          if (!handler) return;
          const target = manifest.functions.find(
            (definition) => definition.name === handler,
          );
          const path = ["integrations", integrationName, "events", "function"];
          if (!target) {
            context.addIssue({
              code: "custom",
              path,
              message: `custom integration events reference unknown function: ${handler}`,
            });
          } else if (target.access !== "system") {
            context.addIssue({
              code: "custom",
              path,
              message: `custom integration event function ${handler} must declare access: system`,
            });
          }
          return;
        }
        const messageHandler = integration.events?.message?.function;
        const asanaHandler = integration.events?.function;
        const handler = messageHandler ?? asanaHandler;
        if (!handler) return;
        const target = manifest.functions.find(
          (definition) => definition.name === handler,
        );
        const handlerPath = messageHandler
          ? ["integrations", integrationName, "events", "message", "function"]
          : ["integrations", integrationName, "events", "function"];
        if (!target) {
          context.addIssue({
            code: "custom",
            path: handlerPath,
            message: `${integration.provider} event references unknown function: ${handler}`,
          });
        } else if (target.access !== "system") {
          context.addIssue({
            code: "custom",
            path: handlerPath,
            message: `${integration.provider} event function ${handler} must declare access: system`,
          });
        }
      },
    );
}

export const openCloudManifestSchema = rawOpenCloudManifestSchema.superRefine(
  refineOpenCloudManifest,
);

export const authoredOpenCloudManifestSchema =
  rawAuthoredOpenCloudManifestSchema.superRefine(refineOpenCloudManifest);

export type OpenCloudManifest = z.infer<typeof openCloudManifestSchema>;
export type OpenCloudManifestV2 = z.infer<typeof openCloudManifestV2Schema>;
export type OpenCloudManifestV3 = z.infer<typeof openCloudManifestV3Schema>;
export type AuthoredOpenCloudManifest = z.infer<
  typeof authoredOpenCloudManifestSchema
>;
export type AuthoredOpenCloudManifestV3 = z.infer<
  typeof authoredOpenCloudManifestV3Schema
>;
export type OpenCloudMigration = z.infer<typeof migrationSchema>;
export type FilesAccess = z.infer<typeof filesAccessSchema>;
export type FunctionAccess = z.infer<typeof functionAccessSchema>;
export type SecretMode = z.infer<typeof secretModeSchema>;
export type IntegrationAccount = z.infer<typeof integrationAccountSchema>;
export type IntegrationCardinality = z.infer<
  typeof integrationCardinalitySchema
>;
export type IntegrationCapability = z.infer<typeof integrationCapabilitySchema>;
export type IntegrationDefinition = z.infer<typeof integrationDefinitionSchema>;
export type SdkVersion = z.infer<typeof sdkVersionSchema>;
export type OpenCloudEmailAddress = z.infer<typeof emailAddressSchema>;
export type OpenCloudNotifications = NonNullable<
  OpenCloudManifest["notifications"]
>;
export type OpenCloudQueue = z.infer<typeof queueSchema>;
export type CustomMetricDefinition = z.infer<
  typeof customMetricDefinitionSchema
>;
export type ManifestAlertRule = z.infer<typeof manifestAlertRuleSchema>;

function assertNoLegacyManifestFields(value: unknown): void {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const manifest = value as Record<string, unknown>;
    if ("storage" in manifest) {
      const storage = manifest.storage;
      const isV3S3Storage =
        manifest.schemaVersion === 3 &&
        storage !== undefined &&
        storage !== null &&
        typeof storage === "object" &&
        !Array.isArray(storage) &&
        Object.keys(storage).every((key) => key === "s3");
      if (!isV3S3Storage) {
        throw new Error(
          "Manifest schema 2 replaces storage with files; use files.access: user or app",
        );
      }
    }
    if ("requiredSecrets" in manifest) {
      throw new Error(
        "Manifest schema 2 replaces requiredSecrets with declarative secrets: NAME: generated, required, or optional",
      );
    }
    const runtime = manifest.runtime;
    if (
      runtime &&
      typeof runtime === "object" &&
      !Array.isArray(runtime) &&
      "javascriptSdk" in runtime
    ) {
      throw new Error(
        "Manifest schema 2 replaces runtime.javascriptSdk with runtime.sdk",
      );
    }
    const functions = manifest.functions;
    if (Array.isArray(functions)) {
      const legacyIndex = functions.findIndex(
        (definition) =>
          definition &&
          typeof definition === "object" &&
          !Array.isArray(definition) &&
          "verifyJwt" in definition,
      );
      if (legacyIndex >= 0) {
        throw new Error(
          `Manifest schema 2 replaces functions[${legacyIndex}].verifyJwt with access: user, public, or system`,
        );
      }
    }
  }
}

export function parseManifest(value: unknown): OpenCloudManifest {
  assertNoLegacyManifestFields(value);
  return openCloudManifestSchema.parse(value);
}

export function parseAuthoredManifest(
  value: unknown,
): AuthoredOpenCloudManifest {
  assertNoLegacyManifestFields(value);
  return authoredOpenCloudManifestSchema.parse(value);
}

/**
 * Turns an authored manifest (whose containers may declare `build:`) plus
 * resolved digest-pinned image references into the canonical stored
 * `OpenCloudManifest` (where every container carries `image:` and no `build:`).
 */
export function resolveAuthoredManifest(
  manifest: AuthoredOpenCloudManifest,
  builtImages: Readonly<Record<string, string>> = {},
): OpenCloudManifest {
  if (manifest.schemaVersion !== 3 || !manifest.containers?.length) {
    return parseManifest(manifest);
  }
  const containers = manifest.containers.map((definition) => {
    const { build, image, ...rest } = definition;
    if (build) {
      const resolvedImage = Object.hasOwn(builtImages, definition.name)
        ? builtImages[definition.name]
        : undefined;
      if (!resolvedImage) {
        throw new Error(
          `Container "${definition.name}" declares build, which requires a built image digest before bundling. Validate the draft through OpenCloud on an installation with hosted image builds, or pass resolved containerImages to buildBundle.`,
        );
      }
      return { ...rest, image: resolvedImage };
    }
    return { ...rest, image };
  });
  return parseManifest({ ...manifest, containers });
}
