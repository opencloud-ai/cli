import { z } from "zod";
import type { ControlPlaneOperation, McpOperationMetadata } from "./control-plane.js";
import {
  s3AppOverviewSchema,
  s3BucketNameSchema,
  s3BucketSummarySchema,
  s3CorsRuleSchema,
  s3DeletionQueueItemSchema,
  s3ExplorerObjectDetailSchema,
  s3ExplorerObjectsPageSchema,
  s3ExplorerObjectUploadResultSchema,
  s3KeySecretViewSchema,
  s3KeySummarySchema,
  s3LogicalBucketNameSchema,
  s3ObjectKeySchema,
  s3RestoreExecuteInputSchema,
  s3RestorePreviewInputSchema,
  s3RestorePreviewResultSchema,
  s3WorkspaceOverviewSchema,
  S3_DASHBOARD_MAX_UPLOAD_BYTES,
} from "./object-storage.js";

function op<I extends z.ZodType, O extends z.ZodType>(definition: ControlPlaneOperation<I, O>) {
  return definition;
}

function tool(
  toolName: string,
  title: string,
  description: string,
  options: { readOnly?: boolean; destructive?: boolean; idempotent?: boolean } = {},
): McpOperationMetadata {
  const readOnly = options.readOnly ?? false;
  return {
    toolName,
    title,
    description,
    readOnlyHint: readOnly,
    destructiveHint: options.destructive ?? !readOnly,
    idempotentHint: options.idempotent ?? readOnly,
    openWorldHint: false,
  };
}

const workspacePath = z.object({ workspaceId: z.uuid() }).strict();
const appPath = z.object({ appId: z.uuid() }).strict();
const bucketPath = appPath.extend({ bucketName: s3BucketNameSchema });
const keyPath = appPath.extend({ keyId: z.uuid() });

const read = { auth: "bearer" as const, scopes: ["app:configure"], idempotency: "none" as const };
const write = { auth: "bearer" as const, scopes: ["app:configure"], idempotency: "none" as const };
const ownerObjectOp = { auth: "bearer" as const, scopes: ["owner"], idempotency: "none" as const };

export const enableAppObjectStorageBodySchema = z
  .object({
    buckets: z.array(s3LogicalBucketNameSchema).max(50).optional(),
    awsEnvironment: z.boolean().optional(),
  })
  .strict();

export const createAppObjectStorageBucketBodySchema = z
  .object({
    name: s3BucketNameSchema,
    logicalName: s3LogicalBucketNameSchema.optional(),
  })
  .strict();

export const putAppObjectStorageBucketCorsBodySchema = z
  .object({
    rules: z.array(s3CorsRuleSchema).max(100),
  })
  .strict();

export const setAppObjectStorageBucketPublicBodySchema = z
  .object({
    isPublic: z.boolean(),
  })
  .strict();

export const listAppObjectStorageDeletionQueueQuerySchema = z
  .object({
    bucketName: s3BucketNameSchema.optional(),
    prefix: z.string().max(1_024).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
  })
  .strict();

export const listAppObjectStorageObjectsQuerySchema = z
  .object({
    prefix: z.string().max(1_024).optional(),
    delimiter: z.string().max(16).optional(),
    cursor: z.string().max(2_048).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const appObjectStorageObjectKeyQuerySchema = z
  .object({
    key: s3ObjectKeySchema,
  })
  .strict();

export const appObjectStorageObjectDownloadQuerySchema = appObjectStorageObjectKeyQuerySchema
  .extend({
    maxBytes: z.coerce.number().int().min(1).max(S3_DASHBOARD_MAX_UPLOAD_BYTES).optional(),
  })
  .strict();

export const appObjectStorageRestoreResultSchema = z
  .object({
    restoredCount: z.number().int().nonnegative(),
    restoredBytes: z.string(),
    bucketRecreated: z.boolean(),
  })
  .strict();

export const objectStorageControlPlaneOperations = {
  getWorkspaceObjectStorage: op({
    auth: "user",
    scopes: [],
    idempotency: "none",
    method: "GET",
    path: "/v1/workspaces/{workspaceId}/object-storage",
    summary: "Inspect workspace object storage",
    description:
      "Read workspace-level object storage usage, plan limits, 14-day daily activity history, per-app breakdown, and workspace buckets visible to the signed-in workspace member.",
    input: workspacePath,
    output: s3WorkspaceOverviewSchema,
  }),
  getAppObjectStorage: op({
    ...read,
    method: "GET",
    path: "/v1/apps/{appId}/object-storage",
    summary: "Inspect app object storage",
    description:
      "Read object storage status, endpoint, region, non-secret key metadata, buckets, workspace and app usage, limits, and 80% threshold warnings.",
    input: appPath,
    output: s3AppOverviewSchema,
    mcp: tool(
      "get_app_object_storage",
      "Inspect app object storage",
      "Read object storage status, endpoint, non-secret key metadata, buckets, usage, and limits.",
      { readOnly: true },
    ),
  }),
  enableAppObjectStorage: op({
    ...write,
    method: "POST",
    path: "/v1/apps/{appId}/object-storage/enable",
    summary: "Enable object storage for an app",
    description:
      "Enable app object storage on a Pro or Enterprise workspace, provisioning the production access key and optional declared buckets. Never returns the plaintext secret key; owners reveal keys in the browser dashboard.",
    input: appPath.extend({ body: enableAppObjectStorageBodySchema.optional() }),
    bodyKey: "body",
    output: z
      .object({
        enabled: z.literal(true),
        key: s3KeySummarySchema,
        buckets: z.array(s3BucketSummarySchema),
      })
      .strict(),
    mcp: tool(
      "enable_app_object_storage",
      "Enable object storage",
      "Enable object storage for an app on a Pro or Enterprise workspace without exposing secret keys.",
      { readOnly: false, destructive: false, idempotent: true },
    ),
  }),
  disableAppObjectStorage: op({
    ...write,
    method: "POST",
    path: "/v1/apps/{appId}/object-storage/disable",
    summary: "Disable object storage for an app",
    description:
      "Disable object storage credential injection for an app without deleting existing buckets or objects.",
    input: appPath,
    output: z.object({ enabled: z.literal(false) }).strict(),
    mcp: tool(
      "disable_app_object_storage",
      "Disable object storage",
      "Disable object storage for an app without deleting stored objects.",
      { readOnly: false, destructive: false, idempotent: true },
    ),
  }),
  listAppObjectStorageKeys: op({
    ...read,
    method: "GET",
    path: "/v1/apps/{appId}/object-storage/keys",
    summary: "List app object storage access keys",
    description:
      "List non-secret metadata for an app's object storage access keys (active, rotating, and revoked). Secret values are never returned.",
    input: appPath,
    output: z.object({ keys: z.array(s3KeySummarySchema) }).strict(),
    mcp: tool(
      "list_app_object_storage_keys",
      "List object storage access keys",
      "List non-secret metadata for an app's object storage access keys.",
      { readOnly: true },
    ),
  }),
  // Browser-session-only secret key reveal: intentionally excluded from MCP so
  // plaintext secret access keys never enter agent transcripts.
  revealAppObjectStorageKey: op({
    auth: "user",
    scopes: ["owner"],
    idempotency: "none",
    method: "POST",
    path: "/v1/apps/{appId}/object-storage/keys/reveal",
    summary: "Reveal active production object storage secret access key",
    description:
      "Audited owner browser-session action returning the active production object storage access key and secret for configuring external S3-compatible tools. Never available through MCP or agent credentials.",
    input: appPath,
    output: s3KeySecretViewSchema,
  }),
  rotateAppObjectStorageKey: op({
    ...write,
    method: "POST",
    path: "/v1/apps/{appId}/object-storage/keys/rotate",
    summary: "Rotate production object storage access key",
    description:
      "Mint a new active production object storage access key while keeping the previous active key valid in rotating state for 24 hours. Returns non-secret metadata only.",
    input: appPath,
    output: z
      .object({
        newKey: s3KeySummarySchema,
        previousKeyExpiresAt: z.string().nullable(),
      })
      .strict(),
    mcp: tool(
      "rotate_app_object_storage_key",
      "Rotate object storage access key",
      "Mint a new production object storage key with a 24-hour overlap on the previous key (returns non-secret metadata).",
      { readOnly: false, destructive: false, idempotent: false },
    ),
  }),
  revokeAppObjectStorageKey: op({
    ...write,
    method: "POST",
    path: "/v1/apps/{appId}/object-storage/keys/{keyId}/revoke",
    summary: "Revoke an object storage access key",
    description:
      "Immediately revoke one object storage access key so future requests signed with it fail.",
    input: keyPath,
    output: z.object({ revoked: z.boolean() }).strict(),
    mcp: tool(
      "revoke_app_object_storage_key",
      "Revoke object storage access key",
      "Immediately revoke one object storage access key for an app.",
      { readOnly: false, destructive: true, idempotent: true },
    ),
  }),
  listAppObjectStorageBuckets: op({
    ...read,
    method: "GET",
    path: "/v1/apps/{appId}/object-storage/buckets",
    summary: "List app object storage buckets",
    description:
      "List production object storage buckets owned by this app, including public status, public URL, CORS rules, and object totals.",
    input: appPath,
    output: z.object({ buckets: z.array(s3BucketSummarySchema) }).strict(),
    mcp: tool(
      "list_app_object_storage_buckets",
      "List object storage buckets",
      "List production object storage buckets owned by an app.",
      { readOnly: true },
    ),
  }),
  createAppObjectStorageBucket: op({
    ...write,
    method: "POST",
    path: "/v1/apps/{appId}/object-storage/buckets",
    summary: "Create an app object storage bucket",
    description:
      "Create a globally unique production object storage bucket owned by this app.",
    input: appPath.extend({ body: createAppObjectStorageBucketBodySchema }),
    bodyKey: "body",
    output: s3BucketSummarySchema,
    mcp: tool(
      "create_app_object_storage_bucket",
      "Create object storage bucket",
      "Create a globally unique production object storage bucket owned by an app.",
      { readOnly: false, destructive: false, idempotent: false },
    ),
  }),
  deleteAppObjectStorageBucket: op({
    ...write,
    method: "DELETE",
    path: "/v1/apps/{appId}/object-storage/buckets/{bucketName}",
    summary: "Delete an empty app object storage bucket",
    description:
      "Delete an empty production object storage bucket and reserve its name for this workspace for 30 days.",
    input: bucketPath,
    output: z.object({ deleted: z.literal(true) }).strict(),
    mcp: tool(
      "delete_app_object_storage_bucket",
      "Delete empty object storage bucket",
      "Delete an empty production object storage bucket (holds the name for 30 days).",
      { readOnly: false, destructive: true, idempotent: false },
    ),
  }),
  putAppObjectStorageBucketCors: op({
    ...write,
    method: "PUT",
    path: "/v1/apps/{appId}/object-storage/buckets/{bucketName}/cors",
    summary: "Set CORS rules on an object storage bucket",
    description:
      "Replace the browser CORS configuration on one production object storage bucket (pass an empty list to clear CORS).",
    input: bucketPath.extend({ body: putAppObjectStorageBucketCorsBodySchema }),
    bodyKey: "body",
    output: z.object({ corsRules: z.array(s3CorsRuleSchema) }).strict(),
    mcp: tool(
      "put_app_object_storage_bucket_cors",
      "Set object storage bucket CORS",
      "Replace browser CORS rules on one production object storage bucket.",
      { readOnly: false, destructive: false, idempotent: true },
    ),
  }),
  setAppObjectStorageBucketPublic: op({
    ...write,
    method: "PUT",
    path: "/v1/apps/{appId}/object-storage/buckets/{bucketName}/public",
    summary: "Toggle public CDN access for an object storage bucket",
    description:
      "Mark a production object storage bucket public (served unsigned via the dedicated public-files domain behind Cloudflare) or private (always permitted even under kill switch/read-only, queueing a CDN prefix purge).",
    input: bucketPath.extend({ body: setAppObjectStorageBucketPublicBodySchema }),
    bodyKey: "body",
    output: s3BucketSummarySchema,
    mcp: tool(
      "set_app_object_storage_bucket_public",
      "Set object storage bucket public access",
      "Make a production object storage bucket public or private (making private queues a CDN purge).",
      { readOnly: false, destructive: false, idempotent: true },
    ),
  }),
  listAppObjectStorageDeletionQueue: op({
    ...read,
    method: "GET",
    path: "/v1/apps/{appId}/object-storage/deletion-queue",
    summary: "List recoverable deleted objects",
    description:
      "List recently deleted or overwritten production objects retained in the 7-day deletion queue.",
    input: appPath.extend({ query: listAppObjectStorageDeletionQueueQuerySchema.optional() }),
    queryKey: "query",
    output: z.object({ items: z.array(s3DeletionQueueItemSchema) }).strict(),
    mcp: tool(
      "list_app_object_storage_deletion_queue",
      "List object storage deletion queue",
      "List recently deleted or overwritten production objects retained for up to 7 days.",
      { readOnly: true },
    ),
  }),
  previewAppObjectStorageRestore: op({
    ...read,
    method: "POST",
    path: "/v1/apps/{appId}/object-storage/restore/preview",
    summary: "Preview object restore",
    description:
      "Compute which deleted or overwritten objects can be restored for a bucket/key/prefix (and optional asOf timestamp), report unrecoverable items, and return a confirmationToken required by executeAppObjectStorageRestore.",
    input: appPath.extend({ body: s3RestorePreviewInputSchema }),
    bodyKey: "body",
    output: s3RestorePreviewResultSchema,
    mcp: tool(
      "preview_app_object_storage_restore",
      "Preview object storage restore",
      "Preview recoverable and unrecoverable objects before confirming restore.",
      { readOnly: true },
    ),
  }),
  executeAppObjectStorageRestore: op({
    auth: "user",
    scopes: ["owner"],
    idempotency: "none",
    method: "POST",
    path: "/v1/apps/{appId}/object-storage/restore/execute",
    summary: "Execute confirmed object restore",
    description:
      "Restore previewed objects from the deletion queue using the exact confirmationToken from previewAppObjectStorageRestore. Requires owner authority.",
    input: appPath.extend({ body: s3RestoreExecuteInputSchema }),
    bodyKey: "body",
    output: appObjectStorageRestoreResultSchema,
    mcp: tool(
      "execute_app_object_storage_restore",
      "Execute object storage restore",
      "Execute a previewed object restore using its confirmationToken (may overwrite current live objects).",
      { readOnly: false, destructive: true, idempotent: false },
    ),
  }),
  // Owner-only production object explorer endpoints (same boundary as Managed Files:
  // reading, uploading, or deleting live production objects requires owner authority).
  listAppObjectStorageObjects: op({
    ...ownerObjectOp,
    method: "GET",
    path: "/v1/apps/{appId}/object-storage/buckets/{bucketName}/objects",
    summary: "List production objects in a bucket",
    description:
      "List virtual folders and objects inside one production bucket owned by the app, with optional prefix, delimiter, and cursor pagination. Requires owner authority.",
    input: bucketPath.extend({ query: listAppObjectStorageObjectsQuerySchema.optional() }),
    queryKey: "query",
    output: s3ExplorerObjectsPageSchema,
  }),
  getAppObjectStorageObject: op({
    ...ownerObjectOp,
    method: "GET",
    path: "/v1/apps/{appId}/object-storage/buckets/{bucketName}/object",
    summary: "Inspect one production object",
    description:
      "Read metadata, tags, custom headers, and public URL (when applicable) for one production object without charging download transfer bytes. Requires owner authority.",
    input: bucketPath.extend({ query: appObjectStorageObjectKeyQuerySchema }),
    queryKey: "query",
    output: s3ExplorerObjectDetailSchema,
  }),
  downloadAppObjectStorageObject: op({
    ...ownerObjectOp,
    method: "GET",
    path: "/v1/apps/{appId}/object-storage/buckets/{bucketName}/object/content",
    summary: "Download one production object",
    description:
      "Stream raw bytes (or up to maxBytes for bounded previews) for one production object with safe attachment and CSP headers, counting the requested bytes (min(size, maxBytes)) against workspace limits. Requires owner authority.",
    input: bucketPath.extend({ query: appObjectStorageObjectDownloadQuerySchema }),
    queryKey: "query",
    output: z.unknown(),
    rawOutput: {
      contentType: "application/octet-stream",
      description: "The object's stored content type and raw bytes.",
    },
  }),
  uploadAppObjectStorageObject: op({
    ...ownerObjectOp,
    method: "PUT",
    path: "/v1/apps/{appId}/object-storage/buckets/{bucketName}/object",
    summary: "Upload one production object from the dashboard",
    description:
      `Stream up to ${S3_DASHBOARD_MAX_UPLOAD_BYTES / (1024 * 1024)} MiB directly into one production bucket owned by the app. Requires owner authority.`,
    input: bucketPath.extend({ query: appObjectStorageObjectKeyQuerySchema }),
    queryKey: "query",
    rawBody: {
      contentTypes: ["application/octet-stream", "*/*"],
      description: "Raw object bytes. Content-Type becomes the stored object content type.",
    },
    output: s3ExplorerObjectUploadResultSchema,
  }),
  deleteAppObjectStorageObject: op({
    ...ownerObjectOp,
    method: "DELETE",
    path: "/v1/apps/{appId}/object-storage/buckets/{bucketName}/object",
    summary: "Delete one production object",
    description:
      "Delete one live production object from a bucket (retaining it in the 7-day deletion queue for recovery) and enqueue a CDN purge when the bucket is public. Requires owner authority.",
    input: bucketPath.extend({ query: appObjectStorageObjectKeyQuerySchema }),
    queryKey: "query",
    output: z.object({ deleted: z.boolean() }).strict(),
  }),
} as const;
