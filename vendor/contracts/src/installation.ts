import { z } from "zod";
import { computeInstallationCapabilitiesSchema } from "./containers.js";
import { objectStorageInstallationCapabilitiesSchema } from "./object-storage.js";

/**
 * Installation capability switches projected to clients. They describe
 * behaviour, never a brand. A missing value means the original installation
 * behaviour, so older servers and clients stay compatible.
 */
export const installationCapabilitiesSchema = z
  .object({
    /** Every builder belongs to an organisation, and accounts without one
     * create or join one before building. When false, accounts are personal
     * and nobody can create or join an organisation. */
    organisations: z.boolean().default(true),
    /** The installation itself funds AI for Agent work and app AI. */
    platformAi: z.boolean().default(false),
    /** App AI may use subscription sign-ins, not only provider API keys. */
    appAiSubscriptionConnections: z.boolean().default(true),
    /** Organisations can start a Cloud subscription: a flat monthly fee per
     * organisation plus metered usage beyond the included amounts. */
    organisationBilling: z.boolean().default(false),
    /** Supported runtime modes; payer eligibility and feature flags are separate. */
    compute: computeInstallationCapabilitiesSchema.prefault({}),
    /** S3-compatible app object storage gateway capabilities. */
    objectStorage: objectStorageInstallationCapabilitiesSchema.prefault({}),
  })
  .strip();

export type InstallationCapabilities = z.infer<
  typeof installationCapabilitiesSchema
>;

export const installationViewSchema = z
  .object({
    schemaVersion: z.literal(1),
    capabilities: installationCapabilitiesSchema,
  })
  .strip();

export type InstallationView = z.infer<typeof installationViewSchema>;
