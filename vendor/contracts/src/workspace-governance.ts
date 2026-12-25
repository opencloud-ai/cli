import { z } from "zod";
import { workspacePlanSchema } from "./organisation-directory.js";

const uuid = z.string().uuid();
const isoTimestamp = z.string();

/**
 * Workspace governance features and whether each is live in this release.
 * A feature is live only once the server enforces it on every path (REST,
 * CLI, MCP, the Agent's owner credential and platform administration). The
 * dashboard shows a control, and `/pricing` claims a feature, only while it
 * is live here, so each claim turns on with its feature.
 */
export const WORKSPACE_FEATURES = [
  "auditLog",
  "disallowPublicApps",
  "deleteProtection",
  "adminOnlyPublish",
  "requireEmailLink",
  "alertWebhooks",
  "sso",
  "moveApp",
  "freeBadge",
] as const;
export type WorkspaceFeature = (typeof WORKSPACE_FEATURES)[number];

export const WORKSPACE_FEATURES_LIVE: Readonly<Record<WorkspaceFeature, boolean>> = Object.freeze({
  auditLog: true,
  disallowPublicApps: true,
  deleteProtection: true,
  adminOnlyPublish: true,
  requireEmailLink: true,
  alertWebhooks: true,
  sso: true,
  moveApp: true,
  freeBadge: false,
});

/** How each feature is named wherever it is claimed (plain words, no product jargon). */
export const WORKSPACE_FEATURE_CLAIMS: Readonly<Record<WorkspaceFeature, string>> = Object.freeze({
  auditLog: "workspace activity log",
  disallowPublicApps: "no-public-apps policy",
  deleteProtection: "delete protection",
  adminOnlyPublish: "admin-only publishing",
  requireEmailLink: "email-link-only sign-in",
  alertWebhooks: "alert webhooks",
  sso: "single sign-on",
  moveApp: "moving apps between workspaces",
  freeBadge: "Hosted on OpenCloud badge",
});

/** The features an Enterprise workspace's governance claims list, in order. */
export const WORKSPACE_GOVERNANCE_CLAIM_ORDER: readonly WorkspaceFeature[] = Object.freeze([
  "auditLog",
  "disallowPublicApps",
  "deleteProtection",
  "adminOnlyPublish",
  "requireEmailLink",
  "alertWebhooks",
  "sso",
]);

/**
 * The governance features live in this release, as one plain-words list such
 * as "Workspace activity log, no-public-apps policy and delete protection".
 */
export function liveWorkspaceGovernanceClaim(): string | null {
  const live = WORKSPACE_GOVERNANCE_CLAIM_ORDER.filter((feature) => WORKSPACE_FEATURES_LIVE[feature]).map(
    (feature) => WORKSPACE_FEATURE_CLAIMS[feature],
  );
  if (!live.length) return null;
  const text = live.length === 1 ? live[0]! : `${live.slice(0, -1).join(", ")} and ${live.at(-1)!}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Whether a governance feature is live in this release. */
export function workspaceFeatureLive(feature: WorkspaceFeature): boolean {
  return WORKSPACE_FEATURES_LIVE[feature];
}

export const workspaceAuditEventSchema = z.object({
  id: z.string(),
  createdAt: isoTimestamp,
  actorType: z.string(),
  actorId: z.string(),
  actorEmail: z.string().nullable(),
  action: z.string(),
  appId: uuid.nullable(),
  result: z.enum(["succeeded", "failed", "denied"]),
  requestId: z.string().nullable(),
});
export type WorkspaceAuditEvent = z.infer<typeof workspaceAuditEventSchema>;

/** Which events a listing or export covers. */
export const workspaceAuditLogFilterSchema = z.object({
  days: z.coerce.number().int().min(1).max(3650).optional(),
  action: z.string().trim().min(1).max(120).optional(),
  appId: uuid.optional(),
});
export type WorkspaceAuditLogFilter = z.infer<typeof workspaceAuditLogFilterSchema>;

export const workspaceAuditLogQuerySchema = workspaceAuditLogFilterSchema.extend({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** The previous page's nextCursor: newest first, by time and then event. */
  cursor: z.string().min(1).max(1024).optional(),
});
export type WorkspaceAuditLogQuery = z.infer<typeof workspaceAuditLogQuerySchema>;

export const workspaceAuditLogResponseSchema = z.object({
  plan: workspacePlanSchema,
  retentionDays: z.number().int().positive(),
  /** Whether CSV export is available for this workspace under its current plan or feature flags. */
  csvExportEnabled: z.boolean().optional(),
  events: z.array(workspaceAuditEventSchema),
  /** Older events follow from this cursor; null on the last page. */
  nextCursor: z.string().nullable(),
});
export type WorkspaceAuditLogResponse = z.infer<typeof workspaceAuditLogResponseSchema>;

export const workspaceSecurityPoliciesSchema = z.object({
  disallowPublicApps: z.boolean(),
  deleteProtection: z.boolean(),
  requirePasswordlessOrSso: z.boolean(),
  adminOnlyProductionPublish: z.boolean(),
  updatedAt: isoTimestamp.nullable(),
});
export type WorkspaceSecurityPolicies = z.infer<typeof workspaceSecurityPoliciesSchema>;

export const updateWorkspaceSecurityPoliciesRequestSchema = z
  .object({
    disallowPublicApps: z.boolean(),
    deleteProtection: z.boolean(),
    requirePasswordlessOrSso: z.boolean(),
    adminOnlyProductionPublish: z.boolean(),
    /**
     * Confirms that turning on disallowPublicApps makes the workspace's
     * public apps private. Without it the save is refused with
     * WORKSPACE_PUBLIC_APPS_EXIST, listing those apps in details.apps.
     */
    makePublicAppsPrivate: z.boolean().optional(),
  })
  .strict();
export type UpdateWorkspaceSecurityPoliciesRequest = z.infer<typeof updateWorkspaceSecurityPoliciesRequestSchema>;

/** An app a policy change affects. */
export const workspacePolicyAppSchema = z.object({
  id: uuid,
  name: z.string(),
  slug: z.string().nullable(),
});
export type WorkspacePolicyApp = z.infer<typeof workspacePolicyAppSchema>;

export const updateWorkspaceSecurityPoliciesResponseSchema = workspaceSecurityPoliciesSchema.extend({
  /** Apps this save made private; each converges through its own operation. */
  madePrivateApps: z.array(workspacePolicyAppSchema),
});
export type UpdateWorkspaceSecurityPoliciesResponse = z.infer<typeof updateWorkspaceSecurityPoliciesResponseSchema>;

/** Whether a workspace keeps this account on email-link sign-in, and which (D29). */
export const accountSignInPolicySchema = z.object({
  emailLinkRequired: z.boolean(),
  workspaces: z.array(z.object({ id: uuid, name: z.string() })),
  /**
   * The account's email domain signs in only through this provider
   * (enforced single sign-on). Passwords are refused; email links work only
   * for that workspace's admins.
   */
  singleSignOn: z.object({ domain: z.string(), label: z.string() }).nullable(),
});
export type AccountSignInPolicy = z.infer<typeof accountSignInPolicySchema>;

/** The destination a person picks when moving an app to another workspace. */
export const workspaceAppMovePreviewQuerySchema = z
  .object({ targetWorkspaceId: uuid })
  .strict();
export type WorkspaceAppMovePreviewQuery = z.infer<typeof workspaceAppMovePreviewQuerySchema>;

/**
 * Moves an app into another workspace the person also administers (D30).
 * `confirm` acknowledges what the preview listed: sharing starts over as
 * private, the destination's admins see the app's earlier Agent history,
 * and usage before the move stays with the old workspace.
 */
export const workspaceAppMoveRequestSchema = z
  .object({
    targetWorkspaceId: uuid,
    confirm: z.literal(true),
  })
  .strict();
export type WorkspaceAppMoveRequest = z.infer<typeof workspaceAppMoveRequestSchema>;

const workspaceAppMoveWorkspaceSchema = z.object({
  id: uuid,
  name: z.string(),
  plan: workspacePlanSchema,
});

/** Decimal amounts; `allowed` is null when the destination has no limit. */
const workspaceAppMoveLimitSchema = z.object({
  allowed: z.string().nullable(),
  used: z.string(),
  /** What the app would add there. */
  adds: z.string(),
});

/** Why a move can't go ahead now: the same refusal the move itself would give. */
export const workspaceAppMoveBlockerSchema = z.object({
  code: z.string().min(1).max(100),
  message: z.string().min(1).max(500),
});
export type WorkspaceAppMoveBlocker = z.infer<typeof workspaceAppMoveBlockerSchema>;

export const workspaceAppMovePersonSchema = z.object({
  userId: uuid,
  email: z.string(),
  name: z.string().nullable(),
  role: z.enum(["admin", "user"]),
});
export type WorkspaceAppMovePerson = z.infer<typeof workspaceAppMovePersonSchema>;

/** What moving an app would change, shown before the person confirms (D30). */
export const workspaceAppMovePreviewSchema = z.object({
  app: z.object({ id: uuid, name: z.string(), slug: z.string().nullable() }),
  from: workspaceAppMoveWorkspaceSchema,
  to: workspaceAppMoveWorkspaceSchema,
  sharing: z.object({
    /** Use and administration audiences now; both become private. */
    use: z.enum(["private", "people", "organisation", "public"]),
    admin: z.enum(["private", "people", "organisation"]),
    /** People who lose access, at most 50; peopleTotal counts all of them. */
    people: z.array(workspaceAppMovePersonSchema).max(50),
    peopleTotal: z.number().int().nonnegative(),
    /** Unanswered app invitations, which are cancelled. */
    openInvitations: z.number().int().nonnegative(),
    /** Integrations or AI accounts shared through someone's personal account, which must be connected again. */
    personalConnections: z.number().int().nonnegative(),
  }),
  /** The destination's admins, who will see the app's earlier Agent history. */
  destinationAdmins: z.number().int().nonnegative(),
  /** Workspace addresses that stop working; the app's own address and custom domains stay. */
  retiredAddresses: z.array(z.string()).max(20),
  customDomains: z.number().int().nonnegative(),
  limits: z.object({
    apps: workspaceAppMoveLimitSchema,
    storage: workspaceAppMoveLimitSchema,
    customDomains: workspaceAppMoveLimitSchema,
  }),
  /** Empty when the move can go ahead. */
  blockers: z.array(workspaceAppMoveBlockerSchema),
});
export type WorkspaceAppMovePreview = z.infer<typeof workspaceAppMovePreviewSchema>;

/** The events a workspace alert webhook can receive. */
export const WORKSPACE_ALERT_EVENTS = [
  "app.error",
  "app.repaired",
  "spending.warning",
  "spending.paused",
  "ai.low_balance",
] as const;
export const workspaceAlertEventSchema = z.enum(WORKSPACE_ALERT_EVENTS);
export type WorkspaceAlertEvent = z.infer<typeof workspaceAlertEventSchema>;

/** At most this many alert webhooks per workspace. */
export const WORKSPACE_ALERT_WEBHOOK_LIMIT = 10;

/** A saved webhook. The address is shown masked; the signing secret never again after it is issued. */
export const workspaceAlertWebhookSchema = z.object({
  id: uuid,
  name: z.string(),
  /** The host and the address's last four characters, such as `hooks.slack.com/…a1B2`. */
  urlMasked: z.string(),
  /** `slack` for Slack incoming webhooks (a Slack message body), otherwise `opencloud` (signed JSON). */
  format: z.enum(["opencloud", "slack"]),
  events: z.array(workspaceAlertEventSchema),
  enabled: z.boolean(),
  /** `failing`: switched off after 3 days of failed deliveries, and the admins were emailed. */
  disabledReason: z.enum(["admin", "failing"]).nullable(),
  disabledAt: isoTimestamp.nullable(),
  /** The first failed delivery since the last one that worked. */
  failingSince: isoTimestamp.nullable(),
  lastSuccessAt: isoTimestamp.nullable(),
  lastFailureAt: isoTimestamp.nullable(),
  /** Why the last delivery failed, such as `http_500` or `timeout`; never the response body. */
  lastFailure: z.string().nullable(),
  /** Increases each time the signing secret is rotated. */
  secretVersion: z.number().int().positive(),
  createdAt: isoTimestamp,
  updatedAt: isoTimestamp,
});
export type WorkspaceAlertWebhook = z.infer<typeof workspaceAlertWebhookSchema>;

export const workspaceAlertWebhooksResponseSchema = z.object({
  webhooks: z.array(workspaceAlertWebhookSchema),
  limit: z.number().int().positive(),
  events: z.array(workspaceAlertEventSchema),
});
export type WorkspaceAlertWebhooksResponse = z.infer<typeof workspaceAlertWebhooksResponseSchema>;

export const createWorkspaceAlertWebhookRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    /** A public https:// address on port 443. Saved sealed and shown masked. */
    url: z.string().trim().min(1).max(2048),
    /** Defaults to every event. */
    events: z.array(workspaceAlertEventSchema).min(1).max(WORKSPACE_ALERT_EVENTS.length).optional(),
  })
  .strict();
export type CreateWorkspaceAlertWebhookRequest = z.infer<typeof createWorkspaceAlertWebhookRequestSchema>;

export const updateWorkspaceAlertWebhookRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    events: z.array(workspaceAlertEventSchema).min(1).max(WORKSPACE_ALERT_EVENTS.length).optional(),
    /** Turning a webhook back on clears its failures; it receives only new events. */
    enabled: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.events !== undefined || value.enabled !== undefined, "Change at least one setting");
export type UpdateWorkspaceAlertWebhookRequest = z.infer<typeof updateWorkspaceAlertWebhookRequestSchema>;

/** A new webhook or a rotated secret: the signing secret is in this response only. */
export const workspaceAlertWebhookSecretResponseSchema = z.object({
  webhook: workspaceAlertWebhookSchema,
  /** Verify `OpenCloud-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` with it. */
  signingSecret: z.string(),
});
export type WorkspaceAlertWebhookSecretResponse = z.infer<typeof workspaceAlertWebhookSecretResponseSchema>;

export const testWorkspaceAlertWebhookResponseSchema = z.object({
  /** The test event's id, as its delivery carries it. */
  eventId: z.string(),
});
export type TestWorkspaceAlertWebhookResponse = z.infer<typeof testWorkspaceAlertWebhookResponseSchema>;

/**
 * Workspace single sign-on (OIDC, decision 0035 D32). An Enterprise workspace
 * (or any workspace when plans are not sold) binds one identity provider to one
 * of its verified email domains. The client secret is write-only: it is sealed
 * on the server and never returned.
 */
export const workspaceSsoProviderKindSchema = z.enum(["google", "microsoft", "oidc"]);
export type WorkspaceSsoProviderKind = z.infer<typeof workspaceSsoProviderKindSchema>;

/** Why the last connection test failed, as a fixed code. */
export const workspaceSsoErrorCodeSchema = z.enum([
  "state_invalid",
  "expired",
  "provider_changed",
  "provider_unavailable",
  "provider_refused",
  "provider_unreachable",
  "token_exchange_failed",
  "id_token_invalid",
  "signature_invalid",
  "issuer_mismatch",
  "audience_mismatch",
  "token_expired",
  "nonce_mismatch",
  "email_missing",
  "email_unverified",
  "domain_mismatch",
  "hosted_domain_mismatch",
  "tenant_mismatch",
  "guest_account",
  "account_blocked",
  "account_not_found",
  "test_session_changed",
]);
export type WorkspaceSsoErrorCode = z.infer<typeof workspaceSsoErrorCodeSchema>;

export const workspaceSsoProviderSchema = z.object({
  emailDomainId: uuid,
  domain: z.string(),
  kind: workspaceSsoProviderKindSchema,
  /** "Continue with …" on the sign-in page. */
  label: z.string(),
  displayName: z.string().nullable(),
  issuer: z.string(),
  tenantId: z.string().nullable(),
  clientId: z.string(),
  /** Always true: the secret is sealed and never returned. */
  clientSecretSet: z.literal(true),
  /** Whether the domain's verification is current, so sign-in can use it now. */
  domainVerified: z.boolean(),
  /** Accounts in the domain sign in only through this provider; workspace admins keep email links. */
  enforced: z.boolean(),
  /** Whether the current configuration passed a test sign-in; enforcing needs one. */
  tested: z.boolean(),
  testedAt: isoTimestamp.nullable(),
  lastTestError: workspaceSsoErrorCodeSchema.nullable(),
  /** Opens a test sign-in on the Auth host; it never creates a session. */
  testUrl: z.string(),
  updatedAt: isoTimestamp,
});
export type WorkspaceSsoProvider = z.infer<typeof workspaceSsoProviderSchema>;

export const workspaceSsoSettingsSchema = z.object({
  /** The redirect URI to register with the identity provider. */
  redirectUri: z.string(),
  providers: z.array(workspaceSsoProviderSchema),
  /** Verified domains of this workspace without a provider yet. */
  availableDomains: z.array(z.object({ id: uuid, domain: z.string() })),
});
export type WorkspaceSsoSettings = z.infer<typeof workspaceSsoSettingsSchema>;

export const putWorkspaceSsoProviderRequestSchema = z
  .object({
    kind: workspaceSsoProviderKindSchema,
    /** Required for generic OIDC; Google and Microsoft issuers are fixed. */
    issuer: z.string().trim().url().max(2048).optional(),
    /** Microsoft Entra directory (tenant) ID. */
    tenantId: z.string().trim().toLowerCase().pipe(z.uuid()).optional(),
    clientId: z.string().trim().min(1).max(512),
    /** Required when adding a provider; leave out to keep the saved secret. */
    clientSecret: z.string().min(1).max(4096).optional(),
    displayName: z.string().trim().min(1).max(60).optional(),
  })
  .strict();
export type PutWorkspaceSsoProviderRequest = z.infer<typeof putWorkspaceSsoProviderRequestSchema>;

export const workspaceSsoEnforcementRequestSchema = z.object({ enforced: z.boolean() }).strict();
export type WorkspaceSsoEnforcementRequest = z.infer<typeof workspaceSsoEnforcementRequestSchema>;
