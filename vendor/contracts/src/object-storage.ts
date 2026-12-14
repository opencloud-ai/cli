import { z } from "zod";

export const S3_REGION_NAME = "opencloud";
export const S3_MAX_TAGS_PER_OBJECT = 10;
export const S3_MAX_TAG_KEY_LENGTH = 128;
export const S3_MAX_TAG_VALUE_LENGTH = 256;
export const S3_MAX_USER_METADATA_BYTES = 2_048;
export const S3_MAX_SINGLE_PUT_BYTES = 5 * 1024 * 1024 * 1024;
export const S3_DASHBOARD_MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MiB bounded direct dashboard upload
export const S3_MIN_MULTIPART_PART_BYTES = 5 * 1024 * 1024;
export const S3_MAX_MULTIPART_PART_BYTES = 5 * 1024 * 1024 * 1024;
export const S3_MAX_PUBLIC_OBJECT_BYTES = 25 * 1024 * 1024;
export const S3_MAX_EXPORT_BYTES = 50 * 1024 * 1024 * 1024; // 50 GiB S3 export cap (PLAN §10.3)
export const S3_MAX_PRESIGN_EXPIRY_SECONDS = 86_400;
export const S3_DELETION_QUEUE_RETENTION_DAYS = 7;
export const S3_DELETED_BUCKET_HOLD_DAYS = 30;
export const S3_KEY_ROTATION_OVERLAP_HOURS = 24;
export const S3_QUOTA_LEASE_CHUNK_BYTES = 256 * 1024 * 1024;
export const S3_QUOTA_LEASE_TTL_MINUTES = 15;
export const S3_PENDING_OBJECT_TTL_MINUTES = 10;
export const S3_MULTIPART_TTL_HOURS = 24;
export const S3_DEFAULT_CIRCUIT_BREAKER_DAILY_DOWNLOAD_BYTES = "1000000000000"; // 1 TB/day
export const S3_CIRCUIT_BREAKER_WORKSPACE_FLOOR_BYTES = "1000000000"; // 1 GB/day

export const S3_AWS_ENVIRONMENT_NAMES = [
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_ENDPOINT_URL_S3",
  "AWS_REGION",
] as const;

export const objectStorageInstallationCapabilitiesSchema = z
  .object({
    /** S3-compatible app object storage gateway is configured on this installation. */
    s3: z.boolean().default(false),
    /** Wildcard TLS is configured for virtual-hosted `<bucket>.s3.<base-domain>` URLs. */
    s3VirtualHosts: z.boolean().default(false),
  })
  .strip();

export type ObjectStorageInstallationCapabilities = z.infer<
  typeof objectStorageInstallationCapabilitiesSchema
>;

/** Logical bucket name in opencloud.yaml / manifest (`storage.s3.buckets`). */
export const s3LogicalBucketNameSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9-]{0,31}$/,
    "Logical bucket names must start with a lowercase letter and use 1-32 lowercase letters, digits, or hyphens",
  )
  .refine(
    (value) => !value.endsWith("-") && !value.includes("--"),
    "Logical bucket names must not end with a hyphen or contain consecutive hyphens",
  );

/** Globally unique real S3 bucket name (3-63 chars, lowercase letters/digits/hyphens, no dots). */
export const s3BucketNameSchema = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/,
    "Bucket names must be 3-63 characters of lowercase letters, digits, and hyphens with no dots",
  )
  .refine(
    (value) => !value.startsWith("xn--") && !value.startsWith("sthree-"),
    "Bucket name uses a reserved prefix",
  );

export function s3BucketEnvVarName(logicalName: string): string {
  return `OPENCLOUD_S3_BUCKET_${logicalName.toUpperCase().replace(/-/g, "_")}`;
}

export const s3EnvironmentSchema = z
  .string()
  .regex(
    /^(prod|dev-[a-zA-Z0-9_-]{1,64}|verify-[a-zA-Z0-9_-]{1,64})$/,
    "Environment must be prod, dev-<sessionId>, or verify-<runId>",
  );

export const manifestStorageS3ObjectSchema = z
  .object({
    enabled: z.boolean().default(true),
    buckets: z.array(s3LogicalBucketNameSchema).max(50).default([]),
    awsEnvironment: z.boolean().default(false),
  })
  .strict();

export const manifestStorageS3Schema = z.union([
  z.boolean(),
  manifestStorageS3ObjectSchema,
]);

export const manifestStorageSchema = z
  .object({
    s3: manifestStorageS3Schema.optional(),
  })
  .strict();

export type ManifestStorage = z.infer<typeof manifestStorageSchema>;

export interface NormalizedManifestStorageS3 {
  readonly enabled: boolean;
  readonly explicitlyDisabled: boolean;
  readonly buckets: readonly string[];
  readonly awsEnvironment: boolean;
}

export function normalizeManifestStorageS3(
  storage: { s3?: z.infer<typeof manifestStorageS3Schema> | undefined } | undefined,
): NormalizedManifestStorageS3 {
  const s3 = storage?.s3;
  if (s3 === undefined) {
    return { enabled: false, explicitlyDisabled: false, buckets: [], awsEnvironment: false };
  }
  if (s3 === false) {
    return { enabled: false, explicitlyDisabled: true, buckets: [], awsEnvironment: false };
  }
  if (s3 === true) {
    return { enabled: true, explicitlyDisabled: false, buckets: [], awsEnvironment: false };
  }
  return {
    enabled: s3.enabled,
    explicitlyDisabled: !s3.enabled,
    buckets: s3.enabled ? s3.buckets : [],
    awsEnvironment: s3.enabled ? s3.awsEnvironment : false,
  };
}

export const s3CorsMethodSchema = z.enum(["GET", "PUT", "POST", "DELETE", "HEAD"]);

export const s3CorsRuleSchema = z
  .object({
    id: z.string().max(255).optional(),
    allowedOrigins: z.array(z.string().min(1).max(2_048)).min(1).max(100),
    allowedMethods: z.array(s3CorsMethodSchema).min(1).max(5),
    allowedHeaders: z.array(z.string().min(1).max(256)).max(100).default([]),
    exposeHeaders: z.array(z.string().min(1).max(256)).max(100).default([]),
    maxAgeSeconds: z.number().int().min(0).max(86_400).optional(),
  })
  .strict();

export type S3CorsRule = z.infer<typeof s3CorsRuleSchema>;

export const s3ObjectTagsSchema = z
  .record(
    z.string().min(1).max(S3_MAX_TAG_KEY_LENGTH),
    z.string().max(S3_MAX_TAG_VALUE_LENGTH),
  )
  .refine(
    (tags) => Object.keys(tags).length <= S3_MAX_TAGS_PER_OBJECT,
    `Objects may have at most ${S3_MAX_TAGS_PER_OBJECT} tags`,
  );

const utf8Encoder = new TextEncoder();

export const s3UserMetadataSchema = z
  .record(z.string().min(1).max(256), z.string().max(2_048))
  .refine((meta) => {
    let bytes = 0;
    for (const [k, v] of Object.entries(meta)) {
      bytes += utf8Encoder.encode(k).byteLength + utf8Encoder.encode(v).byteLength;
    }
    return bytes <= S3_MAX_USER_METADATA_BYTES;
  }, `User metadata must not exceed ${S3_MAX_USER_METADATA_BYTES} bytes`);

export const s3WorkspacePlanLimitsSchema = z.object({
  enabled: z.boolean(),
  buckets: z.number().int().nonnegative(),
  objects: z.number().int().nonnegative(),
  uploadBytesPerDay: z.string(),
  downloadBytesPerDay: z.string(),
  devPerEnvBytes: z.string(),
  devTotalBytes: z.string(),
  requestsPerSecond: z.number().int().nonnegative(),
  publicBucketsAllowed: z.boolean(),
});

export type S3WorkspacePlanLimits = z.infer<typeof s3WorkspacePlanLimitsSchema>;

export const S3_WORKSPACE_PLAN_LIMITS: Readonly<
  Record<"free" | "pro" | "enterprise", S3WorkspacePlanLimits>
> = Object.freeze({
  free: {
    enabled: false,
    buckets: 0,
    objects: 0,
    uploadBytesPerDay: "0",
    downloadBytesPerDay: "0",
    devPerEnvBytes: "0",
    devTotalBytes: "0",
    requestsPerSecond: 0,
    publicBucketsAllowed: false,
  },
  pro: {
    enabled: true,
    buckets: 100,
    objects: 1_000_000,
    uploadBytesPerDay: "50000000000", // 50 GB/day
    downloadBytesPerDay: "30000000000", // 30 GB/day
    devPerEnvBytes: "5000000000", // 5 GB/env
    devTotalBytes: "20000000000", // 20 GB total
    requestsPerSecond: 200,
    publicBucketsAllowed: true,
  },
  enterprise: {
    enabled: true,
    buckets: 500,
    objects: 5_000_000,
    uploadBytesPerDay: "250000000000", // 250 GB/day
    downloadBytesPerDay: "150000000000", // 150 GB/day
    devPerEnvBytes: "25000000000", // 25 GB/env
    devTotalBytes: "100000000000", // 100 GB total
    requestsPerSecond: 1_000,
    publicBucketsAllowed: true,
  },
});

export const s3KeyStatusSchema = z.enum(["active", "rotating", "revoked"]);
export type S3KeyStatus = z.infer<typeof s3KeyStatusSchema>;

export const s3AbuseStateSchema = z.enum(["none", "flagged", "blocked"]);
export type S3AbuseState = z.infer<typeof s3AbuseStateSchema>;

export const s3KeySummarySchema = z.object({
  id: z.string().uuid(),
  accessKeyId: z.string(),
  environment: s3EnvironmentSchema,
  status: s3KeyStatusSchema,
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
});
export type S3KeySummary = z.infer<typeof s3KeySummarySchema>;

export const s3KeySecretViewSchema = s3KeySummarySchema.extend({
  secretAccessKey: z.string(),
  endpoint: z.string().url(),
  region: z.string(),
  virtualHostSupported: z.boolean(),
});
export type S3KeySecretView = z.infer<typeof s3KeySecretViewSchema>;

export const s3BucketSummarySchema = z.object({
  id: z.string().uuid(),
  name: s3BucketNameSchema,
  logicalName: z.string().nullable(),
  environment: s3EnvironmentSchema,
  isPublic: z.boolean(),
  publicBaseUrl: z.string().url().nullable(),
  corsRules: z.array(s3CorsRuleSchema),
  objectCount: z.number().int().nonnegative(),
  totalBytes: z.string(),
  createdAt: z.string(),
});
export type S3BucketSummary = z.infer<typeof s3BucketSummarySchema>;

export const s3DailyUsagePointSchema = z.object({
  dayUtc: z.string(),
  uploadBytes: z.string(),
  downloadBytes: z.string(),
  requestCount: z.number().int().nonnegative(),
});
export type S3DailyUsagePoint = z.infer<typeof s3DailyUsagePointSchema>;

export const s3WorkspaceDailyUsagePointSchema = s3DailyUsagePointSchema.extend({
  peakLiveBytes: z.string(),
});
export type S3WorkspaceDailyUsagePoint = z.infer<typeof s3WorkspaceDailyUsagePointSchema>;

export const s3UsageSummarySchema = z.object({
  appLiveBytes: z.string(),
  appLiveObjects: z.number().int().nonnegative(),
  appDevLiveBytes: z.string().default("0"),
  appDevLiveObjects: z.number().int().nonnegative().default(0),
  appDeletionQueueBytes: z.string(),
  appDeletionQueueObjects: z.number().int().nonnegative(),
  appDailyUploadBytes: z.string(),
  appDailyDownloadBytes: z.string(),
  appDailyRequestCount: z.number().int().nonnegative().default(0),
  workspaceLiveBytes: z.string(),
  workspaceLiveObjects: z.number().int().nonnegative(),
  workspaceDevLiveBytes: z.string().default("0"),
  workspaceDevLiveObjects: z.number().int().nonnegative().default(0),
  workspaceDeletionQueueBytes: z.string().default("0"),
  workspaceDeletionQueueObjects: z.number().int().nonnegative(),
  workspaceBucketCount: z.number().int().nonnegative(),
  workspaceDailyUploadBytes: z.string(),
  workspaceDailyDownloadBytes: z.string(),
  workspaceDailyRequestCount: z.number().int().nonnegative().default(0),
  dailyHistory: z.array(s3DailyUsagePointSchema).default([]),
  limits: s3WorkspacePlanLimitsSchema,
  warnings: z.array(z.string()),
});
export type S3UsageSummary = z.infer<typeof s3UsageSummarySchema>;

export const s3SafeBigIntStringSchema = z
  .string()
  .regex(/^\d{1,18}$/, "Byte limit must be a non-negative integer of at most 18 digits");

export const s3AppOverviewSchema = z.object({
  enabled: z.boolean(),
  injectionEnabled: z.boolean(),
  availableOnPlan: z.boolean(),
  plan: z.string(),
  killSwitchEnabled: z.boolean(),
  readOnly: z.boolean(),
  deletesAllowed: z.boolean().default(true),
  abuseState: s3AbuseStateSchema,
  endpoint: z.string().url(),
  region: z.string(),
  publicFilesDomain: z.string().nullable(),
  virtualHostSupported: z.boolean(),
  keys: z.array(s3KeySummarySchema),
  buckets: z.array(s3BucketSummarySchema),
  usage: s3UsageSummarySchema,
});
export type S3AppOverview = z.infer<typeof s3AppOverviewSchema>;

export const s3WorkspaceAppUsageSchema = z.object({
  appId: z.string().uuid(),
  appName: z.string(),
  appState: z.string(),
  enabled: z.boolean(),
  injectionEnabled: z.boolean(),
  bucketCount: z.number().int().nonnegative(),
  publicBucketCount: z.number().int().nonnegative(),
  liveBytes: z.string(),
  liveObjects: z.number().int().nonnegative(),
  devLiveBytes: z.string(),
  devLiveObjects: z.number().int().nonnegative(),
  deletionQueueBytes: z.string(),
  deletionQueueObjects: z.number().int().nonnegative(),
  dailyUploadBytes: z.string(),
  dailyDownloadBytes: z.string(),
  dailyRequestCount: z.number().int().nonnegative(),
});
export type S3WorkspaceAppUsage = z.infer<typeof s3WorkspaceAppUsageSchema>;

export const s3WorkspaceBucketSummarySchema = s3BucketSummarySchema.extend({
  appId: z.string().uuid(),
  appName: z.string(),
});
export type S3WorkspaceBucketSummary = z.infer<typeof s3WorkspaceBucketSummarySchema>;

export const s3WorkspaceOverviewSchema = z.object({
  organisationId: z.string().uuid(),
  availableOnPlan: z.boolean(),
  plan: z.string(),
  killSwitchEnabled: z.boolean(),
  readOnly: z.boolean(),
  abuseState: s3AbuseStateSchema,
  endpoint: z.string().url(),
  region: z.string(),
  publicFilesDomain: z.string().nullable(),
  virtualHostSupported: z.boolean(),
  limits: s3WorkspacePlanLimitsSchema,
  warnings: z.array(z.string()),
  totals: z.object({
    enabledApps: z.number().int().nonnegative(),
    buckets: z.number().int().nonnegative(),
    publicBuckets: z.number().int().nonnegative(),
    liveBytes: z.string(),
    liveObjects: z.number().int().nonnegative(),
    devLiveBytes: z.string(),
    devLiveObjects: z.number().int().nonnegative(),
    deletionQueueBytes: z.string(),
    deletionQueueObjects: z.number().int().nonnegative(),
    dailyUploadBytes: z.string(),
    dailyDownloadBytes: z.string(),
    dailyRequestCount: z.number().int().nonnegative(),
  }),
  dailyHistory: z.array(s3WorkspaceDailyUsagePointSchema),
  apps: z.array(s3WorkspaceAppUsageSchema),
  buckets: z.array(s3WorkspaceBucketSummarySchema),
  hiddenAppCount: z.number().int().nonnegative(),
});
export type S3WorkspaceOverview = z.infer<typeof s3WorkspaceOverviewSchema>;

export const s3ObjectKeySchema = z
  .string()
  .min(1, "Object key must not be empty")
  .max(1_024, "Object key must not exceed 1024 characters")
  .refine(
    (value) => !value.includes("\0") && utf8Encoder.encode(value).byteLength <= 1_024,
    "Object key must be at most 1024 UTF-8 bytes and contain no null bytes",
  );

export const s3ExplorerObjectItemSchema = z.object({
  key: z.string(),
  sizeBytes: z.string(),
  etag: z.string(),
  contentType: z.string(),
  lastModified: z.string(),
});
export type S3ExplorerObjectItem = z.infer<typeof s3ExplorerObjectItemSchema>;

export const s3ExplorerObjectsPageSchema = z.object({
  bucketName: s3BucketNameSchema,
  prefix: z.string(),
  delimiter: z.string(),
  folders: z.array(z.string()),
  objects: z.array(s3ExplorerObjectItemSchema),
  isTruncated: z.boolean(),
  nextCursor: z.string().nullable(),
});
export type S3ExplorerObjectsPage = z.infer<typeof s3ExplorerObjectsPageSchema>;

export const s3ExplorerObjectDetailSchema = z.object({
  bucketName: s3BucketNameSchema,
  key: z.string(),
  sizeBytes: z.string(),
  etag: z.string(),
  contentType: z.string(),
  contentEncoding: z.string().nullable(),
  contentDisposition: z.string().nullable(),
  contentLanguage: z.string().nullable(),
  cacheControl: z.string().nullable(),
  expiresHeader: z.string().nullable(),
  userMetadata: z.record(z.string(), z.string()),
  tags: z.record(z.string(), z.string()),
  publicUrl: z.string().url().nullable(),
  becameLiveAt: z.string(),
  lastModified: z.string(),
});
export type S3ExplorerObjectDetail = z.infer<typeof s3ExplorerObjectDetailSchema>;

export const s3ExplorerObjectUploadResultSchema = z.object({
  bucketName: s3BucketNameSchema,
  key: z.string(),
  sizeBytes: z.string(),
  etag: z.string(),
  contentType: z.string(),
  lastModified: z.string(),
});
export type S3ExplorerObjectUploadResult = z.infer<typeof s3ExplorerObjectUploadResultSchema>;

export const s3DeletionQueueItemSchema = z.object({
  id: z.string().uuid(),
  bucketName: z.string(),
  key: z.string(),
  sizeBytes: z.string(),
  etag: z.string(),
  contentType: z.string(),
  tags: z.record(z.string(), z.string()),
  becameLiveAt: z.string(),
  stoppedLiveAt: z.string(),
  expiresAt: z.string(),
});
export type S3DeletionQueueItem = z.infer<typeof s3DeletionQueueItemSchema>;

export const s3RestorePreviewInputSchema = z
  .object({
    bucketName: s3BucketNameSchema,
    key: z.string().min(1).max(1_024).optional(),
    prefix: z.string().max(1_024).optional(),
    asOf: z.string().datetime().optional(),
  })
  .strict()
  .refine(
    (input) => Boolean(input.key || input.prefix !== undefined),
    "Specify either key or prefix to restore",
  );

export const s3RestorePreviewResultSchema = z.object({
  bucketName: z.string(),
  bucketWillBeRecreated: z.boolean(),
  recoverable: z.array(
    z.object({
      queueId: z.string().uuid(),
      key: z.string(),
      sizeBytes: z.string(),
      etag: z.string(),
      stoppedLiveAt: z.string(),
      expiresAt: z.string(),
      willOverwriteCurrent: z.boolean(),
    }),
  ),
  unrecoverable: z.array(
    z.object({
      key: z.string(),
      reason: z.string(),
    }),
  ),
  totalRestoreBytes: z.string(),
  confirmationToken: z.string(),
});
export type S3RestorePreviewResult = z.infer<typeof s3RestorePreviewResultSchema>;

export const s3RestoreExecuteInputSchema = s3RestorePreviewInputSchema.extend({
  confirmationToken: z.string().min(16),
});

export const s3WorkspaceOverridesInputSchema = z
  .object({
    buckets: z.number().int().min(0).max(100_000).nullable().optional(),
    objects: z.number().int().min(0).max(100_000_000).nullable().optional(),
    uploadBytesPerDay: s3SafeBigIntStringSchema.nullable().optional(),
    downloadBytesPerDay: s3SafeBigIntStringSchema.nullable().optional(),
    devPerEnvBytes: s3SafeBigIntStringSchema.nullable().optional(),
    devTotalBytes: s3SafeBigIntStringSchema.nullable().optional(),
    requestsPerSecond: z.number().int().min(0).max(100_000).nullable().optional(),
    publicBucketsAllowed: z.boolean().nullable().optional(),
    readOnly: z.boolean().optional(),
    abuseState: s3AbuseStateSchema.optional(),
    abuseReason: z.string().max(500).nullable().optional(),
  })
  .strict();

export const s3AppSubLimitsInputSchema = z
  .object({
    buckets: z.number().int().min(0).max(100_000).nullable().optional(),
    objects: z.number().int().min(0).max(100_000_000).nullable().optional(),
    uploadBytesPerDay: s3SafeBigIntStringSchema.nullable().optional(),
    downloadBytesPerDay: s3SafeBigIntStringSchema.nullable().optional(),
    readOnly: z.boolean().optional(),
    abuseState: s3AbuseStateSchema.optional(),
    abuseReason: z.string().max(500).nullable().optional(),
  })
  .strict();
