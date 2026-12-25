import { z } from "zod";

export const appVisibilitySchema = z.enum(["public", "private"]);
export const appAiCredentialSourceSchema = z.enum([
  "owner",
  "user",
  "platform",
]);
export const appSlugSchema = z
  .string()
  .min(3)
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/)
  .refine((slug) => !["api", "app", "auth", "www"].includes(slug), {
    message: "slug is reserved by OpenCloud",
  });
export const appStateSchema = z.enum([
  "draft",
  "provisioning",
  "deploying",
  "active",
  "failed",
  "rolling_back",
  "archived",
  "deleting",
  "deleted",
]);
export const deploymentStateSchema = z.enum([
  "queued",
  "validating",
  "deploying",
  "active",
  "superseded",
  "failed",
  "rolled_back",
  "deleted",
]);

export const DEPLOYMENT_DESCRIPTION_MAX_LENGTH = 240;

/**
 * Optional short plain-text summary of what a release changes. Rejects
 * non-whitespace ASCII control characters and caps length at 240 characters.
 */
export const deploymentDescriptionSchema = z
  .string()
  .trim()
  .min(1)
  .max(DEPLOYMENT_DESCRIPTION_MAX_LENGTH)
  .refine(
    (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
    {
      message: "Release description must be plain text without control characters",
    },
  );

/** Normalizes an optional release description to a single-line plain-text summary. */
export function normalizeDeploymentDescription(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  const collapsed = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
  return deploymentDescriptionSchema.parse(collapsed);
}

export const deploymentReleaseBodySchema = z.object({
  description: deploymentDescriptionSchema
    .describe(
      "Optional short plain-text summary of what this release changes (up to 240 characters, no secrets or personal data).",
    )
    .optional(),
});

export const DEPLOYMENT_SANDBOX_SESSION_ID_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export const deploymentSandboxEngineSchema = z.enum(["claude", "codex", "agy"]);
export type DeploymentSandboxEngine = z.infer<typeof deploymentSandboxEngineSchema>;

export const deploymentSandboxSessionIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(
    DEPLOYMENT_SANDBOX_SESSION_ID_PATTERN,
    "Invalid sandbox session ID",
  );

export const DEPLOYMENT_MCP_CLIENT_NAME_MAX_LENGTH = 80;

function stripLoneSurrogates(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value.slice(i, i + 2);
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    out += value[i]!;
  }
  return out;
}

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        i += 1;
        continue;
      }
      return true;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export const deploymentMcpClientNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(DEPLOYMENT_MCP_CLIENT_NAME_MAX_LENGTH)
  .refine(
    (value) => !/[\u0000-\u001f\u007f]/.test(value) && !hasLoneSurrogate(value),
    {
      message:
        "MCP client name must be valid Unicode plain text without control characters",
    },
  );

export function normalizeDeploymentMcpClientName(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const cleaned = stripLoneSurrogates(value)
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.toLowerCase() === "unknown") return null;
  let bounded = "";
  for (const cp of cleaned) {
    if (bounded.length + cp.length > DEPLOYMENT_MCP_CLIENT_NAME_MAX_LENGTH) {
      break;
    }
    bounded += cp;
  }
  const result = bounded.trimEnd();
  if (!result || result.toLowerCase() === "unknown") return null;
  return result;
}

/**
 * Display-only origin describing where a release was submitted from.
 * Chat-created releases record their originating chat (`hosted_agent` or
 * `sandbox_chat`); all other releases record their source channel.
 */
export const deploymentReleasedFromSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("hosted_agent"),
  }),
  z.object({
    kind: z.literal("sandbox_chat"),
    sandboxId: z.uuid(),
    engine: deploymentSandboxEngineSchema,
    sessionId: deploymentSandboxSessionIdSchema,
    appId: z.uuid().nullable().optional(),
    workspaceId: z.uuid().nullable().optional(),
    rootWorkspace: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("sandbox"),
    sandboxId: z.uuid(),
  }),
  z.object({
    kind: z.literal("cli"),
  }),
  z.object({
    kind: z.literal("mcp"),
    clientName: deploymentMcpClientNameSchema.optional(),
  }),
  z.object({
    kind: z.literal("api"),
  }),
  z.object({
    kind: z.literal("dashboard"),
  }),
  z.object({
    kind: z.literal("mobile"),
  }),
  z.object({
    kind: z.literal("platform"),
  }),
]);
export type DeploymentReleasedFrom = z.infer<typeof deploymentReleasedFromSchema>;
export const operationStateSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);

/**
 * Where a new app goes. `workspaceId` names the workspace (its organisation
 * ID); `organisationId` is the older name for the same value and stays
 * accepted. Sending both with different values is refused. With neither, an
 * account with exactly one workspace uses it, and one with several gets 409
 * `WORKSPACE_REQUIRED` listing them.
 */
const appPlacementFields = {
  workspaceId: z.uuid().optional().describe("The workspace to create the app in. Required when the account has more than one workspace."),
  organisationId: z.uuid().optional().describe("Older name for workspaceId."),
};

/** Refuses a request that names two different workspaces. */
export function sameRequestedWorkspace(
  value: { workspaceId?: string | undefined; organisationId?: string | undefined },
  context: z.RefinementCtx,
): void {
  if (value.workspaceId && value.organisationId && value.workspaceId !== value.organisationId) {
    context.addIssue({
      code: "custom",
      path: ["workspaceId"],
      message: "workspaceId and organisationId name different workspaces; send one of them",
    });
  }
}

/** The workspace a create request names, from either field. */
export function requestedWorkspaceId(value: {
  workspaceId?: string | undefined;
  organisationId?: string | undefined;
}): string | undefined {
  return value.workspaceId ?? value.organisationId;
}

/** Unrefined shape, for schemas that extend or narrow it. */
export const createAppRequestBodySchema = z.object({
  name: z.string().min(1).max(120),
  ...appPlacementFields,
  visibility: appVisibilitySchema.default("private"),
});

export const createAppRequestSchema = createAppRequestBodySchema.superRefine(sameRequestedWorkspace);

export const createPendingAppRequestSchema = z
  .object({
    ...appPlacementFields,
    visibility: appVisibilitySchema.default("private"),
  })
  .strict()
  .superRefine(sameRequestedWorkspace);

export const assignAppIdentityLegacyRequestSchema = z
  .object({
    schemaVersion: z.literal(2),
    userId: z.uuid(),
    appId: z.uuid(),
    runId: z.uuid(),
    runAttempt: z.number().int().positive(),
    authorityGrantId: z.uuid(),
    displayName: z.string().trim().min(1).max(120),
    slugStem: z
      .string()
      .trim()
      .min(1)
      .max(56)
      .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
  })
  .strict();

export const assignAppIdentityActivationRequestSchema = z
  .object({
    schemaVersion: z.literal(3),
    userId: z.uuid(),
    appId: z.uuid(),
    rootRunId: z.uuid(),
    activationId: z.uuid(),
    displayName: z.string().trim().min(1).max(120),
    slugStem: z
      .string()
      .trim()
      .min(1)
      .max(56)
      .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
  })
  .strict();

export const assignAppIdentityRequestSchema = z.discriminatedUnion(
  "schemaVersion",
  [
    assignAppIdentityLegacyRequestSchema,
    assignAppIdentityActivationRequestSchema,
    assignAppIdentityActivationRequestSchema.extend({
      schemaVersion: z.literal(4),
      conversationId: z.uuid(),
      organisationId: z.uuid(),
    }),
  ],
);

export const resolveAppIdentityActivationRequestSchema = z
  .object({
    schemaVersion: z.literal(1),
    userId: z.uuid(),
    appId: z.uuid(),
    rootRunId: z.uuid(),
    activationId: z.uuid(),
  })
  .strict();

export const resolveAppIdentityActivationResponseSchema = z
  .object({
    schemaVersion: z.literal(1),
    userId: z.uuid(),
    appId: z.uuid(),
    rootRunId: z.uuid(),
    activationId: z.uuid(),
    appState: appStateSchema,
    identityStatus: z.enum(["pending", "assigned"]),
    resolution: z.enum(["unassigned", "exact", "assigned_elsewhere"]),
  })
  .strict();

export const operatorCreateAppRequestSchema = createAppRequestBodySchema.extend({
  slug: appSlugSchema.optional(),
  ownerUserId: z.uuid().optional(),
}).superRefine(sameRequestedWorkspace);

export const createCredentialRequestSchema = z.object({
  name: z.string().min(1).max(120),
  expiresInHours: z.coerce.number().int().min(1).max(168).default(24),
  scopes: z
    .array(
      z.enum([
        "app:read",
        "app:deploy",
        "app:configure",
        "app:observe",
        "app:rollback",
        "app:restart",
      ]),
    )
    .min(1),
});

export const appAccessTokenDeliverySchema = z.enum(["response", "reveal_link"]);

export const createAppAccessTokenRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  expiresInDays: z.coerce.number().int().min(1).max(365).default(90),
  delivery: appAccessTokenDeliverySchema.default("response"),
});

export const requestAppAccessTokenApprovalSchema =
  createAppAccessTokenRequestSchema.pick({
    name: true,
    expiresInDays: true,
  });

export const startAgentOnboardingRequestSchema = z.object({
  email: z.string().trim().toLowerCase().max(320).pipe(z.email()),
  projectName: z.string().trim().min(1).max(120),
  visibility: appVisibilitySchema.default("private"),
});

export const completeAgentOnboardingRequestSchema = z.object({
  completionToken: z.string().min(32).max(512),
});

export const customMetricNameSchema = z
  .string()
  .min(1)
  .max(63)
  .regex(/^[a-z][a-z0-9_]*$/, "metric names must use lowercase snake_case");

export const customMetricDimensionsSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  z.string().min(1).max(40),
);
export const customMetricMeasurementSchema = z.object({
  name: customMetricNameSchema,
  value: z.number().finite().min(-1e15).max(1e15),
  dimensions: customMetricDimensionsSchema.default({}),
  idempotencyKey: z.string().min(8).max(120).regex(/^[A-Za-z0-9._:-]+$/).optional(),
});
export const ingestCustomMetricsRequestSchema = z.object({
  measurements: z.array(customMetricMeasurementSchema).min(1).max(20),
});

export const alertRuleIdSchema = z
  .string()
  .min(1)
  .max(63)
  .regex(/^[a-z][a-z0-9-]*$/);

export const alertAggregationSchema = z.enum([
  "sum",
  "rate",
  "latest",
  "min",
  "max",
  "avg",
]);
export const alertOperatorSchema = z.enum(["gt", "gte", "lt", "lte", "eq"]);
export const alertWindowSchema = z.enum(["5m", "15m", "1h", "24h"]);
export const alertSeveritySchema = z.enum(["info", "warning", "critical"]);

export const manifestAlertRuleSchema = z
  .object({
    id: alertRuleIdSchema,
    name: z.string().trim().min(1).max(120),
    metric: customMetricNameSchema,
    aggregation: alertAggregationSchema,
    operator: alertOperatorSchema,
    threshold: z.number().finite().min(-1e15).max(1e15),
    window: alertWindowSchema,
    minimumSamples: z.number().int().min(1).max(100_000).default(1),
    severity: alertSeveritySchema.default("warning"),
    enabled: z.boolean().default(true),
  })
  .strict();

export const upsertAlertRuleRequestSchema = manifestAlertRuleSchema.omit({
  id: true,
});
