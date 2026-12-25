import { z } from "zod";

const uuid = z.uuid();
const timestamp = z.iso.datetime({ offset: true });
const requestIdSchema = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);

export const USER_PLATFORM_ISSUE_STATUSES = [
  "new",
  "in_progress",
  "resolved",
  "wont_fix",
] as const;

export const userPlatformIssueStatusSchema = z.enum(USER_PLATFORM_ISSUE_STATUSES);
export type UserPlatformIssueStatus = z.infer<typeof userPlatformIssueStatusSchema>;

export const userPlatformIssueTerminalStatusSchema = z.enum([
  "resolved",
  "wont_fix",
]);
export type UserPlatformIssueTerminalStatus = z.infer<
  typeof userPlatformIssueTerminalStatusSchema
>;

export const platformIssueNumberSchema = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

export const platformIssueNumberPathSchema = z
  .string()
  .regex(/^[1-9][0-9]{0,14}$/, "Issue number must be a positive integer");

export const submitPlatformIssueClientSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    version: z.string().trim().max(100).optional(),
    platform: z.string().trim().max(100).optional(),
    arch: z.string().trim().max(100).optional(),
    runtime: z.string().trim().max(100).optional(),
  })
  .strict();

/** Caller-supplied input when submitting a tracked platform issue. */
export const submitPlatformIssueRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    details: z.string().trim().max(4_000).optional(),
    errorText: z.string().trim().max(4_000).optional(),
    appId: uuid.optional(),
    organisationId: uuid.optional(),
    requestId: requestIdSchema.optional(),
    operationId: uuid.optional(),
    runId: uuid.optional(),
    threadId: uuid.optional(),
    command: z.string().trim().max(300).optional(),
    notifyOnResolution: z.boolean().optional(),
    client: submitPlatformIssueClientSchema.optional(),
  })
  .strict();
export type SubmitPlatformIssueRequest = z.infer<
  typeof submitPlatformIssueRequestSchema
>;

/** Preview input mirroring submission fields so the preview matches storage verbatim. */
export const previewPlatformIssueRequestSchema = submitPlatformIssueRequestSchema;
export type PreviewPlatformIssueRequest = z.infer<
  typeof previewPlatformIssueRequestSchema
>;

export const platformIssuePreviewFieldSchema = z
  .object({
    key: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(160),
    value: z.string().max(4_000),
  })
  .strict();
export type PlatformIssuePreviewField = z.infer<
  typeof platformIssuePreviewFieldSchema
>;

export const previewPlatformIssueResponseSchema = z
  .object({
    summaryFields: z.array(platformIssuePreviewFieldSchema).min(1).max(20),
    allStoredFields: z.array(platformIssuePreviewFieldSchema).min(1).max(30),
    notAttachedNotice: z.string().trim().min(1).max(500),
    autoCaptureNotice: z.string().trim().min(1).max(500).nullable(),
  })
  .strict();
export type PreviewPlatformIssueResponse = z.infer<
  typeof previewPlatformIssueResponseSchema
>;

/**
 * Strictly reporter-scoped projection of one user-submitted platform issue.
 * Never exposes internal issues, other reporters, admin triage notes, actor
 * identities, or internal occurrence/activity records.
 */
export const userPlatformIssueSchema = z.object({
  issueNumber: platformIssueNumberSchema,
  status: userPlatformIssueStatusSchema,
  title: z.string(),
  details: z.string().nullable(),
  appId: uuid.nullable(),
  requestId: z.string().nullable(),
  operationId: uuid.nullable(),
  createdAt: timestamp,
  statusChangedAt: timestamp.nullable(),
  resolvedAt: timestamp.nullable(),
  /** True when the issue reached resolved or wont_fix since the caller last acknowledged updates. */
  notificationPending: z.boolean(),
  notifyOnResolution: z.boolean().optional(),
});
export type UserPlatformIssue = z.infer<typeof userPlatformIssueSchema>;

export const listUserPlatformIssuesQuerySchema = z
  .object({
    /** `open` is `new` plus `in_progress`. Defaults to `all`. */
    status: z.enum([...USER_PLATFORM_ISSUE_STATUSES, "open", "all"]).default("all"),
    /** When `"true"`, returns only issues with an unacknowledged terminal status notification. */
    unseen: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().min(1).max(400).optional(),
  })
  .strict();
export type ListUserPlatformIssuesQuery = z.infer<
  typeof listUserPlatformIssuesQuerySchema
>;

export const listUserPlatformIssuesResponseSchema = z.object({
  issues: z.array(userPlatformIssueSchema),
  nextCursor: z.string().nullable(),
  pendingNotificationCount: z.number().int().nonnegative(),
});
export type ListUserPlatformIssuesResponse = z.infer<
  typeof listUserPlatformIssuesResponseSchema
>;

export const ackPlatformIssueNotificationItemSchema = z
  .object({
    issueNumber: platformIssueNumberSchema,
    status: userPlatformIssueTerminalStatusSchema,
    statusChangedAt: timestamp.nullable(),
  })
  .strict();

export const ackPlatformIssueNotificationsRequestSchema = z
  .object({
    acknowledgements: z
      .array(ackPlatformIssueNotificationItemSchema)
      .min(1)
      .max(100),
  })
  .strict();
export type AckPlatformIssueNotificationsRequest = z.infer<
  typeof ackPlatformIssueNotificationsRequestSchema
>;

export const ackPlatformIssueNotificationsResponseSchema = z.object({
  acknowledged: z.number().int().nonnegative(),
});
export type AckPlatformIssueNotificationsResponse = z.infer<
  typeof ackPlatformIssueNotificationsResponseSchema
>;

export const customerPlatformUpdateIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|submission:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i, "Invalid platform update ID");

export const listCustomerPlatformUpdatesQuerySchema = z
  .object({
    workspaceId: uuid,
    threadId: uuid.optional(),
  })
  .strict();
export type ListCustomerPlatformUpdatesQuery = z.infer<
  typeof listCustomerPlatformUpdatesQuerySchema
>;

/**
 * Customer-safe resolved platform update rendered in OpenCloud Assistant's
 * "Platform updates" section and on the matching interrupted Agent chat banner.
 * Never includes internal admin notes or internal auto-captured issue numbers.
 */
export const customerPlatformUpdateSchema = z
  .object({
    id: customerPlatformUpdateIdSchema,
    source: z.enum(["notice", "submission"]),
    /** Present ONLY when this update corresponds to the caller's own submitted report. */
    issueNumber: platformIssueNumberSchema.nullable(),
    summary: z.string().trim().min(1).max(500),
    conversationKind: z.enum(["app", "standalone"]).nullable(),
    appId: uuid.nullable(),
    appName: z.string().trim().min(1).max(200).nullable(),
    threadId: uuid.nullable(),
    failedRunId: uuid.nullable(),
    canContinue: z.boolean(),
    continueTargetPath: z.string().trim().min(1).max(300).nullable(),
    continueDraft: z.string().trim().min(1).max(500).nullable(),
    resolvedAt: timestamp,
  })
  .strict();
export type CustomerPlatformUpdate = z.infer<
  typeof customerPlatformUpdateSchema
>;

export const listCustomerPlatformUpdatesResponseSchema = z
  .object({
    updates: z.array(customerPlatformUpdateSchema).max(50),
  })
  .strict();
export type ListCustomerPlatformUpdatesResponse = z.infer<
  typeof listCustomerPlatformUpdatesResponseSchema
>;

export const ackCustomerPlatformUpdateResponseSchema = z
  .object({
    acknowledged: z.boolean(),
  })
  .strict();
export type AckCustomerPlatformUpdateResponse = z.infer<
  typeof ackCustomerPlatformUpdateResponseSchema
>;
