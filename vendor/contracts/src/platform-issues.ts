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
    requestId: requestIdSchema.optional(),
    operationId: uuid.optional(),
    command: z.string().trim().max(300).optional(),
    client: submitPlatformIssueClientSchema.optional(),
  })
  .strict();
export type SubmitPlatformIssueRequest = z.infer<
  typeof submitPlatformIssueRequestSchema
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
