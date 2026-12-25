/** Framework-neutral route paths shared by dashboard hosting and navigation. */
export const dashboardRoutePaths = {
  apps: "/apps",
  chats: "/chats",
  "chat-new": "/chats/new",
  "chat-assistant": "/chats/assistant",
  "chat-detail": "/chats/:conversationId",
  welcome: "/welcome",
  organisations: "/workspaces",
  organisation: "/workspaces/:organisationId",
  "organisation-apps": "/workspaces/:organisationId/apps",
  "organisation-settings": "/workspaces/:organisationId/settings",
  "organisation-people": "/workspaces/:organisationId/people",
  "organisation-invitations": "/workspaces/:organisationId/people/invitations",
  "organisation-member": "/workspaces/:organisationId/people/:memberId",
  "organisation-ai": "/workspaces/:organisationId/ai",
  "organisation-ai-connect": "/workspaces/:organisationId/ai/connect",
  "organisation-sandboxes": "/workspaces/:organisationId/sandboxes",
  "organisation-capacity": "/workspaces/:organisationId/capacity",
  "organisation-activity": "/workspaces/:organisationId/activity",
  "organisation-billing": "/workspaces/:organisationId/billing",
  "organisation-governance": "/workspaces/:organisationId/governance",
  "organisation-integrations": "/workspaces/:organisationId/integrations",
  "organisation-images": "/workspaces/:organisationId/images",
  "organisation-storage": "/workspaces/:organisationId/storage",
  workspace: "/organisations/:organisationId/workspaces/:workspaceId",
  "workspace-apps": "/organisations/:organisationId/workspaces/:workspaceId/apps",
  "workspace-settings": "/organisations/:organisationId/workspaces/:workspaceId/settings",
  "workspace-members": "/organisations/:organisationId/workspaces/:workspaceId/members",
  "workspace-capacity": "/organisations/:organisationId/workspaces/:workspaceId/capacity",
  invitation: "/invitations/:invitationId",
  "app-invitation": "/app-invitations/:invitationId",
  "account-usage": "/usage",
  "account-activity": "/activity",
  "account-billing": "/billing",
  build: "/build",
  "account-integrations": "/integrations",
  "integration-ai": "/integrations/ai",
  "integration-ai-connect": "/integrations/ai/connect",
  "integration-mcp": "/integrations/mcp",
  "integration-google-workspace": "/integrations/google-workspace",
  "integration-asana": "/integrations/asana",
  "integration-hubspot": "/integrations/hubspot",
  "integration-bank-account-data": "/integrations/bank-account-data",
  "integration-wise": "/integrations/wise",
  "integration-slack": "/integrations/slack",
  "integration-telegram": "/integrations/telegram",
  "integration-custom": "/integrations/custom/:providerAppId",
  preferences: "/preferences",
  overview: "/apps/:appId",
  agent: "/apps/:appId/agent",
  releases: "/apps/:appId/releases",
  "release-detail": "/apps/:appId/releases/:detailId",
  "verification-detail": "/apps/:appId/verifications/:detailId",
  backups: "/apps/:appId/backups",
  "backup-detail": "/apps/:appId/backups/:detailId",
  files: "/apps/:appId/files",
  "app-storage": "/apps/:appId/storage",
  "agent-tasks": "/apps/:appId/agent-tasks",
  "agent-task-run": "/apps/:appId/agent-task-runs/:detailId",
  access: "/apps/:appId/access",
  secrets: "/apps/:appId/secrets",
  integrations: "/apps/:appId/integrations",
  "app-integration-detail": "/apps/:appId/integrations/:detailId",
  jobs: "/apps/:appId/jobs",
  containers: "/apps/:appId/containers",
  "container-detail": "/apps/:appId/containers/:detailId",
  "container-execution": "/apps/:appId/container-executions/:detailId",
  "app-images": "/apps/:appId/images",
  "job-detail": "/apps/:appId/jobs/:detailId",
  "background-jobs": "/apps/:appId/background-jobs",
  "background-job-detail": "/apps/:appId/background-jobs/:detailId",
  emails: "/apps/:appId/emails",
  "email-detail": "/apps/:appId/emails/:detailId",
  notifications: "/apps/:appId/notifications",
  "notification-detail": "/apps/:appId/notifications/:detailId",
  visitors: "/apps/:appId/visitors",
  usage: "/apps/:appId/usage",
  logs: "/apps/:appId/logs",
  alerts: "/apps/:appId/alerts",
  "alert-detail": "/apps/:appId/alerts/:detailId",
  activity: "/apps/:appId/activity",
  "operation-detail": "/apps/:appId/activity/:detailId",
  settings: "/apps/:appId/settings",
  ai: "/apps/:appId/ai",
} as const;

export type DashboardRouteKey = keyof typeof dashboardRoutePaths;
export const dashboardRouteKeys = Object.keys(
  dashboardRoutePaths,
) as DashboardRouteKey[];

/** Pages inside one workspace's dashboard, relative to `/workspaces/:id`. */
export type WorkspaceDashboardSection =
  | "apps"
  | "settings"
  | "people"
  | "people/invitations"
  | "ai"
  | "ai/connect"
  | "sandboxes"
  | "capacity"
  | "activity"
  | "billing"
  | "governance"
  | "integrations"
  | "images"
  | "storage";

/**
 * The canonical dashboard path of one workspace, or of one of its pages.
 * Links in emails, API errors and redirects use this rather than spelling
 * `/workspaces/...` (or the retired `/organisations/...`) by hand.
 */
export function workspaceDashboardPath(
  organisationId: string,
  section?: WorkspaceDashboardSection,
): string {
  const base = dashboardRoutePaths.organisation.replace(
    ":organisationId",
    encodeURIComponent(organisationId),
  );
  return section ? `${base}/${section}` : base;
}
