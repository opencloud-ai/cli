import { z } from "zod";
import { workspacePlanSchema } from "./organisation-directory.js";

/** Stable API error code for every plan-governed limit. */
export const PLAN_LIMIT_REACHED = "plan_limit_reached";

export const billingProviderSchema = z.enum(["none", "stripe"]);
export type BillingProvider = z.infer<typeof billingProviderSchema>;

const quantity = z.string().regex(/^(0|[1-9][0-9]{0,39})$/);
const positiveQuantity = z.string().regex(/^[1-9][0-9]{0,39}$/);

/** Every limit a plan can set. Null numeric limits are unlimited. */
export const billingPlanLimitsSchema = z
  .object({
    apps: quantity.nullable(),
    /** Decimal bytes (1 GB = 1,000,000,000 bytes) of app files and Agent attachments. */
    storage: quantity.nullable(),
    /** Hosted-Agent runs at once. Zero leaves the hosted Agent out of the plan. */
    agent_concurrency: quantity.nullable(),
    custom_domains: quantity.nullable(),
    email_recipients_month: quantity.nullable(),
    automatic_repairs: z.boolean(),
    /** Scheduled backups kept per app. */
    backup_retention: positiveQuantity.max(4),
    priority_support: z.boolean(),
  })
  .strict();
export type BillingPlanLimits = z.infer<typeof billingPlanLimitsSchema>;

export const planLimitNameSchema = z.enum([
  "apps",
  "storage",
  "agent_concurrency",
  "custom_domains",
  "email_recipients_month",
  "automatic_repairs",
  "backup_retention",
]);
export type PlanLimitName = z.infer<typeof planLimitNameSchema>;

/** `details` of a `plan_limit_reached` error. Scalars only, so MCP keeps them. */
export const planLimitReachedDetailsSchema = z
  .object({
    limit: planLimitNameSchema,
    allowed: quantity.nullable(),
    used: quantity,
    requested: quantity,
    upgradeUrl: z.string().url().nullable(),
    /** The workspace whose plan set the limit, when the refusal knows it; `upgradeUrl` is its Billing page where workspace plans are sold. */
    organisationId: z.string().uuid().optional(),
  })
  .strict();
export type PlanLimitReachedDetails = z.infer<typeof planLimitReachedDetailsSchema>;

export const billingIntervalSchema = z.enum(["month", "year"]);
export const billingCurrencySchema = z.string().regex(/^[a-z]{3}$/);
/**
 * The currencies workspace plans are sold in (D17): fixed local prices, set in
 * the control plane's `billing/cloud-pricing.ts` and never converted daily. US
 * dollars are the default. A workspace's currency is chosen at its first
 * checkout and never changes after that.
 */
export const WORKSPACE_BILLING_CURRENCIES = ["usd", "eur", "gbp", "cad", "aud"] as const;

/**
 * How many days a paying Pro workspace with extra usage switched off keeps its
 * apps running after it goes over an included amount. Until it is back under
 * (or switches extra usage on) it can't create apps or scale containers up;
 * when the time is up, its apps pause like any other included-amount pause.
 */
export const INCLUDED_OVERAGE_GRACE_DAYS = 7;
export const workspaceBillingCurrencySchema = z.enum(WORKSPACE_BILLING_CURRENCIES);
export type WorkspaceBillingCurrency = z.infer<typeof workspaceBillingCurrencySchema>;
export const billingTaxBehaviorSchema = z.enum([
  "exclusive",
  "inclusive",
  "unspecified",
]);
export const billingPlanKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,39}$/);

export const billingPriceInputSchema = z
  .object({
    interval: billingIntervalSchema,
    currency: billingCurrencySchema,
    /** Amount in the currency's minor unit. Zero is only valid for free plans. */
    unitAmount: z.number().int().min(0).max(100_000_000),
    taxBehavior: billingTaxBehaviorSchema,
  })
  .strict();

export const billingPlanVersionInputSchema = z
  .object({
    limits: billingPlanLimitsSchema,
    features: z.array(z.string().trim().min(1).max(160)).max(20),
    trialDays: z.number().int().min(0).max(365),
    /** One price per interval and currency; local currencies make this list long. */
    prices: z.array(billingPriceInputSchema).max(40),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.prices.map((price) => `${price.interval}:${price.currency}`))
        .size === value.prices.length,
    "Each interval and currency can have one price",
  )
  .refine(
    (value) => value.prices.every((price) => price.unitAmount > 0),
    "Prices must be greater than zero; a free plan has no prices",
  );
export type BillingPlanVersionInput = z.infer<typeof billingPlanVersionInputSchema>;

export const billingPublicPriceSchema = z.object({
  interval: billingIntervalSchema,
  currency: billingCurrencySchema,
  unitAmount: z.number().int(),
  taxBehavior: billingTaxBehaviorSchema,
});
export const billingPublicPlanSchema = z.object({
  key: billingPlanKeySchema,
  name: z.string(),
  description: z.string(),
  default: z.boolean(),
  version: z.number().int(),
  limits: billingPlanLimitsSchema,
  features: z.array(z.string()),
  trialDays: z.number().int(),
  prices: z.array(billingPublicPriceSchema),
});
export type BillingPublicPlan = z.infer<typeof billingPublicPlanSchema>;

/** A plan includes the hosted Agent unless it allows no hosted-Agent runs at once. */
export function planIncludesHostedAgent(limits: Pick<BillingPlanLimits, "agent_concurrency">): boolean {
  return limits.agent_concurrency !== "0";
}

/** The plan to suggest for the hosted Agent: the first paid plan, in catalog order, that includes it. */
export function hostedAgentPlan(plans: readonly BillingPublicPlan[]): BillingPublicPlan | null {
  return plans.find((plan) => !plan.default && plan.prices.length > 0 && planIncludesHostedAgent(plan.limits)) ?? null;
}

/** True when the free plan leaves the hosted Agent out and a paid plan includes it. */
export function hostedAgentNeedsPaidPlan(plans: readonly BillingPublicPlan[]): boolean {
  const free = plans.find((plan) => plan.default);
  return !!free && !planIncludesHostedAgent(free.limits) && hostedAgentPlan(plans) !== null;
}

/** Whether a person's own plan includes the hosted Agent; read by the Agent service. */
export const hostedAgentAccessSchema = z.object({
  /** False only when the person's own plan leaves the hosted Agent out. */
  included: z.boolean(),
  /** The paid plan to suggest while it isn't included, if one includes it. */
  plan: z
    .object({ key: billingPlanKeySchema, name: z.string(), monthlyPrice: z.string().nullable() })
    .nullable(),
  /**
   * Included only in apps the person was invited to administer, on their
   * owners' plans. Their own new chats still need a plan that includes it.
   */
  sharedAppsOnly: z.boolean().optional(),
  /** With sharedAppsOnly, those apps, so Agent can point to their chats. */
  sharedAppIds: z.array(z.string()).optional(),
});
export type HostedAgentAccess = z.infer<typeof hostedAgentAccessSchema>;

export const billingSubscriptionStatusSchema = z.enum([
  "incomplete",
  "incomplete_expired",
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
  "paused",
]);
export const billingEntitlementSourceSchema = z.enum([
  "free",
  "subscription",
  "complimentary",
]);

const isoTimestamp = z.string();
export const billingUsageSchema = z.object({
  apps: quantity,
  storage: quantity,
  agent_concurrency: quantity,
  custom_domains: quantity,
  email_recipients_month: quantity,
});
export type BillingUsage = z.infer<typeof billingUsageSchema>;

export const billingAccountViewSchema = z.object({
  planKey: billingPlanKeySchema,
  planName: z.string(),
  planVersion: z.number().int(),
  source: billingEntitlementSourceSchema,
  subscription: z
    .object({
      status: billingSubscriptionStatusSchema,
      interval: billingIntervalSchema.nullable(),
      currency: billingCurrencySchema.nullable(),
      unitAmount: z.number().int().nullable(),
      renewsAt: isoTimestamp.nullable(),
      cancelAtPeriodEnd: z.boolean(),
    })
    .nullable(),
  scheduledChange: z
    .object({
      planKey: billingPlanKeySchema,
      planName: z.string(),
      effectiveAt: isoTimestamp.nullable(),
    })
    .nullable(),
  complimentary: z
    .object({ planKey: billingPlanKeySchema, expiresAt: isoTimestamp.nullable() })
    .nullable(),
  grace: z
    .object({
      startedAt: isoTimestamp,
      endsAt: isoTimestamp,
      overLimits: z.array(planLimitNameSchema),
    })
    .nullable(),
  portalAvailable: z.boolean(),
});
export type BillingAccountView = z.infer<typeof billingAccountViewSchema>;

export const billingOverviewSchema = z.object({
  enabled: z.boolean(),
  provider: billingProviderSchema,
  /** Payments can start: the provider is configured for this installation. */
  checkoutAvailable: z.boolean(),
  unavailableReason: z.string().nullable(),
  account: billingAccountViewSchema.nullable(),
  limits: billingPlanLimitsSchema.nullable(),
  usage: billingUsageSchema.nullable(),
  plans: z.array(billingPublicPlanSchema),
  /** Currencies every paid plan has a price in, the default first. */
  currencies: z.array(billingCurrencySchema),
  /**
   * The currency to show and charge: a current subscription's own, otherwise
   * the visitor's local currency when offered, otherwise the default.
   */
  currency: billingCurrencySchema.nullable(),
});
export type BillingOverview = z.infer<typeof billingOverviewSchema>;

export const billingCheckoutRequestSchema = z
  .object({
    planKey: billingPlanKeySchema,
    interval: billingIntervalSchema,
    currency: billingCurrencySchema.optional(),
  })
  .strict();
export const billingRedirectSchema = z.object({ url: z.string().url() });
export const billingPlanChangeRequestSchema = billingCheckoutRequestSchema;
export const billingPlanChangeResultSchema = z.object({
  result: z.enum([
    "upgraded",
    "downgrade_scheduled",
    "cancellation_scheduled",
    "scheduled_change_withdrawn",
    "unchanged",
  ]),
  effectiveAt: isoTimestamp.nullable(),
});
export type BillingPlanChangeResult = z.infer<typeof billingPlanChangeResultSchema>;

/** Platform-admin view of one catalog plan and its current published version. */
const stripeIds = z.object({ live: z.string().nullable(), test: z.string().nullable() });
export const billingAdminPriceSchema = billingPublicPriceSchema.extend({
  id: z.uuid(),
  stripePriceId: stripeIds,
});
export const billingAdminPlanSchema = z.object({
  key: billingPlanKeySchema,
  name: z.string(),
  description: z.string(),
  sortOrder: z.number().int(),
  public: z.boolean(),
  defaultForNewAccounts: z.boolean(),
  status: z.enum(["active", "retired"]),
  revision: z.string().regex(/^[1-9][0-9]{0,18}$/),
  stripeProductId: stripeIds,
  currentVersion: z
    .object({
      id: z.uuid(),
      version: z.number().int(),
      limits: billingPlanLimitsSchema,
      features: z.array(z.string()),
      trialDays: z.number().int(),
      createdAt: isoTimestamp,
      prices: z.array(billingAdminPriceSchema),
    })
    .nullable(),
  versions: z.array(
    z.object({
      id: z.uuid(),
      version: z.number().int(),
      status: z.enum(["enabled", "retired"]),
      createdAt: isoTimestamp,
      accounts: z.number().int(),
    }),
  ),
});
export type BillingAdminPlan = z.infer<typeof billingAdminPlanSchema>;

export const billingAdminCatalogSchema = z.object({
  provider: billingProviderSchema,
  stripe: z.object({
    configured: z.boolean(),
    webhookConfigured: z.boolean(),
    mode: z.enum(["live", "test"]).nullable(),
    apiVersion: z.string(),
    productTaxCode: z.string(),
  }),
  plans: z.array(billingAdminPlanSchema),
});

export const billingAdminPlanInputSchema = z
  .object({
    /** Null creates the plan; otherwise the current revision for optimistic concurrency. */
    revision: z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500),
    sortOrder: z.number().int().min(-1000).max(1000),
    public: z.boolean(),
    defaultForNewAccounts: z.boolean(),
    status: z.enum(["active", "retired"]),
  })
  .strict();

export const billingAdminAccountSchema = z.object({
  userId: z.uuid(),
  email: z.string().nullable(),
  organisationId: z.uuid().nullable(),
  planKey: billingPlanKeySchema.nullable(),
  planName: z.string().nullable(),
  source: billingEntitlementSourceSchema.nullable(),
  subscriptionStatus: billingSubscriptionStatusSchema.nullable(),
  renewsAt: isoTimestamp.nullable(),
  complimentary: z
    .object({
      planKey: billingPlanKeySchema,
      expiresAt: isoTimestamp.nullable(),
      reason: z.string(),
      grantedAt: isoTimestamp,
    })
    .nullable(),
  flaggedAt: isoTimestamp.nullable(),
  flagReason: z.string().nullable(),
  graceEndsAt: isoTimestamp.nullable(),
  prioritySupport: z.boolean(),
});
export type BillingAdminAccount = z.infer<typeof billingAdminAccountSchema>;

/** The resources Cloud bills beyond its included amounts. */
export const cloudResourceSchema = z.enum([
  "database",
  "files",
  "email",
  "functions",
  "container_vcpu",
  "container_memory",
  "container_images",
  "container_image_builds",
]);
export type CloudResource = z.infer<typeof cloudResourceSchema>;

const cents = z.number().int().min(0);

export const workspaceThresholdChargeReasonSchema = z.enum(["payment_failed", "requires_action", "disputed"]);
export type WorkspaceThresholdChargeReason = z.infer<typeof workspaceThresholdChargeReasonSchema>;

export const workspaceThresholdChargeStatusSchema = z.enum(["pending", "open", "paid", "failed", "void", "disputed"]);
export type WorkspaceThresholdChargeStatus = z.infer<typeof workspaceThresholdChargeStatusSchema>;

export const workspaceThresholdChargeRecordSchema = z.object({
  id: z.string().uuid(),
  periodStart: isoTimestamp,
  currency: billingCurrencySchema,
  amountCents: cents,
  thresholdCents: cents,
  status: workspaceThresholdChargeStatusSchema,
  reason: workspaceThresholdChargeReasonSchema.nullable(),
  createdAt: isoTimestamp,
  paidAt: isoTimestamp.nullable(),
});
export type WorkspaceThresholdChargeRecord = z.infer<typeof workspaceThresholdChargeRecordSchema>;

export const workspaceThresholdPayNowResponseSchema = z.object({
  chargeId: z.string().uuid(),
  status: workspaceThresholdChargeStatusSchema,
  /** Fresh Stripe hosted invoice URL when the charge still needs payment; null once paid or closed. */
  url: z.string().url().nullable(),
});
export type WorkspaceThresholdPayNowResponse = z.infer<typeof workspaceThresholdPayNowResponseSchema>;

/**
 * How the workspace's extra usage and spending limit work this period:
 * - `money`: extra usage is on (or an administrator set a limit) and apps pause once the bill reaches `limit`;
 * - `included`: extra usage is off (or no bill applies), so apps pause once any resource goes over what's included;
 * - `none`: Enterprise, or a platform administrator removed the limit.
 */
export const organisationSpendingSchema = z.object({
  mode: z.enum(["money", "included", "none"]),
  /** Minor units of the billing currency; null unless `mode` is `money`. */
  limit: cents.nullable(),
  /** Whether optional pay-as-you-go extra usage is switched on for this Pro workspace. */
  extraUsageEnabled: z.boolean(),
  /** Customer-chosen monthly maximum (whole bill including plan fee), in minor units; null until chosen. */
  monthlyMaxCents: cents.nullable(),
  /** Current automatic charge threshold in minor units ($50 -> $100 -> $200 -> $400 -> $800, or admin override). */
  chargeThresholdCents: cents,
  /** Doubling step reached so far (0..4, never decreases). */
  chargeThresholdStep: z.number().int().min(0).max(4),
  /** Ceiling for automatic threshold doubling in this workspace's currency ($800 / €800 / £704 / $1,152). */
  chargeThresholdMaxCents: cents,
  /** A platform administrator set a custom charge threshold override for this workspace. */
  chargeThresholdSetByAdministrator: z.boolean(),
  /** Paid interim extra-usage charges already collected for this period, credited on the period-end invoice. */
  chargedExtraCents: cents,
  /** Extra usage owed so far this period that has not yet been collected by an interim charge. */
  outstandingExtraCents: cents,
  /** If automatic charging switched extra usage off, why (`payment_failed`, `requires_action`, or `disputed`). */
  thresholdPausedReason: workspaceThresholdChargeReasonSchema.nullable(),
  /** Open/failed/disputed interim charge awaiting payment ("Pay now"), if any. */
  unpaidCharge: workspaceThresholdChargeRecordSchema.nullable(),
  /**
   * Whether reaching the limit (or, without one in money, going over an
   * included amount) pauses the workspace's apps here, as the server decides
   * it. Admins are warned on the way only where it does.
   */
  pauses: z.boolean().optional(),
  /** A platform administrator set the monthly limit (an amount, or none), so the workspace's monthly maximum doesn't apply. */
  setByAdministrator: z.boolean(),
  /**
   * A paying Pro workspace with extra usage off that is over an included
   * amount: its apps keep running until `pausesAt`, and until it is back
   * under no app can be created or container scaled up. Null otherwise.
   */
  overIncluded: z.object({ since: isoTimestamp, pausesAt: isoTimestamp }).nullable().optional(),
  /** The workspace's apps are paused for this period. */
  paused: z.boolean(),
  pausedAt: isoTimestamp.nullable(),
  /** Warnings sent this period. */
  warnings: z.array(z.object({ percent: z.union([z.literal(80), z.literal(95), z.literal(99)]), at: isoTimestamp })),
});
export type OrganisationSpending = z.infer<typeof organisationSpendingSchema>;

/** One billing period: the subscription's (or trial's) period, or a UTC calendar month without one. */
export const organisationBillingPeriodSchema = z.object({
  start: isoTimestamp,
  end: isoTimestamp,
  kind: z.enum(["subscription", "trial", "calendar"]),
});

/**
 * One resource's use this period, in sub-units: thousandths of a GB (the
 * period's average) for database and file storage, thousandths of a GB-hour
 * for Function time, and recipients for email.
 */
export const organisationResourceUsageSchema = z.object({
  resource: cloudResourceSchema,
  used: z.number().int().min(0),
  included: z.number().int().min(0),
  extra: z.number().int().min(0),
  /** Cents so far. */
  amount: cents,
  /**
   * Database and file storage only: the size at the latest recorded hour,
   * summed over the organisation's apps, in the same sub-units as `used`.
   * Null for email and Function time, or before the first sample.
   */
  current: z.number().int().min(0).nullable(),
});

/** One app's use of one billed resource this period, in the same sub-units as `organisationResourceUsageSchema`. */
export const organisationAppResourceUsageSchema = z.object({
  resource: cloudResourceSchema,
  used: z.number().int().min(0),
  /** The app's storage at the latest recorded hour; null for email and Function time, or before the first sample. */
  current: z.number().int().min(0).nullable(),
});

/**
 * A currency a workspace admin may choose before the first checkout: its
 * fixed prices, and this period's bill and usage amounts as they would be in
 * it, all in its minor units. Every other amount is the same in each currency.
 */
export const workspaceCurrencyChoiceSchema = z.object({
  currency: workspaceBillingCurrencySchema,
  /** Pro's fee per period. */
  base: z.number().int().positive(),
  /** Starting automatic charge threshold and default prefilled monthly maximum ($50 / €50 / £44 / CA$72 / A$72). */
  startingThresholdCents: z.number().int().positive(),
  /** Maximum automatic charge threshold after four doublings ($800 / €800 / £704 / CA$1,152 / A$1,152). */
  maxChargeThresholdCents: z.number().int().positive(),
  /** The price of each extra sub-unit, in millionths of the currency's unit. */
  resources: z.array(z.object({ resource: cloudResourceSchema, microsPerUnit: z.number().int().positive() })),
  bill: z.object({ base: cents, extra: cents, total: cents }),
  /** Each resource's `amount` so far. */
  usage: z.array(z.object({ resource: cloudResourceSchema, amount: cents })),
});
export type WorkspaceCurrencyChoice = z.infer<typeof workspaceCurrencyChoiceSchema>;

/**
 * Organisation Cloud billing: a flat fee per organisation each period, plus
 * extra usage of database storage, file storage, app email and Function time
 * beyond the included amounts, under one spending limit. Personal-plan
 * billing above is a separate installation mode.
 */
export const organisationBillingSchema = z.object({
  /** Whether this installation sells workspace subscriptions at all. */
  enabled: z.boolean(),
  /** True when this workspace is enrolled in Stripe Sandbox (`test` mode) on a live installation. */
  stripeSandbox: z.boolean().optional(),
  /** Current workspace plan (`free`, `pro`, or `enterprise`). */
  plan: workspacePlanSchema.optional(),
  /** Scheduled plan change taking effect at the end of the current billing period. */
  scheduledPlan: workspacePlanSchema.nullable().optional(),
  /** Active administrator-granted complimentary plan, when not on Enterprise. */
  complimentary: z.object({ plan: z.literal("pro"), expiresAt: isoTimestamp.nullable() }).nullable().optional(),
  /**
   * The workspace's billing currency, which every amount here is in: chosen
   * at its first checkout, US dollars until then.
   */
  billingCurrency: billingCurrencySchema.optional(),
  /**
   * The currency is set and can't change: the workspace started a checkout
   * (or bought credit) in it, or subscribed before local prices existed.
   */
  billingCurrencyLocked: z.boolean().optional(),
  /**
   * True only while `billingCurrencyLocked` is held provisionally by an open
   * unpaid checkout and unlocks automatically if that checkout expires unpaid.
   */
  billingCurrencyProvisional: z.boolean().optional(),
  /**
   * Until the currency is set: each currency an admin may choose for the first
   * checkout, with its prices and this period's amounts in it. Empty once set.
   */
  currencyChoices: z.array(workspaceCurrencyChoiceSchema).optional(),
  /** Until the currency is set, the choice to preselect: the viewer's local currency when offered, else US dollars. */
  suggestedCurrency: workspaceBillingCurrencySchema.optional(),
  /**
   * Whether the organisation may build under subscription enforcement.
   * `grace` keeps everything working until `graceEndsAt`; `lapsed` means
   * building stopped and live apps are paused.
   */
  standing: z.object({
    state: z.enum(["not_enforced", "exempt", "subscribed", "grace", "subscription_required", "lapsed"]),
    canBuild: z.boolean(),
    graceEndsAt: isoTimestamp.nullable(),
  }),
  /** Payments are configured (provider credentials and setup exist). */
  available: z.boolean(),
  /** The viewer is an organisation admin who may start or manage the subscription. */
  canManage: z.boolean(),
  /** Prices in `currency`; "cents" are its minor units (euro cents, pence). */
  prices: z.object({
    /** The workspace's billing currency (`billingCurrency`). */
    currency: workspaceBillingCurrencySchema,
    /** The Pro workspace fee per billing period, in cents ($9 = 900). */
    base: z.number().int().positive(),
    /** Starting charge threshold and prefilled monthly maximum ($50 / €50 / £44 / CA$72 / A$72). */
    startingThresholdCents: z.number().int().positive(),
    /** Maximum automatic charge threshold after four doublings ($800 / €800 / £704 / CA$1,152 / A$1,152). */
    maxChargeThresholdCents: z.number().int().positive(),
    trialDays: z.number().int().min(0).max(365),
    /** Included sub-units per period, and the price of each extra sub-unit in millionths of the currency's unit. */
    resources: z.array(z.object({
      resource: cloudResourceSchema,
      included: z.number().int().min(0),
      microsPerUnit: z.number().int().positive(),
    })),
    /**
     * Every workspace plan: its fee per period in cents (null for Enterprise,
     * arranged with OpenCloud), whether use beyond the included amounts is
     * billed, and what each period includes, in the same sub-units as `usage`.
     */
    plans: z.array(z.object({
      plan: workspacePlanSchema,
      base: z.number().int().min(0).nullable(),
      overage: z.boolean(),
      resources: z.array(z.object({ resource: cloudResourceSchema, included: z.number().int().min(0) })),
      /** Fixed limits: apps, custom domains (null: one per app), hosted-Agent runs at once, daily backups kept, and concurrent container instances. */
      limits: z.object({
        apps: z.number().int().min(0),
        customDomains: z.number().int().min(0).nullable(),
        agentRuns: z.number().int().min(0),
        scheduledBackupsKept: z.number().int().min(0),
        containerInstances: z.number().int().min(0).optional(),
        concurrentImageBuilds: z.number().int().min(0).optional(),
      }),
    })).optional(),
    /** What the workspace's subscription actually charges per period, in cents (a grandfathered fee); null without one. */
    chargedBase: z.number().int().min(0).nullable().optional(),
  }),
  subscription: z
    .object({
      status: billingSubscriptionStatusSchema,
      trialEndsAt: isoTimestamp.nullable(),
      currentPeriodStart: isoTimestamp.nullable(),
      currentPeriodEnd: isoTimestamp.nullable(),
      cancelAtPeriodEnd: z.boolean(),
    })
    .nullable(),
  period: organisationBillingPeriodSchema,
  usage: z.array(organisationResourceUsageSchema),
  /** Cents before tax: the fee (paid periods only), extra usage so far, their total, and (on active strict-cap paid periods) any extra already reported to Stripe before the cap resumed. */
  bill: z.object({ base: cents, extra: cents, total: cents, reportedExtra: cents.optional() }),
  spending: organisationSpendingSchema,
  /**
   * Organisation admins only (null for members): each app's use this period,
   * in the same sub-units as `usage`. Included amounts are shared, so apps have
   * no cost of their own. `appId` is null for use outside apps (Agent chat files).
   */
  apps: z.array(z.object({
    appId: z.string().uuid().nullable(),
    name: z.string(),
    deleted: z.boolean(),
    usage: z.array(organisationAppResourceUsageSchema),
  })).nullable(),
  /**
   * Fair-use resources this period, which aren't billed: estimates from the
   * daily app usage records of completed days. Null when nothing was recorded.
   */
  fairUse: z.object({
    transferBytes: z.number().int().min(0).nullable(),
    realtimeMessages: z.number().int().min(0).nullable(),
  }),
});
export type OrganisationBilling = z.infer<typeof organisationBillingSchema>;

/**
 * One app's share of its organisation's billed resources this period, for the
 * app's own Usage page. Sub-units as in `organisationResourceUsageSchema`.
 */
export const appBillingUsageSchema = z.object({
  period: organisationBillingPeriodSchema,
  organisationId: z.string().uuid(),
  usage: z.array(z.object({
    resource: cloudResourceSchema,
    /** The organisation's included amount, which its apps share. */
    included: z.number().int().min(0),
    /** This app's use this period. */
    used: z.number().int().min(0),
    /** This app's storage at the latest recorded hour; null for email and Function time, or before the first sample. */
    current: z.number().int().min(0).nullable(),
    /** The whole organisation's use this period. */
    organisationUsed: z.number().int().min(0),
  })),
});
export type AppBillingUsage = z.infer<typeof appBillingUsageSchema>;

/**
 * `billing` is null when the app isn't in a company organisation, organisation
 * billing isn't configured, or the caller isn't a current member of the app's
 * organisation (its totals are its members' to see, as on Billing).
 */
export const appBillingUsageResponseSchema = z.object({ billing: appBillingUsageSchema.nullable() });
export type AppBillingUsageResponse = z.infer<typeof appBillingUsageResponseSchema>;

/** Organisations platform administrators should look at: 80% or more of their limit, or paused. */
export const organisationSpendingAttentionSchema = z.array(z.object({
  organisationId: z.string().uuid(),
  name: z.string(),
  periodStart: isoTimestamp,
  /** Minor units of `currency`. */
  bill: cents,
  limit: cents.nullable(),
  /** The workspace's billing currency. Absent from releases before local prices. */
  currency: workspaceBillingCurrencySchema.optional(),
  /** Whole percent of the limit; null without a limit in money. */
  percent: z.number().int().min(0).nullable(),
  paused: z.boolean(),
  /** True when this workspace uses Stripe Sandbox test billing. */
  stripeSandbox: z.boolean().optional(),
}));
export type OrganisationSpendingAttention = z.infer<typeof organisationSpendingAttentionSchema>;

/** Workspace admins switch optional extra usage on or off and choose their monthly maximum. */
export const organisationSpendingLimitRequestSchema = z.object({
  /** Switch pay-as-you-go extra usage on or off for this Pro workspace. */
  extraUsageEnabled: z.boolean(),
  /** Required when switching extra usage on: maximum whole bill per period (including the plan fee), in minor units. */
  monthlyMaxCents: z.number().int().min(0).max(100_000_000).optional(),
  /**
   * Switching extra usage on while accrued extra use already exists this period makes that use billable.
   * The request must repeat that amount, in minor units, as shown; otherwise it is refused with
   * EXTRA_USAGE_CONFIRMATION_REQUIRED and the current amount.
   */
  confirmExtraCents: z.number().int().min(0).optional(),
}).strict();
export type OrganisationSpendingLimitRequest = z.infer<typeof organisationSpendingLimitRequestSchema>;

/** Platform administrators set a monthly spending limit, remove it, or override the automatic charge threshold. */
export const organisationSpendingOverrideSchema = z.union([
  z.object({ limitCents: z.number().int().min(0).max(100_000_000) }).strict(),
  z.object({ unlimited: z.literal(true) }).strict(),
  z.object({ chargeThresholdCents: z.number().int().min(100).max(100_000_000).nullable() }).strict(),
]);
export type OrganisationSpendingOverride = z.infer<typeof organisationSpendingOverrideSchema>;

/** Per-workspace platform-administrator resource overrides (`null` = use plan default). */
export const workspaceAdminOverridesSchema = z.object({
  containerInstances: z.number().int().min(0).max(1_000).nullable(),
  containerDailyTransferBytes: quantity.nullable(),
  sandboxHours: z.number().int().min(0).max(100_000).nullable(),
  customDomains: z.number().int().min(0).max(10_000).nullable(),
  emailRecipientsMonth: z.number().int().min(0).max(100_000_000).nullable(),
  containerImageQuotaBytes: quantity.nullable().optional(),
  concurrentImageBuilds: z.number().int().min(0).max(100).nullable().optional(),
  /** Most of the sold container pool's memory the workspace may hold, in percent (capacity PRD R8; null = 25). */
  containerMemorySharePercent: z.number().int().min(1).max(100).nullable().optional(),
}).strict();
export type WorkspaceAdminOverrides = z.infer<typeof workspaceAdminOverridesSchema>;

/** Workspace AI wallet summary shown to platform administrators. */
export const workspaceAdminAiWalletSchema = z.object({
  remainingNanodollars: quantity,
  trialActive: z.boolean(),
  byKind: z.object({
    trial: quantity,
    starter: quantity,
    planIncluded: quantity,
    promotion: quantity,
    topup: quantity,
  }),
});
export type WorkspaceAdminAiWallet = z.infer<typeof workspaceAdminAiWalletSchema>;

export const workspaceAiTopupResolutionActionSchema = z.enum(["credited", "refunded", "dismissed"]);
export type WorkspaceAiTopupResolutionAction = z.infer<typeof workspaceAiTopupResolutionActionSchema>;

/** Admin detail row for a Workspace AI top-up, including hold/dispute/Stripe settlement metadata. */
export const workspaceAdminAiTopupSchema = z.object({
  id: z.string().uuid(),
  organisationId: z.string().uuid(),
  organisationName: z.string().optional(),
  currency: billingCurrencySchema,
  trigger: z.enum(["checkout", "auto_reload"]),
  feeModel: z.enum(["deducted", "added"]),
  creditLocalMinor: z.number().int().positive(),
  creditUsdCents: z.number().int().positive().nullable(),
  subtotalMinor: z.number().int().min(0),
  feeMinor: z.number().int().min(0),
  taxMinor: z.number().int().min(0),
  grossMinor: z.number().int().min(0),
  chargeAmountMinor: z.number().int().min(0).nullable().optional(),
  refundedMinor: z.number().int().min(0).optional(),
  creditedNanodollars: quantity,
  expectedCreditNanodollars: quantity,
  status: z.enum(["pending", "completed", "failed", "refunded", "expired", "needs_review", "disputed"]),
  reviewReason: z.string().nullable(),
  failureCode: z.string().nullable(),
  stripePaymentIntentId: z.string().nullable(),
  stripeChargeId: z.string().nullable(),
  stripeInvoiceId: z.string().nullable(),
  settlementCurrency: z.string().nullable(),
  settlementAmountMinor: z.number().int().nullable(),
  disputeStatus: z.string().nullable(),
  disputeFreezeLiftedAt: isoTimestamp.nullable(),
  disputeFreezeLiftNote: z.string().nullable(),
  resolvedAt: isoTimestamp.nullable(),
  resolutionAction: workspaceAiTopupResolutionActionSchema.nullable(),
  resolutionNote: z.string().nullable(),
  /** True when this top-up belongs to a Stripe Sandbox workspace. */
  stripeSandbox: z.boolean().optional(),
  createdAt: isoTimestamp,
  completedAt: isoTimestamp.nullable(),
});
export type WorkspaceAdminAiTopup = z.infer<typeof workspaceAdminAiTopupSchema>;

export const workspaceAdminAiTopupReviewQueueSchema = z.array(workspaceAdminAiTopupSchema);
export type WorkspaceAdminAiTopupReviewQueue = z.infer<typeof workspaceAdminAiTopupReviewQueueSchema>;

/**
 * Complimentary Pro workspace plan granted by a platform administrator.
 */
export const workspaceComplimentaryPlanSchema = z.object({
  plan: z.enum(["pro"]),
  reason: z.string(),
  grantedBy: z.object({ id: z.string(), email: z.string().nullable() }).nullable(),
  grantedAt: isoTimestamp,
  expiresAt: isoTimestamp.nullable(),
  normalPlan: z.enum(["free", "pro"]),
});
export type WorkspaceComplimentaryPlan = z.infer<typeof workspaceComplimentaryPlanSchema>;

export const workspaceStripeSandboxMetaSchema = z.object({
  reason: z.string().nullable(),
  setBy: z.object({ id: z.string(), email: z.string().nullable() }).nullable(),
  setAt: isoTimestamp.nullable(),
});
export type WorkspaceStripeSandboxMeta = z.infer<typeof workspaceStripeSandboxMetaSchema>;

export const workspaceStripeSandboxBlockedReasonSchema = z.enum([
  "not_configured",
  "live_billing_exists",
  "not_free_plan",
  "exemption_active",
  "complimentary_active",
  "reset_in_progress",
]);
export type WorkspaceStripeSandboxBlockedReason = z.infer<typeof workspaceStripeSandboxBlockedReasonSchema>;

/** A company organisation's Cloud billing as platform administrators see it. */
export const organisationBillingAdminSchema = z.object({
  /** Whether subscription enforcement (ORGANISATION_BILLING_REQUIRED) has started on this installation. */
  enforced: z.boolean(),
  /** True when this workspace is enrolled in Stripe Sandbox (`test` mode). */
  stripeSandbox: z.boolean().optional(),
  /** True while a Stripe Sandbox reset is currently in progress. */
  stripeSandboxResetting: z.boolean().optional(),
  /** True when a test-mode Stripe client is configured on this installation. */
  stripeSandboxAvailable: z.boolean().optional(),
  /** Effective Stripe mode used for this workspace (`live` or `test`). */
  stripeMode: z.enum(["live", "test"]).nullable().optional(),
  /** Audit metadata for the workspace's active Stripe Sandbox enrollment. */
  stripeSandboxMeta: workspaceStripeSandboxMetaSchema.nullable().optional(),
  /** Why Stripe Sandbox cannot currently be enabled on this workspace, or null when eligible. */
  stripeSandboxBlockedReason: workspaceStripeSandboxBlockedReasonSchema.nullable().optional(),
  /** The workspace's billing currency, which every amount here (and an override) is in. Absent from releases before local prices. */
  currency: workspaceBillingCurrencySchema.optional(),
  standing: organisationBillingSchema.shape.standing,
  /** The standing the organisation would have without its exemption; the same as `standing` without one. */
  standingWithoutExemption: organisationBillingSchema.shape.standing,
  exemption: z
    .object({
      /**
       * `existing_before_enforcement`: the organisation existed when enforcement
       * started and stays exempt for good. `platform_admin`: granted by an
       * administrator, who may remove it.
       */
      source: z.enum(["existing_before_enforcement", "platform_admin"]),
      /** The administrator's audited reason; null for `existing_before_enforcement`. */
      reason: z.string().nullable(),
      grantedBy: z.object({ id: z.string(), email: z.string().nullable() }).nullable(),
      grantedAt: isoTimestamp,
    })
    .nullable(),
  /** The workspace's plan now. Absent from releases before Enterprise could be set here. */
  plan: workspacePlanSchema.optional(),
  /**
   * Enterprise as a platform administrator set it; null when the workspace
   * isn't on Enterprise. Absent from releases before it could be set here.
   */
  enterprise: z
    .object({
      /** The administrator's audited reason; null when Enterprise was set some other way. */
      reason: z.string().nullable(),
      setBy: z.object({ id: z.string(), email: z.string().nullable() }).nullable(),
      setAt: isoTimestamp.nullable(),
      /**
       * The plan returning it would bring: its Stripe subscription's, or, for a
       * workspace that never subscribed, the plan it had before, else Free.
       */
      normalPlan: z.enum(["free", "pro"]),
    })
    .nullable()
    .optional(),
  /** Active complimentary Pro plan grant; null when none is active. */
  complimentary: workspaceComplimentaryPlanSchema.nullable().optional(),
  /** Whether the current billing period is durably waived of hosting overages (even after a grant ended mid-period). */
  periodComplimentary: z.boolean().optional(),
  /** Whether workspace admins have switched optional extra usage on (even while superseded by an administrator override). */
  workspaceExtraUsageEnabled: z.boolean().optional(),
  /** Recent interim threshold charges for this workspace. */
  thresholdCharges: z.array(workspaceThresholdChargeRecordSchema).optional(),
  /** Per-workspace resource overrides (null values follow the plan default). */
  overrides: workspaceAdminOverridesSchema.optional(),
  /** Current Workspace AI wallet balance and breakdown. */
  aiWallet: workspaceAdminAiWalletSchema.optional(),
  /** Recent Workspace AI top-ups for platform admin ops (including holds & disputes). */
  aiTopups: z.array(workspaceAdminAiTopupSchema).optional(),
  /** Count of unresolved `needs_review` top-ups on this workspace. */
  openNeedsReviewCount: z.number().int().min(0).optional(),
  /** Whether the workspace's billing currency is locked by a subscription or top-up. */
  currencyLocked: z.boolean().optional(),
  subscription: organisationBillingSchema.shape.subscription,
  /** Apps paused because the organisation's subscription lapsed. */
  pausedApps: z.number().int().min(0),
  period: organisationBillingPeriodSchema,
  usage: organisationBillingSchema.shape.usage,
  bill: organisationBillingSchema.shape.bill,
  spending: organisationSpendingSchema,
  /** Apps paused because the organisation reached its spending limit. */
  spendingPausedApps: z.number().int().min(0),
  apps: organisationBillingSchema.shape.apps,
  /** The last ten spending-limit pauses, newest first. */
  pauses: z.array(z.object({
    startedAt: isoTimestamp,
    /** Null while it lasts. */
    endedAt: isoTimestamp.nullable(),
    apps: z.number().int().min(0),
  })),
});
export type OrganisationBillingAdmin = z.infer<typeof organisationBillingAdminSchema>;

/** Optional: the sign-up paywall returns to the welcome flow instead of the Billing page. */
export const organisationBillingCheckoutRequestSchema = z
  .object({
    from: z.enum(["billing", "welcome"]).default("billing"),
    /** Target paid plan (`pro` = $9/mo + optional pay-as-you-go extra usage). Defaults to `pro`. */
    plan: z.enum(["pro"]).optional(),
    /**
     * The workspace's billing currency, chosen at its first checkout (US
     * dollars when omitted then). Once set it can't change: another currency
     * answers 409 BILLING_CURRENCY_LOCKED.
     */
    currency: workspaceBillingCurrencySchema.optional(),
    /** Where the welcome flow continues afterwards; the welcome page re-validates it. */
    returnTo: z.string().max(2048).optional(),
  })
  .strict();
export type OrganisationBillingCheckoutRequest = z.input<typeof organisationBillingCheckoutRequestSchema>;

/** In-place workspace plan switch (`Free <-> Pro`). */
export const workspacePlanSwitchRequestSchema = z
  .object({
    plan: z.enum(["free", "pro"]),
    /** As for checkout: only before the currency is set; a different one later answers 409 BILLING_CURRENCY_LOCKED. */
    currency: workspaceBillingCurrencySchema.optional(),
  })
  .strict();
export type WorkspacePlanSwitchRequest = z.infer<typeof workspacePlanSwitchRequestSchema>;

export const workspacePlanSwitchResponseSchema = z.object({
  result: z.enum(["checkout_required", "upgraded", "downgrade_scheduled", "unchanged"]),
  url: z.string().url().nullable(),
  effectiveAt: isoTimestamp.nullable(),
  plan: workspacePlanSchema,
});
export type WorkspacePlanSwitchResponse = z.infer<typeof workspacePlanSwitchResponseSchema>;

/**
 * Workspace AI credit: the one-time starter, each billing period's plan credit
 * and promotional credit, spent on the installation's own AI accounts.
 * Top-ups and auto-reload are not offered (D21): their endpoints refuse with
 * WORKSPACE_AI_TOPUPS_UNAVAILABLE while the fail-closed `workspace-ai-topups`
 * flag is off.
 */
export const workspaceAiTopupStatusSchema = z.enum([
  "pending", "completed", "failed", "refunded", "expired", "needs_review", "disputed",
]);
export const workspaceAiTopupFeeModelSchema = z.enum(["deducted", "added"]);
export type WorkspaceAiTopupFeeModel = z.infer<typeof workspaceAiTopupFeeModelSchema>;

export const workspaceAiTopupPackSchema = z.object({
  /** Local-currency pre-fee pack amount in minor units (e.g. 2500 for $25.00 or 2000 for £20.00). */
  creditLocalMinor: z.number().int().positive(),
  /** Exact guaranteed USD AI credit in cents (e.g. 2500 for $25.00 USD). */
  creditUsdCents: z.number().int().positive(),
  /** Platform fee in local minor units (12% added on top). */
  feeMinor: z.number().int().min(0),
  /** Pre-tax Stripe subtotal (`creditLocalMinor + feeMinor`). */
  subtotalMinor: z.number().int().positive(),
});
export type WorkspaceAiTopupPack = z.infer<typeof workspaceAiTopupPackSchema>;

export const workspaceAiTopupRecordSchema = z.object({
  id: z.string().uuid(),
  currency: billingCurrencySchema,
  /** `checkout`: bought by an admin; `auto_reload`: charged to the saved card. */
  trigger: z.enum(["checkout", "auto_reload"]),
  /** Local-currency pack amount before platform fee; present on newer servers. */
  creditLocalMinor: z.number().int().positive().optional(),
  /** Exact USD credit cents locked at creation for `feeModel === "added"`. */
  creditUsdCents: z.number().int().positive().nullable().optional(),
  feeModel: workspaceAiTopupFeeModelSchema.optional(),
  grossMinor: z.number().int().min(0),
  subtotalMinor: z.number().int().min(0),
  taxMinor: z.number().int().min(0),
  feeMinor: z.number().int().min(0),
  feePercent: z.number().min(0).max(50),
  creditedNanodollars: quantity,
  /** `needs_review`: paid but held (a mismatch); support credits, refunds, or dismisses it. */
  status: workspaceAiTopupStatusSchema,
  /** True when Stripe generated an invoice (`GET .../ai-topups/:id/invoice` returns a fresh URL). */
  hasInvoice: z.boolean().optional(),
  /** True when an admin resolved a `needs_review` hold. */
  resolved: z.boolean().optional(),
  resolutionAction: workspaceAiTopupResolutionActionSchema.nullable().optional(),
  createdAt: isoTimestamp,
  completedAt: isoTimestamp.nullable(),
});
export type WorkspaceAiTopupRecord = z.infer<typeof workspaceAiTopupRecordSchema>;

export const workspaceAiSavedCardSchema = z.object({
  brand: z.string(),
  last4: z.string().regex(/^[0-9]{4}$/),
  expMonth: z.number().int().min(1).max(12),
  expYear: z.number().int().min(2020).max(2100),
});
export type WorkspaceAiSavedCard = z.infer<typeof workspaceAiSavedCardSchema>;

const workspaceAiAutoReloadSettings = {
  enabled: z.boolean(),
  /** Reload when effective prepaid top-up credit falls below this. */
  thresholdNanodollars: quantity,
  /** One of the offered top-up pack amounts (`creditLocalMinor`), before platform fee and tax. */
  reloadMinor: z.number().int().positive(),
  currency: billingCurrencySchema,
  /** Reloads per UTC calendar month stop once their pre-tax total (`subtotal_minor`) would pass this. */
  maxMonthlyMinor: z.number().int().positive(),
};
export const workspaceAiAutoReloadSchema = z.object({
  ...workspaceAiAutoReloadSettings,
  /** A card was saved at a top-up checkout; turning auto-reload on needs one. */
  cardSaved: z.boolean(),
  /** Masked card details saved from Checkout, when available. */
  savedCard: workspaceAiSavedCardSchema.nullable().optional(),
  /** Maximum pre-tax monthly cap allowed for this workspace's tier and currency. */
  maxMonthlyCapMinor: z.number().int().positive().optional(),
  /** Why it was turned off for the workspace: declined card, charge refusal, review hold, or plan downgrade invalidating the saved pack. */
  disabledReason: z.enum(["card_declined", "payment_failed", "held_for_review", "plan_pack_unavailable"]).nullable(),
});
export type WorkspaceAiAutoReload = z.infer<typeof workspaceAiAutoReloadSchema>;

export const workspaceAiPurchaseLimitsSchema = z.object({
  limit24hUsdCents: z.number().int().positive(),
  limit30dUsdCents: z.number().int().positive(),
  remaining24hUsdCents: z.number().int().min(0),
  remaining30dUsdCents: z.number().int().min(0),
});
export type WorkspaceAiPurchaseLimits = z.infer<typeof workspaceAiPurchaseLimitsSchema>;

export const workspaceAiWalletSchema = z.object({
  plan: workspacePlanSchema,
  /** True when this workspace uses Stripe Sandbox (`test` mode). */
  stripeSandbox: z.boolean().optional(),
  currency: billingCurrencySchema,
  billingCurrencyLocked: z.boolean().optional(),
  supportedCurrencies: z.array(billingCurrencySchema),
  presetsMinor: z.array(z.number().int().positive()),
  /** Backend-computed top-up packs (local price, exact USD credit, 12% fee, pre-tax subtotal). */
  packs: z.array(workspaceAiTopupPackSchema).optional(),
  /** Backend-computed top-up packs keyed by every sellable currency (`supportedCurrencies`) so unlocked workspaces never duplicate pricing tables in UI. */
  packsByCurrency: z.record(billingCurrencySchema, z.array(workspaceAiTopupPackSchema)).optional(),
  feePercent: z.number().min(0).max(50),
  /** Credit left in USD nanodollars, by source. */
  balance: z.object({
    totalRemainingNanodollars: quantity,
    totalGrantedNanodollars: quantity.optional(),
    totalUsedNanodollars: quantity.optional(),
    starterRemainingNanodollars: quantity,
    starterTotalNanodollars: quantity.optional(),
    starterUsedNanodollars: quantity.optional(),
    planIncludedRemainingNanodollars: quantity,
    planIncludedMonthlyNanodollars: quantity,
    planIncludedEndsAt: isoTimestamp.nullable().optional(),
    promotionRemainingNanodollars: quantity,
    promotionTotalNanodollars: quantity.optional(),
    promotionNextExpiresAt: isoTimestamp.nullable().optional(),
    topupRemainingNanodollars: quantity,
    topupTotalNanodollars: quantity.optional(),
    /** Unrecovered top-up overshoot (`> 0` when a prior run exceeded top-up balance and will settle first). */
    carriedOvershootNanodollars: quantity.optional(),
  }),
  autoReload: workspaceAiAutoReloadSchema,
  recentTopups: z.array(workspaceAiTopupRecordSchema),
  purchaseLimits: workspaceAiPurchaseLimitsSchema.optional(),
  disputeFrozen: z.boolean().optional(),
  canManage: z.boolean(),
  checkoutAvailable: z.boolean(),
  /** True only when both `workspace-ai-topups` and `workspace-ai-autoreload` are enabled and checkout is available. */
  autoReloadAvailable: z.boolean().optional(),
  /** True when top-ups are switched on here but this workspace's plan (Free) can't buy AI credit; Pro can. */
  planBlocksTopups: z.boolean().optional(),
});
export type WorkspaceAiWallet = z.infer<typeof workspaceAiWalletSchema>;

export const workspaceAiTopupRequestSchema = z
  .object({
    /** Pack amount (`creditLocalMinor`) in minor units; one of the wallet's `presetsMinor` (2500 for $25.00, 2000 for £20.00). */
    amountMinor: z.number().int().min(100).max(100_000_000),
    /** The workspace's billing currency (or chosen currency while unlocked); any other answers 409 BILLING_CURRENCY_LOCKED. */
    currency: billingCurrencySchema.optional(),
    /** Save the card for auto-reload (requires `workspace-ai-autoreload` flag). */
    enableOffSessionReload: z.boolean().optional(),
    /** Validated in-app return path (`/workspaces/...`, `/apps/...`, `/chats/...`). */
    returnTo: z.string().max(500).optional(),
  })
  .strict();
export type WorkspaceAiTopupRequest = z.infer<typeof workspaceAiTopupRequestSchema>;

export const workspaceAiTopupCheckoutResponseSchema = z.object({
  topupId: z.string().uuid(),
  url: z.string().url(),
  currency: billingCurrencySchema,
  creditLocalMinor: z.number().int().positive().optional(),
  creditUsdCents: z.number().int().positive().optional(),
  feeModel: workspaceAiTopupFeeModelSchema.optional(),
  subtotalMinor: z.number().int().positive(),
  feeMinor: z.number().int().min(0),
  feePercent: z.number().min(0).max(50),
  estimatedCreditedUsdCents: z.number().int().min(0),
  estimatedCreditedNanodollars: quantity,
});
export type WorkspaceAiTopupCheckoutResponse = z.infer<typeof workspaceAiTopupCheckoutResponseSchema>;

export const workspaceAiTopupInvoiceResponseSchema = z.object({
  url: z.string().url(),
});
export type WorkspaceAiTopupInvoiceResponse = z.infer<typeof workspaceAiTopupInvoiceResponseSchema>;

export const workspaceAiTopupActionResponseSchema = z.object({
  topup: workspaceAiTopupRecordSchema,
  outcome: z.string(),
});
export type WorkspaceAiTopupActionResponse = z.infer<typeof workspaceAiTopupActionResponseSchema>;

export const workspaceAiAutoReloadUpdateRequestSchema = z.object(workspaceAiAutoReloadSettings).strict();
export type WorkspaceAiAutoReloadUpdateRequest = z.infer<typeof workspaceAiAutoReloadUpdateRequestSchema>;
