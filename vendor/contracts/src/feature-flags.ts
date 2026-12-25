import { z } from "zod";
import { platformAiModelPricingCatalog } from "@opencloud/agent-protocol";

/**
 * Platform feature flags, owned by the control plane's Feature Flags module.
 * Code defines every flag and its default. Platform administrators can set a
 * flag for everyone, for one company organisation (organisation installations
 * only) or for one person. The most specific setting wins: person, then
 * organisation, then everyone, then the default.
 *
 * On/off flags are `platformFeatureFlags`; flags whose value is a JSON
 * document are `platformJsonFeatureFlags`.
 */
export const platformFeatureFlags = {
  "container-compute": {
    label: "Container compute",
    description: "Allow configured accounts to use container jobs, HTTP services and workers. Payer consent, funded capacity and runtime readiness are still required.",
    defaultEnabled: false,
  },
  "container-image-builds": {
    label: "Container image builds",
    description: "Allow eligible workspaces to host private container images and run ephemeral microVM Dockerfile builds.",
    defaultEnabled: false,
  },
  "container-app-network": {
    label: "Container private app networks",
    description: "Allow an app's containers in the same environment to connect privately by name on declared ports, with scoped internal DNS, database probes, start ordering, and custom stop grace.",
    defaultEnabled: false,
  },
  "container-rolling-deploys": {
    label: "Container rolling deployments",
    description: "Allow opt-in rolling deployments that keep unchanged container workloads (including databases on persistent volumes) running across deploys.",
    defaultEnabled: false,
  },
  "container-volume-backups": {
    label: "Container volume backups",
    description: "Allow live consistent persistent-volume snapshots stored off the compute host and restorable onto the same or a fresh host.",
    defaultEnabled: false,
  },
  "container-scaling-rules": {
    label: "Container declarative scaling rules",
    description: "Allow services and stateless workers to declare bounded scaling rules driven by live open requests, CPU, memory, queue backlog, or declared custom metrics.",
    defaultEnabled: false,
  },
  "chatgpt-sign-in": {
    label: "ChatGPT sign-in",
    description:
      "Offer Sign in with ChatGPT (a ChatGPT plan, through Codex) when someone connects an AI provider. OpenAI API keys and existing sign-ins are unaffected.",
    defaultEnabled: true,
  },
  "claude-sign-in": {
    label: "Claude sign-in",
    description:
      "Retired — Claude sign-in in Managed Agent has been replaced by Personal Agent Sandboxes and Anthropic API keys.",
    defaultEnabled: false,
  },
  "workspace-ai-topups": {
    label: "Workspace AI top-ups",
    description:
      "Let workspace admins buy prepaid Workspace AI credit packs via one-time Stripe Checkout. Off-session auto-reload is gated separately by workspace-ai-autoreload. Starter and plan credit work either way.",
    defaultEnabled: false,
  },
  "workspace-ai-autoreload": {
    label: "Workspace AI auto-reload",
    description:
      "Let workspace admins save a card at top-up checkout and configure automatic off-session Workspace AI reloads. Requires workspace-ai-topups to also be enabled.",
    defaultEnabled: false,
  },
  "workspace-pro-price-migration": {
    label: "Move existing subscribers to Pro ($9)",
    description:
      "Set for everyone to move existing paid subscriptions ($10/person, $19 or $20) to Pro ($9/month) at each one's next renewal, with extra usage off. Each subscription moves once and is audited.",
    defaultEnabled: false,
  },
  "agent-sandbox": {
    label: "Agent sandbox",
    description:
      "Offer a personal Docker agent sandbox with unmodified Claude Code, Codex, and Antigravity CLIs so people can sign in directly with their own subscriptions.",
    defaultEnabled: false,
  },
  "agent-sandbox-chatgpt-chat": {
    label: "Agent sandbox ChatGPT chat",
    description:
      "Offer structured chat mode for Codex (ChatGPT) inside personal agent sandboxes. When turned off, Codex falls back to terminal-only mode.",
    defaultEnabled: true,
  },
  "workspace-assistant": {
    label: "Workspace Assistant",
    description:
      "Show the free workspace Assistant side panel for surfacing workspace issues, answering setup questions, proposing one-click setting cards, and delegating work to Agent or sandboxes.",
    defaultEnabled: false,
  },
  "agent-workbench-trace": {
    label: "Agent workbench trace",
    description:
      "Show the Trace tab and full trace link in the app Agent workbench sidebar for inspecting raw run traces.",
    defaultEnabled: false,
  },
  "workspace-audit-log": {
    label: "Workspace audit log",
    description:
      "Enable workspace audit log history and CSV export for specific workspaces, people, or everyone regardless of plan.",
    defaultEnabled: false,
  },
  "mobile-app": {
    label: "Mobile app sign-in",
    description:
      "Let people sign in to the OpenCloud iPhone and Android apps. Read only from the person's and everyone settings. Turning it off refuses new sign-ins and token refreshes and stops existing app logins at once.",
    defaultEnabled: false,
  },
  "object-storage-s3": {
    label: "Object storage",
    description:
      "Allow Pro and Enterprise workspaces to enable and write to app object storage. Turning it off refuses new writes immediately while existing objects remain readable.",
    defaultEnabled: false,
  },
  "google-ads-integration": {
    label: "Google Ads integration",
    description:
      "Allow connecting Google Ads (adwords OAuth scope) and running live Google Ads reports. Off by default while Google OAuth verification covers Workspace, Analytics, and Search Console only.",
    defaultEnabled: false,
  },
  "chat-extensions": {
    label: "Chat extensions",
    description:
      "Enable Chat extensions: a live interactive Browser per chat (sleeps when unused and wakes with saved logins and tabs) and workspace-installed packages managed in Integrations beside Agent chats.",
    defaultEnabled: false,
  },
  "chat-extensions-cloudflare-browser": {
    label: "Cloudflare Browser Run",
    description:
      "Allow selecting Cloudflare Browser Run as a cloud Browser engine inside Chat extensions (requires chat-extensions and host Cloudflare Browser Run credentials).",
    defaultEnabled: false,
  },
  "chat-extensions-browser-proxy": {
    label: "Browser proxy",
    description:
      "Allow workspace administrators to configure an outbound HTTP, HTTPS, or SOCKS5 proxy for local Chromium Chat extension Browser sessions (requires chat-extensions).",
    defaultEnabled: false,
  },
  "realtime-dev-preview": {
    label: "Realtime in development previews",
    description:
      "Allow apps using SDK 2.10.0 or later to use Realtime inside isolated development preview sessions.",
    defaultEnabled: false,
  },
  "workspace-agent-visibility": {
    label: "Workspace agent visibility",
    description:
      "Allow Workspace Assistant, Personal Agent Sandboxes, CLI, and MCP callers to list and read curated live work digests of agents they have access to in the same workspace.",
    defaultEnabled: false,
  },
  "dashboard-replay-unmask": {
    label: "Unmasked dashboard session replay",
    description:
      "Record readable dashboard UI text and non-password inputs in OpenPanel session replays for testing while keeping secrets, tokens, credentials, terminals, email bodies, and embedded app previews blocked. Off by default; fails closed.",
    defaultEnabled: false,
  },
} as const satisfies Record<
  string,
  { label: string; description: string; defaultEnabled: boolean }
>;

export const platformFeatureFlagKeySchema = z.enum([
  "chatgpt-sign-in", "claude-sign-in", "container-compute", "container-image-builds", "container-app-network", "container-rolling-deploys", "container-volume-backups", "container-scaling-rules", "workspace-ai-topups", "workspace-ai-autoreload", "workspace-pro-price-migration", "agent-sandbox", "agent-sandbox-chatgpt-chat", "workspace-assistant", "agent-workbench-trace", "workspace-audit-log", "mobile-app", "object-storage-s3", "google-ads-integration", "chat-extensions", "chat-extensions-cloudflare-browser", "chat-extensions-browser-proxy", "realtime-dev-preview", "workspace-agent-visibility", "dashboard-replay-unmask",
]);
export type PlatformFeatureFlagKey = z.infer<typeof platformFeatureFlagKeySchema>;
export const platformFeatureFlagKeys = platformFeatureFlagKeySchema.options;

export const platformFeatureFlagScopeSchema = z.enum(["installation", "organisation", "user"]);
export type PlatformFeatureFlagScope = z.infer<typeof platformFeatureFlagScopeSchema>;

/** Where a person's value came from, most specific first. */
export const platformFeatureFlagSourceSchema = z.enum(["user", "organisation", "installation", "default"]);
export type PlatformFeatureFlagSource = z.infer<typeof platformFeatureFlagSourceSchema>;

export type PlatformFeatureFlagValues = Record<PlatformFeatureFlagKey, boolean>;

/** The settings that apply to one person; a missing scope has no setting. */
export interface PlatformFeatureFlagSettings {
  readonly user?: boolean;
  readonly organisation?: boolean;
  readonly installation?: boolean;
}

export function resolvePlatformFeatureFlag(
  key: PlatformFeatureFlagKey,
  settings: PlatformFeatureFlagSettings,
): { enabled: boolean; source: PlatformFeatureFlagSource } {
  for (const source of ["user", "organisation", "installation"] as const) {
    const value = settings[source];
    if (value !== undefined) return { enabled: value, source };
  }
  return { enabled: platformFeatureFlags[key].defaultEnabled, source: "default" };
}

/** USD per million tokens. Budgets count nanodollars, so at most nine decimal places. */
const usdPerMillionTokensSchema = z
  .number()
  .finite()
  .nonnegative()
  .max(100_000)
  .refine((value) => Number(value.toFixed(9)) === value, "Use at most nine decimal places");

const aiModelPricesSchema = z.object({
  input: usdPerMillionTokensSchema,
  cachedInput: usdPerMillionTokensSchema,
  cacheWrite: usdPerMillionTokensSchema,
  output: usdPerMillionTokensSchema,
});

/**
 * One OpenAI or Anthropic model and everything the platform needs to offer it,
 * as stored and read. Unknown fields are dropped rather than refused, so a
 * value a later release saved stays readable after a rollback.
 */
export const aiModelsFlagModelSchema = z.object({
  provider: z.enum(["openai", "anthropic", "google"]),
  /** The provider's API model ID, e.g. `gpt-6.1-sol` or `claude-haiku-5-5`. */
  model: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "Use the provider's API model ID, for example gpt-6.1-sol"),
  /** The name people see, e.g. "GPT-6.1 Sol". */
  name: z.string().trim().min(1).max(200),
  /** The provider's standard prices, which budgets and usage estimates use. */
  usdPerMillionTokens: aiModelPricesSchema,
  contextTokens: z.number().int().positive().max(100_000_000).optional(),
});
export type AiModelsFlagModel = z.infer<typeof aiModelsFlagModelSchema>;

const aiModelKey = (entry: Pick<AiModelsFlagModel, "provider" | "model">) => `${entry.provider}/${entry.model}`;

/**
 * The `ai-models` flag's value as read: a setting's, or one person's
 * combined value, which can hold more models than one setting may.
 */
export const aiModelsFlagValueSchema = z.object({ models: z.array(aiModelsFlagModelSchema).max(10_000) });
export type AiModelsFlagValue = z.infer<typeof aiModelsFlagValueSchema>;

/**
 * What an administrator may save: known fields only, at most 200 models, each
 * once, with input and output prices above zero so budgets can limit them.
 * Built-in models already have their names and prices in code, so the flag
 * only adds models.
 */
export const aiModelsFlagInputSchema = z
  .object({
    models: z
      .array(
        aiModelsFlagModelSchema
          .extend({
            usdPerMillionTokens: aiModelPricesSchema.strict().superRefine((prices, context) => {
              for (const field of ["input", "output"] as const) {
                if (prices[field] === 0) {
                  context.addIssue({ code: "custom", path: [field], message: "Must be above zero, or budgets can't limit the model" });
                }
              }
            }),
          })
          .strict(),
      )
      .max(200),
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.models.forEach((entry, index) => {
      const key = aiModelKey(entry);
      if (seen.has(key)) {
        context.addIssue({ code: "custom", path: ["models", index, "model"], message: `${key} is listed twice` });
      }
      seen.add(key);
      const builtin = platformAiModelPricingCatalog.entries.find(
        (candidate) => candidate.provider === entry.provider && candidate.model === entry.model,
      );
      if (builtin) {
        context.addIssue({
          code: "custom",
          path: ["models", index, "model"],
          message: `${builtin.displayName} is built in already; remove it from the list`,
        });
      }
    });
  });

/**
 * A narrower setting's models are added to the broader list. A model keeps the
 * broader entry, which every setting naming it agrees with (`aiModelsFlagConflicts`).
 */
function mergeAiModels(broader: AiModelsFlagValue, narrower: AiModelsFlagValue): AiModelsFlagValue {
  const known = new Set(broader.models.map(aiModelKey));
  return { models: [...broader.models, ...narrower.models.filter((entry) => !known.has(aiModelKey(entry)))] };
}

/**
 * The models `value` gives a different name, price or context size from
 * `other`. Every setting that names a model must agree, because a model has
 * one name and one price for budgets across the installation.
 */
export function aiModelsFlagConflicts(value: AiModelsFlagValue, other: AiModelsFlagValue): AiModelsFlagModel[] {
  const others = new Map(other.models.map((entry) => [aiModelKey(entry), entry]));
  return value.models.filter((entry) => {
    const match = others.get(aiModelKey(entry));
    if (!match) return false;
    const prices = (model: AiModelsFlagModel) => model.usdPerMillionTokens;
    return match.name !== entry.name || (match.contextTokens ?? null) !== (entry.contextTokens ?? null) ||
      (["input", "cachedInput", "cacheWrite", "output"] as const).some((field) => prices(match)[field] !== prices(entry)[field]);
  });
}

/**
 * Flags whose value is a JSON document of a shape defined here. A setting is
 * checked against `input` when it is saved and read with `schema`, which
 * stays lenient so a stored value remains readable when a later release
 * tightens `input`. Settings apply from the broadest to the most specific:
 * everyone's, then the organisation's, then the person's, each combined with
 * `merge`.
 */
export const platformJsonFeatureFlags = {
  "ai-models": {
    label: "AI models",
    description:
      "OpenAI and Anthropic models offered beyond the built-in ones, with their prices. A person's or workspace's setting adds models to everyone's list, so it can be used to try a new model before everyone gets it. A model must have the same name and prices in every setting that names it. Changes reach the Agent within a minute.",
    schema: aiModelsFlagValueSchema,
    input: aiModelsFlagInputSchema,
    defaultValue: { models: [] } as AiModelsFlagValue,
    merge: mergeAiModels,
    conflicts: aiModelsFlagConflicts,
  },
} as const;

export const platformJsonFeatureFlagKeySchema = z.enum(["ai-models"]);
export type PlatformJsonFeatureFlagKey = z.infer<typeof platformJsonFeatureFlagKeySchema>;
export const platformJsonFeatureFlagKeys = platformJsonFeatureFlagKeySchema.options;

/** A JSON flag's value; every JSON flag so far holds a model list. */
export type PlatformJsonFeatureFlagValue = AiModelsFlagValue;

/** Any flag an administrator can set: on/off or JSON. */
export const platformAnyFeatureFlagKeySchema = z.enum([
  "chatgpt-sign-in", "claude-sign-in", "container-compute", "container-image-builds", "container-app-network", "container-rolling-deploys", "container-volume-backups", "container-scaling-rules", "workspace-ai-topups", "workspace-ai-autoreload", "workspace-pro-price-migration", "agent-sandbox", "agent-sandbox-chatgpt-chat", "workspace-assistant", "agent-workbench-trace", "workspace-audit-log", "mobile-app", "object-storage-s3", "google-ads-integration", "chat-extensions", "chat-extensions-cloudflare-browser", "chat-extensions-browser-proxy", "realtime-dev-preview", "workspace-agent-visibility", "dashboard-replay-unmask", "ai-models",
]);
export type PlatformAnyFeatureFlagKey = z.infer<typeof platformAnyFeatureFlagKeySchema>;

export function isPlatformJsonFeatureFlag(key: string): key is PlatformJsonFeatureFlagKey {
  return (platformJsonFeatureFlagKeys as readonly string[]).includes(key);
}

/** The settings of one JSON flag that apply to one person, unparsed. */
export interface PlatformJsonFeatureFlagSettings {
  readonly user?: unknown;
  readonly organisation?: unknown;
  readonly installation?: unknown;
}

/**
 * One person's value of a JSON flag. A stored setting that no longer reads
 * with the flag's schema is skipped rather than failing the evaluation.
 */
export function resolvePlatformJsonFeatureFlag(
  key: PlatformJsonFeatureFlagKey,
  settings: PlatformJsonFeatureFlagSettings,
): { value: PlatformJsonFeatureFlagValue; source: PlatformFeatureFlagSource } {
  const definition = platformJsonFeatureFlags[key];
  let value: PlatformJsonFeatureFlagValue = { models: [...definition.defaultValue.models] };
  let source: PlatformFeatureFlagSource = "default";
  for (const scope of ["installation", "organisation", "user"] as const) {
    if (settings[scope] === undefined) continue;
    const parsed = definition.schema.safeParse(settings[scope]);
    if (!parsed.success) continue;
    value = definition.merge(value, parsed.data);
    source = scope;
  }
  return { value, source };
}

/**
 * One person's values, as the control plane's internal evaluation returns
 * them. Unknown keys from a newer control plane are ignored and keys it
 * doesn't return keep their defaults. `values` holds JSON flags; an older
 * control plane sends none.
 */
export const platformFeatureFlagEvaluationSchema = z.object({
  flags: z.record(z.string(), z.boolean()),
  values: z.record(z.string(), z.unknown()).optional(),
  workspaceHintFlags: z.array(z.string()).optional(),
});

export function platformFeatureFlagValues(
  flags: Readonly<Record<string, boolean>>,
): PlatformFeatureFlagValues {
  return Object.fromEntries(
    platformFeatureFlagKeys.map((key) => [
      key,
      Object.hasOwn(flags, key) ? flags[key]! : platformFeatureFlags[key].defaultEnabled,
    ]),
  ) as PlatformFeatureFlagValues;
}

/** One JSON flag's value from an evaluation: its default when missing or unreadable. */
export function platformJsonFeatureFlagValue(
  key: PlatformJsonFeatureFlagKey,
  values: Readonly<Record<string, unknown>> | undefined,
): PlatformJsonFeatureFlagValue {
  const definition = platformJsonFeatureFlags[key];
  const parsed = values && Object.hasOwn(values, key) ? definition.schema.safeParse(values[key]) : null;
  return parsed?.success ? parsed.data : { models: [...definition.defaultValue.models] };
}

/**
 * Every setting of one JSON flag, for a service that needs all of them: the
 * Agent service prices every model any setting names. A person's settings are
 * left out once their account is deleted, and organisation settings on
 * personal installations.
 */
export const platformJsonFeatureFlagSettingsSchema = z.object({
  settings: z
    .array(
      z.object({
        scope: platformFeatureFlagScopeSchema,
        updatedAt: z.iso.datetime({ offset: true }),
        value: z.unknown(),
      }),
    )
    .max(100_000),
});

/** `2.5` USD per million tokens as canonical nanodollars per million: `"2500000000"`. */
export function usdPerMillionToNanodollars(value: number): string {
  return BigInt(value.toFixed(9).replace(".", "")).toString();
}
