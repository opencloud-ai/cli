import { z } from "zod";

export const domainCoordinatesSchema = z
  .object({
    bindingId: z.uuid(),
    generation: z.number().int().positive(),
    appId: z.uuid(),
    hostname: z.string().min(1).max(253),
    origin: z.url(),
  })
  .strict();
export type DomainCoordinates = z.infer<typeof domainCoordinatesSchema>;
export const appDomainAddSchema = z
  .object({ hostname: z.string().trim().min(1).max(254) })
  .strict();
export const appDomainObservationSchema = z
  .object({
    status: z.enum(["pending", "ok", "failed"]),
    checkedAt: z.iso.datetime().nullable(),
    code: z.string().max(80).nullable(),
    expiresAt: z.iso.datetime().nullable(),
  })
  .strict();
export const appDomainDnsRecordSchema = z
  .object({
    type: z.enum(["TXT", "CNAME", "A", "AAAA"]),
    name: z.string(),
    value: z.string(),
    purpose: z.enum(["ownership", "traffic", "certificate"]),
    optional: z.boolean(),
  })
  .strict();
export const appDomainEmailDnsRecordSchema = z
  .object({
    type: z.enum(["CNAME", "TXT"]),
    name: z.string(),
    value: z.string(),
    purpose: z.enum(["dkim", "dmarc"]),
    optional: z.boolean(),
  })
  .strict();
export const appDomainEmailSendingSchema = z
  .object({
    available: z.boolean(),
    unavailableReason: z.string().max(240).nullable(),
    enabled: z.boolean(),
    managedMode: z.enum(["operator", "self_serve"]).nullable(),
    hostname: z.string().min(1).max(253).nullable(),
    status: z.enum(["disabled", "pending", "verified", "failed", "retiring"]),
    active: z.boolean(),
    fallbackReason: z.string().max(240).nullable(),
    dkimStatus: z.string().max(64).nullable(),
    dmarcPresent: z.boolean().nullable(),
    records: z.array(appDomainEmailDnsRecordSchema),
    verifiedAt: z.iso.datetime().nullable(),
    checkedAt: z.iso.datetime().nullable(),
    lastError: z.string().max(240).nullable(),
  })
  .strict();
export type AppDomainEmailSending = z.infer<typeof appDomainEmailSendingSchema>;
export const appDomainEmailReceivingDnsRecordSchema = z
  .object({
    type: z.enum(["MX", "A", "AAAA"]),
    name: z.string(),
    value: z.string(),
    priority: z.number().int().min(0).max(65535).optional(),
    purpose: z.enum(["mx", "traffic_alternative"]),
    optional: z.boolean(),
  })
  .strict();
export const appDomainEmailReceivingEnableSchema = z
  .object({
    mode: z.enum(["subdomain", "domain"]).default("subdomain"),
    subdomainLabel: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/,
        "subdomainLabel must be 1-32 lowercase letters, digits, or hyphens",
      )
      .optional(),
    confirmApexTakeover: z.boolean().optional(),
  })
  .strict();
export type AppDomainEmailReceivingEnable = z.infer<
  typeof appDomainEmailReceivingEnableSchema
>;
export const appDomainEmailReceivingSchema = z
  .object({
    available: z.boolean(),
    unavailableReason: z.string().max(240).nullable(),
    enabled: z.boolean(),
    managedMode: z.enum(["operator", "self_serve"]).nullable(),
    mode: z.enum(["subdomain", "domain"]).nullable(),
    subdomainLabel: z.string().min(1).max(32).nullable(),
    domainHostname: z.string().min(1).max(253).nullable(),
    inboundHostname: z.string().min(1).max(253).nullable(),
    status: z.enum(["disabled", "pending", "verified", "failed"]),
    active: z.boolean(),
    mxTarget: z.string().min(1).max(253).nullable(),
    cnameConflictWarning: z.string().max(320).nullable(),
    records: z.array(appDomainEmailReceivingDnsRecordSchema),
    verifiedAt: z.iso.datetime().nullable(),
    checkedAt: z.iso.datetime().nullable(),
    lastError: z.string().max(240).nullable(),
  })
  .strict();
export type AppDomainEmailReceiving = z.infer<
  typeof appDomainEmailReceivingSchema
>;
export const appDomainBindingSchema = domainCoordinatesSchema.extend({
  apex: z.boolean(),
  status: z.enum(["setting_up", "connected", "needs_attention"]),
  statusSummary: z.string().max(320).nullable().optional(),
  verification: appDomainObservationSchema,
  publicHttps: appDomainObservationSchema,
  originHttps: appDomainObservationSchema,
  serving: appDomainObservationSchema,
  certificateMethod: z.enum(["http01", "dns01"]),
  records: z.array(appDomainDnsRecordSchema),
  warnings: z.array(z.string().max(240)).max(10),
  createdAt: z.iso.datetime(),
  pendingExpiresAt: z.iso.datetime(),
});
export const appDomainSettingsSchema = z
  .object({
    available: z.boolean(),
    unavailableReason: z.string().max(240).nullable(),
    binding: appDomainBindingSchema.nullable(),
    cleanupPending: z.boolean(),
  })
  .strict();
export type AppDomainSettings = z.infer<typeof appDomainSettingsSchema>;
export type AppDomainBinding = z.infer<typeof appDomainBindingSchema>;

// The adapter is a trusted installation process. It never receives upstreams,
// file paths, private keys or arbitrary proxy settings from app owners.
export const appDomainIngressHostSchema = domainCoordinatesSchema.extend({
  certificateMethod: z.enum(["http01", "dns01"]),
  certificateReady: z.boolean().optional(),
  // False until public traffic is seen reaching the installation: the adapter
  // then holds back the HTTP-01 certificate request.
  trafficReady: z.boolean().optional(),
});
export const appDomainIngressSnapshotSchema = z
  .object({
    installationId: z.string().min(1).max(63),
    generation: z.number().int().nonnegative(),
    hosts: z.array(appDomainIngressHostSchema).max(10000),
    retirements: z.array(domainCoordinatesSchema).max(10000),
  })
  .strict();
export type AppDomainIngressSnapshot = z.infer<
  typeof appDomainIngressSnapshotSchema
>;
export const appDomainIngressAckSchema = z
  .object({
    generation: z.number().int().nonnegative(),
    retiredBindingIds: z.array(z.uuid()).max(10000).default([]),
  })
  .strict();
