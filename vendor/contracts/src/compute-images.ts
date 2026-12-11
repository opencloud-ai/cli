import { z } from "zod";
import { containerNameSchema } from "./containers.js";
import type { ControlPlaneOperation, McpOperationMetadata } from "./control-plane.js";

function op<I extends z.ZodType, O extends z.ZodType>(definition: ControlPlaneOperation<I, O>) {
  return definition;
}
function tool(name: string, title: string, readOnly: boolean, description = title): McpOperationMetadata {
  return {
    toolName: name,
    title,
    description,
    readOnlyHint: readOnly,
    destructiveHint: !readOnly,
    idempotentHint: true,
    openWorldHint: !readOnly,
  };
}

const uuid = z.uuid();
const isoTimestamp = z.string();
const integerQuantity = z.string().regex(/^(0|[1-9][0-9]{0,20})$/);
const digestSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/);

export const containerImageNameSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/, "Image name must use lowercase repository segments")
  .refine((value) => !value.split("/")[0]!.startsWith("oc-"), "Repository names starting with oc- are reserved");

export const containerImageTagSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/, "Invalid OCI image tag")
  .refine((value) => !value.startsWith("oc-pin-"), "Tags starting with oc-pin- are reserved");

export const containerImageDockerfilePathSchema = z
  .string()
  .min(1)
  .max(256)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.includes("\\") &&
      !value.includes("\u0000") &&
      !value.split("/").some((segment) => segment === "" || segment === "." || segment === ".."),
    "Dockerfile path must be a clean relative path inside the build context",
  );

export const containerImageRepositoryKindSchema = z.enum(["workspace", "app"]);
export type ContainerImageRepositoryKind = z.infer<typeof containerImageRepositoryKindSchema>;

export const containerImageTagSummarySchema = z
  .object({
    tag: z.string(),
    digest: digestSchema,
    reference: z.string(),
    compressedBytes: integerQuantity,
    unpackedBytes: integerQuantity,
    os: z.string().nullable(),
    architecture: z.string().nullable(),
    verified: z.boolean(),
    verifiedAt: isoTimestamp.nullable(),
    pinned: z.boolean(),
    activeDeployment: z.boolean().optional(),
    buildId: uuid.nullable(),
    updatedAt: isoTimestamp,
  })
  .strict();
export type ContainerImageTagSummary = z.infer<typeof containerImageTagSummarySchema>;

export const containerImageRepositorySummarySchema = z
  .object({
    id: uuid,
    name: z.string(),
    shortName: z.string(),
    kind: containerImageRepositoryKindSchema,
    appId: uuid.nullable(),
    tags: z.array(containerImageTagSummarySchema),
    manifestCount: z.number().int().min(0),
    createdAt: isoTimestamp,
    updatedAt: isoTimestamp,
  })
  .strict();
export type ContainerImageRepositorySummary = z.infer<typeof containerImageRepositorySummarySchema>;

export const containerImageCatalogResponseSchema = z
  .object({
    registryHost: z.string().nullable(),
    namespace: z.string(),
    storedBytes: integerQuantity,
    quotaBytes: integerQuantity.nullable(),
    includedBytes: integerQuantity,
    repositories: z.array(containerImageRepositorySummarySchema),
  })
  .strict();
export type ContainerImageCatalogResponse = z.infer<typeof containerImageCatalogResponseSchema>;

export const containerImageDeleteTagBodySchema = z
  .object({
    repository: z.string().min(1).max(255),
    tag: containerImageTagSchema,
  })
  .strict();
export type ContainerImageDeleteTagBody = z.infer<typeof containerImageDeleteTagBodySchema>;

export const containerImageDeleteTagResponseSchema = z
  .object({
    deleted: z.literal(true),
    pinned: z.boolean(),
  })
  .strict();
export type ContainerImageDeleteTagResponse = z.infer<typeof containerImageDeleteTagResponseSchema>;

export const containerImageClearCacheResponseSchema = z
  .object({
    clearedApps: z.number().int().min(0),
    clearedManifests: z.number().int().min(0),
    freedBytes: integerQuantity,
    skippedAppIds: z.array(uuid),
  })
  .strict();
export type ContainerImageClearCacheResponse = z.infer<typeof containerImageClearCacheResponseSchema>;

export const containerImageStateSchema = z.enum([
  "live",
  "quick_revert",
  "older",
  "in_use",
  "unused",
  "workspace",
]);
export type ContainerImageState = z.infer<typeof containerImageStateSchema>;

export const containerImageInUseReasonSchema = z.enum([
  "running_job",
  "dev_session",
  "draft_validation",
  "pinned",
]);
export type ContainerImageInUseReason = z.infer<typeof containerImageInUseReasonSchema>;

export const containerImageStorageBreakdownSchema = z
  .object({
    liveBytes: integerQuantity,
    previousBytes: integerQuantity,
    otherBytes: integerQuantity,
  })
  .strict();
export type ContainerImageStorageBreakdown = z.infer<typeof containerImageStorageBreakdownSchema>;

export const containerImageEntrySchema = z
  .object({
    manifestId: uuid,
    repositoryId: uuid,
    repository: z.string(),
    shortName: z.string(),
    repositoryKind: z.enum(["workspace", "app", "retained"]),
    appId: uuid.nullable(),
    appName: z.string().nullable(),
    tags: z.array(z.string()),
    digest: digestSchema,
    reference: z.string(),
    sourceReference: z.string().nullable(),
    compressedBytes: integerQuantity,
    unpackedBytes: integerQuantity,
    os: z.string().nullable(),
    architecture: z.string().nullable(),
    verified: z.boolean(),
    verifiedAt: isoTimestamp.nullable(),
    pinned: z.boolean(),
    activeDeployment: z.boolean(),
    state: containerImageStateSchema,
    releaseId: uuid.nullable(),
    releaseVersion: z.string().nullable(),
    inUseReason: containerImageInUseReasonSchema.nullable(),
    expiresAt: isoTimestamp.nullable(),
    buildId: uuid.nullable(),
    createdAt: isoTimestamp,
    updatedAt: isoTimestamp,
  })
  .strict();
export type ContainerImageEntry = z.infer<typeof containerImageEntrySchema>;

export const containerImageOverviewResponseSchema = z
  .object({
    registryHost: z.string().nullable(),
    namespace: z.string(),
    storedBytes: integerQuantity,
    quotaBytes: integerQuantity.nullable(),
    includedBytes: integerQuantity,
    cacheBytes: integerQuantity,
    storageBreakdown: containerImageStorageBreakdownSchema,
    appNames: z.record(uuid, z.string()),
    images: z.array(containerImageEntrySchema),
  })
  .strict();
export type ContainerImageOverviewResponse = z.infer<typeof containerImageOverviewResponseSchema>;

export const containerImageDeleteManifestResponseSchema = z
  .object({
    deleted: z.literal(true),
  })
  .strict();
export type ContainerImageDeleteManifestResponse = z.infer<typeof containerImageDeleteManifestResponseSchema>;

export const workspaceRegistryTokenScopeSchema = z.enum(["pull", "pull,push"]);
export type WorkspaceRegistryTokenScope = z.infer<typeof workspaceRegistryTokenScopeSchema>;

export const workspaceRegistryTokenSummarySchema = z
  .object({
    id: uuid,
    name: z.string(),
    tokenPrefix: z.string(),
    scopes: z.array(z.enum(["pull", "push"])),
    expiresAt: isoTimestamp.nullable(),
    lastUsedAt: isoTimestamp.nullable(),
    revokedAt: isoTimestamp.nullable(),
    createdAt: isoTimestamp,
  })
  .strict();
export type WorkspaceRegistryTokenSummary = z.infer<typeof workspaceRegistryTokenSummarySchema>;

export const createWorkspaceRegistryTokenBodySchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    scope: workspaceRegistryTokenScopeSchema.default("pull,push"),
    expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  })
  .strict();
export type CreateWorkspaceRegistryTokenBody = z.infer<typeof createWorkspaceRegistryTokenBodySchema>;

export const createWorkspaceRegistryTokenResponseSchema = z
  .object({
    token: workspaceRegistryTokenSummarySchema,
    secret: z.string().min(20),
    registryHost: z.string().nullable(),
    username: z.string(),
  })
  .strict();
export type CreateWorkspaceRegistryTokenResponse = z.infer<typeof createWorkspaceRegistryTokenResponseSchema>;

export const containerImageBuildStatusSchema = z.enum([
  "awaiting_context",
  "queued",
  "running",
  "verifying",
  "promoting",
  "succeeded",
  "failed",
  "cancelled",
  "expired",
]);
export type ContainerImageBuildStatus = z.infer<typeof containerImageBuildStatusSchema>;

export const containerImageBuildCreateBodySchema = z
  .object({
    name: containerImageNameSchema,
    tag: containerImageTagSchema.default("latest"),
    dockerfilePath: containerImageDockerfilePathSchema.default("Dockerfile"),
    buildArgs: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/), z.string().max(4_096)).optional(),
    /** Optional inline base64-encoded .tar.gz build context (for prebuilt archives; larger contexts stream to PUT .../context). */
    contextTarGzBase64: z.string().max(32 * 1024 * 1024).optional(),
    /** Optional inline UTF-8 text files map (relative POSIX path -> content, e.g. {"Dockerfile": "...", "server.py": "..."}), packaged server-side into a .tar.gz context so MCP and API callers do not need local tar/gzip tools. */
    files: z.record(z.string().min(1).max(200), z.string()).optional(),
    timeoutSeconds: z.number().int().min(60).max(1_800).optional(),
  })
  .strict()
  .refine(
    (value) => !(value.contextTarGzBase64 !== undefined && value.files !== undefined),
    "Provide either files or contextTarGzBase64, not both",
  );
export type ContainerImageBuildCreateBody = z.infer<typeof containerImageBuildCreateBodySchema>;

export const containerImageBuildSchema = z
  .object({
    id: uuid,
    organisationId: uuid,
    appId: uuid.nullable(),
    targetRepository: z.string(),
    targetTag: z.string(),
    dockerfilePath: z.string(),
    status: containerImageBuildStatusSchema,
    imageDigest: z.string().nullable(),
    contextUploadUrl: z.string().nullable(),
    vcpu: z.number().int().min(1),
    memoryMib: z.number().int().min(512),
    timeoutSeconds: z.number().int().min(30),
    guestExitCode: z.number().int().nullable(),
    errorCode: z.string().nullable(),
    errorMessage: z.string().nullable(),
    billedVcpuSeconds: integerQuantity,
    logTail: z.string(),
    logTruncated: z.boolean(),
    startedAt: isoTimestamp.nullable(),
    finishedAt: isoTimestamp.nullable(),
    createdAt: isoTimestamp,
    updatedAt: isoTimestamp,
  })
  .strict();
export type ContainerImageBuild = z.infer<typeof containerImageBuildSchema>;

export const containerImageBuildsListResponseSchema = z
  .object({
    builds: z.array(containerImageBuildSchema),
  })
  .strict();
export type ContainerImageBuildsListResponse = z.infer<typeof containerImageBuildsListResponseSchema>;

export const containerImageBuildLogsResponseSchema = z
  .object({
    buildId: uuid,
    status: containerImageBuildStatusSchema,
    logs: z.string(),
    truncated: z.boolean(),
  })
  .strict();
export type ContainerImageBuildLogsResponse = z.infer<typeof containerImageBuildLogsResponseSchema>;

export const containerImageBuildSourceKindSchema = z.enum(["manual", "draft_source"]);
export type ContainerImageBuildSourceKind = z.infer<typeof containerImageBuildSourceKindSchema>;

export const containerImageBuildLineageEntrySchema = z
  .object({
    buildId: uuid,
    appId: uuid,
    containerName: containerNameSchema,
    sourceKind: z.literal("draft_source"),
    sourceDockerfilePath: z.string().min(1).max(256),
    sourceContextPath: z.string().min(1).max(256),
    sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    imageDigest: z.string().nullable(),
    targetRepository: z.string(),
    targetTag: z.string(),
    status: containerImageBuildStatusSchema,
    createdAt: isoTimestamp,
  })
  .strict();
export type ContainerImageBuildLineageEntry = z.infer<typeof containerImageBuildLineageEntrySchema>;

export const containerImageBuildLineageResponseSchema = z
  .object({
    builds: z.array(containerImageBuildLineageEntrySchema),
  })
  .strict();
export type ContainerImageBuildLineageResponse = z.infer<typeof containerImageBuildLineageResponseSchema>;

const workspacePath = z.object({ workspaceId: uuid }).strict();
const appPath = z.object({ appId: uuid }).strict();

export const computeImageControlPlaneOperations = {
  listWorkspaceImages: op({
    auth: "user",
    scopes: [],
    method: "GET",
    path: "/v1/workspaces/{workspaceId}/images",
    summary: "List workspace container images",
    description: "List workspace-shared and app-scoped container image repositories, tags, verified digests, and deduplicated storage usage.",
    input: workspacePath,
    output: containerImageCatalogResponseSchema,
    idempotency: "none",
  }),
  getWorkspaceImagesOverview: op({
    auth: "user",
    scopes: [],
    method: "GET",
    path: "/v1/workspaces/{workspaceId}/images/overview",
    summary: "Read workspace container images overview",
    description: "Read per-image retention states, deduplicated live/previous/other storage breakdown, and uncounted build cache size for the Images dashboard.",
    input: workspacePath,
    output: containerImageOverviewResponseSchema,
    idempotency: "none",
  }),
  deleteWorkspaceImageManifest: op({
    auth: "user",
    scopes: [],
    method: "DELETE",
    path: "/v1/workspaces/{workspaceId}/images/manifests/{manifestId}",
    summary: "Delete an unused workspace container image",
    description: "Delete an unused or workspace-pushed container image immediately. Images used by live/kept releases, jobs, dev sessions, or drafts are refused.",
    input: workspacePath.extend({ manifestId: uuid }),
    output: containerImageDeleteManifestResponseSchema,
    idempotency: "none",
  }),
  deleteWorkspaceImageTag: op({
    auth: "user",
    scopes: [],
    method: "DELETE",
    path: "/v1/workspaces/{workspaceId}/images/tags",
    summary: "Delete a workspace container image tag",
    description: "Remove a tag from a workspace image repository. Active deployment pins keep digest-pinned manifests intact until released.",
    input: workspacePath.extend({ body: containerImageDeleteTagBodySchema }),
    bodyKey: "body",
    output: containerImageDeleteTagResponseSchema,
    idempotency: "none",
  }),
  clearWorkspaceImageCache: op({
    auth: "user",
    scopes: [],
    method: "DELETE",
    path: "/v1/workspaces/{workspaceId}/images/cache",
    summary: "Clear workspace container build cache",
    description: "Clear BuildKit layer caches for apps in this workspace (or one specified app). Apps with an active build are skipped.",
    input: workspacePath.extend({
      query: z.object({ appId: uuid.optional() }).strict().optional(),
    }),
    output: containerImageClearCacheResponseSchema,
    idempotency: "none",
  }),
  listWorkspaceRegistryTokens: op({
    auth: "user",
    scopes: [],
    method: "GET",
    path: "/v1/workspaces/{workspaceId}/images/tokens",
    summary: "List workspace registry tokens",
    description: "List active and revoked workspace registry tokens without returning secret values.",
    input: workspacePath,
    output: z.object({ tokens: z.array(workspaceRegistryTokenSummarySchema) }).strict(),
    idempotency: "none",
  }),
  createWorkspaceRegistryToken: op({
    auth: "user",
    scopes: [],
    method: "POST",
    path: "/v1/workspaces/{workspaceId}/images/tokens",
    summary: "Create a workspace registry token",
    description: "Create a revocable registry token for docker login against cr.<installation>. The secret is returned once and stored hash-only.",
    input: workspacePath.extend({ body: createWorkspaceRegistryTokenBodySchema }),
    bodyKey: "body",
    output: createWorkspaceRegistryTokenResponseSchema,
    idempotency: "none",
  }),
  revokeWorkspaceRegistryToken: op({
    auth: "user",
    scopes: [],
    method: "DELETE",
    path: "/v1/workspaces/{workspaceId}/images/tokens/{tokenId}",
    summary: "Revoke a workspace registry token",
    description: "Immediately revoke a workspace registry token so it can no longer mint OCI registry JWTs.",
    input: workspacePath.extend({ tokenId: uuid }),
    output: z.object({ revoked: z.literal(true) }).strict(),
    idempotency: "none",
  }),
  listWorkspaceImageBuilds: op({
    auth: "user",
    scopes: [],
    method: "GET",
    path: "/v1/workspaces/{workspaceId}/images/builds",
    summary: "List workspace container image builds",
    description: "List recent microVM container image builds for this workspace.",
    input: workspacePath,
    output: containerImageBuildsListResponseSchema,
    idempotency: "none",
  }),
  listWorkspaceImageBuildLineage: op({
    auth: "user",
    scopes: [],
    method: "GET",
    path: "/v1/workspaces/{workspaceId}/images/builds/lineage",
    summary: "List workspace container image build source lineage",
    description: "List app-source Dockerfile lineage metadata for recent workspace container image builds triggered by draft validation.",
    input: workspacePath,
    output: containerImageBuildLineageResponseSchema,
    idempotency: "none",
  }),
  createWorkspaceImageBuild: op({
    auth: "user",
    scopes: [],
    method: "POST",
    path: "/v1/workspaces/{workspaceId}/images/builds",
    summary: "Create a workspace container image build",
    description: "Admit a workspace-scoped container image build. Supply inline base64 .tar.gz context or upload to the returned contextUploadUrl.",
    input: workspacePath.extend({ body: containerImageBuildCreateBodySchema }),
    bodyKey: "body",
    output: containerImageBuildSchema,
    idempotency: "required",
  }),
  getWorkspaceImageBuild: op({
    auth: "user",
    scopes: [],
    method: "GET",
    path: "/v1/workspaces/{workspaceId}/images/builds/{buildId}",
    summary: "Inspect a workspace container image build",
    description: "Read status, phase, verified imageDigest, and log tail for one workspace container image build.",
    input: workspacePath.extend({ buildId: uuid }),
    output: containerImageBuildSchema,
    idempotency: "none",
  }),
  getWorkspaceImageBuildLogs: op({
    auth: "user",
    scopes: [],
    method: "GET",
    path: "/v1/workspaces/{workspaceId}/images/builds/{buildId}/logs",
    summary: "Read workspace image build logs",
    description: "Read the bounded rolling log tail for a workspace container image build.",
    input: workspacePath.extend({ buildId: uuid }),
    output: containerImageBuildLogsResponseSchema,
    idempotency: "none",
  }),
  cancelWorkspaceImageBuild: op({
    auth: "user",
    scopes: [],
    method: "POST",
    path: "/v1/workspaces/{workspaceId}/images/builds/{buildId}/cancel",
    summary: "Cancel a workspace container image build",
    description: "Cancel a queued or running workspace container image build and immediately revoke its staging token.",
    input: workspacePath.extend({ buildId: uuid }),
    output: containerImageBuildSchema,
    idempotency: "required",
  }),
  listContainerImages: op({
    auth: "bearer",
    scopes: ["app:observe"],
    method: "GET",
    path: "/v1/apps/{appId}/images",
    summary: "List app container images",
    description: "List container image repositories, tags, verified immutable digests, and workspace storage quota for this app.",
    input: appPath,
    output: containerImageCatalogResponseSchema,
    idempotency: "none",
    mcp: tool("list_container_images", "List app container images", true),
  }),
  getAppImagesOverview: op({
    auth: "bearer",
    scopes: ["app:observe"],
    method: "GET",
    path: "/v1/apps/{appId}/images/overview",
    summary: "Read app container images overview",
    description: "Read per-image retention states, workspace storage breakdown, and app build cache size for the app Images page.",
    input: appPath,
    output: containerImageOverviewResponseSchema,
    idempotency: "none",
  }),
  deleteAppImageManifest: op({
    auth: "bearer",
    scopes: ["app:configure"],
    method: "DELETE",
    path: "/v1/apps/{appId}/images/manifests/{manifestId}",
    summary: "Delete an unused app container image",
    description: "Delete an unused image under apps/<appId>/* immediately. Images used by live/kept releases, jobs, dev sessions, or drafts are refused.",
    input: appPath.extend({ manifestId: uuid }),
    output: containerImageDeleteManifestResponseSchema,
    idempotency: "none",
  }),
  deleteContainerImageTag: op({
    auth: "bearer",
    scopes: ["app:configure"],
    method: "DELETE",
    path: "/v1/apps/{appId}/images/tags",
    summary: "Delete an app container image tag",
    description: "Delete a tag under apps/<appId>/*. Digest-pinned active deployments remain protected until released.",
    input: appPath.extend({ body: containerImageDeleteTagBodySchema }),
    bodyKey: "body",
    output: containerImageDeleteTagResponseSchema,
    idempotency: "none",
    mcp: tool("delete_container_image_tag", "Delete an app container image tag", false, "Delete an unused tag under apps/<appId>/* to reclaim workspace image storage quota. Digest-pinned active deployments remain protected until released."),
  }),
  clearAppImageCache: op({
    auth: "bearer",
    scopes: ["app:configure"],
    method: "DELETE",
    path: "/v1/apps/{appId}/images/cache",
    summary: "Clear app container build cache",
    description: "Clear the BuildKit layer cache for this app. Skips clearing while an image build is actively running for the app.",
    input: appPath,
    output: containerImageClearCacheResponseSchema,
    idempotency: "none",
  }),
  buildContainerImage: op({
    auth: "bearer",
    scopes: ["app:configure"],
    method: "POST",
    path: "/v1/apps/{appId}/images/builds",
    summary: "Build a container image for an app",
    description: "Start a manual ephemeral microVM Dockerfile build targeting cr.<installation>/apps/<appId>/<name>:<tag>. For app-owned containers, prefer placing Dockerfiles in app source under containers/<name>/ and declaring containers[].build in opencloud.yaml so draft validation builds and caches images automatically and keeps Dockerfiles browsable in Files. Use this manual tool for standalone builds, contexts over 50 MiB, or prebuilt images outside a draft. Supply either files (a JSON object mapping relative paths like {\"Dockerfile\": \"...\", \"server.py\": \"...\"} to UTF-8 file contents — recommended when no local shell/tar is available) or contextTarGzBase64 (base64-encoded .tar.gz archive). Returns buildId, status, and verified immutable digest once complete.",
    input: appPath.extend({ body: containerImageBuildCreateBodySchema }),
    bodyKey: "body",
    output: containerImageBuildSchema,
    idempotency: "required",
    mcp: tool(
      "build_container_image",
      "Build a container image for an app",
      false,
      "Start a manual ephemeral microVM Dockerfile build targeting cr.<installation>/apps/<appId>/<name>:<tag>. For app-owned containers under 50 MiB, prefer putting Dockerfiles under containers/<name>/ and declaring containers[].build in opencloud.yaml so validate_draft builds and caches images automatically. For manual or standalone builds, supply either body.files (a map of relative POSIX paths like {\"Dockerfile\": \"...\", \"server.py\": \"...\"} to UTF-8 text contents — no shell or tar needed) or body.contextTarGzBase64 (base64 .tar.gz archive). Poll get_container_image_build until status is succeeded, then pin the returned imageDigest in opencloud.yaml.",
    ),
  }),
  listContainerImageBuilds: op({
    auth: "bearer",
    scopes: ["app:observe"],
    method: "GET",
    path: "/v1/apps/{appId}/images/builds",
    summary: "List app container image builds",
    description: "List recent microVM container image builds for this app.",
    input: appPath,
    output: containerImageBuildsListResponseSchema,
    idempotency: "none",
    mcp: tool("list_container_image_builds", "List app container image builds", true),
  }),
  listContainerImageBuildLineage: op({
    auth: "bearer",
    scopes: ["app:observe"],
    method: "GET",
    path: "/v1/apps/{appId}/images/builds/lineage",
    summary: "List app container image build source lineage",
    description: "List app-source Dockerfile lineage metadata for container image builds triggered by draft validation for this app.",
    input: appPath,
    output: containerImageBuildLineageResponseSchema,
    idempotency: "none",
  }),
  getContainerImageBuild: op({
    auth: "bearer",
    scopes: ["app:observe"],
    method: "GET",
    path: "/v1/apps/{appId}/images/builds/{buildId}",
    summary: "Inspect an app container image build",
    description: "Read build status, phase, duration, verified imageDigest, log tail, or typed build error for an app image build.",
    input: appPath.extend({ buildId: uuid }),
    output: containerImageBuildSchema,
    idempotency: "none",
    mcp: tool("get_container_image_build", "Inspect an app container image build", true),
  }),
  getContainerImageBuildLogs: op({
    auth: "bearer",
    scopes: ["app:observe"],
    method: "GET",
    path: "/v1/apps/{appId}/images/builds/{buildId}/logs",
    summary: "Read app image build logs",
    description: "Read the bounded rolling log tail for an app container image build.",
    input: appPath.extend({ buildId: uuid }),
    output: containerImageBuildLogsResponseSchema,
    idempotency: "none",
    mcp: tool("get_container_image_build_logs", "Read app image build logs", true),
  }),
  cancelContainerImageBuild: op({
    auth: "bearer",
    scopes: ["app:configure"],
    method: "POST",
    path: "/v1/apps/{appId}/images/builds/{buildId}/cancel",
    summary: "Cancel an app container image build",
    description: "Cancel a queued or running app container image build and immediately revoke its staging token.",
    input: appPath.extend({ buildId: uuid }),
    output: containerImageBuildSchema,
    idempotency: "required",
    mcp: tool("cancel_container_image_build", "Cancel an app container image build", false),
  }),
} as const;
