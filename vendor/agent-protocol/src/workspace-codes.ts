/**
 * Client-visible error codes that still say "organisation", each with its
 * workspace name (decision D34). For one public CLI release cycle the older
 * code stays in an error's `code` and the workspace name travels beside it as
 * `details.workspaceCode`, so existing clients keep matching while new ones
 * move over. After that cycle `code` becomes the workspace name and the older
 * one moves to `details.legacyCode`; `workspaceErrorDetails` already handles
 * both directions. Match codes with `isErrorCode`, which treats both names as
 * the same refusal. The mapping is one to one.
 */
export const WORKSPACE_ERROR_CODES = {
  ORGANISATION_SETUP_REQUIRED: "WORKSPACE_SETUP_REQUIRED",
  ORGANISATION_SPENDING_LIMIT_REACHED: "WORKSPACE_SPENDING_LIMIT_REACHED",
  /** The HTTP refusal for building while the subscription lapsed. */
  organisation_subscription_required: "workspace_subscription_required",
  /** The capacity denial for the same state. */
  ORGANISATION_SUBSCRIPTION_REQUIRED: "WORKSPACE_SUBSCRIPTION_REQUIRED",
  ORGANISATION_ADMIN_REQUIRED: "WORKSPACE_ADMIN_REQUIRED",
  ORGANISATION_ACCESS_DENIED: "WORKSPACE_ACCESS_DENIED",
  /** Agent-service refusal of a chat in a workspace the person isn't in. */
  organisation_access_denied: "workspace_access_denied",
  ORGANISATION_NOT_FOUND: "WORKSPACE_NOT_FOUND",
  ORGANISATION_MEMBER_LIMIT_REACHED: "WORKSPACE_MEMBER_LIMIT_REACHED",
  ORGANISATIONS_DISABLED: "WORKSPACES_DISABLED",
  ORGANISATION_AI_DISABLED: "WORKSPACE_AI_DISABLED",
  ORGANISATION_AI_ALLOWANCE_EXHAUSTED: "WORKSPACE_AI_ALLOWANCE_EXHAUSTED",
  ORGANISATION_AI_BUDGET_EXHAUSTED: "WORKSPACE_AI_BUDGET_EXHAUSTED",
  ORGANISATION_OPENCLOUD_ALLOWANCE_EXHAUSTED: "WORKSPACE_OPENCLOUD_ALLOWANCE_EXHAUSTED",
  LAST_ORGANISATION_ADMIN: "LAST_WORKSPACE_ADMIN",
  ACCOUNT_DELETION_LAST_ORGANISATION_ADMIN: "ACCOUNT_DELETION_LAST_WORKSPACE_ADMIN",
  CUSTOM_INTEGRATION_ORGANISATION_ADMIN_REQUIRED: "CUSTOM_INTEGRATION_WORKSPACE_ADMIN_REQUIRED",
  FEATURE_FLAG_ORGANISATION_NOT_FOUND: "FEATURE_FLAG_WORKSPACE_NOT_FOUND",
} as const satisfies Readonly<Record<string, string>>;

export type LegacyWorkspaceErrorCode = keyof typeof WORKSPACE_ERROR_CODES;
export type WorkspaceErrorCode = (typeof WORKSPACE_ERROR_CODES)[LegacyWorkspaceErrorCode];

const toWorkspace: ReadonlyMap<string, string> = new Map(Object.entries(WORKSPACE_ERROR_CODES));
const toLegacy: ReadonlyMap<string, string> = new Map(
  Object.entries(WORKSPACE_ERROR_CODES).map(([legacy, workspace]) => [workspace, legacy]),
);

/** The workspace name of an older organisation code, or null when it has none. */
export function workspaceErrorCode(code: string | null | undefined): string | null {
  return code ? (toWorkspace.get(code) ?? null) : null;
}

/** The older organisation name of a workspace code, or null when it has none. */
export function legacyWorkspaceErrorCode(code: string | null | undefined): string | null {
  return code ? (toLegacy.get(code) ?? null) : null;
}

/**
 * The older name of a code when it has one, otherwise the code itself, so a
 * `switch` written for the older names also handles the workspace names.
 */
export function legacyErrorCode<T extends string | null | undefined>(code: T): T | LegacyWorkspaceErrorCode {
  return (legacyWorkspaceErrorCode(code) as LegacyWorkspaceErrorCode | null) ?? code;
}

/** Whether `code` is `expected`, under either its organisation or its workspace name. */
export function isErrorCode(code: string | null | undefined, expected: string): boolean {
  if (!code) return false;
  return legacyErrorCode(code) === legacyErrorCode(expected);
}

/**
 * Error details carrying the other name of `code`: `workspaceCode` beside an
 * older organisation code, or `legacyCode` beside a workspace code. Details
 * that aren't a plain object are returned unchanged.
 */
export function workspaceErrorDetails(code: string, details: unknown): unknown {
  const workspaceCode = workspaceErrorCode(code);
  const legacyCode = legacyWorkspaceErrorCode(code);
  if (!workspaceCode && !legacyCode) return details;
  if (details !== undefined && details !== null && (typeof details !== "object" || Array.isArray(details))) {
    return details;
  }
  return {
    ...((details ?? {}) as Record<string, unknown>),
    ...(workspaceCode ? { workspaceCode } : { legacyCode }),
  };
}
