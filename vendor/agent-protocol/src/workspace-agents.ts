import { z } from "zod";
import { isoTimestampSchema } from "./identifiers.js";
import {
  clipUtf16Safe,
  redactSandboxTranscriptText,
  sandboxEngineIdSchema,
  sandboxIdSchema,
} from "./sandbox-primitives.js";

export const WORKSPACE_AGENTS_MAX_LIST_LIMIT = 50;
export const WORKSPACE_AGENTS_DEFAULT_LIST_LIMIT = 20;
export const WORKSPACE_AGENTS_MAX_READ_LIMIT = 30;
export const WORKSPACE_AGENTS_DEFAULT_READ_LIMIT = 10;
export const WORKSPACE_AGENTS_MIN_ITEM_CHARS = 100;
export const WORKSPACE_AGENTS_MAX_ITEM_CHARS = 2_000;
export const WORKSPACE_AGENTS_DEFAULT_ITEM_CHARS = 600;
export const WORKSPACE_AGENTS_MAX_TASKS = 25;
export const WORKSPACE_AGENTS_DEFAULT_POLL_INTERVAL_MS = 10_000;
export const WORKSPACE_AGENTS_ACTIVE_POLL_INTERVAL_MS = 5_000;
export const WORKSPACE_AGENTS_MAX_API_BYTES = 32 * 1024;
export const WORKSPACE_AGENTS_MAX_ASSISTANT_BYTES = 10_000;

export const workspaceAgentKindSchema = z.enum([
  "app",
  "standalone",
  "sandbox",
]);
export type WorkspaceAgentKind = z.infer<typeof workspaceAgentKindSchema>;

export const workspaceAgentStateSchema = z.enum([
  "working",
  "queued",
  "waiting",
  "idle",
  "sleeping",
  "unknown",
]);
export type WorkspaceAgentState = z.infer<typeof workspaceAgentStateSchema>;

export const workspaceAgentAttentionReasonSchema = z.enum([
  "pending_question",
  "awaiting_permission",
  "unresolved_alert",
  "run_failed",
  "provider_blocked",
  "recovery_required",
]);
export type WorkspaceAgentAttentionReason = z.infer<
  typeof workspaceAgentAttentionReasonSchema
>;

export const workspaceAgentSourceSchema = z.enum([
  "live",
  "persisted",
  "unavailable",
]);
export type WorkspaceAgentSource = z.infer<typeof workspaceAgentSourceSchema>;

export const workspaceAgentReadViewSchema = z.enum([
  "digest",
  "messages",
  "activity",
]);
export type WorkspaceAgentReadView = z.infer<
  typeof workspaceAgentReadViewSchema
>;

const HOSTED_AGENT_REF_RE =
  /^hosted:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const SANDBOX_AGENT_REF_RE =
  /^sandbox:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|legacy):(claude|codex|agy):([^\x00-\x1f\x7f]{1,200})$/i;

export type ParsedWorkspaceAgentRef =
  | {
      readonly kind: "hosted";
      readonly threadId: string;
    }
  | {
      readonly kind: "sandbox";
      readonly sandboxId: string | null;
      readonly engine: z.infer<typeof sandboxEngineIdSchema>;
      readonly sessionId: string;
    };

export function parseWorkspaceAgentRef(
  raw: string,
): ParsedWorkspaceAgentRef | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 280) return null;
  const hosted = HOSTED_AGENT_REF_RE.exec(trimmed);
  if (hosted) {
    return {
      kind: "hosted",
      threadId: hosted[1]!.toLowerCase(),
    };
  }
  const sandbox = SANDBOX_AGENT_REF_RE.exec(trimmed);
  if (sandbox) {
    const rawSandboxId = sandbox[1]!.toLowerCase();
    const engine = sandbox[2]!.toLowerCase() as z.infer<
      typeof sandboxEngineIdSchema
    >;
    const sessionId = sandbox[3]!.trim();
    if (!sessionId || sessionId.length > 200) return null;
    return {
      kind: "sandbox",
      sandboxId: rawSandboxId === "legacy" ? null : rawSandboxId,
      engine,
      sessionId,
    };
  }
  return null;
}

export function formatHostedAgentRef(threadId: string): string {
  return `hosted:${z.uuid().parse(threadId).toLowerCase()}`;
}

export function formatSandboxAgentRef(
  sandboxId: string | null | undefined,
  engine: z.infer<typeof sandboxEngineIdSchema>,
  sessionId: string,
): string {
  const scope = sandboxId ? z.uuid().parse(sandboxId).toLowerCase() : "legacy";
  const cleanSession = sessionId.trim();
  if (
    !cleanSession ||
    cleanSession.length > 200 ||
    /[\x00-\x1f\x7f]/.test(cleanSession)
  ) {
    throw new Error("Invalid sandbox session ID for agentRef");
  }
  return `sandbox:${scope}:${sandboxEngineIdSchema.parse(engine)}:${cleanSession}`;
}

export function tryFormatSandboxAgentRef(
  sandboxId: string | null | undefined,
  engine: z.infer<typeof sandboxEngineIdSchema>,
  sessionId: string,
): string | null {
  try {
    return formatSandboxAgentRef(sandboxId, engine, sessionId);
  } catch {
    return null;
  }
}

export const workspaceAgentRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(280)
  .refine(
    (value) => parseWorkspaceAgentRef(value) !== null,
    "agentRef must be hosted:<threadUuid> or sandbox:<sandboxUuid|legacy>:<claude|codex|agy>:<sessionId>",
  );

/**
 * Redacts token-shaped credentials and clips safely to UTF-16 boundaries.
 */
export function redactWorkspaceAgentText(
  value: string,
  maxChars: number,
): string {
  const cleaned = redactSandboxTranscriptText(value).trim();
  if (cleaned.length <= maxChars) return cleaned;
  if (maxChars <= 1) return clipUtf16Safe(cleaned, maxChars);
  return `${clipUtf16Safe(cleaned, maxChars - 1)}…`;
}

export const workspaceAgentAppMetaSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(160),
  slug: z.string().max(120).nullable(),
  state: z.string().min(1).max(64),
  activeVersion: z.string().max(80).nullable(),
});
export type WorkspaceAgentAppMeta = z.infer<typeof workspaceAgentAppMetaSchema>;

export const workspaceAgentCurrentTaskSchema = z.object({
  inProgress: z.string().max(200).nullable(),
  completedCount: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
});
export type WorkspaceAgentCurrentTask = z.infer<
  typeof workspaceAgentCurrentTaskSchema
>;

export const workspaceAgentDigestSchema = z.object({
  agentRef: workspaceAgentRefSchema,
  kind: workspaceAgentKindSchema,
  isSelf: z.boolean(),
  title: z.string().min(1).max(160),
  app: workspaceAgentAppMetaSchema.nullable(),
  sandboxId: sandboxIdSchema.nullable().optional(),
  sandboxName: z.string().max(80).nullable().optional(),
  engineOrHarness: z.string().min(1).max(120),
  state: workspaceAgentStateSchema,
  phase: z.string().max(64).nullable(),
  needsAttention: z.boolean(),
  attentionReason: workspaceAgentAttentionReasonSchema.nullable(),
  activeActorLabel: z.string().max(160).nullable(),
  latestRequestPreview: z.string().max(240).nullable(),
  currentTask: workspaceAgentCurrentTaskSchema.nullable(),
  latestToolSummary: z.string().max(220).nullable(),
  latestReplyPreview: z.string().max(240).nullable(),
  pendingPromptPreview: z.string().max(240).nullable(),
  latestReleaseOutcome: z.string().max(240).nullable(),
  observedAt: isoTimestampSchema,
  source: workspaceAgentSourceSchema,
  updatedAt: isoTimestampSchema.nullable(),
  archived: z.boolean().optional(),
  untrustedSource: z.literal("workspace-agent"),
});
export type WorkspaceAgentDigest = z.infer<typeof workspaceAgentDigestSchema>;

export const workspaceAgentTaskItemSchema = z.object({
  content: z.string().min(1).max(200),
  status: z.enum(["pending", "in_progress", "completed", "cancelled"]),
});
export type WorkspaceAgentTaskItem = z.infer<
  typeof workspaceAgentTaskItemSchema
>;

export const workspaceAgentActivityItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("message"),
    id: z.string().min(1).max(200),
    role: z.enum(["user", "assistant", "system"]),
    actorLabel: z.string().max(160).nullable(),
    text: z.string().max(WORKSPACE_AGENTS_MAX_ITEM_CHARS + 32),
    attachmentCount: z.number().int().nonnegative().optional(),
    occurredAt: isoTimestampSchema.nullable(),
  }),
  z.object({
    kind: z.literal("tool"),
    id: z.string().min(1).max(200),
    toolName: z.string().min(1).max(120),
    status: z.enum(["running", "completed", "failed", "denied"]),
    summary: z.string().max(320),
    occurredAt: isoTimestampSchema.nullable(),
  }),
  z.object({
    kind: z.literal("subagent"),
    id: z.string().min(1).max(200),
    subagentKind: z.string().min(1).max(64),
    status: z.string().min(1).max(64),
    summary: z.string().max(400),
    occurredAt: isoTimestampSchema.nullable(),
  }),
  z.object({
    kind: z.literal("app_event"),
    id: z.string().min(1).max(200),
    eventKind: z.string().min(1).max(64),
    outcome: z.string().max(64).nullable(),
    actorLabel: z.string().max(160).nullable(),
    summary: z.string().max(400),
    occurredAt: isoTimestampSchema.nullable(),
  }),
  z.object({
    kind: z.literal("release"),
    id: z.string().min(1).max(200),
    outcome: z.string().min(1).max(64),
    summary: z.string().max(400),
    occurredAt: isoTimestampSchema.nullable(),
  }),
]);
export type WorkspaceAgentActivityItem = z.infer<
  typeof workspaceAgentActivityItemSchema
>;

export const workspaceAgentsSelfHintSchema = z.object({
  sandboxId: sandboxIdSchema.optional(),
  engine: sandboxEngineIdSchema.optional(),
  sessionId: z.string().trim().min(1).max(200).optional(),
});
export type WorkspaceAgentsSelfHint = z.infer<
  typeof workspaceAgentsSelfHintSchema
>;

export const workspaceAgentsListRequestSchema = z.object({
  kinds: z.array(workspaceAgentKindSchema).min(1).max(3).optional(),
  appId: z.uuid().optional(),
  states: z.array(workspaceAgentStateSchema).min(1).max(6).optional(),
  needsAttentionOnly: z.boolean().optional(),
  query: z.string().trim().min(1).max(100).optional(),
  includeSelf: z.boolean().optional(),
  includeArchived: z.boolean().optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(WORKSPACE_AGENTS_MAX_LIST_LIMIT)
    .optional(),
  selfHint: workspaceAgentsSelfHintSchema.optional(),
});
export type WorkspaceAgentsListRequest = z.infer<
  typeof workspaceAgentsListRequestSchema
>;

export const workspaceAgentsListResponseSchema = z.object({
  schemaVersion: z.literal(1),
  workspaceId: z.uuid(),
  observedAt: isoTimestampSchema,
  agents: z.array(workspaceAgentDigestSchema),
  truncated: z.boolean(),
  appsTruncated: z.boolean().optional(),
  suggestedPollIntervalMs: z.number().int().positive(),
  untrustedSource: z.literal("workspace-agent"),
});
export type WorkspaceAgentsListResponse = z.infer<
  typeof workspaceAgentsListResponseSchema
>;

export const workspaceAgentReadRequestSchema = z
  .object({
    agentRef: workspaceAgentRefSchema.optional(),
    appId: z.uuid().optional(),
    view: workspaceAgentReadViewSchema.optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(WORKSPACE_AGENTS_MAX_READ_LIMIT)
      .optional(),
    beforeCursor: z.string().trim().min(1).max(128).optional(),
    maxCharsPerItem: z
      .number()
      .int()
      .min(WORKSPACE_AGENTS_MIN_ITEM_CHARS)
      .max(WORKSPACE_AGENTS_MAX_ITEM_CHARS)
      .optional(),
    selfHint: workspaceAgentsSelfHintSchema.optional(),
  })
  .refine(
    (value) => Boolean(value.agentRef || value.appId),
    "Provide either agentRef or appId.",
  );
export type WorkspaceAgentReadRequest = z.infer<
  typeof workspaceAgentReadRequestSchema
>;

export const workspaceAgentReadResponseSchema = z.object({
  schemaVersion: z.literal(1),
  workspaceId: z.uuid(),
  view: workspaceAgentReadViewSchema,
  digest: workspaceAgentDigestSchema,
  tasks: z.array(workspaceAgentTaskItemSchema).max(WORKSPACE_AGENTS_MAX_TASKS),
  items: z.array(workspaceAgentActivityItemSchema),
  nextCursor: z.string().max(128).nullable(),
  truncated: z.boolean(),
  suggestedPollIntervalMs: z.number().int().positive(),
  untrustedSource: z.literal("workspace-agent"),
});
export type WorkspaceAgentReadResponse = z.infer<
  typeof workspaceAgentReadResponseSchema
>;

/**
 * Editable app metadata returned by control-plane's internal Access Policy
 * projection (`POST /_internal/agent-app-access/workspace-editable-apps`).
 */
export const workspaceEditableAppItemSchema = z.object({
  id: z.uuid(),
  name: z.string().max(160).nullable(),
  slug: z.string().max(120).nullable(),
  ownerUserId: z.uuid(),
  role: z.enum(["owner", "builder"]),
  identityStatus: z.enum(["pending", "assigned"]),
  state: z.string().min(1).max(64),
  activeDeploymentId: z.uuid().nullable(),
  activeVersion: z.string().max(80).nullable(),
  updatedAt: isoTimestampSchema.nullable(),
});
export type WorkspaceEditableAppItem = z.infer<
  typeof workspaceEditableAppItemSchema
>;

export const workspaceEditableAppsRequestSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    userId: z.uuid(),
    workspaceId: z.uuid(),
    appId: z.uuid().optional(),
    includeArchived: z.boolean().optional(),
  })
  .strict();
export type WorkspaceEditableAppsRequest = z.infer<
  typeof workspaceEditableAppsRequestSchema
>;

export const workspaceEditableAppsResponseSchema = z
  .object({
    schemaVersion: z.literal(1),
    workspaceActive: z.boolean(),
    apps: z.array(workspaceEditableAppItemSchema).max(100),
    truncated: z.boolean(),
  })
  .strict();
export type WorkspaceEditableAppsResponse = z.infer<
  typeof workspaceEditableAppsResponseSchema
>;
