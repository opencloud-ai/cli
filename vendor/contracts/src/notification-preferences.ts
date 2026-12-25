import { z } from "zod";

export const NOTIFICATION_CATEGORY_IDS = [
  "agent_chat",
  "sandboxes",
  "alerts_and_repairs",
  "jobs_and_tasks",
  "releases",
] as const;

export type NotificationCategoryId = (typeof NOTIFICATION_CATEGORY_IDS)[number];

export const NOTIFICATION_EVENT_IDS = [
  "agent_chat.questions_and_approvals",
  "agent_chat.run_finished",
  "agent_chat.run_failed",
  "sandboxes.questions_and_approvals",
  "sandboxes.turn_finished",
  "sandboxes.error",
  "alerts_and_repairs.alert_triggered",
  "alerts_and_repairs.repair_completed",
  "alerts_and_repairs.repair_failed",
  "jobs_and_tasks.agent_task_finished",
  "jobs_and_tasks.agent_task_failed",
  "jobs_and_tasks.cron_job_failed",
  "releases.release_created",
] as const;

export type NotificationEventId = (typeof NOTIFICATION_EVENT_IDS)[number];

export const NOTIFICATION_SCOPE_KINDS = [
  "account",
  "workspace",
  "app",
] as const;

export type NotificationScopeKind = (typeof NOTIFICATION_SCOPE_KINDS)[number];

export interface NotificationEventDefinition {
  readonly id: NotificationEventId;
  readonly category: NotificationCategoryId;
  readonly label: string;
  readonly defaultEnabled: boolean;
}

export interface NotificationCategoryDefinition {
  readonly id: NotificationCategoryId;
  readonly label: string;
  readonly events: readonly NotificationEventDefinition[];
}

export const NOTIFICATION_PREFERENCE_CATALOG: readonly NotificationCategoryDefinition[] =
  [
    {
      id: "agent_chat",
      label: "Agent chat",
      events: [
        {
          id: "agent_chat.questions_and_approvals",
          category: "agent_chat",
          label: "Questions and approvals",
          defaultEnabled: true,
        },
        {
          id: "agent_chat.run_finished",
          category: "agent_chat",
          label: "Run finished",
          defaultEnabled: true,
        },
        {
          id: "agent_chat.run_failed",
          category: "agent_chat",
          label: "Run failed or sign-in required",
          defaultEnabled: true,
        },
      ],
    },
    {
      id: "sandboxes",
      label: "Sandboxes",
      events: [
        {
          id: "sandboxes.questions_and_approvals",
          category: "sandboxes",
          label: "Questions and approvals",
          defaultEnabled: true,
        },
        {
          id: "sandboxes.turn_finished",
          category: "sandboxes",
          label: "Turn finished",
          defaultEnabled: true,
        },
        {
          id: "sandboxes.error",
          category: "sandboxes",
          label: "Error or sign-in required",
          defaultEnabled: true,
        },
      ],
    },
    {
      id: "alerts_and_repairs",
      label: "Alerts & repairs",
      events: [
        {
          id: "alerts_and_repairs.alert_triggered",
          category: "alerts_and_repairs",
          label: "Alert triggered",
          defaultEnabled: true,
        },
        {
          id: "alerts_and_repairs.repair_completed",
          category: "alerts_and_repairs",
          label: "Automatic repair completed",
          defaultEnabled: true,
        },
        {
          id: "alerts_and_repairs.repair_failed",
          category: "alerts_and_repairs",
          label: "Repair failed or needs review",
          defaultEnabled: true,
        },
      ],
    },
    {
      id: "jobs_and_tasks",
      label: "Jobs & tasks",
      events: [
        {
          id: "jobs_and_tasks.agent_task_finished",
          category: "jobs_and_tasks",
          label: "Agent task finished",
          defaultEnabled: false,
        },
        {
          id: "jobs_and_tasks.agent_task_failed",
          category: "jobs_and_tasks",
          label: "Agent task failed",
          defaultEnabled: true,
        },
        {
          id: "jobs_and_tasks.cron_job_failed",
          category: "jobs_and_tasks",
          label: "Cron job failed",
          defaultEnabled: true,
        },
      ],
    },
    {
      id: "releases",
      label: "Releases",
      events: [
        {
          id: "releases.release_created",
          category: "releases",
          label: "Release created",
          defaultEnabled: true,
        },
      ],
    },
  ] as const;

const EVENT_DEFINITIONS: Readonly<
  Record<NotificationEventId, NotificationEventDefinition>
> = Object.fromEntries(
  NOTIFICATION_PREFERENCE_CATALOG.flatMap((category) =>
    category.events.map((event) => [event.id, event]),
  ),
) as Record<NotificationEventId, NotificationEventDefinition>;

const EVENT_TO_CATEGORY: Readonly<Record<NotificationEventId, NotificationCategoryId>> =
  Object.fromEntries(
    NOTIFICATION_PREFERENCE_CATALOG.flatMap((category) =>
      category.events.map((event) => [event.id, category.id]),
    ),
  ) as Record<NotificationEventId, NotificationCategoryId>;

const CATEGORY_EVENTS: Readonly<
  Record<NotificationCategoryId, readonly NotificationEventId[]>
> = {
  agent_chat: [
    "agent_chat.questions_and_approvals",
    "agent_chat.run_finished",
    "agent_chat.run_failed",
  ],
  sandboxes: [
    "sandboxes.questions_and_approvals",
    "sandboxes.turn_finished",
    "sandboxes.error",
  ],
  alerts_and_repairs: [
    "alerts_and_repairs.alert_triggered",
    "alerts_and_repairs.repair_completed",
    "alerts_and_repairs.repair_failed",
  ],
  jobs_and_tasks: [
    "jobs_and_tasks.agent_task_finished",
    "jobs_and_tasks.agent_task_failed",
    "jobs_and_tasks.cron_job_failed",
  ],
  releases: ["releases.release_created"],
};

export function notificationEventCategory(
  event: NotificationEventId,
): NotificationCategoryId {
  return EVENT_TO_CATEGORY[event];
}

export function notificationEventLabel(event: NotificationEventId): string {
  return EVENT_DEFINITIONS[event].label;
}

export const notificationCategoryIdSchema = z.enum(NOTIFICATION_CATEGORY_IDS);
export const notificationEventIdSchema = z.enum(NOTIFICATION_EVENT_IDS);
export const notificationScopeKindSchema = z.enum(NOTIFICATION_SCOPE_KINDS);

const agentChatCategoryStateSchema = z.object({
  enabled: z.boolean(),
  events: z.object({
    "agent_chat.questions_and_approvals": z.boolean(),
    "agent_chat.run_finished": z.boolean(),
    "agent_chat.run_failed": z.boolean(),
  }),
});

const sandboxesCategoryStateSchema = z.object({
  enabled: z.boolean(),
  events: z.object({
    "sandboxes.questions_and_approvals": z.boolean(),
    "sandboxes.turn_finished": z.boolean(),
    "sandboxes.error": z.boolean(),
  }),
});

const alertsAndRepairsCategoryStateSchema = z.object({
  enabled: z.boolean(),
  events: z.object({
    "alerts_and_repairs.alert_triggered": z.boolean(),
    "alerts_and_repairs.repair_completed": z.boolean(),
    "alerts_and_repairs.repair_failed": z.boolean(),
  }),
});

const jobsAndTasksCategoryStateSchema = z.object({
  enabled: z.boolean(),
  events: z.object({
    "jobs_and_tasks.agent_task_finished": z.boolean(),
    "jobs_and_tasks.agent_task_failed": z.boolean(),
    "jobs_and_tasks.cron_job_failed": z.boolean(),
  }),
});

const releasesCategoryStateSchema = z.object({
  enabled: z.boolean(),
  events: z.object({
    "releases.release_created": z.boolean().default(true),
  }),
});

export const resolvedNotificationPreferencesSchema = z.object({
  enabled: z.boolean(),
  categories: z.object({
    agent_chat: agentChatCategoryStateSchema,
    sandboxes: sandboxesCategoryStateSchema,
    alerts_and_repairs: alertsAndRepairsCategoryStateSchema,
    jobs_and_tasks: jobsAndTasksCategoryStateSchema,
    releases: releasesCategoryStateSchema.default({
      enabled: true,
      events: {
        "releases.release_created": true,
      },
    }),
  }),
});

export type ResolvedNotificationPreferences = z.infer<
  typeof resolvedNotificationPreferencesSchema
>;

export const notificationCategoryOverridesSchema = z
  .object({
    enabled: z.boolean().nullable().optional(),
    events: z
      .partialRecord(notificationEventIdSchema, z.boolean().nullable())
      .optional(),
  })
  .strict();

export const notificationScopeOverridesSchema = z
  .object({
    enabled: z.boolean().nullable().optional(),
    categories: z
      .partialRecord(
        notificationCategoryIdSchema,
        notificationCategoryOverridesSchema,
      )
      .optional(),
  })
  .strict();

export type NotificationScopeOverrides = z.infer<
  typeof notificationScopeOverridesSchema
>;

export const notificationPreferencePatchSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("set_enabled"),
      enabled: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("set_category"),
      category: notificationCategoryIdSchema,
      enabled: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("set_event"),
      event: notificationEventIdSchema,
      enabled: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("reset"),
    })
    .strict(),
]);

export type NotificationPreferencePatch = z.infer<
  typeof notificationPreferencePatchSchema
>;

export const notificationPreferencesViewSchema = z.object({
  scope: notificationScopeKindSchema,
  workspaceId: z.uuid().nullable(),
  appId: z.uuid().nullable(),
  accountEnabled: z.boolean(),
  parentScope: z.enum(["account", "workspace"]).nullable(),
  effective: resolvedNotificationPreferencesSchema,
  customized: z.boolean(),
});

export type NotificationPreferencesView = z.infer<
  typeof notificationPreferencesViewSchema
>;

export const DEFAULT_ACCOUNT_NOTIFICATION_PREFERENCES: ResolvedNotificationPreferences =
  {
    enabled: true,
    categories: {
      agent_chat: {
        enabled: true,
        events: {
          "agent_chat.questions_and_approvals": true,
          "agent_chat.run_finished": true,
          "agent_chat.run_failed": true,
        },
      },
      sandboxes: {
        enabled: true,
        events: {
          "sandboxes.questions_and_approvals": true,
          "sandboxes.turn_finished": true,
          "sandboxes.error": true,
        },
      },
      alerts_and_repairs: {
        enabled: true,
        events: {
          "alerts_and_repairs.alert_triggered": true,
          "alerts_and_repairs.repair_completed": true,
          "alerts_and_repairs.repair_failed": true,
        },
      },
      jobs_and_tasks: {
        enabled: true,
        events: {
          "jobs_and_tasks.agent_task_finished": false,
          "jobs_and_tasks.agent_task_failed": true,
          "jobs_and_tasks.cron_job_failed": true,
        },
      },
      releases: {
        enabled: true,
        events: {
          "releases.release_created": true,
        },
      },
    },
  };

function readResolvedEvent(
  prefs: ResolvedNotificationPreferences,
  event: NotificationEventId,
): boolean {
  const category = notificationEventCategory(event);
  return (prefs.categories[category].events as Record<string, boolean>)[event] === true;
}

export function resolveNotificationPreferences(
  parent: ResolvedNotificationPreferences,
  overrides: NotificationScopeOverrides | null | undefined,
): ResolvedNotificationPreferences {
  const safe = overrides ?? {};
  const enabled =
    typeof safe.enabled === "boolean" ? safe.enabled : parent.enabled;

  const categories = {} as Record<
    NotificationCategoryId,
    { enabled: boolean; events: Record<string, boolean> }
  >;

  for (const category of NOTIFICATION_CATEGORY_IDS) {
    const parentCat = parent.categories[category];
    const ownCat = safe.categories?.[category];
    const events: Record<string, boolean> = {};
    let anyEventSelected = false;
    for (const eventId of CATEGORY_EVENTS[category]) {
      const ownValue = ownCat?.events?.[eventId];
      const resolvedValue =
        typeof ownValue === "boolean"
          ? ownValue
          : (parentCat.events as Record<string, boolean>)[eventId] === true;
      events[eventId] = resolvedValue;
      if (resolvedValue) anyEventSelected = true;
    }
    const baseCategoryEnabled =
      typeof ownCat?.enabled === "boolean" ? ownCat.enabled : parentCat.enabled;
    categories[category] = {
      enabled: anyEventSelected && baseCategoryEnabled,
      events,
    };
  }

  return {
    enabled,
    categories: categories as ResolvedNotificationPreferences["categories"],
  };
}

export function normalizeNotificationOverrides(
  parent: ResolvedNotificationPreferences,
  overrides: NotificationScopeOverrides | null | undefined,
): NotificationScopeOverrides {
  const safe = overrides ?? {};
  const next: {
    enabled?: boolean;
    categories?: Record<
      string,
      { enabled?: boolean; events?: Record<string, boolean> }
    >;
  } = {};

  if (typeof safe.enabled === "boolean" && safe.enabled !== parent.enabled) {
    next.enabled = safe.enabled;
  }

  for (const category of NOTIFICATION_CATEGORY_IDS) {
    const parentCat = parent.categories[category];
    const ownCat = safe.categories?.[category];
    if (!ownCat) continue;
    const catOut: { enabled?: boolean; events?: Record<string, boolean> } = {};
    if (
      typeof ownCat.enabled === "boolean" &&
      ownCat.enabled !== parentCat.enabled
    ) {
      catOut.enabled = ownCat.enabled;
    }
    if (ownCat.events) {
      for (const eventId of CATEGORY_EVENTS[category]) {
        const value = ownCat.events[eventId];
        const parentValue =
          (parentCat.events as Record<string, boolean>)[eventId] === true;
        if (typeof value === "boolean" && value !== parentValue) {
          catOut.events ??= {};
          catOut.events[eventId] = value;
        }
      }
    }
    if (catOut.enabled !== undefined || catOut.events !== undefined) {
      next.categories ??= {};
      next.categories[category] = catOut;
    }
  }

  return next as NotificationScopeOverrides;
}

export function notificationScopeOverridesEmpty(
  overrides: NotificationScopeOverrides,
): boolean {
  if (typeof overrides.enabled === "boolean") return false;
  if (!overrides.categories) return true;
  return Object.keys(overrides.categories).length === 0;
}

export function notificationPreferencesDiffer(
  effective: ResolvedNotificationPreferences,
  parentEffective: ResolvedNotificationPreferences,
): boolean {
  if (effective.enabled !== parentEffective.enabled) return true;
  for (const category of NOTIFICATION_CATEGORY_IDS) {
    const a = effective.categories[category];
    const b = parentEffective.categories[category];
    if (a.enabled !== b.enabled) return true;
    if (!a.enabled) continue;
    for (const eventId of CATEGORY_EVENTS[category]) {
      if (
        (a.events as Record<string, boolean>)[eventId] !==
        (b.events as Record<string, boolean>)[eventId]
      ) {
        return true;
      }
    }
  }
  return false;
}

export function applyNotificationPreferencePatch(
  parent: ResolvedNotificationPreferences,
  currentOverrides: NotificationScopeOverrides | null | undefined,
  patch: NotificationPreferencePatch,
): NotificationScopeOverrides {
  if (patch.kind === "reset") {
    return {};
  }

  const resolvedBefore = resolveNotificationPreferences(
    parent,
    currentOverrides,
  );

  // Deep clone current overrides so callers' objects are never mutated.
  const next: {
    enabled?: boolean | null;
    categories: Record<
      string,
      { enabled?: boolean | null; events: Record<string, boolean | null> }
    >;
  } = {
    ...(currentOverrides?.enabled !== undefined
      ? { enabled: currentOverrides.enabled }
      : {}),
    categories: {},
  };

  for (const category of NOTIFICATION_CATEGORY_IDS) {
    const existing = currentOverrides?.categories?.[category];
    if (existing) {
      next.categories[category] = {
        ...(existing.enabled !== undefined ? { enabled: existing.enabled } : {}),
        events: { ...(existing.events ?? {}) },
      };
    }
  }

  if (patch.kind === "set_enabled") {
    next.enabled = patch.enabled;
    return normalizeNotificationOverrides(
      parent,
      next as NotificationScopeOverrides,
    );
  }

  if (patch.kind === "set_category") {
    const cat = patch.category;
    const catEntry = (next.categories[cat] ??= { events: {} });
    const beforeEvents = resolvedBefore.categories[cat].events as Record<
      string,
      boolean
    >;
    const anySelected = CATEGORY_EVENTS[cat].some((ev) => beforeEvents[ev]);
    if (patch.enabled && !anySelected) {
      for (const ev of CATEGORY_EVENTS[cat]) {
        catEntry.events[ev] = true;
      }
    }
    catEntry.enabled = patch.enabled;
    return normalizeNotificationOverrides(
      parent,
      next as NotificationScopeOverrides,
    );
  }

  // patch.kind === "set_event"
  const cat = notificationEventCategory(patch.event);
  const catEntry = (next.categories[cat] ??= { events: {} });
  const wasActive = resolvedBefore.categories[cat].enabled;
  const beforeEvents = resolvedBefore.categories[cat].events as Record<
    string,
    boolean
  >;

  const nextEvents: Record<string, boolean> = {};
  let anySelected = false;
  for (const ev of CATEGORY_EVENTS[cat]) {
    const base = wasActive ? beforeEvents[ev] === true : false;
    const value = ev === patch.event ? patch.enabled : base;
    nextEvents[ev] = value;
    if (value) anySelected = true;
  }

  catEntry.enabled = anySelected;
  for (const ev of CATEGORY_EVENTS[cat]) {
    catEntry.events[ev] = nextEvents[ev]!;
  }

  return normalizeNotificationOverrides(
    parent,
    next as NotificationScopeOverrides,
  );
}

export function isNotificationEventEnabled(
  effective: ResolvedNotificationPreferences,
  accountEnabled: boolean,
  event: NotificationEventId,
): boolean {
  if (!accountEnabled || !effective.enabled) return false;
  const category = notificationEventCategory(event);
  if (!effective.categories[category].enabled) return false;
  return readResolvedEvent(effective, event);
}
