import { describe, expect, it } from "vitest";
import {
  applyNotificationPreferencePatch,
  DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
  isNotificationEventEnabled,
  NOTIFICATION_PREFERENCE_CATALOG,
  notificationEventLabel,
  notificationPreferencesDiffer,
  notificationPreferencesViewSchema,
  notificationScopeOverridesEmpty,
  notificationScopeOverridesSchema,
  resolveNotificationPreferences,
  resolvedNotificationPreferencesSchema,
  type NotificationScopeOverrides,
} from "./notification-preferences.js";

describe("notification preferences contracts and inheritance", () => {
  it("matches the blueprint catalog defaults (agent_task_finished off, all others on)", () => {
    expect(NOTIFICATION_PREFERENCE_CATALOG.map((c) => c.label)).toEqual([
      "Agent chat",
      "Sandboxes",
      "Alerts & repairs",
      "Jobs & tasks",
      "Releases",
    ]);
    expect(DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES.enabled).toBe(true);
    expect(
      isNotificationEventEnabled(
        DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
        true,
        "jobs_and_tasks.agent_task_finished",
      ),
    ).toBe(false);
    expect(
      isNotificationEventEnabled(
        DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
        true,
        "jobs_and_tasks.agent_task_failed",
      ),
    ).toBe(true);
    expect(
      isNotificationEventEnabled(
        DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
        true,
        "jobs_and_tasks.cron_job_failed",
      ),
    ).toBe(true);
    expect(
      isNotificationEventEnabled(
        DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
        true,
        "releases.release_created",
      ),
    ).toBe(true);
    expect(notificationEventLabel("releases.release_created")).toBe(
      "Release created",
    );
  });

  it("inherits account -> workspace -> app and normalizes back to empty when matching parent", () => {
    const account = DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES;

    // Workspace turns off agent_chat.run_finished
    const wsOverrides = applyNotificationPreferencePatch(account, {}, {
      kind: "set_event",
      event: "agent_chat.run_finished",
      enabled: false,
    });
    // Sparse event overrides must round-trip cleanly through Zod validation
    const parsedWsOverrides = notificationScopeOverridesSchema.parse(wsOverrides);
    expect(parsedWsOverrides).toEqual(wsOverrides);
    const wsEffective = resolveNotificationPreferences(account, parsedWsOverrides);
    expect(wsEffective.categories.agent_chat.enabled).toBe(true);
    expect(
      wsEffective.categories.agent_chat.events["agent_chat.run_finished"],
    ).toBe(false);
    expect(notificationPreferencesDiffer(wsEffective, account)).toBe(true);

    // App inherits workspace automatically
    const appEffective = resolveNotificationPreferences(wsEffective, {});
    expect(
      appEffective.categories.agent_chat.events["agent_chat.run_finished"],
    ).toBe(false);
    expect(notificationPreferencesDiffer(appEffective, wsEffective)).toBe(
      false,
    );

    // Workspace re-enables agent_chat.run_finished -> overrides normalize back to empty!
    const wsRestored = applyNotificationPreferencePatch(account, wsOverrides, {
      kind: "set_event",
      event: "agent_chat.run_finished",
      enabled: true,
    });
    expect(notificationScopeOverridesEmpty(wsRestored)).toBe(true);
    expect(
      notificationPreferencesDiffer(
        resolveNotificationPreferences(account, wsRestored),
        account,
      ),
    ).toBe(false);
  });

  it("unchecking the last event turns the category off, and checking an event in an off category turns only that event on", () => {
    const parent = DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES;

    // Turn off the two enabled jobs_and_tasks events
    let overrides: NotificationScopeOverrides = {};
    overrides = applyNotificationPreferencePatch(parent, overrides, {
      kind: "set_event",
      event: "jobs_and_tasks.agent_task_failed",
      enabled: false,
    });
    let resolved = resolveNotificationPreferences(parent, overrides);
    expect(resolved.categories.jobs_and_tasks.enabled).toBe(true);

    overrides = applyNotificationPreferencePatch(parent, overrides, {
      kind: "set_event",
      event: "jobs_and_tasks.cron_job_failed",
      enabled: false,
    });
    resolved = resolveNotificationPreferences(parent, overrides);
    expect(resolved.categories.jobs_and_tasks.enabled).toBe(false);

    // Re-enabling the category switch after unchecking every event selects all events in that category
    const reenabled = applyNotificationPreferencePatch(parent, overrides, {
      kind: "set_category",
      category: "jobs_and_tasks",
      enabled: true,
    });
    const reenabledResolved = resolveNotificationPreferences(parent, reenabled);
    expect(reenabledResolved.categories.jobs_and_tasks.enabled).toBe(true);
    expect(reenabledResolved.categories.jobs_and_tasks.events).toEqual({
      "jobs_and_tasks.agent_task_finished": true,
      "jobs_and_tasks.agent_task_failed": true,
      "jobs_and_tasks.cron_job_failed": true,
    });

    // Now check only agent_task_finished while category is off -> turns category on with ONLY agent_task_finished
    overrides = applyNotificationPreferencePatch(parent, overrides, {
      kind: "set_event",
      event: "jobs_and_tasks.agent_task_finished",
      enabled: true,
    });
    resolved = resolveNotificationPreferences(parent, overrides);
    expect(resolved.categories.jobs_and_tasks.enabled).toBe(true);
    expect(resolved.categories.jobs_and_tasks.events).toEqual({
      "jobs_and_tasks.agent_task_finished": true,
      "jobs_and_tasks.agent_task_failed": false,
      "jobs_and_tasks.cron_job_failed": false,
    });

    // Reset clears all overrides
    const reset = applyNotificationPreferencePatch(parent, overrides, {
      kind: "reset",
    });
    expect(notificationScopeOverridesEmpty(reset)).toBe(true);
  });

  it("pauses delivery when accountEnabled is false regardless of child overrides", () => {
    const appEffective = resolveNotificationPreferences(
      DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
      { enabled: true },
    );
    expect(
      isNotificationEventEnabled(
        appEffective,
        false,
        "agent_chat.questions_and_approvals",
      ),
    ).toBe(false);
    expect(
      isNotificationEventEnabled(
        appEffective,
        true,
        "agent_chat.questions_and_approvals",
      ),
    ).toBe(true);
  });

  it("re-enabling a category with no events selected selects all events in that category", () => {
    const allJobsOff: NotificationScopeOverrides = {
      categories: {
        jobs_and_tasks: {
          enabled: false,
          events: {
            "jobs_and_tasks.agent_task_finished": false,
            "jobs_and_tasks.agent_task_failed": false,
            "jobs_and_tasks.cron_job_failed": false,
          },
        },
      },
    };
    const next = applyNotificationPreferencePatch(
      DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
      allJobsOff,
      { kind: "set_category", category: "jobs_and_tasks", enabled: true },
    );
    const resolved = resolveNotificationPreferences(
      DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
      next,
    );
    expect(resolved.categories.jobs_and_tasks.enabled).toBe(true);
    expect(resolved.categories.jobs_and_tasks.events).toEqual({
      "jobs_and_tasks.agent_task_finished": true,
      "jobs_and_tasks.agent_task_failed": true,
      "jobs_and_tasks.cron_job_failed": true,
    });
  });

  it("toggles releases.release_created cleanly via event or category patches", () => {
    const parent = DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES;
    const muted = applyNotificationPreferencePatch(parent, {}, {
      kind: "set_event",
      event: "releases.release_created",
      enabled: false,
    });
    const parsedMuted = notificationScopeOverridesSchema.parse(muted);
    const resolvedMuted = resolveNotificationPreferences(parent, parsedMuted);
    expect(resolvedMuted.categories.releases.enabled).toBe(false);
    expect(
      isNotificationEventEnabled(resolvedMuted, true, "releases.release_created"),
    ).toBe(false);

    const reenabled = applyNotificationPreferencePatch(parent, parsedMuted, {
      kind: "set_category",
      category: "releases",
      enabled: true,
    });
    expect(notificationScopeOverridesEmpty(reenabled)).toBe(true);
    expect(
      isNotificationEventEnabled(
        resolveNotificationPreferences(parent, reenabled),
        true,
        "releases.release_created",
      ),
    ).toBe(true);
  });

  it("stays R2.5-compatible with Release N responses omitting releases and future N+2 additive fields", () => {
    const releaseNPayload = {
      scope: "account" as const,
      workspaceId: null,
      appId: null,
      accountEnabled: true,
      parentScope: null,
      customized: false,
      effective: {
        enabled: true,
        categories: {
          agent_chat: DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES.categories.agent_chat,
          sandboxes: DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES.categories.sandboxes,
          alerts_and_repairs:
            DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES.categories.alerts_and_repairs,
          jobs_and_tasks:
            DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES.categories.jobs_and_tasks,
        },
      },
    };
    const parsedFromN = notificationPreferencesViewSchema.parse(releaseNPayload);
    expect(parsedFromN.effective.categories.releases).toEqual({
      enabled: true,
      events: { "releases.release_created": true },
    });

    const releaseNPlus2Payload = {
      ...DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES,
      futureFlag: true,
      categories: {
        ...DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES.categories,
        agent_chat: {
          ...DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES.categories.agent_chat,
          events: {
            ...DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES.categories.agent_chat
              .events,
            "agent_chat.future_event": false,
          },
        },
        future_category: {
          enabled: true,
          events: { "future_category.ping": true },
        },
      },
    };
    const parsedFromNPlus2 =
      resolvedNotificationPreferencesSchema.parse(releaseNPlus2Payload);
    expect(parsedFromNPlus2.categories.releases.events["releases.release_created"]).toBe(
      true,
    );
  });
});
