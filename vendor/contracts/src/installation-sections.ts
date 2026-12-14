/**
 * Agent- and developer-facing Markdown (SKILL.md and the docs) is written once
 * for every installation. Text that applies to only some installations sits
 * between marker lines:
 *
 *     <!-- installation: personal -->
 *     Confirmed owners build in their own account.
 *     <!-- /installation -->
 *
 * `renderInstallationSections` keeps the blocks whose condition holds, drops
 * the others, and always removes the marker lines, so served text never
 * contains a marker. Blocks do not nest. `docs/site/.vitepress/installation-sections.mjs`
 * is the docs build's dependency-free copy; a test keeps the two identical.
 */
export interface InstallationTextFeatures {
  /** Organisation installation (`ORGANISATIONS_ENABLED`); otherwise personal accounts. */
  readonly organisations: boolean;
  /** The brand publishes the `opencloud-ai/agent-plugins` client plugin. */
  readonly clientPlugin: boolean;
  /** Container compute (jobs, HTTP services, workers) is configured on the installation. */
  readonly compute: boolean;
  /** Persistent volumes for container services and workers are configured on the installation. */
  readonly computeVolumes?: boolean;
  /** Per-scope private app networks & scoped DNS are configured on the installation. */
  readonly computeAppNetwork?: boolean;
  /** Opt-in rolling container deployments are configured on the installation. */
  readonly computeRollingDeploys?: boolean;
  /** Live XFS container volume backups & restore are configured on the installation. */
  readonly computeVolumeBackups?: boolean;
  /** Declarative container scaling rules are configured on the installation. */
  readonly computeScalingRules?: boolean;
  /** Customer container image hosting and microVM Dockerfile building are configured. */
  readonly imageBuilds: boolean;
  /** Personal Agent Sandboxes (and their canonical `opencloud` CLI image) are offered. */
  readonly sandbox: boolean;
  /** Workspace plans and Stripe workspace billing (`ORGANISATION_BILLING_PROVIDER=stripe`) are enabled. */
  readonly organisationBilling?: boolean;
  /** S3-compatible app object storage gateway is configured on the installation. */
  readonly objectStorageS3?: boolean;
}

/** The features the canonical OpenCloud sources describe. */
export const CANONICAL_INSTALLATION_FEATURES: InstallationTextFeatures =
  Object.freeze({
    organisations: true,
    clientPlugin: true,
    compute: true,
    computeVolumes: true,
    computeAppNetwork: true,
    computeRollingDeploys: true,
    computeVolumeBackups: true,
    computeScalingRules: true,
    imageBuilds: true,
    sandbox: true,
    organisationBilling: true,
    objectStorageS3: true,
  });

const CONDITIONS: Readonly<
  Record<string, (features: InstallationTextFeatures) => boolean>
> = Object.freeze({
  organisations: (features) => features.organisations,
  personal: (features) => !features.organisations,
  "client-plugin": (features) => features.clientPlugin,
  "no-client-plugin": (features) => !features.clientPlugin,
  compute: (features) => features.compute,
  "no-compute": (features) => !features.compute,
  "compute-volumes": (features) => Boolean(features.compute && features.computeVolumes),
  "compute-volumes-no-backups": (features) =>
    Boolean(features.compute && features.computeVolumes && !features.computeVolumeBackups),
  "no-compute-volumes": (features) => Boolean(features.compute && !features.computeVolumes),
  "compute-app-network": (features) => Boolean(features.compute && features.computeAppNetwork),
  "compute-rolling-deploys": (features) => Boolean(features.compute && features.computeRollingDeploys),
  "compute-volume-backups": (features) => Boolean(features.compute && features.computeVolumeBackups),
  "no-compute-volume-backups": (features) => !Boolean(features.compute && features.computeVolumeBackups),
  "compute-scaling-rules": (features) => Boolean(features.compute && features.computeScalingRules),
  "image-builds": (features) => Boolean(features.compute && features.imageBuilds),
  "no-image-builds": (features) => !Boolean(features.compute && features.imageBuilds),
  "compute-no-image-builds": (features) => Boolean(features.compute && !features.imageBuilds),
  "organisations-billing": (features) =>
    Boolean(features.organisations && features.organisationBilling),
  "compute-organisation-billing": (features) =>
    Boolean(features.compute && features.organisations && features.organisationBilling),
  "organisations-compute": (features) => Boolean(features.organisations && features.compute),
  "organisations-image-builds": (features) =>
    Boolean(features.organisations && features.compute && features.imageBuilds),
  "organisations-no-image-builds": (features) =>
    Boolean(features.organisations && !(features.compute && features.imageBuilds)),
  "organisations-sandbox": (features) => features.organisations && features.sandbox,
  "organisations-object-storage-s3": (features) =>
    Boolean(features.organisations && features.objectStorageS3),
  sandbox: (features) => features.sandbox,
  "no-sandbox": (features) => !features.sandbox,
  "object-storage-s3": (features) => Boolean(features.objectStorageS3),
  "no-object-storage-s3": (features) => !Boolean(features.objectStorageS3),
});

const START = /^[ \t]*<!-- installation: ([a-z0-9-]+) -->[ \t]*$/;
const END = /^[ \t]*<!-- \/installation -->[ \t]*$/;

export function renderInstallationSections(
  source: string,
  features: InstallationTextFeatures,
): string {
  const lines = source.split(/(?<=\n)/);
  const output: string[] = [];
  let open: { condition: string; keep: boolean; line: number } | null = null;
  for (const [index, line] of lines.entries()) {
    const text = line.replace(/\r?\n$/, "");
    const start = START.exec(text);
    if (start) {
      const condition = start[1]!;
      const holds = Object.hasOwn(CONDITIONS, condition)
        ? CONDITIONS[condition]
        : undefined;
      if (!holds) {
        throw new Error(
          `Unknown installation section "${condition}" on line ${index + 1}`,
        );
      }
      if (open) {
        throw new Error(
          `Installation section on line ${index + 1} opens inside the section from line ${open.line}`,
        );
      }
      open = { condition, keep: holds(features), line: index + 1 };
      continue;
    }
    if (END.test(text)) {
      if (!open) {
        throw new Error(
          `Installation section end on line ${index + 1} has no opening marker`,
        );
      }
      open = null;
      continue;
    }
    if (!open || open.keep) output.push(line);
  }
  if (open) {
    throw new Error(
      `Installation section "${open.condition}" from line ${open.line} is never closed`,
    );
  }
  return output.join("");
}
