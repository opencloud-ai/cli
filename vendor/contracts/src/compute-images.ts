import { z } from "zod";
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
  buildContainerImage: op({
    auth: "bearer",
    scopes: ["app:configure"],
    method: "POST",
    path: "/v1/apps/{appId}/images/builds",
    summary: "Build a container image for an app",
    description: "Start an ephemeral microVM Dockerfile build targeting cr.<installation>/apps/<appId>/<name>:<tag>. Supply either files (a JSON object mapping relative paths like {\"Dockerfile\": \"...\", \"server.py\": \"...\"} to UTF-8 file contents — recommended when no local shell/tar is available) or contextTarGzBase64 (base64-encoded .tar.gz archive). Returns buildId, status, and verified immutable digest once complete.",
    input: appPath.extend({ body: containerImageBuildCreateBodySchema }),
    bodyKey: "body",
    output: containerImageBuildSchema,
    idempotency: "required",
    mcp: tool(
      "build_container_image",
      "Build a container image for an app",
      false,
      "Start an ephemeral microVM Dockerfile build targeting cr.<installation>/apps/<appId>/<name>:<tag>. Supply either body.files (a map of relative POSIX paths like {\"Dockerfile\": \"...\", \"server.py\": \"...\"} to UTF-8 text contents — no shell or tar needed) or body.contextTarGzBase64 (base64 .tar.gz archive). Poll get_container_image_build until status is succeeded, then pin the returned imageDigest in opencloud.yaml.",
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
