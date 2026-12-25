import { z } from "zod";
import { aiNanodollarsSchema, aiPolicyPlanSchema } from "@opencloud/agent-protocol";
import { dashboardRoutePaths, type DashboardRouteKey } from "./dashboard-routes.js";

const uuid = z.uuid();
const isoDateTime = z.iso.datetime({ offset: true });

export const dashboardRouteKeySchema = z.enum(
  Object.keys(dashboardRoutePaths) as [DashboardRouteKey, ...DashboardRouteKey[]],
);

export const assistantSettingKeySchema = z.enum([
  "security_disallow_public_apps",
  "security_delete_protection",
  "security_admin_only_publish",
  "security_email_link_only",
  "weekly_ai_workspace_budget",
  "weekly_ai_default_member_limit",
  "weekly_ai_member_override",
  "billing_spending_limit",
  "workspace_name",
  "workspace_invite_member",
  "app_automatic_repairs",
  "app_backup_schedule",
]);
export type AssistantSettingKey = z.infer<typeof assistantSettingKeySchema>;

export const assistantFindingSeveritySchema = z.enum(["critical", "warning", "info"]);
export type AssistantFindingSeverity = z.infer<typeof assistantFindingSeveritySchema>;

export const assistantFindingKindSchema = z.enum([
  "spending_warning",
  "spending_pause",
  "app_paused",
  "ai_credit_low",
  "weekly_ai_limit_near",
  "plan_limit_near",
  "failed_operations",
  "pending_invitations",
  "email_domain_unverified",
  "sso_untested",
  "app_alert",
  "interrupted_agent_run",
]);
export type AssistantFindingKind = z.infer<typeof assistantFindingKindSchema>;

export const assistantFindingActionSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("open_route"),
      label: z.string().trim().min(1).max(80),
      routeKey: dashboardRouteKeySchema,
      appId: uuid.optional(),
      organisationId: uuid.optional(),
      query: z.string().trim().max(300).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("ask_assistant"),
      label: z.string().trim().min(1).max(80),
      prompt: z.string().trim().min(1).max(500),
    })
    .strict(),
  z
    .object({
      kind: z.literal("propose_setting"),
      label: z.string().trim().min(1).max(80),
      settingKey: assistantSettingKeySchema,
      appId: uuid.optional(),
      targetUserId: uuid.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("delegate"),
      label: z.string().trim().min(1).max(80),
      targetType: z.enum(["new_app", "app", "sandbox"]),
      appId: uuid.optional(),
      brief: z.string().trim().min(1).max(1_000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("open_issue_report"),
      label: z.string().trim().min(1).max(80),
      conversationKind: z.enum(["app", "standalone"]).optional(),
      appId: uuid.optional(),
      appName: z.string().trim().min(1).max(160).optional(),
      runId: uuid.optional(),
      threadId: uuid.optional(),
      errorCode: z.string().trim().max(120).optional(),
      occurredAt: isoDateTime.optional(),
    })
    .strict(),
]);
export type AssistantFindingAction = z.infer<typeof assistantFindingActionSchema>;

export const assistantFindingSubjectSchema = z
  .object({
    type: z.enum([
      "workspace",
      "app",
      "member",
      "email_domain",
      "sso_provider",
      "invitation",
      "conversation",
    ]),
    id: z.string().trim().min(1).max(200),
    label: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const assistantFindingIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:/-]+$/, "Invalid finding identifier");

export const assistantFindingSchema = z
  .object({
    id: assistantFindingIdSchema,
    kind: assistantFindingKindSchema,
    severity: assistantFindingSeveritySchema,
    title: z.string().trim().min(1).max(200),
    detail: z.string().trim().min(1).max(500),
    subject: assistantFindingSubjectSchema,
    observedAt: isoDateTime,
    dismissible: z.boolean().default(true),
    actions: z.array(assistantFindingActionSchema).min(1).max(4),
  })
  .strict();
export type AssistantFinding = z.infer<typeof assistantFindingSchema>;

export const assistantFindingsResponseSchema = z
  .object({
    workspaceId: uuid,
    generatedAt: isoDateTime,
    findings: z.array(assistantFindingSchema).max(100),
  })
  .strict();
export type AssistantFindingsResponse = z.infer<typeof assistantFindingsResponseSchema>;

export const assistantDismissFindingRequestSchema = z
  .object({
    snoozeDays: z.number().int().min(1).max(30).default(7),
  })
  .strict();

export const assistantDismissFindingResponseSchema = z
  .object({
    findingId: assistantFindingIdSchema,
    dismissedUntil: isoDateTime,
  })
  .strict();

// ---------------------------------------------------------------------------
// Strict json-render catalog schemas (validated server-side before storage)
// ---------------------------------------------------------------------------

const badgeToneSchema = z.enum(["neutral", "info", "success", "warning", "danger"]);

export const assistantCatalogActionBindingSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("open_route"),
      params: z
        .object({
          routeKey: dashboardRouteKeySchema,
          appId: uuid.optional(),
          organisationId: uuid.optional(),
          query: z.string().trim().max(300).optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal("ask_assistant"),
      params: z
        .object({
          prompt: z.string().trim().min(1).max(500),
          displayText: z.string().trim().min(1).max(200).optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal("request_setting_proposal"),
      params: z
        .object({
          settingKey: assistantSettingKeySchema,
          appId: uuid.optional(),
          targetUserId: uuid.optional(),
        })
        .strict(),
    })
    .strict(),
]);
export type AssistantCatalogActionBinding = z.infer<
  typeof assistantCatalogActionBindingSchema
>;

export const assistantCatalogComponentPropsSchemas = {
  Card: z
    .object({
      title: z.string().trim().min(1).max(160).optional(),
      subtitle: z.string().trim().min(1).max(240).optional(),
      tone: badgeToneSchema.optional(),
    })
    .strict(),
  Stack: z
    .object({
      direction: z.enum(["vertical", "horizontal"]).default("vertical"),
      gap: z.enum(["xs", "sm", "md"]).default("sm"),
    })
    .strict(),
  Heading: z
    .object({
      text: z.string().trim().min(1).max(160),
      level: z.union([z.literal(2), z.literal(3), z.literal(4)]).default(3),
    })
    .strict(),
  Text: z
    .object({
      text: z.string().trim().min(1).max(1_000),
      tone: z.enum(["default", "muted", "danger", "warning", "success"]).default("default"),
      size: z.enum(["xs", "sm"]).default("sm"),
    })
    .strict(),
  Badge: z
    .object({
      label: z.string().trim().min(1).max(80),
      tone: badgeToneSchema.default("neutral"),
    })
    .strict(),
  KeyValueList: z
    .object({
      items: z
        .array(
          z
            .object({
              label: z.string().trim().min(1).max(100),
              value: z.string().trim().min(1).max(240),
              badgeTone: badgeToneSchema.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(20),
    })
    .strict(),
  Meter: z
    .object({
      label: z.string().trim().min(1).max(120),
      value: z.number().min(0).max(100),
      valueLabel: z.string().trim().min(1).max(80).optional(),
      tone: z.enum(["default", "warning", "danger", "success"]).default("default"),
    })
    .strict(),
  Table: z
    .object({
      columns: z
        .array(
          z
            .object({
              key: z.string().trim().min(1).max(60),
              label: z.string().trim().min(1).max(80),
            })
            .strict(),
        )
        .min(1)
        .max(6),
      rows: z
        .array(z.record(z.string().min(1).max(60), z.string().max(240)))
        .max(25),
    })
    .strict(),
  Callout: z
    .object({
      title: z.string().trim().min(1).max(160).optional(),
      text: z.string().trim().min(1).max(600),
      tone: z.enum(["info", "warning", "danger", "success"]).default("info"),
    })
    .strict(),
  Steps: z
    .object({
      items: z
        .array(
          z
            .object({
              title: z.string().trim().min(1).max(140),
              detail: z.string().trim().min(1).max(300).optional(),
              status: z.enum(["pending", "current", "done"]).default("pending"),
            })
            .strict(),
        )
        .min(1)
        .max(10),
    })
    .strict(),
  Button: z
    .object({
      label: z.string().trim().min(1).max(80),
      variant: z
        .enum(["default", "primary", "outline", "secondary", "ghost"])
        .default("outline"),
      disabled: z.boolean().optional(),
    })
    .strict(),
} as const;

export type AssistantCatalogComponentType =
  keyof typeof assistantCatalogComponentPropsSchemas;

const CONTAINER_COMPONENT_TYPES = new Set<AssistantCatalogComponentType>([
  "Card",
  "Stack",
]);

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const ELEMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_SPEC_ELEMENTS = 50;
const MAX_SPEC_DEPTH = 12;
const MAX_SPEC_STATE_BYTES = 16 * 1024;

export interface AssistantRenderElement {
  type: AssistantCatalogComponentType;
  props: Record<string, unknown>;
  children?: string[];
  on?: {
    press?: AssistantCatalogActionBinding;
  };
}

export interface AssistantRenderSpec {
  root: string;
  elements: Record<string, AssistantRenderElement>;
  state?: Record<string, unknown>;
}

const rawElementSchema = z
  .object({
    type: z.string().min(1).max(64),
    props: z.record(z.string(), z.unknown()).default({}),
    children: z.array(z.string().regex(ELEMENT_ID_PATTERN)).max(MAX_SPEC_ELEMENTS).optional(),
    on: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export function validateAssistantRenderSpec(
  raw: unknown,
): { ok: true; spec: AssistantRenderSpec } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Card spec must be an object" };
  }
  const record = raw as Record<string, unknown>;
  const root = record.root;
  if (typeof root !== "string" || !ELEMENT_ID_PATTERN.test(root) || FORBIDDEN_KEYS.has(root)) {
    return { ok: false, error: "Card spec root must be a valid element identifier" };
  }
  const rawElements = record.elements;
  if (!rawElements || typeof rawElements !== "object" || Array.isArray(rawElements)) {
    return { ok: false, error: "Card spec elements must be an object" };
  }
  const entries = Object.entries(rawElements as Record<string, unknown>);
  if (entries.length < 1 || entries.length > MAX_SPEC_ELEMENTS) {
    return {
      ok: false,
      error: `Card spec must contain between 1 and ${MAX_SPEC_ELEMENTS} elements`,
    };
  }
  for (const key of Object.keys(record)) {
    if (key !== "root" && key !== "elements" && key !== "state") {
      return { ok: false, error: `Unknown top-level field "${key}" in card spec` };
    }
  }
  let state: Record<string, unknown> | undefined;
  if (record.state !== undefined) {
    if (!record.state || typeof record.state !== "object" || Array.isArray(record.state)) {
      return { ok: false, error: "Card spec state must be a plain object" };
    }
    const serialized = JSON.stringify(record.state);
    if (serialized.length > MAX_SPEC_STATE_BYTES) {
      return { ok: false, error: "Card spec state exceeds maximum size" };
    }
    state = record.state as Record<string, unknown>;
  }

  const elements: Record<string, AssistantRenderElement> = {};
  for (const [id, rawElement] of entries) {
    if (!ELEMENT_ID_PATTERN.test(id) || FORBIDDEN_KEYS.has(id)) {
      return { ok: false, error: `Invalid element identifier "${id}"` };
    }
    const base = rawElementSchema.safeParse(rawElement);
    if (!base.success) {
      return {
        ok: false,
        error: `Element "${id}" is invalid: ${base.error.issues[0]?.message ?? "invalid structure"}`,
      };
    }
    const type = base.data.type as AssistantCatalogComponentType;
    if (!Object.hasOwn(assistantCatalogComponentPropsSchemas, type)) {
      return { ok: false, error: `Unknown component type "${base.data.type}"` };
    }
    const propsSchema = assistantCatalogComponentPropsSchemas[type];
    const parsedProps = propsSchema.safeParse(base.data.props);
    if (!parsedProps.success) {
      return {
        ok: false,
        error: `Invalid props for ${type} "${id}": ${parsedProps.error.issues[0]?.message ?? "invalid props"}`,
      };
    }
    if (base.data.children && base.data.children.length > 0 && !CONTAINER_COMPONENT_TYPES.has(type)) {
      return { ok: false, error: `Component "${type}" cannot have children` };
    }
    let validatedOn: AssistantRenderElement["on"];
    if (base.data.on !== undefined) {
      if (type !== "Button") {
        return { ok: false, error: `Component "${type}" cannot declare event actions` };
      }
      const onKeys = Object.keys(base.data.on);
      if (onKeys.some((key) => key !== "press")) {
        return { ok: false, error: "Button elements only support the 'press' event" };
      }
      if (base.data.on.press !== undefined) {
        const parsedAction = assistantCatalogActionBindingSchema.safeParse(base.data.on.press);
        if (!parsedAction.success) {
          return {
            ok: false,
            error: `Invalid action binding on Button "${id}": ${parsedAction.error.issues[0]?.message ?? "unknown or invalid action"}`,
          };
        }
        validatedOn = { press: parsedAction.data };
      }
    }
    elements[id] = {
      type,
      props: parsedProps.data as Record<string, unknown>,
      ...(base.data.children ? { children: base.data.children } : {}),
      ...(validatedOn ? { on: validatedOn } : {}),
    };
  }

  if (!Object.hasOwn(elements, root)) {
    return { ok: false, error: `Root element "${root}" is missing from elements` };
  }

  // Verify referential integrity, no cycles, and bounded nesting depth.
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const walk = (id: string, depth: number): string | null => {
    if (depth > MAX_SPEC_DEPTH) {
      return `Card spec exceeds maximum nesting depth of ${MAX_SPEC_DEPTH}`;
    }
    if (visiting.has(id)) {
      return `Card spec contains a cycle involving element "${id}"`;
    }
    if (visited.has(id)) {
      return `Card spec cannot reference element "${id}" more than once`;
    }
    const node = elements[id];
    if (!node) {
      return `Referenced child element "${id}" does not exist`;
    }
    visiting.add(id);
    for (const childId of node.children ?? []) {
      const err = walk(childId, depth + 1);
      if (err) return err;
    }
    visiting.delete(id);
    visited.add(id);
    return null;
  };
  const walkError = walk(root, 0);
  if (walkError) {
    return { ok: false, error: walkError };
  }

  return {
    ok: true,
    spec: {
      root,
      elements,
      ...(state !== undefined ? { state } : {}),
    },
  };
}

export const assistantRenderSpecSchema: z.ZodType<AssistantRenderSpec> = z
  .unknown()
  .superRefine((value, ctx) => {
    const result = validateAssistantRenderSpec(value);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: result.error });
    }
  })
  .transform((value) => {
    const result = validateAssistantRenderSpec(value);
    if (!result.ok) throw new Error(result.error);
    return result.spec;
  });

// ---------------------------------------------------------------------------
// Setting change proposals, handoffs, cards, messages, allowance
// ---------------------------------------------------------------------------

export const assistantSettingProposalPayloadSchema = z
  .object({
    settingKey: assistantSettingKeySchema,
    settingLabel: z.string().trim().min(1).max(160),
    appId: uuid.optional(),
    appName: z.string().trim().min(1).max(160).optional(),
    targetUserId: uuid.optional(),
    targetUserLabel: z.string().trim().min(1).max(200).optional(),
    currentDisplay: z.string().trim().min(1).max(240),
    proposedDisplay: z.string().trim().min(1).max(240),
    consequences: z.string().trim().min(1).max(500),
    confirmLabel: z.string().trim().min(1).max(80),
    liveFingerprint: z.string().trim().min(1).max(200),
    apply: z
      .object({
        service: z.enum(["control-plane", "agent-service"]),
        method: z.enum(["PUT", "PATCH", "POST", "DELETE"]),
        path: z.string().trim().min(1).max(300),
        body: z.record(z.string(), z.unknown()),
        useIdempotencyKey: z.boolean(),
        operationTracked: z.boolean().optional(),
      })
      .strict(),
    affectedApps: z
      .array(
        z
          .object({
            id: uuid,
            name: z.string().trim().min(1).max(160),
            slug: z.string().trim().min(1).max(160).nullable(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
export type AssistantSettingProposalPayload = z.infer<
  typeof assistantSettingProposalPayloadSchema
>;

export const assistantSettingProposalResultSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("setting_change"),
      proposal: assistantSettingProposalPayloadSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("needs_admin"),
      settingKey: assistantSettingKeySchema,
      settingLabel: z.string().trim().min(1).max(160),
      currentDisplay: z.string().trim().min(1).max(240),
      requestedDisplay: z.string().trim().min(1).max(240),
      guidance: z.string().trim().min(1).max(500),
    })
    .strict(),
  z
    .object({
      kind: z.literal("plan_upgrade_required"),
      settingKey: assistantSettingKeySchema,
      settingLabel: z.string().trim().min(1).max(160),
      currentPlan: z.string().trim().min(1).max(60),
      guidance: z.string().trim().min(1).max(500),
      routeKey: dashboardRouteKeySchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("link_only"),
      settingKey: assistantSettingKeySchema,
      settingLabel: z.string().trim().min(1).max(160),
      guidance: z.string().trim().min(1).max(500),
      routeKey: dashboardRouteKeySchema,
      routeLabel: z.string().trim().min(1).max(80),
    })
    .strict(),
  z
    .object({
      kind: z.literal("no_change"),
      settingKey: assistantSettingKeySchema,
      settingLabel: z.string().trim().min(1).max(160),
      currentDisplay: z.string().trim().min(1).max(240),
    })
    .strict(),
  z
    .object({
      kind: z.literal("invalid"),
      message: z.string().trim().min(1).max(500),
    })
    .strict(),
]);
export type AssistantSettingProposalResult = z.infer<
  typeof assistantSettingProposalResultSchema
>;

export const assistantHandoffPayloadSchema = z
  .object({
    targetType: z.enum(["new_app", "app", "sandbox"]),
    workspaceId: uuid,
    appId: uuid.optional(),
    appName: z.string().trim().min(1).max(160).optional(),
    sandboxId: uuid.optional(),
    sandboxName: z.string().trim().min(1).max(160).optional(),
    brief: z.string().trim().min(1).max(2_000),
    billingNotice: z.string().trim().min(1).max(240),
    buttonLabel: z.string().trim().min(1).max(80),
    linkedConversationId: uuid.optional(),
    linkedAppId: uuid.optional(),
  })
  .strict();
export type AssistantHandoffPayload = z.infer<typeof assistantHandoffPayloadSchema>;

export const assistantCardKindSchema = z.enum([
  "info",
  "setting_change",
  "needs_admin",
  "agent_handoff",
  "sandbox_handoff",
]);
export type AssistantCardKind = z.infer<typeof assistantCardKindSchema>;

export const assistantCardStateSchema = z.enum([
  "proposed",
  "applied",
  "cancelled",
  "failed",
  "expired",
  "outdated",
]);
export type AssistantCardState = z.infer<typeof assistantCardStateSchema>;

export const assistantCardSchema = z
  .object({
    id: uuid,
    kind: assistantCardKindSchema,
    title: z.string().trim().min(1).max(160),
    spec: assistantRenderSpecSchema,
    settingKey: assistantSettingKeySchema.nullable().optional(),
    settingPayload: assistantSettingProposalPayloadSchema.nullable().optional(),
    handoffPayload: assistantHandoffPayloadSchema.nullable().optional(),
    state: assistantCardStateSchema,
    expiresAt: isoDateTime.nullable(),
    resolvedAt: isoDateTime.nullable(),
    resolvedByLabel: z.string().trim().max(200).nullable().optional(),
    resolvedError: z.string().trim().max(500).nullable(),
    resolutionDetail: z.record(z.string(), z.unknown()).nullable().optional(),
    createdAt: isoDateTime,
  })
  .strict();
export type AssistantCard = z.infer<typeof assistantCardSchema>;

export const MAX_ASSISTANT_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const MAX_ASSISTANT_MESSAGE_ATTACHMENTS = 5;

export const assistantAttachmentSchema = z
  .object({
    id: uuid,
    name: z.string().min(1).max(1_024),
    size: z.number().int().min(0).max(MAX_ASSISTANT_ATTACHMENT_BYTES),
    mediaType: z.string().max(255),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type AssistantAttachment = z.infer<typeof assistantAttachmentSchema>;

export const assistantUploadBatchSchema = z
  .object({
    files: z
      .array(
        z
          .object({
            id: uuid,
            name: z.string().min(1).max(1_024),
            size: z.number().int().min(0).max(MAX_ASSISTANT_ATTACHMENT_BYTES),
            mediaType: z.string().max(255),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_ASSISTANT_MESSAGE_ATTACHMENTS),
  })
  .strict();
export type AssistantUploadBatch = z.infer<typeof assistantUploadBatchSchema>;

export const assistantMessageToolStepSchema = z
  .object({
    tool: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(160),
  })
  .strict();

export const assistantMessageSchema = z
  .object({
    id: uuid,
    seq: z.number().int().positive(),
    role: z.enum(["user", "assistant"]),
    text: z.string().max(20_000),
    attachments: z
      .array(assistantAttachmentSchema)
      .max(MAX_ASSISTANT_MESSAGE_ATTACHMENTS)
      .default([]),
    toolSteps: z.array(assistantMessageToolStepSchema).max(20).default([]),
    cards: z.array(assistantCardSchema).max(10).default([]),
    createdAt: isoDateTime,
  })
  .strict();
export type AssistantMessage = z.infer<typeof assistantMessageSchema>;

export const assistantAllowanceStatusSchema = z
  .object({
    usedRatio: z.number().min(0).max(1),
    exhausted: z.boolean(),
    resetAt: isoDateTime.nullable(),
    limitScope: z.enum(["window", "weekly", "installation"]).nullable(),
    chatAvailable: z.boolean(),
    unavailableReason: z.string().trim().max(300).nullable(),
  })
  .strict();
export type AssistantAllowanceStatus = z.infer<typeof assistantAllowanceStatusSchema>;

export const assistantConversationSnapshotSchema = z
  .object({
    conversationId: uuid,
    workspaceId: uuid,
    activeTurnId: uuid.nullable(),
    messages: z.array(assistantMessageSchema),
    allowance: assistantAllowanceStatusSchema,
    createdAt: isoDateTime,
    updatedAt: isoDateTime,
  })
  .strict();
export type AssistantConversationSnapshot = z.infer<
  typeof assistantConversationSnapshotSchema
>;

export const assistantSendMessageRequestSchema = z
  .object({
    requestId: uuid,
    text: z.string().trim().max(4_000).default(""),
    hiddenPrompt: z.string().trim().min(1).max(2_000).optional(),
    attachmentIds: z
      .array(uuid)
      .max(MAX_ASSISTANT_MESSAGE_ATTACHMENTS)
      .refine(
        (ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length,
        "Duplicate attachment IDs are not allowed.",
      )
      .optional(),
    pageContext: z
      .object({
        routeKey: z.string().trim().min(1).max(80).optional(),
        routeTitle: z.string().trim().min(1).max(160).optional(),
        appId: uuid.optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (v) => v.text.length > 0 || (v.attachmentIds?.length ?? 0) > 0,
    { message: "Provide a message or at least one attachment." },
  );
export type AssistantSendMessageRequest = z.infer<
  typeof assistantSendMessageRequestSchema
>;

export const assistantCardStateUpdateRequestSchema = z
  .object({
    state: z.enum(["applied", "cancelled", "failed", "expired", "outdated"]),
    error: z.string().trim().max(500).optional(),
    detail: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type AssistantCardStateUpdateRequest = z.infer<
  typeof assistantCardStateUpdateRequestSchema
>;

export const assistantCardVerifyResponseSchema = z
  .object({
    cardId: uuid,
    status: z.enum(["ready", "expired", "outdated", "already_resolved", "forbidden"]),
    currentDisplay: z.string().trim().max(240).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
export type AssistantCardVerifyResponse = z.infer<
  typeof assistantCardVerifyResponseSchema
>;

// ---------------------------------------------------------------------------
// Platform Admin -> AI capacity -> Assistant schemas
// ---------------------------------------------------------------------------

export const platformAdminAssistantAuthSourceSchema = z.enum([
  "api_key",
  "subscription",
]);
export type PlatformAdminAssistantAuthSource = z.infer<
  typeof platformAdminAssistantAuthSourceSchema
>;

/**
 * Longest an Assistant turn runs when its duration limit is empty: the
 * inference worker lives at most 15 minutes, less margins for its credential
 * reservation (agent-service checks this against the protocol maximum).
 */
export const ASSISTANT_LONGEST_TURN_MS = 14 * 60_000;

/** Largest value the turn-limit columns hold (PostgreSQL integer). */
const ASSISTANT_TURN_LIMIT_STORAGE_MAX = 2_147_483_647;

/**
 * A plan's Assistant limits. Which account and model answer is the plan's
 * Assistant routing list (AI capacity route lists).
 */
export const platformAdminAssistantPolicySchema = z
  .object({
    /** Length of the rolling per-person window; unused while windowAllowanceNanodollars is null. */
    windowHours: z.number().int().min(1).max(24),
    /** Spend limits: null means no limit, 0 blocks chat. */
    windowAllowanceNanodollars: aiNanodollarsSchema.nullable(),
    weeklyAllowanceNanodollars: aiNanodollarsSchema.nullable(),
    dailyInstallationCeilingNanodollars: aiNanodollarsSchema.nullable(),
    /**
     * Turn limits: null means no limit. A turn still ends when its inference
     * worker's lifetime runs out (INFERENCE_RUNTIME_MAX_DURATION_MS).
     */
    maxStepsPerTurn: z
      .number()
      .int()
      .min(1)
      .max(ASSISTANT_TURN_LIMIT_STORAGE_MAX)
      .nullable(),
    maxOutputTokensPerStep: z
      .number()
      .int()
      .min(1)
      .max(ASSISTANT_TURN_LIMIT_STORAGE_MAX)
      .nullable(),
    maxTurnDurationMs: z
      .number()
      .int()
      .min(1_000)
      .max(ASSISTANT_TURN_LIMIT_STORAGE_MAX)
      .nullable(),
    maxHistoryMessages: z
      .number()
      .int()
      .min(1)
      .max(ASSISTANT_TURN_LIMIT_STORAGE_MAX)
      .nullable(),
    updatedAt: isoDateTime.nullable().optional(),
  })
  .strict();
export type PlatformAdminAssistantPolicy = z.infer<
  typeof platformAdminAssistantPolicySchema
>;

export const platformAdminAssistantUsageUserSchema = z
  .object({
    userId: uuid,
    email: z.string().max(320).nullable().optional(),
    displayName: z.string().max(200).nullable().optional(),
    spent24hNanodollars: aiNanodollarsSchema,
    spent7dNanodollars: aiNanodollarsSchema,
    turns7d: z.number().int().nonnegative(),
  })
  .strict();

export const platformAdminAssistantSnapshotSchema = z
  .object({
    /** The plan whose settings `policy` holds; usage is installation-wide. */
    plan: aiPolicyPlanSchema.default("pro"),
    policy: platformAdminAssistantPolicySchema,
    /** The model the plan's list answers with now (its first row that can run). */
    resolvedModel: z.string().trim().min(1).max(240).nullable(),
    resolvedSource: platformAdminAssistantAuthSourceSchema.nullable(),
    hostRequiresApiKey: z.boolean(),
    usage: z
      .object({
        spent24hNanodollars: aiNanodollarsSchema,
        spent7dNanodollars: aiNanodollarsSchema,
        turns24h: z.number().int().nonnegative(),
        turns7d: z.number().int().nonnegative(),
        topUsers: z.array(platformAdminAssistantUsageUserSchema).max(50),
      })
      .strict(),
  })
  .strict();
export type PlatformAdminAssistantSnapshot = z.infer<
  typeof platformAdminAssistantSnapshotSchema
>;
