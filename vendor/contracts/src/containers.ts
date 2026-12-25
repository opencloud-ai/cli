import { z } from "zod";
import {
  COMPUTE_MAX_SERVICE_CONCURRENCY,
  computeApplicationPathSchema,
  computeBoundedJsonSchema,
  computeCommandSchema,
  computeEnvironmentBindingSchema,
  computeEnvironmentNameSchema,
  computeEnvironmentValuesSchema,
  computeIdSchema,
  computeImageReferenceSchema,
  computeInstanceStateSchema,
  computeIntegerSchema,
  computeKindSchema,
  computeNameSchema,
  computeOutputPolicySchema,
  computePinnedImageSchema,
  computePrivatePortSchema,
  computeProbeSchema,
  computeResourceAllocationSchema,
  computeServiceConcurrencySchema,
  computeStopGraceSecondsSchema,
  computeStopSignalSchema,
  computeTimestampSchema,
  computeVolumeMountPathSchema,
  computeVolumeSizeGiBSchema,
  computeWorkerProbeSchema,
  volumeMaxInodes,
  type ComputePrivatePort,
  type ComputeResourceAllocation,
  type ComputeStopSignal,
  type ComputeWorkerProbe,
} from "@opencloud/compute-protocol";
import { customMetricNameSchema, customMetricMeasurementSchema, customMetricDimensionsSchema } from "./api-core.js";
import {
  computeInstanceDiagnosticsSchema,
  type ComputeInstanceDiagnostics,
} from "./compute-observation.js";

export {
  computeEnvironmentBindingSchema,
  computeInstanceDiagnosticsSchema,
  computeKindSchema,
  computeNameSchema,
  computeInstanceStateSchema,
  volumeMaxInodes,
};
export type {
  ComputeInstanceDiagnostics,
  ComputePrivatePort,
  ComputeStopSignal,
  ComputeWorkerProbe,
};
export const containerNameSchema = computeNameSchema;
export const containerKindSchema = computeKindSchema;
export const containerStopSignalSchema = computeStopSignalSchema;
export const containerStopGraceSecondsSchema = computeStopGraceSecondsSchema;
export const containerPrivatePortSchema = computePrivatePortSchema;
export const containerNetworkSchema = z.object({
  enabled: z.boolean().default(true),
  ports: z.array(containerPrivatePortSchema).max(8).default([]),
}).strict().superRefine((network, context) => {
  if (!network.enabled && network.ports.length > 0) {
    context.addIssue({ code: "custom", path: ["ports"], message: "Private ports require network.enabled to be true" });
  }
  const seen = new Set<string>();
  for (const [index, entry] of network.ports.entries()) {
    const key = `${entry.protocol}:${entry.port}`;
    if (seen.has(key)) {
      context.addIssue({ code: "custom", path: ["ports", index], message: "Private ports must be unique" });
    }
    seen.add(key);
  }
});
export type ContainerNetwork = z.infer<typeof containerNetworkSchema>;
export const containerJobNetworkSchema = z.object({
  enabled: z.boolean().default(true),
}).strict();
export const containerDependencySchema = z.object({
  name: containerNameSchema,
  condition: z.enum(["ready", "started"]).default("ready"),
}).strict();
export type ContainerDependency = z.infer<typeof containerDependencySchema>;
const scalingRuleTimingFields = {
  scaleUpForSeconds: z.number().int().min(15).max(900).default(60),
  scaleDownCooldownSeconds: z.number().int().min(30).max(3_600).default(300),
  stepSize: z.number().int().min(1).max(5).default(1),
};
export const containerScalingRuleSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("open_requests"),
    threshold: z.number().int().min(1).max(COMPUTE_MAX_SERVICE_CONCURRENCY),
    ...scalingRuleTimingFields,
  }).strict(),
  z.object({
    type: z.literal("cpu"),
    thresholdPercent: z.number().int().min(10).max(95),
    ...scalingRuleTimingFields,
  }).strict(),
  z.object({
    type: z.literal("memory"),
    thresholdPercent: z.number().int().min(20).max(95),
    ...scalingRuleTimingFields,
  }).strict(),
  z.object({
    type: z.literal("queue_backlog"),
    queue: computeNameSchema,
    threshold: z.number().int().min(1).max(100_000),
    ...scalingRuleTimingFields,
  }).strict(),
  z.object({
    type: z.literal("custom_metric"),
    metric: customMetricNameSchema,
    threshold: z.number().finite().positive().max(1_000_000_000),
    ...scalingRuleTimingFields,
  }).strict(),
]);
export type ContainerScalingRule = z.infer<typeof containerScalingRuleSchema>;
export const containerDeployStrategySchema = z.enum(["replace", "rolling"]);
export type ContainerDeployStrategy = z.infer<typeof containerDeployStrategySchema>;
export const containerVolumeSizeGiBSchema = computeVolumeSizeGiBSchema;
export const containerVolumeMountPathSchema = computeVolumeMountPathSchema;
export const containerVolumeSchema = z.object({
  name: containerNameSchema,
  mountPath: containerVolumeMountPathSchema,
  sizeGiB: containerVolumeSizeGiBSchema,
}).strict();
export type ContainerVolume = z.infer<typeof containerVolumeSchema>;
/**
 * The size a container gets when its manifest names none, which is how
 * Agent-built apps are sized (capacity PRD R6). One constant so the staging
 * cold-start measurement can flip it: 0.25 vCPU only if a cold start stays
 * under 20 s there, otherwise 0.5 vCPU. Stored releases keep the size they
 * were deployed with, because deployments store the manifest with defaults
 * filled in.
 */
export const DEFAULT_CONTAINER_RESOURCES = Object.freeze({ cpu: 0.5, memoryGiB: 0.5, scratchGiB: 0.25 } as const);
/** Container sizes: 0.25–8 vCPU and 0.25–32 GiB memory in 0.25 steps; scratch 0.25, 1, 2, 5, 10 or 20 GiB. */
export const CONTAINER_SCRATCH_GIB_SIZES = [0.25, 1, 2, 5, 10, 20] as const;
export const containerResourcesSchema = z.object({
  cpu: z.number().min(0.25).max(8).multipleOf(0.25).default(DEFAULT_CONTAINER_RESOURCES.cpu),
  memoryGiB: z.number().min(0.25).max(32).multipleOf(0.25).default(DEFAULT_CONTAINER_RESOURCES.memoryGiB),
  scratchGiB: z.union(CONTAINER_SCRATCH_GIB_SIZES.map((size) => z.literal(size))).default(DEFAULT_CONTAINER_RESOURCES.scratchGiB),
}).strict();
export type ContainerResources = z.infer<typeof containerResourcesSchema>;
/** The only manifest-to-worker unit conversion. Billing receives this exact allocation. */
export function normalizeComputeResources(resources: ContainerResources): ComputeResourceAllocation {
  return computeResourceAllocationSchema.parse({ vcpu: resources.cpu, memoryMib: resources.memoryGiB * 1024, scratchMib: resources.scratchGiB * 1024 });
}

const uniqueNames = <T extends z.ZodType<string>>(schema: T, maximum: number) =>
  z.array(schema).max(maximum).refine(values => new Set(values).size === values.length, "Names must be unique");
function validateRecordKeys(
  entries: Record<string, unknown>,
  context: z.RefinementCtx,
  reservedMessage: string,
  check: (key: string) => boolean,
): void {
  if (Object.keys(entries).length > 64) {
    context.addIssue({
      code: "custom",
      message: "At most 64 entries are allowed",
    });
  }
  for (const key of Object.keys(entries)) {
    if (!computeEnvironmentNameSchema.safeParse(key).success) {
      context.addIssue({
        code: "custom",
        path: [key],
        message: `Environment name ${JSON.stringify(key)} must match ^[A-Z][A-Z0-9_]{0,127}$`,
      });
      continue;
    }
    if (!check(key)) {
      context.addIssue({
        code: "custom",
        path: [key],
        message: `${reservedMessage}: ${JSON.stringify(key)}`,
      });
    }
  }
}

const isAllowedContainerEnvironmentName = (name: string) =>
  name !== "PORT" && !name.startsWith("OPENCLOUD_") && !name.startsWith("SUPABASE_");

const secretReferenceSchema = computeEnvironmentNameSchema.refine(
  name => !name.startsWith("OPENCLOUD_") && !name.startsWith("SUPABASE_"), "Secret reference is reserved",
);
const containerCommonBaseFields = {
  name: containerNameSchema,
  registryConnection: computeIdSchema.optional(),
  command: computeCommandSchema.optional(),
  args: computeCommandSchema.optional(),
  env: z.record(z.string(), computeEnvironmentValuesSchema.valueType).superRefine((entries, context) => {
    validateRecordKeys(entries, context, "Environment name is reserved by OpenCloud (PORT, OPENCLOUD_*, SUPABASE_*)", isAllowedContainerEnvironmentName);
  }).default({}),
  secrets: z.record(z.string(), secretReferenceSchema).superRefine((entries, context) => {
    validateRecordKeys(entries, context, "Secret environment name is reserved by OpenCloud (PORT, OPENCLOUD_*, SUPABASE_*)", isAllowedContainerEnvironmentName);
  }).default({}),
  resources: containerResourcesSchema.prefault({}),
  startupTimeoutSeconds: z.number().int().min(1).max(300).default(120),
  permissions: z
    .object({
      functions: uniqueNames(computeNameSchema, 100).default([]),
      metrics: uniqueNames(customMetricNameSchema, 20).default([]),
      realtime: z.boolean().optional(),
    })
    .strict()
    .transform(({ realtime, ...rest }): { functions: string[]; metrics: string[]; realtime?: boolean } =>
      realtime === true ? { ...rest, realtime: true } : rest,
    )
    .prefault({}),
  egress: z.enum(["internet-http", "none"]).default("internet-http"),
};
const containerCommonFields = {
  ...containerCommonBaseFields,
  image: computeImageReferenceSchema,
};
export const containerBuildArgNameSchema = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/, "Build arg name must be a valid identifier");
const containerBuildRelativePathSchema = z
  .string()
  .min(1)
  .max(256)
  .refine(
    value =>
      !value.startsWith("/") &&
      !value.includes("\\") &&
      !value.includes("\u0000") &&
      !value.split("/").some(segment => segment === "" || segment === "." || segment === ".."),
    "Path must be a clean relative path inside the app source",
  );
export const containerBuildContextPathSchema = z.union([
  z.literal("."),
  containerBuildRelativePathSchema,
]);
export function resolvedContainerBuildContext(
  spec: { readonly dockerfile: string; readonly context?: string | undefined },
): string {
  if (spec.context !== undefined) return spec.context;
  const slash = spec.dockerfile.lastIndexOf("/");
  return slash === -1 ? "." : spec.dockerfile.slice(0, slash);
}
export function relativeDockerfilePathInContext(
  spec: { readonly dockerfile: string; readonly context?: string | undefined },
): string {
  const ctx = resolvedContainerBuildContext(spec);
  return ctx === "." ? spec.dockerfile : spec.dockerfile.slice(ctx.length + 1);
}
export const containerBuildSpecSchema = z.object({
  dockerfile: containerBuildRelativePathSchema,
  context: containerBuildContextPathSchema.optional(),
  args: z.record(containerBuildArgNameSchema, z.string().max(4_096)).refine(
    entries => Object.keys(entries).length <= 64, "At most 64 build args",
  ).optional(),
  timeoutSeconds: z.number().int().min(60).max(1_800).optional(),
}).strict().superRefine((spec, context) => {
  const ctxDir = resolvedContainerBuildContext(spec);
  if (spec.dockerfile === ".opencloud" || spec.dockerfile.startsWith(".opencloud/")) {
    context.addIssue({ code: "custom", path: ["dockerfile"], message: "Dockerfile cannot use the reserved .opencloud directory" });
  }
  if (ctxDir === ".opencloud" || ctxDir.startsWith(".opencloud/")) {
    context.addIssue({ code: "custom", path: ["context"], message: "Build context cannot use the reserved .opencloud directory" });
  }
  if (ctxDir !== "." && !spec.dockerfile.startsWith(`${ctxDir}/`)) {
    context.addIssue({ code: "custom", path: ["dockerfile"], message: `Dockerfile "${spec.dockerfile}" must live inside build context "${ctxDir}"` });
  }
});
export type ContainerBuildSpec = z.infer<typeof containerBuildSpecSchema>;
const authoredContainerCommonFields = {
  ...containerCommonBaseFields,
  image: computeImageReferenceSchema.optional(),
  build: containerBuildSpecSchema.optional(),
};
export const containerJobPolicySchema = z.object({
  timeoutSeconds: z.number().int().min(1).max(86_400).default(900),
  queueTimeoutSeconds: z.number().int().min(1).max(86_400).default(86_400),
  concurrency: z.number().int().min(1).max(20).default(1),
  maxAttempts: z.number().int().min(1).max(5).default(1),
  retryExitCodes: z.array(z.number().int().min(1).max(255)).max(255).refine(
    codes => new Set(codes).size === codes.length, "Retry exit codes must be unique",
  ).default([]),
  inputs: z.object({ maxFiles: z.number().int().min(1).max(16), maxTotalGiB: z.number().int().min(1).max(10) }).strict().optional(),
  outputs: computeOutputPolicySchema.optional(),
  onComplete: computeNameSchema.optional(),
}).strict();
function validateUniqueScalingRules(
  rules: readonly z.infer<typeof containerScalingRuleSchema>[],
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  rules.forEach((rule, index) => {
    const key =
      rule.type === "queue_backlog"
        ? `queue_backlog:${rule.queue}`
        : rule.type === "custom_metric"
          ? `custom_metric:${rule.metric}`
          : rule.type;
    if (seen.has(key)) {
      context.addIssue({
        code: "custom",
        path: ["rules", index],
        message: `Duplicate scaling rule (${key})`,
      });
    }
    seen.add(key);
  });
}
export const containerServicePolicySchema = z.object({
  port: z.number().int().min(1024).max(65_535).default(8080),
  concurrency: computeServiceConcurrencySchema.default(null),
  requestTimeoutSeconds: z.number().int().min(1).max(3_600).default(60),
  websocketIdleTimeoutSeconds: z.number().int().min(15).max(3_600).optional(),
  websocketMaxDurationSeconds: z.number().int().min(60).max(86_400).optional(),
  drainTimeoutSeconds: z.number().int().min(0).max(300).default(30),
  scaling: z.object({
    minInstances: z.number().int().min(0).max(20).default(0),
    maxInstances: z.number().int().min(1).max(20).default(5),
    rules: z.array(containerScalingRuleSchema).min(1).max(5).optional(),
  }).strict().prefault({}).superRefine((value, context) => {
    if (value.minInstances > value.maxInstances) {
      context.addIssue({ code: "custom", path: ["minInstances"], message: "minInstances must not exceed maxInstances" });
    }
    if (value.rules) validateUniqueScalingRules(value.rules, context);
  }),
  startupProbe: computeProbeSchema,
  readinessProbe: computeProbeSchema,
  livenessProbe: computeProbeSchema.optional(),
}).strict();
const containerWorkerScalingSchema = z.object({
  minReplicas: z.number().int().min(0).max(20).default(1),
  maxReplicas: z.number().int().min(1).max(20).default(5),
  rules: z.array(containerScalingRuleSchema).min(1).max(5),
}).strict().superRefine((scaling, context) => {
  if (scaling.minReplicas > scaling.maxReplicas) {
    context.addIssue({ code: "custom", path: ["minReplicas"], message: "minReplicas must not exceed maxReplicas" });
  }
  if (scaling.minReplicas === 0 && !scaling.rules.some((rule) => rule.type === "queue_backlog")) {
    context.addIssue({
      code: "custom",
      path: ["minReplicas"],
      message: "Workers with scaling.minReplicas 0 require at least one queue_backlog scaling rule",
    });
  }
  validateUniqueScalingRules(scaling.rules, context);
  scaling.rules.forEach((rule, index) => {
    if (rule.type === "open_requests") {
      context.addIssue({ code: "custom", path: ["rules", index, "type"], message: "Workers cannot use open_requests scaling rules" });
    }
  });
});
const containerWorkerPolicyInputSchema = z.object({
  replicas: z.number().int().min(0).max(20).optional(),
  maxReplicas: z.number().int().min(1).max(20).optional(),
  restart: z.literal("always").default("always"),
  startupProbe: computeWorkerProbeSchema.optional(),
  readinessProbe: computeWorkerProbeSchema.optional(),
  livenessProbe: computeWorkerProbeSchema.optional(),
  scaling: containerWorkerScalingSchema.optional(),
}).strict();
const computeWorkerProbeOutputSchema = z.union([
  z.object({ path: computeApplicationPathSchema, port: z.number().int().min(1024).max(65_535), timeoutSeconds: z.number().int().min(1).max(5) }).strict(),
  z.object({ tcpPort: z.number().int().min(1024).max(65_535), timeoutSeconds: z.number().int().min(1).max(5) }).strict(),
]);
const scalingRuleTimingOutputFields = {
  scaleUpForSeconds: z.number().int().min(15).max(900),
  scaleDownCooldownSeconds: z.number().int().min(30).max(3_600),
  stepSize: z.number().int().min(1).max(5),
};
const containerScalingRuleOutputSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("open_requests"), threshold: z.number().int().min(1).max(COMPUTE_MAX_SERVICE_CONCURRENCY), ...scalingRuleTimingOutputFields }).strict(),
  z.object({ type: z.literal("cpu"), thresholdPercent: z.number().int().min(10).max(95), ...scalingRuleTimingOutputFields }).strict(),
  z.object({ type: z.literal("memory"), thresholdPercent: z.number().int().min(20).max(95), ...scalingRuleTimingOutputFields }).strict(),
  z.object({ type: z.literal("queue_backlog"), queue: computeNameSchema, threshold: z.number().int().min(1).max(100_000), ...scalingRuleTimingOutputFields }).strict(),
  z.object({ type: z.literal("custom_metric"), metric: customMetricNameSchema, threshold: z.number().finite().positive().max(1_000_000_000), ...scalingRuleTimingOutputFields }).strict(),
]);
const containerWorkerScalingOutputSchema = z.object({
  minReplicas: z.number().int().min(0).max(20),
  maxReplicas: z.number().int().min(1).max(20),
  rules: z.array(containerScalingRuleOutputSchema).min(1).max(5),
}).strict();
const containerWorkerPolicyOutputSchema = z.object({
  replicas: z.number().int().min(0).max(20),
  maxReplicas: z.number().int().min(1).max(20),
  restart: z.literal("always"),
  startupProbe: computeWorkerProbeOutputSchema.optional(),
  readinessProbe: computeWorkerProbeOutputSchema.optional(),
  livenessProbe: computeWorkerProbeOutputSchema.optional(),
  scaling: containerWorkerScalingOutputSchema.optional(),
}).strict();
export const containerWorkerPolicySchema = containerWorkerPolicyInputSchema
  .transform((value) => {
    const replicas = value.replicas ?? (value.scaling ? value.scaling.minReplicas : 1);
    return {
      ...value,
      replicas,
      maxReplicas: value.maxReplicas ?? Math.max(1, replicas, value.scaling?.maxReplicas ?? 1),
    };
  })
  .pipe(containerWorkerPolicyOutputSchema)
  .superRefine((value, context) => {
    if (value.replicas > value.maxReplicas) {
      context.addIssue({ code: "custom", path: ["replicas"], message: "replicas must not exceed maxReplicas" });
    }
    if (value.scaling) {
      if (value.scaling.maxReplicas > value.maxReplicas) {
        context.addIssue({ code: "custom", path: ["scaling", "maxReplicas"], message: "scaling.maxReplicas must not exceed worker.maxReplicas" });
      }
      if (value.replicas < value.scaling.minReplicas || value.replicas > value.scaling.maxReplicas) {
        context.addIssue({ code: "custom", path: ["replicas"], message: "replicas must be between scaling.minReplicas and scaling.maxReplicas" });
      }
    }
  });
const steadyContainerExtraFields = {
  volumes: z.array(containerVolumeSchema).min(1).max(1).optional(),
  network: containerNetworkSchema.optional(),
  dependsOn: z.array(containerDependencySchema).max(8).optional(),
  stopSignal: containerStopSignalSchema.optional(),
  stopGraceSeconds: containerStopGraceSecondsSchema.optional(),
};
type ContainerDefinitionRefinable =
  | {
      name: string;
      kind: "job";
      env: Record<string, string>;
      secrets: Record<string, string>;
      resources: ContainerResources;
      job: z.infer<typeof containerJobPolicySchema>;
      network?: z.infer<typeof containerJobNetworkSchema> | undefined;
    }
  | {
      name: string;
      kind: "service";
      env: Record<string, string>;
      secrets: Record<string, string>;
      resources: ContainerResources;
      service: z.infer<typeof containerServicePolicySchema>;
      volumes?: ContainerVolume[] | undefined;
      network?: ContainerNetwork | undefined;
      dependsOn?: ContainerDependency[] | undefined;
    }
  | {
      name: string;
      kind: "worker";
      env: Record<string, string>;
      secrets: Record<string, string>;
      resources: ContainerResources;
      worker: z.infer<typeof containerWorkerPolicySchema>;
      volumes?: ContainerVolume[] | undefined;
      network?: ContainerNetwork | undefined;
      dependsOn?: ContainerDependency[] | undefined;
    };
function refineContainerDefinition(
  definition: ContainerDefinitionRefinable,
  context: z.RefinementCtx,
): void {
  for (const name of Object.keys(definition.secrets)) {
    if (Object.hasOwn(definition.env, name)) context.addIssue({ code: "custom", path: ["secrets", name], message: "An environment name cannot also reference a secret" });
  }
  if (definition.kind === "job" && definition.job.outputs && definition.job.outputs.maxTotalGiB > definition.resources.scratchGiB) {
    context.addIssue({ code: "custom", path: ["job", "outputs", "maxTotalGiB"], message: "Reserved outputs must fit the scratch allocation" });
  }
  if (definition.kind === "service" && definition.volumes?.length && definition.service.scaling.maxInstances !== 1) {
    context.addIssue({ code: "custom", path: ["service", "scaling", "maxInstances"], message: "Services with persistent volumes must set scaling.maxInstances to 1" });
  }
  if (definition.kind === "service" && definition.volumes?.length && definition.service.scaling.rules?.length) {
    context.addIssue({ code: "custom", path: ["service", "scaling", "rules"], message: "Services with persistent volumes cannot declare scaling rules" });
  }
  if (definition.kind === "worker" && definition.volumes?.length && definition.worker.maxReplicas !== 1) {
    context.addIssue({ code: "custom", path: ["worker", "maxReplicas"], message: "Workers with persistent volumes must set maxReplicas to 1" });
  }
  if (definition.kind === "worker" && definition.volumes?.length && definition.worker.scaling?.rules.length) {
    context.addIssue({ code: "custom", path: ["worker", "scaling", "rules"], message: "Workers with persistent volumes cannot declare scaling rules" });
  }
  if (definition.kind === "service" && definition.network?.enabled) {
    const effectivePorts = new Set(definition.network.ports.map((entry) => `${entry.protocol}:${entry.port}`));
    effectivePorts.add(`tcp:${definition.service.port}`);
    if (effectivePorts.size > 8) {
      context.addIssue({
        code: "custom",
        path: ["network", "ports"],
        message: "Service private ports plus service.port must not exceed 8",
      });
    }
  }
  if (definition.kind === "worker") {
    const probes = [
      ["startupProbe", definition.worker.startupProbe],
      ["readinessProbe", definition.worker.readinessProbe],
      ["livenessProbe", definition.worker.livenessProbe],
    ] as const;
    const declaredTcpPorts = new Set(
      (definition.network?.enabled ? definition.network.ports : [])
        .filter((entry) => entry.protocol === "tcp")
        .map((entry) => entry.port),
    );
    const probePorts = new Set<number>();
    for (const [probeName, probe] of probes) {
      if (!probe) continue;
      const port = "tcpPort" in probe ? probe.tcpPort : probe.port;
      probePorts.add(port);
      if (definition.network?.enabled && !declaredTcpPorts.has(port)) {
        context.addIssue({
          code: "custom",
          path: ["worker", probeName],
          message: "Worker probe port must match a declared TCP port in network.ports",
        });
      }
    }
    if (probePorts.size > 1) {
      context.addIssue({ code: "custom", path: ["worker"], message: "Worker probes must target a single TCP port" });
    }
  }
  if (new TextEncoder().encode(JSON.stringify(definition)).length > 65_536) context.addIssue({ code: "custom", message: "Normalized container configuration exceeds 64 KiB" });
}
function refineContainerDefinitions(
  definitions: ReadonlyArray<ContainerDefinitionRefinable>,
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  const seenVolumes = new Set<string>();
  const byName = new Map<string, ContainerDefinitionRefinable>();
  definitions.forEach((definition, index) => {
    if (seen.has(definition.name)) context.addIssue({ code: "custom", path: [index, "name"], message: "Container names must be unique" });
    seen.add(definition.name);
    byName.set(definition.name, definition);
    if (definition.kind !== "job" && definition.volumes) {
      definition.volumes.forEach((volume, volumeIndex) => {
        if (seenVolumes.has(volume.name)) {
          context.addIssue({ code: "custom", path: [index, "volumes", volumeIndex, "name"], message: "Persistent volume names must be unique across containers" });
        }
        seenVolumes.add(volume.name);
      });
    }
  });
  definitions.forEach((definition, index) => {
    if (definition.kind === "job" || !definition.dependsOn?.length) return;
    const depSeen = new Set<string>();
    definition.dependsOn.forEach((dependency, depIndex) => {
      if (depSeen.has(dependency.name)) {
        context.addIssue({ code: "custom", path: [index, "dependsOn", depIndex, "name"], message: "Container dependencies must be unique" });
      }
      depSeen.add(dependency.name);
      if (dependency.name === definition.name) {
        context.addIssue({ code: "custom", path: [index, "dependsOn", depIndex, "name"], message: "A container cannot depend on itself" });
        return;
      }
      const target = byName.get(dependency.name);
      if (!target) {
        context.addIssue({ code: "custom", path: [index, "dependsOn", depIndex, "name"], message: `Unknown container dependency: ${dependency.name}` });
      } else if (target.kind === "job") {
        context.addIssue({ code: "custom", path: [index, "dependsOn", depIndex, "name"], message: "Containers cannot depend on a job workload" });
      } else if (target.kind === "service" && target.service.scaling.minInstances === 0) {
        context.addIssue({
          code: "custom",
          path: [index, "dependsOn", depIndex, "name"],
          message: `dependsOn target "${target.name}" must set service.scaling.minInstances to at least 1`,
        });
      } else if (
        target.kind === "worker" &&
        (target.worker.scaling ? target.worker.scaling.minReplicas === 0 : target.worker.replicas === 0)
      ) {
        context.addIssue({
          code: "custom",
          path: [index, "dependsOn", depIndex, "name"],
          message: `dependsOn target "${target.name}" must keep at least 1 replica running`,
        });
      }
    });
  });
  // Acyclic dependency validation via 3-color DFS
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (name: string): boolean => {
    color.set(name, 1);
    const def = byName.get(name);
    if (def && def.kind !== "job") {
      for (const dep of def.dependsOn ?? []) {
        const state = color.get(dep.name) ?? 0;
        if (state === 1) return true;
        if (state === 0 && byName.has(dep.name) && visit(dep.name)) return true;
      }
    }
    color.set(name, 2);
    return false;
  };
  for (const [index, def] of definitions.entries()) {
    if ((color.get(def.name) ?? 0) === 0 && visit(def.name)) {
      context.addIssue({ code: "custom", path: [index, "dependsOn"], message: "Container dependsOn graph must be acyclic" });
      break;
    }
  }
}
/**
 * A job that moves files keeps the 1 GiB of scratch it always had when it names
 * no scratch size: its outputs (1–10 GiB) and selected inputs are reserved
 * from scratch, which the 0.25 GiB default could never hold (capacity PRD R6).
 */
export const JOB_FILES_DEFAULT_SCRATCH_GIB = 1;
function jobFilesScratchDefault(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const raw = value as { kind?: unknown; job?: unknown; resources?: unknown };
  const job = raw.job as { inputs?: unknown; outputs?: unknown } | null | undefined;
  if (raw.kind !== "job" || !job || typeof job !== "object" || (job.inputs === undefined && job.outputs === undefined)) return value;
  if (raw.resources === undefined) return { ...raw, resources: { scratchGiB: JOB_FILES_DEFAULT_SCRATCH_GIB } };
  if (!raw.resources || typeof raw.resources !== "object" || Array.isArray(raw.resources) || "scratchGiB" in raw.resources) return value;
  return { ...raw, resources: { ...raw.resources, scratchGiB: JOB_FILES_DEFAULT_SCRATCH_GIB } };
}
export const containerDefinitionSchema = z.preprocess(jobFilesScratchDefault, z.discriminatedUnion("kind", [
  z.object({ ...containerCommonFields, kind: z.literal("job"), job: containerJobPolicySchema, network: containerJobNetworkSchema.optional() }).strict(),
  z.object({ ...containerCommonFields, kind: z.literal("service"), service: containerServicePolicySchema, ...steadyContainerExtraFields }).strict(),
  z.object({ ...containerCommonFields, kind: z.literal("worker"), worker: containerWorkerPolicySchema, ...steadyContainerExtraFields }).strict(),
]).superRefine(refineContainerDefinition));
export const containerDefinitionsSchema = z.array(containerDefinitionSchema).max(10).superRefine(refineContainerDefinitions);
export const authoredContainerDefinitionSchema = z.preprocess(jobFilesScratchDefault, z.discriminatedUnion("kind", [
  z.object({ ...authoredContainerCommonFields, kind: z.literal("job"), job: containerJobPolicySchema, network: containerJobNetworkSchema.optional() }).strict(),
  z.object({ ...authoredContainerCommonFields, kind: z.literal("service"), service: containerServicePolicySchema, ...steadyContainerExtraFields }).strict(),
  z.object({ ...authoredContainerCommonFields, kind: z.literal("worker"), worker: containerWorkerPolicySchema, ...steadyContainerExtraFields }).strict(),
]).superRefine((definition, context) => {
  const hasImage = definition.image !== undefined;
  const hasBuild = definition.build !== undefined;
  if (hasImage && hasBuild) {
    context.addIssue({ code: "custom", path: ["build"], message: "A container cannot declare both image and build" });
  } else if (!hasImage && !hasBuild) {
    context.addIssue({ code: "custom", path: ["image"], message: "A container must declare either image or build" });
  }
  if (hasBuild) {
    if (definition.registryConnection !== undefined) {
      context.addIssue({ code: "custom", path: ["registryConnection"], message: "registryConnection cannot be used with build; OpenCloud pushes built images to this app's hosted registry" });
    }
    if (definition.name.startsWith("oc-")) {
      context.addIssue({ code: "custom", path: ["name"], message: "Container names starting with oc- are reserved and cannot use build" });
    } else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(definition.name)) {
      context.addIssue({ code: "custom", path: ["name"], message: "Containers using build must have names without consecutive or trailing hyphens" });
    }
  }
  refineContainerDefinition(definition, context);
}));
export const authoredContainerDefinitionsSchema = z.array(authoredContainerDefinitionSchema).max(10).superRefine(refineContainerDefinitions);
export type ContainerDefinition = z.infer<typeof containerDefinitionSchema>;
export type ContainerJobDefinition = Extract<ContainerDefinition, { kind: "job" }>;
export type ContainerServiceDefinition = Extract<ContainerDefinition, { kind: "service" }>;
export type ContainerWorkerDefinition = Extract<ContainerDefinition, { kind: "worker" }>;
export type AuthoredContainerDefinition = z.infer<typeof authoredContainerDefinitionSchema>;
export type AuthoredContainerJobDefinition = Extract<AuthoredContainerDefinition, { kind: "job" }>;
export type AuthoredContainerServiceDefinition = Extract<AuthoredContainerDefinition, { kind: "service" }>;
export type AuthoredContainerWorkerDefinition = Extract<AuthoredContainerDefinition, { kind: "worker" }>;

export const computeErrorOriginSchema = z.enum(["app", "policy", "platform", "unknown"]);
export const computeErrorPhaseSchema = z.enum(["validation", "admission", "image", "preparation", "startup", "running", "ingress", "collecting", "completion", "stopping", "metering", "billing"]);
export const computeRetryScopeSchema = z.enum(["request", "unstarted_preparation", "known_failed_attempt", "collection", "notification", "observer_reconciliation", "none"]);
export const computeBillingDispositionSchema = z.enum(["none", "confirmed_usage", "pending_evidence", "credit_due"]);
export const computeErrorCategorySchema = z.enum(["configuration", "authority", "billing", "capacity", "image", "files", "execution", "ingress", "network", "metering", "internal"]);
type ErrorOrigin = z.infer<typeof computeErrorOriginSchema>;
type ErrorPhase = z.infer<typeof computeErrorPhaseSchema>;
type RetryScope = z.infer<typeof computeRetryScopeSchema>;
type BillingDisposition = z.infer<typeof computeBillingDispositionSchema>;
type ErrorCategory = z.infer<typeof computeErrorCategorySchema>;
function error(statusCode: number, category: ErrorCategory, origin: ErrorOrigin, phase: ErrorPhase, retryScope: RetryScope, billingDisposition: BillingDisposition, message: string, retryable = false) {
  return Object.freeze({ statusCode, category, origin, phase, retryScope, billingDisposition, message, retryable });
}
/** Defaults never infer platform blame from customer stderr or an HTTP status alone. */
export const computeErrorCatalog = Object.freeze({
  COMPUTE_NOT_ENABLED: error(403, "configuration", "policy", "admission", "none", "none", "Container compute is not enabled for this account."),
  COMPUTE_NOT_OFFERED: error(422, "configuration", "policy", "validation", "none", "none", "This installation doesn't offer containers. Remove the containers, and a container frontend, from opencloud.yaml to use this app here."),
  COMPUTE_BILLING_UNAVAILABLE: error(503, "billing", "policy", "admission", "none", "none", "Compute billing is not available for this account."),
  COMPUTE_PAYMENT_REQUIRED: error(402, "billing", "policy", "admission", "none", "none", "Compute payment is required."),
  COMPUTE_BUDGET_EXCEEDED: error(429, "billing", "policy", "admission", "none", "confirmed_usage", "The compute spending limit has been reached."),
  COMPUTE_CAPACITY_EXCEEDED: error(429, "capacity", "policy", "admission", "request", "none", "The account has reached its container capacity limit.", true),
  COMPUTE_QUEUE_FULL: error(429, "capacity", "policy", "admission", "request", "none", "The container waiting queue is full.", true),
  COMPUTE_NO_CAPACITY: error(503, "capacity", "platform", "admission", "unstarted_preparation", "none", "Every available compute host is full right now. Retry shortly.", true),
  COMPUTE_HOST_UNAVAILABLE: error(503, "capacity", "platform", "admission", "unstarted_preparation", "none", "No compute host is available right now: every host is down, unreachable or under maintenance. Retry later.", true),
  COMPUTE_INVALID_DEFINITION: error(422, "configuration", "app", "validation", "none", "none", "The container definition is invalid."),
  COMPUTE_UNSUPPORTED_IMAGE: error(422, "image", "app", "image", "none", "none", "The image is not supported by this runtime."),
  COMPUTE_IMAGE_TOO_LARGE: error(422, "image", "app", "image", "none", "none", "The image exceeds the supported size limit."),
  COMPUTE_REVISION_UNAVAILABLE: error(409, "authority", "policy", "admission", "none", "none", "The pinned container revision is no longer eligible."),
  COMPUTE_RELEASE_REPLACED: error(409, "configuration", "policy", "admission", "none", "none", "Another release (a deploy, rollback or dev sync) replaced this one. A job still waiting to start on it was cancelled: start it again to run it on the current release. A worker or service copy of it is stopping and can no longer call Functions: save progress as you go, so the new release's copies carry on from there."),
  COMPUTE_REVISION_CONFLICT: error(409, "configuration", "policy", "admission", "none", "none", "The workload changed. Refresh its control generation."),
  COMPUTE_IDEMPOTENCY_CONFLICT: error(409, "configuration", "app", "admission", "none", "none", "The idempotency key was already used for a different request."),
  COMPUTE_AUTHORITY_REVOKED: error(403, "authority", "policy", "running", "none", "confirmed_usage", "The workload's execution authority was revoked."),
  COMPUTE_CAPABILITY_INVALID: error(401, "authority", "app", "running", "request", "none", "The container capability is missing, malformed or no longer current. Read OPENCLOUD_CONTAINER_CAPABILITY_FILE again for every call."),
  COMPUTE_NOT_LIVE: error(503, "authority", "policy", "startup", "request", "none", "This copy isn't serving yet: its release goes live when the deploy or sync switches to it. Retry shortly.", true),
  COMPUTE_METRIC_INVALID: error(422, "configuration", "app", "running", "none", "none", "The container recorded a metric it may not record, or a measurement that isn't valid: record each value as a finite number, declare the metric in observability.metrics and the container's permissions.metrics, use only declared dimension values, and never record a negative counter increment. details.field names a malformed field."),
  COMPUTE_METRIC_LIMIT: error(429, "capacity", "policy", "running", "request", "none", "The app reached its custom metric limits (1,200 measurements a minute, 100,000 kept). Record fewer measurements, or retry later.", true),
  COMPUTE_NOT_FOUND: error(404, "authority", "policy", "admission", "none", "none", "The container resource was not found."),
  COMPUTE_CANCEL_PRODUCER_ONLY: error(403, "authority", "app", "admission", "none", "none", "Only the Function that started this execution can cancel it. Cancel it from that Function, or start and cancel the job in the same Function."),
  COMPUTE_PROTOCOL_UNSUPPORTED: error(422, "configuration", "app", "validation", "none", "none", "This protocol is not supported."),
  COMPUTE_IMAGE_NOT_FOUND: error(422, "image", "app", "image", "none", "none", "The requested container image was not found."),
  COMPUTE_IMAGE_ACCESS_DENIED: error(422, "image", "app", "image", "none", "none", "The registry connection cannot read this image."),
  COMPUTE_IMAGE_PULL_FAILED: error(503, "image", "unknown", "image", "unstarted_preparation", "none", "The container image could not be retrieved.", true),
  COMPUTE_INPUT_UNAVAILABLE: error(409, "files", "policy", "preparation", "none", "none", "An input file is no longer available or authorized."),
  COMPUTE_INPUT_TRANSFER_FAILED: error(503, "files", "platform", "preparation", "unstarted_preparation", "none", "Input file transfer could not complete.", true),
  COMPUTE_QUEUE_TIMEOUT: error(408, "capacity", "policy", "admission", "none", "none", "The execution reached its queue deadline without starting."),
  COMPUTE_STARTUP_FAILED: error(422, "execution", "app", "startup", "none", "confirmed_usage", "The container failed to start successfully."),
  COMPUTE_STARTUP_TIMEOUT: error(504, "execution", "app", "startup", "none", "confirmed_usage", "The container did not become ready before its startup deadline."),
  COMPUTE_EXIT_NONZERO: error(422, "execution", "app", "running", "known_failed_attempt", "confirmed_usage", "The container process exited unsuccessfully."),
  COMPUTE_OUT_OF_MEMORY: error(422, "execution", "app", "running", "none", "confirmed_usage", "The container exceeded its memory allocation."),
  // A service or worker copy is billed for the time it ran up to the stop (the default here); a job attempt is not billed, and its error says so (`billingDisposition: "none"`).
  COMPUTE_PLATFORM_MEMORY_RECLAIMED: error(503, "execution", "platform", "running", "known_failed_attempt", "confirmed_usage", "Stopped by the platform to free memory; restarted. The container stayed within its own memory allocation. A stopped job attempt is not billed; a service or worker is billed only for the time it ran.", true),
  COMPUTE_SCRATCH_EXHAUSTED: error(422, "execution", "app", "running", "none", "confirmed_usage", "The container exhausted its scratch allocation."),
  COMPUTE_TIMEOUT: error(408, "execution", "app", "running", "none", "confirmed_usage", "The job reached its execution deadline."),
  COMPUTE_CANCELLED: error(409, "execution", "policy", "stopping", "none", "confirmed_usage", "The execution was cancelled."),
  COMPUTE_OUTPUT_INVALID: error(422, "files", "app", "collecting", "none", "confirmed_usage", "The job output violates its declared file policy."),
  COMPUTE_OUTPUT_DIRECTORY_MISSING: error(422, "files", "app", "collecting", "none", "confirmed_usage", "The job declares outputs but didn't create its output directory. Create it (for example with mkdir -p), even when the job writes nothing."),
  COMPUTE_OUTPUT_COLLECTION_FAILED: error(503, "files", "unknown", "collecting", "collection", "pending_evidence", "The stopped job's outputs could not be collected.", true),
  COMPUTE_COMPLETION_FAILED: error(502, "execution", "app", "completion", "notification", "confirmed_usage", "Completion notification failed; the compute result is retained.", true),
  COMPUTE_OUTCOME_UNKNOWN: error(409, "execution", "unknown", "running", "observer_reconciliation", "pending_evidence", "The execution outcome is not yet known. Do not repeat its effects."),
  COMPUTE_WORKER_LOST: error(503, "execution", "platform", "running", "observer_reconciliation", "pending_evidence", "The execution host is unreachable."),
  COMPUTE_LEASE_EXPIRED: error(409, "authority", "policy", "stopping", "none", "confirmed_usage", "The funded execution lease expired."),
  COMPUTE_RUNTIME_UNAVAILABLE: error(503, "execution", "platform", "startup", "unstarted_preparation", "none", "The required sandbox or host policy is unavailable.", true),
  COMPUTE_STOP_FAILED: error(503, "execution", "platform", "stopping", "observer_reconciliation", "credit_due", "Container termination could not be confirmed."),
  COMPUTE_STARTING_PENDING: error(503, "ingress", "policy", "ingress", "request", "confirmed_usage", "The service is still starting.", true),
  COMPUTE_SERVICE_UNAVAILABLE: error(503, "ingress", "policy", "ingress", "request", "confirmed_usage", "The service has no ready instance."),
  COMPUTE_CONCURRENCY_EXCEEDED: error(429, "capacity", "policy", "ingress", "request", "confirmed_usage", "The service's request capacity is full.", true),
  COMPUTE_REQUEST_TOO_LARGE: error(413, "ingress", "app", "ingress", "none", "confirmed_usage", "The service request body exceeds the supported size limit."),
  COMPUTE_REQUEST_HEADERS_TOO_LARGE: error(431, "ingress", "app", "ingress", "none", "confirmed_usage", "The service request headers exceed the supported size limit."),
  COMPUTE_REQUEST_TIMEOUT: error(504, "ingress", "app", "ingress", "none", "confirmed_usage", "The service request exceeded its deadline."),
  COMPUTE_UPSTREAM_FAILED: error(502, "ingress", "unknown", "ingress", "none", "confirmed_usage", "The container connection failed."),
  COMPUTE_FUNCTION_FAILED: error(502, "execution", "app", "running", "none", "none", "The Function answered with an error status (details.upstreamStatus); its logs say why. The same idempotency key keeps this answer: use a new key to run it again."),
  COMPUTE_READINESS_FAILED: error(503, "execution", "app", "running", "none", "confirmed_usage", "The service is not ready for traffic."),
  COMPUTE_LIVENESS_FAILED: error(503, "execution", "app", "running", "none", "confirmed_usage", "The service failed its liveness check."),
  COMPUTE_CRASH_LOOP: error(409, "execution", "app", "running", "none", "confirmed_usage", "Repeated failures paused this workload. Fix it before resuming."),
  COMPUTE_EGRESS_DENIED: error(403, "network", "policy", "running", "none", "confirmed_usage", "The destination or protocol is outside the container's network policy."),
  COMPUTE_EGRESS_LIMIT: error(429, "network", "policy", "running", "none", "confirmed_usage", "The account's external transfer allowance was reached."),
  COMPUTE_METER_CONFLICT: error(409, "metering", "platform", "metering", "observer_reconciliation", "pending_evidence", "Compute usage evidence conflicts with retained observations."),
  COMPUTE_METERING_UNAVAILABLE: error(503, "metering", "platform", "metering", "observer_reconciliation", "pending_evidence", "Durable compute usage recording is unavailable."),
  COMPUTE_PRICE_INVALID: error(422, "configuration", "policy", "billing", "none", "none", "The compute price configuration is invalid."),
  COMPUTE_PRICE_VERSION_CONFLICT: error(409, "configuration", "policy", "billing", "none", "none", "The compute price version is immutable or the draft changed."),
  COMPUTE_BILLING_EXPORT_FAILED: error(503, "billing", "platform", "billing", "observer_reconciliation", "pending_evidence", "Compute billing reporting is delayed.", true),
  COMPUTE_BILLING_MISMATCH: error(409, "billing", "platform", "billing", "observer_reconciliation", "pending_evidence", "Compute billing totals require reconciliation."),
  COMPUTE_INTERNAL_ERROR: error(500, "internal", "platform", "running", "none", "pending_evidence", "An internal compute error occurred."),
});
export type ComputeErrorCode = keyof typeof computeErrorCatalog;
export const computeErrorCodeSchema = z.enum(Object.keys(computeErrorCatalog) as [ComputeErrorCode, ...ComputeErrorCode[]]);
export const computeErrorDetailsSchema = z.object({
  category: computeErrorCategorySchema,
  origin: computeErrorOriginSchema,
  phase: computeErrorPhaseSchema,
  retryScope: computeRetryScopeSchema,
  retryable: z.boolean(),
  billingDisposition: computeBillingDispositionSchema,
  retryAfterSeconds: z.number().int().min(1).max(86_400).optional(),
  workloadName: containerNameSchema.optional(),
  executionId: computeIdSchema.optional(),
  instanceId: computeIdSchema.optional(),
  attempt: z.number().int().min(1).max(5).optional(),
  exitCode: z.number().int().min(0).max(255).optional(),
  signal: z.string().regex(/^SIG[A-Z0-9]{1,20}$/).optional(),
  /** The HTTP status a Function answered a container's call with. */
  upstreamStatus: z.number().int().min(100).max(599).optional(),
  /** The request field a malformed request got wrong, such as `measurements.0.value`. */
  field: z.string().regex(/^[A-Za-z0-9_.]{1,100}$/).optional(),
  /** Why a platform refusal holds, as a stable code (what blocks a compute host's recovery, say); never text or a value. */
  reason: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/).optional(),
}).strict();
export const computeErrorSchema = z.object({
  statusCode: z.number().int().min(400).max(599),
  code: computeErrorCodeSchema,
  message: z.string().min(1).max(500),
  requestId: z.string().min(1).max(200).optional(),
  details: computeErrorDetailsSchema,
}).strict().refine(value => value.statusCode === computeErrorCatalog[value.code].statusCode, "HTTP status must match the compute error code");
export type ComputeError = z.infer<typeof computeErrorSchema>;
export type ComputeErrorDetails = z.infer<typeof computeErrorDetailsSchema>;
/** Only trusted runtime evidence may override origin/phase/billing classification. */
export function classifyComputeError(code: ComputeErrorCode, evidence: Partial<ComputeErrorDetails> = {}): ComputeError {
  const definition = computeErrorCatalog[code];
  const { statusCode, message, ...defaults } = definition;
  return computeErrorSchema.parse({ statusCode, code, message, details: { ...defaults, ...evidence } });
}
/** The headers `computeRefusalPage` is sent with: never cached, and nothing on it may load or run. */
export const computeRefusalPageHeaders = Object.freeze({
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
  "x-content-type-options": "nosniff",
});
const escapeRefusalHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
/**
 * The page a visitor's browser gets when a compute refusal answers a page of
 * an app's own site (a paused container frontend, say): a plain sentence for
 * the site's visitors, whether waiting helps, and the code and request ID for
 * support, with no platform branding, sign-in or "try again" controls.
 * Retryable 5xx refusals include a pure-CSS spinner and 3 s meta refresh so
 * the browser recovers automatically once the service is ready; paused and 429
 * refusals stay static. The refusal's own message is written for the app's
 * builder (it names workloads and CLI commands), so it stays in the JSON body
 * only. The gateway and Control send the same page, with `computeRefusalPageHeaders`.
 */
export function computeRefusalPage(
  error: Pick<ComputeError, "statusCode" | "code"> & { details?: { retryable?: boolean } },
  requestId: string,
): string {
  const autoRefresh = error.statusCode !== 429 && error.details?.retryable === true;
  const title = error.statusCode === 429
    ? "This site is busy right now"
    : autoRefresh
      ? error.code === "COMPUTE_STARTING_PENDING"
        ? "Starting up, back in a moment"
        : "Back in a moment"
      : "This site isn't available right now";
  const advice = error.statusCode === 429
    ? "Please try again in a moment."
    : autoRefresh
      ? "Please try again in a moment. This page will refresh automatically."
      : "Please try again later.";
  const refreshTag = autoRefresh ? '<meta http-equiv="refresh" content="3">' : "";
  const spinnerHtml = autoRefresh ? '<div class="spinner" aria-hidden="true"></div>' : "";
  const spinnerCss = autoRefresh
    ? ".spinner{width:24px;height:24px;margin:0 0 1rem;border:2.5px solid var(--border);border-top-color:var(--ink);border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.spinner{animation:none;opacity:.6}}"
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">${refreshTag}<title>${title}</title><style>:root{color-scheme:light dark;--bg:#f4f6f9;--surface:#ffffff;--inset:#eef1f6;--border:#dce1ea;--ink:#0b0e14;--muted:#525d70;--shadow:0 1px 2px rgba(11,14,20,.05),0 8px 24px rgba(11,14,20,.06)}@media (prefers-color-scheme:dark){:root{--bg:#0f1117;--surface:#161a24;--inset:#1e2330;--border:#272e3f;--ink:#f4f6fb;--muted:#a2adc2;--shadow:0 1px 2px rgba(0,0,0,.35),0 12px 32px rgba(0,0,0,.35)}}*{box-sizing:border-box}html{min-height:100%;background:var(--bg)}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem;background:var(--bg);color:var(--ink);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}main{width:min(100%,28rem);padding:2rem;border:1px solid var(--border);border-radius:12px;background:var(--surface);box-shadow:var(--shadow)}${spinnerCss}h1{margin:0 0 .5rem;font-size:1.375rem;font-weight:650;line-height:1.25;letter-spacing:-.025em}p{margin:0 0 1.25rem;color:var(--muted)}p.code{margin:0;padding:.625rem .75rem;border:1px solid var(--border);border-radius:8px;background:var(--inset);color:var(--muted);font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.78rem;line-height:1.45;overflow-wrap:anywhere}@media (max-width:480px){body{padding:1rem}main{padding:1.375rem}}</style></head><body><main>${spinnerHtml}<h1>${title}</h1><p>${advice}</p><p class="code">${escapeRefusalHtml(error.code)} · ${escapeRefusalHtml(requestId)}</p></main></body></html>`;
}
export function isExpectedComputeError(code: string): boolean {
  const parsed = computeErrorCodeSchema.safeParse(code);
  if (!parsed.success) return false;
  return ["app", "policy"].includes(computeErrorCatalog[parsed.data].origin);
}

export const computeExecutionStateSchema = z.enum(["queued", "preparing", "starting", "running", "retry_wait", "collecting", "cancelling", "succeeded", "failed", "timed_out", "cancelled", "outcome_unknown"]);
/**
 * Why a waiting job has not started yet, as job dispatch last found it: hosts
 * full, no host available, the account's container limit or spending limit, the
 * workload's concurrency, a pause, its previous attempt still stopping, the app
 * held by another platform operation (a deploy, say), or a temporary platform
 * problem. Null when there is no reason yet, or the job is not waiting.
 */
export const computeExecutionWaitReasonSchema = z.enum(["no_capacity", "host_unavailable", "capacity_limit", "budget", "concurrency", "paused", "previous_attempt", "app_busy", "platform_error"]);
export type ComputeExecutionWaitReason = z.infer<typeof computeExecutionWaitReasonSchema>;
export const computeWorkloadStateSchema = z.enum(["idle", "queued", "starting", "running", "ready", "unready", "draining", "paused", "blocked", "failed", "crash_loop"]);
export const computeDecimalSchema = z.string().max(39).regex(/^(0|[1-9][0-9]{0,25})(\.[0-9]{1,12})?$/, "Expected a nonnegative decimal with at most 26 integer and 12 fractional digits");
export const computeRateSchema = z.string().max(31).regex(/^(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$/, "Expected a rate with at most 18 integer and 12 fractional digits");
export const computeCurrencySchema = z.string().regex(/^[a-z]{3}$/);
export const computeQuantitiesSchema = z.object({
  vcpuSeconds: computeIntegerSchema,
  memoryGiBSeconds: computeIntegerSchema,
  scratchGiBSeconds: computeIntegerSchema,
}).strict();
export const computeUsagePeriodSchema = z.object({
  periodId: computeIdSchema, periodStart: computeTimestampSchema, periodEnd: computeTimestampSchema,
  priceVersionId: computeIdSchema, currency: computeCurrencySchema, quantities: computeQuantitiesSchema,
  grossEstimatedCostMinor: computeDecimalSchema, appliedCreditMinor: computeDecimalSchema, netEstimatedCostMinor: computeDecimalSchema,
}).strict().refine(value => Date.parse(value.periodEnd) > Date.parse(value.periodStart), "Usage period must have a positive duration");
export const computeUsageSchema = z.object({
  quantities: computeQuantitiesSchema,
  currency: computeCurrencySchema.nullable(),
  grossEstimatedCostMinor: computeDecimalSchema.nullable(),
  appliedCreditMinor: computeDecimalSchema.nullable(),
  netEstimatedCostMinor: computeDecimalSchema.nullable(),
  priceVersionIds: z.array(computeIdSchema).max(100),
  pendingEvidenceCount: z.number().int().nonnegative(),
  lastSettledAt: computeTimestampSchema.nullable(),
  observedAt: computeTimestampSchema,
  periods: z.array(computeUsagePeriodSchema).max(1_000).optional(),
}).strict();
export type ComputeUsage = z.infer<typeof computeUsageSchema>;
const environmentFields = { environment: z.enum(["production", "development"]), developmentSessionId: computeIdSchema.nullable() };
function environmentIssue(value: { environment: string; developmentSessionId: string | null }, context: z.RefinementCtx) {
  if ((value.environment === "development") !== (value.developmentSessionId !== null)) context.addIssue({ code: "custom", path: ["developmentSessionId"], message: "Only development requires its exact session ID" });
}
export const computeInstanceSchema = z.object({
  instanceId: computeIdSchema, revisionId: computeIdSchema, workloadName: containerNameSchema,
  kind: containerKindSchema, ...environmentFields,
  generation: z.number().int().positive(), state: computeInstanceStateSchema,
  resources: containerResourcesSchema, executionId: computeIdSchema.nullable(), attempt: z.number().int().min(1).max(5).nullable(),
  replicaSlot: z.number().int().min(0).max(19).nullable(),
  startedAt: computeTimestampSchema.nullable(), stoppedAt: computeTimestampSchema.nullable(),
  observedAt: computeTimestampSchema.nullable(), leaseExpiresAt: computeTimestampSchema.nullable(),
  error: computeErrorSchema.nullable(),
  diagnostics: computeInstanceDiagnosticsSchema.optional(),
}).strict().superRefine(environmentIssue);
export type ComputeInstance = z.infer<typeof computeInstanceSchema>;
export const computeCompletionDeliverySchema = z.object({
  state: z.enum(["not_configured", "pending", "retry_wait", "delivered", "failed", "revoked"]),
  attempts: z.number().int().min(0).max(5),
  lastAttemptAt: computeTimestampSchema.nullable(),
  nextAttemptAt: computeTimestampSchema.nullable(),
  error: computeErrorSchema.nullable(),
}).strict();
export const computeExecutionSchema = z.object({
  executionId: computeIdSchema, workloadName: containerNameSchema, revisionId: computeIdSchema,
  ...environmentFields, state: computeExecutionStateSchema,
  waitReason: computeExecutionWaitReasonSchema.nullable(),
  acceptedAt: computeTimestampSchema, queueDeadline: computeTimestampSchema,
  statusUrl: z.string().min(1).max(2_048),
  attempt: z.number().int().min(0).max(5),
  startedAt: computeTimestampSchema.nullable(), finishedAt: computeTimestampSchema.nullable(),
  executionDeadline: computeTimestampSchema.nullable(), phaseDeadline: computeTimestampSchema.nullable(),
  error: computeErrorSchema.nullable(), outputFileIds: z.array(computeIdSchema).max(16),
  completionDelivery: computeCompletionDeliverySchema, usage: computeUsageSchema,
}).strict().superRefine(environmentIssue);
export type ComputeExecution = z.infer<typeof computeExecutionSchema>;
export const computeWorkloadLimitsSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("job"), startupTimeoutSeconds: z.number().int().min(1).max(300), job: containerJobPolicySchema }).strict(),
  z.object({ kind: z.literal("service"), startupTimeoutSeconds: z.number().int().min(1).max(300), service: containerServicePolicySchema }).strict(),
  z.object({ kind: z.literal("worker"), startupTimeoutSeconds: z.number().int().min(1).max(300), worker: containerWorkerPolicySchema }).strict(),
]);
export const computeHourlyEstimateSchema = z.object({ priceVersionId: computeIdSchema, currency: computeCurrencySchema, perInstanceHourMinor: computeDecimalSchema }).strict();
export const computeMonthlyEstimateSchema = z.object({
  priceVersionId: computeIdSchema.nullable(),
  currency: computeCurrencySchema,
  computeMonthlyMinor: computeDecimalSchema,
  volumeMonthlyMinor: computeDecimalSchema,
  totalMonthlyMinor: computeDecimalSchema,
  estimatedInstances: z.number().int().min(0).max(20),
  volumeGiB: z.number().int().min(0).max(50),
  volumePricePlaceholder: z.boolean(),
}).strict();
export type ComputeMonthlyEstimate = z.infer<typeof computeMonthlyEstimateSchema>;
export const computeScalingStatusSchema = z.object({
  desired: z.number().int().min(0).max(20),
  min: z.number().int().min(0).max(20),
  max: z.number().int().min(1).max(20),
  action: z.enum(["steady", "scale_up", "scale_down", "blocked"]),
  reason: z.string().min(1).max(300),
  blockedReason: z.string().min(1).max(200).nullable().default(null),
  activeRule: z.enum(["open_requests", "cpu", "memory", "queue_backlog", "custom_metric", "default"]).nullable().default(null),
  observedValue: z.number().finite().nonnegative().nullable().default(null),
  evaluatedAt: computeTimestampSchema,
}).strict();
export type ComputeScalingStatus = z.infer<typeof computeScalingStatusSchema>;
export const computeWorkloadSchema = z.object({
  name: containerNameSchema, kind: containerKindSchema, revisionId: computeIdSchema,
  ...environmentFields, imageDigest: computePinnedImageSchema,
  resources: containerResourcesSchema,
  volumes: z.array(containerVolumeSchema).min(1).max(1).optional(),
  network: containerNetworkSchema.optional(),
  dependsOn: z.array(containerDependencySchema).max(8).optional(),
  limits: computeWorkloadLimitsSchema, hourlyEstimate: computeHourlyEstimateSchema.nullable(),
  monthlyEstimate: computeMonthlyEstimateSchema.nullable().optional(),
  scalingStatus: computeScalingStatusSchema.nullable().optional(),
  state: computeWorkloadStateSchema, generation: z.number().int().positive(), paused: z.boolean(),
  pauseReason: z.enum(["manual", "budget", "authority", "crash_loop", "capacity", "deployment", "disabled"]).nullable(),
  replicaOverride: z.number().int().min(0).max(20).nullable(),
  counts: z.object({ desired: z.number().int().nonnegative(), starting: z.number().int().nonnegative(), ready: z.number().int().nonnegative(), running: z.number().int().nonnegative(), draining: z.number().int().nonnegative(), failed: z.number().int().nonnegative() }).strict(),
  instances: z.array(computeInstanceSchema).max(100),
  error: computeErrorSchema.nullable(), usage: computeUsageSchema,
  observedAt: computeTimestampSchema,
}).strip().superRefine((value, context) => {
  environmentIssue(value, context);
  if (value.kind !== value.limits.kind) context.addIssue({ code: "custom", path: ["limits", "kind"], message: "Limits must match workload kind" });
});
export type ComputeWorkload = z.infer<typeof computeWorkloadSchema>;
export const computeVolumeStateSchema = z.enum(["active", "deleting", "deleted", "lost"]);
export type ComputeVolumeState = z.infer<typeof computeVolumeStateSchema>;
export const computeVolumeSchema = z.object({
  volumeId: computeIdSchema,
  name: containerNameSchema,
  workloadName: containerNameSchema,
  mountPath: containerVolumeMountPathSchema,
  sizeGiB: containerVolumeSizeGiBSchema,
  ...environmentFields,
  state: computeVolumeStateSchema,
  attachedInstanceId: computeIdSchema.nullable(),
  referencedByActiveRevision: z.boolean(),
  missingOnHost: z.boolean(),
  deletable: z.boolean(),
  createdAt: computeTimestampSchema,
  updatedAt: computeTimestampSchema,
  lostAt: computeTimestampSchema.nullable(),
  deletedAt: computeTimestampSchema.nullable(),
}).strict().superRefine(environmentIssue);
export type ComputeVolume = z.infer<typeof computeVolumeSchema>;
export const computeVolumesPageSchema = z.object({
  volumes: z.array(computeVolumeSchema).max(100),
  observedAt: computeTimestampSchema,
}).strict();
export type ComputeVolumesPage = z.infer<typeof computeVolumesPageSchema>;
export const computeVolumeDeleteReceiptSchema = z.object({
  volumeId: computeIdSchema,
  name: containerNameSchema,
  state: z.enum(["deleting", "deleted"]),
  acceptedAt: computeTimestampSchema,
}).strict();
export type ComputeVolumeDeleteReceipt = z.infer<typeof computeVolumeDeleteReceiptSchema>;
export const computeEventSchema = z.object({
  id: computeIdSchema, workloadName: containerNameSchema, kind: containerKindSchema,
  executionId: computeIdSchema.nullable(), instanceId: computeIdSchema.nullable(),
  revisionId: computeIdSchema, occurredAt: computeTimestampSchema,
  phase: computeErrorPhaseSchema, state: z.string().min(1).max(80),
  message: z.string().max(500), error: computeErrorSchema.nullable(),
}).strict();
export const computeJobSubmitRequestSchema = z.object({
  input: computeBoundedJsonSchema.default({}),
  inputFileIds: z.array(computeIdSchema).max(16).refine(ids => new Set(ids).size === ids.length, "Input file IDs must be unique").overwrite(ids => [...ids].sort()).default([]),
}).strict();
export type ComputeJobSubmitRequest = z.infer<typeof computeJobSubmitRequestSchema>;
export const computeControlRequestSchema = z.object({ expectedGeneration: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }).strict();
export const computeScaleRequestSchema = computeControlRequestSchema.extend({ replicas: z.number().int().min(0).max(20) });
// A control change commits at once; its effects show in the workload read and its events. The generation is the one to name next.
export const computeControlReceiptSchema = z.object({ workloadName: containerNameSchema, generation: z.number().int().positive(), acceptedAt: computeTimestampSchema }).strict();
const computeListFields = {
  workloadName: containerNameSchema.optional(), kind: containerKindSchema.optional(),
  from: computeTimestampSchema.optional(), to: computeTimestampSchema.optional(),
  cursor: z.string().max(2_048).optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
};
function computeRangeIssue(value: { from?: string | undefined; to?: string | undefined }, context: z.RefinementCtx) {
  if (value.from && value.to && (Date.parse(value.to) <= Date.parse(value.from) || Date.parse(value.to) - Date.parse(value.from) > 31 * 86_400_000)) context.addIssue({ code: "custom", path: ["to"], message: "Time range must be positive and at most 31 days" });
}
export const computeListQuerySchema = z.object({ ...computeListFields, state: computeExecutionStateSchema.optional() }).strict().superRefine(computeRangeIssue);
export const computeWorkloadListQuerySchema = z.object({ ...computeListFields, state: computeWorkloadStateSchema.optional() }).strict().superRefine(computeRangeIssue);
export const computeEventListQuerySchema = z.object(computeListFields).omit({ kind: true, workloadName: true }).strict().superRefine(computeRangeIssue);
export const computeWorkloadsPageSchema = z.object({ workloads: z.array(computeWorkloadSchema).max(100), nextCursor: z.string().nullable(), observedAt: computeTimestampSchema }).strict();
export const computeExecutionsPageSchema = z.object({ executions: z.array(computeExecutionSchema).max(100), nextCursor: z.string().nullable(), observedAt: computeTimestampSchema }).strict();
export const computeEventsPageSchema = z.object({ events: z.array(computeEventSchema).max(100), nextCursor: z.string().nullable(), observedAt: computeTimestampSchema }).strict();

export const computeIdempotencyKeySchema = z.string().min(8).max(128).regex(/^[A-Za-z0-9:._-]+$/);
export const containerRuntimeRunRequestSchema = computeJobSubmitRequestSchema.extend({ name: containerNameSchema, idempotencyKey: computeIdempotencyKeySchema });
export const containerRuntimeGetRequestSchema = z.object({ executionId: computeIdSchema }).strict();
export const containerRuntimeCancelRequestSchema = containerRuntimeGetRequestSchema.extend({ idempotencyKey: computeIdempotencyKeySchema });
const httpHeadersSchema = z.record(z.string().min(1).max(128).regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/), z.string().max(8_192).refine(value => !/[\r\n\0]/.test(value)))
  .refine(value => Object.keys(value).length <= 64 && new TextEncoder().encode(JSON.stringify(value)).length <= 32_768, "Headers exceed their bound");
/** A Function's request body to a service crosses the shared API process, so
 * it is capped well below a container route's 32 MiB. Responses keep 32 MiB. */
export const containerServiceRequestBodyBytes = 4 * 1024 * 1024;
export const containerServiceResponseBodyBytes = 32 * 1024 * 1024;
const maximumServiceBodyBytes = containerServiceRequestBodyBytes;
const maximumServiceBodyBase64Length = Math.ceil(maximumServiceBodyBytes / 3) * 4;
const serviceBodyBase64Schema = z.string().max(maximumServiceBodyBase64Length).superRefine((value, context) => {
  // The encoded-size check already rejects larger inputs. Avoid decoding or
  // repeated regex groups: a large valid body can exhaust a regex backtracking stack.
  if (value.length > maximumServiceBodyBase64Length) return;
  const invalid = () => context.addIssue({ code: "custom", message: "Expected canonical padded Base64" });
  if (value.length % 4 !== 0) { invalid(); return; }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const end = value.length - padding;
  for (let index = 0; index < end; index++) {
    const code = value.charCodeAt(index);
    if (!((code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 43 || code === 47)) { invalid(); return; }
  }
  if (padding > 0) {
    const last = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".indexOf(value[end - 1]!);
    if ((last & ((1 << (padding * 2)) - 1)) !== 0) { invalid(); return; }
  }
  if (value.length / 4 * 3 - padding > maximumServiceBodyBytes) {
    context.addIssue({ code: "too_big", origin: "string", maximum: maximumServiceBodyBytes, inclusive: true, message: "Decoded body exceeds 4 MiB" });
  }
});
export const containerRuntimeServiceRequestSchema = z.object({
  name: containerNameSchema, path: z.string().min(1).max(4_096).refine(value => value.startsWith("/") && !value.startsWith("//") && !/[\\#\u0000-\u001f\u007f]/.test(value)),
  method: z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]).default("GET"),
  headers: httpHeadersSchema.default({}),
  timeoutSeconds: z.number().int().min(1).max(3_600).optional(),
  bodyBase64: serviceBodyBase64Schema.optional(),
}).strict();
/**
 * A Function's `containers.request` answer is framed, not JSON, so a 32 MiB
 * body costs a Function's 150 MB about 32 MiB, not Base64 text and its parsed
 * string as well. The frame is one line of JSON (the head:
 * `containerRuntimeServiceResponseSchema`), a newline, the service's raw body,
 * and a tail of exactly `containerServiceResponseTailBytes` bytes: a newline,
 * then JSON (`containerRuntimeServiceResponseTailSchema`) padded with spaces.
 * The head's `bodyBytes` is the service's declared length, when it gave one;
 * the tail says whether the body is whole, was cut off at the 32 MiB limit,
 * or broke off because the connection to the service failed.
 */
export const containerServiceResponseContentType = "application/vnd.opencloud.service-response.v1";
export const containerServiceResponseTailBytes = 64;
export const containerRuntimeServiceResponseSchema = z.object({
  status: z.number().int().min(100).max(599),
  headers: httpHeadersSchema,
  bodyBytes: z.number().int().min(0).max(containerServiceResponseBodyBytes).optional(),
}).strict();
export const containerRuntimeServiceResponseTailSchema = z.object({
  end: z.enum(["complete", "too_large", "failed"]),
  bodyBytes: z.number().int().min(0).max(containerServiceResponseBodyBytes),
}).strict();
export const containerRuntimeOperations = {
  run: { path: "/_opencloud/containers/run", input: containerRuntimeRunRequestSchema, output: computeExecutionSchema },
  get: { path: "/_opencloud/containers/get", input: containerRuntimeGetRequestSchema, output: computeExecutionSchema },
  cancel: { path: "/_opencloud/containers/cancel", input: containerRuntimeCancelRequestSchema, output: computeExecutionSchema },
  request: { path: "/_opencloud/containers/request", input: containerRuntimeServiceRequestSchema, output: containerRuntimeServiceResponseSchema },
} as const;

export const containerInvokeFunctionRequestSchema = z.object({
  name: computeNameSchema, input: computeBoundedJsonSchema.default({}), idempotencyKey: computeIdempotencyKeySchema,
}).strict();
export const containerInvokeFunctionResponseSchema = z.object({ result: z.json() }).strict();
export const containerRecordMetricRequestSchema = z.object({
  measurements: z.array(customMetricMeasurementSchema.extend({
    idempotencyKey: customMetricMeasurementSchema.shape.idempotencyKey.unwrap(),
    dimensions: customMetricDimensionsSchema.refine(value => Object.keys(value).length <= 8, "At most eight dimensions").default({}),
  }).strict()).min(1).max(20),
}).strict();
export const containerRecordMetricResponseSchema = z.object({ accepted: z.number().int().min(0).max(20) }).strict();
export const containerPublishRealtimeRequestSchema = z.object({
  topic: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
  event: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,79}$/),
  payload: z.json().optional(),
  ephemeral: z.boolean().optional(),
}).strict().superRefine((value, context) => {
  if (value.payload === undefined) return;
  const encoded = new TextEncoder().encode(JSON.stringify(value.payload)).byteLength;
  if (encoded > 49_152) {
    context.addIssue({ code: "custom", path: ["payload"], message: "Realtime payload must be 48 KiB or smaller" });
  }
});
export const containerPublishRealtimeResponseSchema = z.object({ accepted: z.literal(true) }).strict();
/** These capability-scoped HTTPS methods grant no Data, Files or billing access. */
export const containerCapabilityOperations = {
  invokeFunction: { path: "/_opencloud/containers/invoke-function", input: containerInvokeFunctionRequestSchema, output: containerInvokeFunctionResponseSchema },
  recordMetric: { path: "/_opencloud/containers/record-metric", input: containerRecordMetricRequestSchema, output: containerRecordMetricResponseSchema },
  publishRealtime: { path: "/_opencloud/containers/publish-realtime", input: containerPublishRealtimeRequestSchema, output: containerPublishRealtimeResponseSchema },
} as const;

export const containerRegistryHostSchema = z.string().min(1).max(253).regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/).refine(value => {
  const [hostname, port] = value.split(":");
  return Boolean(hostname && hostname.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label) && label.length <= 63)) && (!port || (Number(port) >= 1 && Number(port) <= 65_535));
}, "Expected an exact lowercase registry host and optional port");
export const containerRegistrySchema = z.object({ id: computeIdSchema, name: z.string().min(1).max(80), registryHost: containerRegistryHostSchema, createdAt: computeTimestampSchema, revokedAt: computeTimestampSchema.nullable() }).strict();
export const containerRegistryCreateSchema = containerRegistrySchema.pick({ name: true, registryHost: true }).extend({ username: z.string().min(1).max(1_024), password: z.string().min(1).max(16_384) });

export const computePriceDefinitionSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
  currency: computeCurrencySchema, taxBehavior: z.enum(["exclusive", "inclusive"]),
  quantumSeconds: z.literal(1), minimumSeconds: z.literal(1),
  tariffPolicyVersion: z.literal(1).default(1),
  boundaryRule: z.literal("quantum_start").default("quantum_start"),
  ratesMinorPerUnit: z.object({ vcpu_second: computeRateSchema, gib_memory_second: computeRateSchema, gib_scratch_second: computeRateSchema }).strict(),
  effectiveFrom: computeTimestampSchema,
}).strict();
export const computePriceVersionSchema = computePriceDefinitionSchema.extend({
  id: computeIdSchema, version: z.number().int().positive(),
  state: z.enum(["published", "retired"]), publishedAt: computeTimestampSchema,
});
export const computeCommercialModeSchema = z.enum(["operator", "workspace_plan", "organisation_stripe", "personal_managed"]);
export const computePayerSettingsSchema = z.object({
  payerId: computeIdSchema, enabled: z.boolean(), mode: computeCommercialModeSchema,
  currency: computeCurrencySchema, priceVersionId: computeIdSchema.nullable(),
  price: computePriceVersionSchema.nullable().optional(),
  nextPriceVersionId: computeIdSchema.nullable(), nextEffectiveAt: computeTimestampSchema.nullable(),
  monthlyLimitMinor: computeDecimalSchema.nullable(), dailyLimitMinor: computeDecimalSchema.nullable(),
  activeInstanceLimit: z.number().int().min(0).max(1_000),
  dailyTransferBytes: computeIntegerSchema,
  subscriptionState: z.enum(["not_required", "unavailable", "pending", "active", "past_due", "cancelled"]),
  consentedAt: computeTimestampSchema.nullable(),
  updatedAt: computeTimestampSchema,
}).strict();
export const computePayerSettingsUpdateSchema = z.object({
  enabled: z.boolean(),
  monthlyLimitMinor: computeDecimalSchema.nullable(), dailyLimitMinor: computeDecimalSchema.nullable(),
}).strict();
export const computePayerUsageSchema = z.object({
  payerId: computeIdSchema, from: computeTimestampSchema, to: computeTimestampSchema,
  production: computeUsageSchema, development: computeUsageSchema,
  reservedMinor: computeDecimalSchema,
  availableCreditMinor: computeDecimalSchema,
}).strict();
export type ComputePriceVersion = z.infer<typeof computePriceVersionSchema>;
export type ComputePriceDefinition = z.infer<typeof computePriceDefinitionSchema>;
export type ComputePayerSettings = z.infer<typeof computePayerSettingsSchema>;
export type ComputePayerUsage = z.infer<typeof computePayerUsageSchema>;

/** Capability declaration is independent of the actor/payer enablement checks. */
export const computeInstallationCapabilitiesSchema = z.object({
  jobs: z.boolean().default(false), services: z.boolean().default(false),
  workers: z.boolean().default(false), containerFrontend: z.boolean().default(false),
  persistentVolumes: z.boolean().default(false),
  appNetwork: z.boolean().default(false),
  rollingDeploys: z.boolean().default(false),
  volumeBackups: z.boolean().default(false),
  scalingRules: z.boolean().default(false),
  imageRegistry: z.boolean().default(false), imageBuilds: z.boolean().default(false),
}).strip();
export type ComputeInstallationCapabilities = z.infer<typeof computeInstallationCapabilitiesSchema>;
export function workloadUsesAppNetworkCapabilities(workload: ContainerDefinition): boolean {
  if (workload.network?.enabled) return true;
  if (workload.kind !== "job") {
    if (workload.dependsOn?.length) return true;
    if (workload.stopSignal !== undefined || workload.stopGraceSeconds !== undefined) return true;
  }
  if (
    workload.kind === "worker" &&
    Boolean(workload.worker.startupProbe || workload.worker.readinessProbe || workload.worker.livenessProbe)
  ) {
    return true;
  }
  return false;
}
export function unsupportedComputeCapabilities(manifest: { containers?: readonly ContainerDefinition[]; deploy?: { containerStrategy?: ContainerDeployStrategy }; frontend: { container?: string } | { directory: string } }, capabilities: ComputeInstallationCapabilities): string[] {
  const unsupported = new Set<string>();
  for (const workload of manifest.containers ?? []) {
    const key = { job: "jobs", service: "services", worker: "workers" }[workload.kind] as "jobs" | "services" | "workers";
    if (!capabilities[key]) unsupported.add(key);
    if (workload.kind !== "job" && workload.volumes?.length && !capabilities.persistentVolumes) {
      unsupported.add("persistentVolumes");
    }
    if (workloadUsesAppNetworkCapabilities(workload) && !capabilities.appNetwork) {
      unsupported.add("appNetwork");
    }
    if (
      (workload.kind === "service" && workload.service.scaling.rules?.length) ||
      (workload.kind === "worker" && workload.worker.scaling?.rules.length)
    ) {
      if (!capabilities.scalingRules) unsupported.add("scalingRules");
    }
  }
  if ("container" in manifest.frontend && !capabilities.containerFrontend) unsupported.add("containerFrontend");
  return [...unsupported];
}
