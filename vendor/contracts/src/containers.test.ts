import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseAuthoredManifest, parseManifest, resolveAuthoredManifest } from "./manifest.js";
import { appRoutesSchema, compileAppRoutes, matchAppRoute, parseAppRouteRequest } from "./app-routes.js";
import {
  classifyComputeError, isExpectedComputeError, computeErrorCatalog, computeErrorSchema, computeJobSubmitRequestSchema,
  computePriceDefinitionSchema, containerDefinitionSchema, normalizeComputeResources, DEFAULT_CONTAINER_RESOURCES,
  unsupportedComputeCapabilities, containerRuntimeServiceRequestSchema, containerRuntimeServiceResponseSchema,
  containerServiceRequestBodyBytes, computeExecutionSchema, computeRefusalPage,
  resolvedContainerBuildContext, relativeDockerfilePathInContext,
} from "./containers.js";
import { installationCapabilitiesSchema } from "./installation.js";
import { resolvePlatformFeatureFlag } from "./feature-flags.js";

const appId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const image = "registry.test/team/example:release";
const job = { name: "batch", kind: "job", image, job: {} };
const service = { name: "web", kind: "service", image, service: { startupProbe: { path: "/ready" }, readinessProbe: { path: "/ready" } } };
const worker = { name: "poller", kind: "worker", image, worker: {} };
const base = { schemaVersion: 3, appId, frontend: { directory: "frontend" }, runtime: { sdk: { version: "2.7.0" } } };
const price = { key: "test", currency: "usd", taxBehavior: "exclusive", quantumSeconds: 1, minimumSeconds: 1, ratesMinorPerUnit: { vcpu_second: "0.004", gib_memory_second: "0.0002", gib_scratch_second: "0" }, effectiveFrom: "2026-12-01T00:00:00Z" };

describe("container manifest contracts", () => {
  it("keeps existing schema-2/3 manifests readable without injecting containers", () => {
    expect(parseManifest(base)).not.toHaveProperty("containers");
    expect(parseManifest({ ...base, schemaVersion: 2, version: "legacy" })).not.toHaveProperty("containers");
    expect(() => parseManifest({ ...base, schemaVersion: 2, version: "legacy", containers: [job] })).toThrow();
  });
  it("normalizes all kinds and their documented defaults", () => {
    const manifest = parseManifest({ ...base, containers: [job, service, worker] });
    expect(manifest.schemaVersion).toBe(3);
    if (manifest.schemaVersion !== 3) return;
    expect(manifest.containers?.map(entry => entry.resources)).toEqual(Array.from({ length: 3 }, () => ({ cpu: 0.5, memoryGiB: 0.5, scratchGiB: 0.25 })));
    expect(manifest.containers?.[0]?.resources).toEqual(DEFAULT_CONTAINER_RESOURCES);
    expect(manifest.containers?.[0]).toMatchObject({ job: { timeoutSeconds: 900, queueTimeoutSeconds: 86400, concurrency: 1, maxAttempts: 1, retryExitCodes: [] } });
    expect(manifest.containers?.[1]).toMatchObject({ service: { port: 8080, concurrency: null, drainTimeoutSeconds: 30, scaling: { minInstances: 0, maxInstances: 5 } } });
    expect(containerDefinitionSchema.parse({ ...service, service: { ...service.service, concurrency: null } })).toMatchObject({ service: { concurrency: null } });
    expect(containerDefinitionSchema.parse({ ...service, service: { ...service.service, concurrency: 20 } })).toMatchObject({ service: { concurrency: 20 } });
    expect(containerDefinitionSchema.parse({ ...service, service: { ...service.service, concurrency: 10_000, scaling: { minInstances: 1, maxInstances: 3, rules: [{ type: "open_requests", threshold: 500 }] } } })).toMatchObject({ service: { concurrency: 10_000 } });
    expect(containerDefinitionSchema.safeParse({ ...service, service: { ...service.service, concurrency: 0 } }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...service, service: { ...service.service, concurrency: 10_001 } }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...service, service: { ...service.service, scaling: { minInstances: 1, maxInstances: 3, rules: [{ type: "open_requests", threshold: 10_001 }] } } }).success).toBe(false);
    expect(manifest.containers?.[2]).toMatchObject({ worker: { replicas: 1, maxReplicas: 1, restart: "always" } });
    expect(normalizeComputeResources({ cpu: 2, memoryGiB: 4, scratchGiB: 10 })).toEqual({ vcpu: 2, memoryMib: 4096, scratchMib: 10240 });
    expect(normalizeComputeResources({ cpu: 0.25, memoryGiB: 0.75, scratchGiB: 0.25 })).toEqual({ vcpu: 0.25, memoryMib: 768, scratchMib: 256 });
  });
  it("requires exactly one strict kind-specific object and unique bounded names", () => {
    for (const definition of [{ ...job, job: undefined }, { ...job, worker: {} }, { ...job, kind: "daemon" }, { ...worker, privileged: true }, { ...worker, worker: { replicas: 21 } }, { ...service, service: { ...service.service, scaling: { minInstances: 2, maxInstances: 1 } } }]) expect(containerDefinitionSchema.safeParse(definition).success).toBe(false);
    expect(() => parseManifest({ ...base, containers: [job, job] })).toThrow();
    expect(() => parseManifest({ ...base, containers: Array.from({ length: 11 }, (_, i) => ({ ...job, name: `job-${i}` })) })).toThrow();
  });
  it("derives worker ceilings including replicas zero and rejects scaling beyond a ceiling", () => {
    expect(containerDefinitionSchema.parse({ ...worker, worker: { replicas: 0 } })).toMatchObject({ worker: { replicas: 0, maxReplicas: 1 } });
    expect(containerDefinitionSchema.parse({ ...worker, worker: { replicas: 5 } })).toMatchObject({ worker: { replicas: 5, maxReplicas: 5 } });
    expect(containerDefinitionSchema.safeParse({ ...worker, worker: { replicas: 2, maxReplicas: 1 } }).success).toBe(false);
  });
  it("enforces resource classes, bounded UTF-8 commands and normalized configuration", () => {
    for (const resources of [{ cpu: 3, memoryGiB: 3.25 }, { cpu: 0.25, memoryGiB: 0.25, scratchGiB: 0.25 }, { cpu: 7.75, memoryGiB: 31.75 }]) expect(containerDefinitionSchema.parse({ ...job, resources }).resources).toMatchObject(resources);
    for (const resources of [{ cpu: 0 }, { cpu: 0.3 }, { cpu: 8.25 }, { memoryGiB: 0.1 }, { memoryGiB: 32.25 }, { scratchGiB: 4 }, { scratchGiB: 0.5 }, { cpu: 16 }, { gpu: 1 }]) expect(containerDefinitionSchema.safeParse({ ...job, resources }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...job, command: ["🚀".repeat(1_025)] }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...job, args: Array(129).fill("x") }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...job, env: { HUGE: "x".repeat(65_536) } }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...job, command: ["a\0b"] }).success).toBe(false);
  });
  it("protects platform environment names and declared secret references with explicit key errors", () => {
    for (const name of ["PORT", "OPENCLOUD_TOKEN", "SUPABASE_KEY"]) {
      const parsed = containerDefinitionSchema.safeParse({ ...job, env: { [name]: "value" } });
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues[0]?.message).toContain(JSON.stringify(name));
        expect(parsed.error.issues[0]?.message).toContain("reserved");
      }
    }
    expect(containerDefinitionSchema.safeParse({ ...job, secrets: { TOKEN: "third-party-key" } }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...job, env: { TOKEN: "x" }, secrets: { TOKEN: "KEY" } }).success).toBe(false);
    expect(() => parseManifest({ ...base, containers: [{ ...job, secrets: { TOKEN: "KEY" } }] })).toThrow();
    expect(() => parseManifest({ ...base, secrets: { KEY: "required" }, containers: [{ ...job, secrets: { TOKEN: "KEY" } }] })).not.toThrow();
  });
  it("requires declared system Functions and declared metrics for capabilities/completion", () => {
    const workload = { ...job, permissions: { functions: ["save"], metrics: ["processed_items"] }, job: { onComplete: "save" } };
    const manifest = { ...base, containers: [workload], functions: [{ name: "save", entrypoint: "functions/save.ts", access: "system" }], observability: { metrics: [{ name: "processed_items", type: "counter" }] } };
    expect(() => parseManifest(manifest)).not.toThrow();
    expect(() => parseManifest({ ...manifest, functions: [{ ...manifest.functions[0], access: "user" }] })).toThrow();
    expect(() => parseManifest({ ...manifest, observability: undefined })).toThrow();
  });
  it("rejects unsafe output directories and unsupported probes", () => {
    for (const directory of ["/work", "/work/inputs", "/work/inputs/out", "/work/../etc", "/work/out/", "/tmp/out", "/work/%2e%2e/etc"]) expect(containerDefinitionSchema.safeParse({ ...job, job: { outputs: { directory, maxFiles: 1, maxTotalGiB: 1 } } }).success).toBe(false);
    for (const path of ["//example.test/ready", "/../ready", "/%2e%2e/ready", "https://example.test", "/ready?x=1"]) expect(containerDefinitionSchema.safeParse({ ...service, service: { ...service.service, startupProbe: { path } } }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...service, service: { ...service.service, livenessProbe: { exec: ["true"] } } }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...job, job: { outputs: { directory: "/work/out", maxFiles: 1, maxTotalGiB: 2 } } }).success).toBe(false);
    // A job that moves files keeps the 1 GiB scratch default it always had (R6); a named size wins.
    const outputs = { directory: "/work/out", maxFiles: 1, maxTotalGiB: 1 };
    expect(containerDefinitionSchema.parse({ ...job, job: { outputs } }).resources).toEqual({ cpu: 0.5, memoryGiB: 0.5, scratchGiB: 1 });
    expect(containerDefinitionSchema.parse({ ...job, resources: { cpu: 2 }, job: { inputs: { maxFiles: 1, maxTotalGiB: 1 } } }).resources).toEqual({ cpu: 2, memoryGiB: 0.5, scratchGiB: 1 });
    expect(containerDefinitionSchema.parse({ ...job, resources: { scratchGiB: 5 }, job: { outputs } }).resources.scratchGiB).toBe(5);
    expect(containerDefinitionSchema.safeParse({ ...job, resources: { scratchGiB: 0.25 }, job: { outputs } }).success).toBe(false);
    expect(containerDefinitionSchema.parse(job).resources.scratchGiB).toBe(0.25);
  });
  it("routes only to services and keeps frontend alternatives exclusive", () => {
    expect(() => parseManifest({ ...base, frontend: { container: "web" }, containers: [service] })).not.toThrow();
    for (const frontend of [{ container: "batch" }, { container: "web", directory: "frontend" }, { container: "web", build: { script: "build" } }]) expect(() => parseManifest({ ...base, frontend, containers: [service, job] })).toThrow();
    expect(() => parseManifest({ ...base, containers: [job], routes: [{ id: "api", path: "/api", container: "batch", methods: ["GET"] }] })).toThrow();
    expect(() => parseManifest({ ...base, health: { path: "/api" }, containers: [service], routes: [{ id: "api", path: "/api", container: "web", methods: ["GET"] }] })).toThrow();
    expect(() => parseManifest({ ...base, frontend: { container: "web" }, containers: [service], routes: [{ id: "icon", path: "/icon", asset: "icon.png" }] })).toThrow();
  });
  it("adds OPTIONS only for container routes, preserving grammar, root and reserved namespaces", () => {
    const route = { id: "api", path: "/api/*path", container: "web", methods: ["OPTIONS", "GET"] };
    const table = compileAppRoutes(appRoutesSchema.parse([route]));
    expect(matchAppRoute(table, parseAppRouteRequest("/api/users?x=1", "OPTIONS"))).toMatchObject({ kind: "matched", params: { path: ["users"] } });
    for (const path of ["/", "/_opencloud/*path", "/api{/*path}"]) expect(appRoutesSchema.safeParse([{ ...route, path }]).success).toBe(false);
    expect(appRoutesSchema.safeParse([{ id: "asset", path: "/asset", asset: "a", methods: ["GET", "HEAD", "OPTIONS"] }]).success).toBe(false);
    expect(appRoutesSchema.safeParse([{ id: "fn", path: "/fn", function: "fn", methods: ["OPTIONS"] }]).success).toBe(false);
    expect(appRoutesSchema.safeParse([{ ...route, access: "public" }]).success).toBe(false);
  });
  it("defaults new installation modes and the feature flag off", () => {
    const capabilities = installationCapabilitiesSchema.parse({}).compute;
    expect(capabilities).toEqual({
      jobs: false,
      services: false,
      workers: false,
      containerFrontend: false,
      persistentVolumes: false,
      appNetwork: false,
      rollingDeploys: false,
      volumeBackups: false,
      scalingRules: false,
      imageRegistry: false,
      imageBuilds: false,
    });
    expect(resolvePlatformFeatureFlag("container-compute", {})).toEqual({ enabled: false, source: "default" });
    expect(unsupportedComputeCapabilities({ frontend: { container: "web" }, containers: [containerDefinitionSchema.parse(service)] }, capabilities)).toEqual(["services", "containerFrontend"]);
  });
  it("validates single-writer persistent volumes on services and workers, rejecting jobs, unsafe mounts, multi-instance scaling and duplicate names", () => {
    const volService = {
      ...service,
      service: { ...service.service, scaling: { minInstances: 0, maxInstances: 1 } },
      volumes: [{ name: "data", mountPath: "/data", sizeGiB: 10 }],
    };
    const volWorker = {
      ...worker,
      worker: { replicas: 1, maxReplicas: 1 },
      volumes: [{ name: "state", mountPath: "/home/node", sizeGiB: 50 }],
    };
    const parsed = parseManifest({ ...base, containers: [volService, volWorker] });
    expect(parsed.schemaVersion).toBe(3);
    // Stateless manifests omit volumes completely, preserving legacy normalized JSON.
    expect(containerDefinitionSchema.parse(service)).not.toHaveProperty("volumes");
    // Jobs cannot mount persistent volumes.
    expect(containerDefinitionSchema.safeParse({ ...job, volumes: [{ name: "data", mountPath: "/data", sizeGiB: 1 }] }).success).toBe(false);
    // Services and workers with volumes must cap maxInstances/maxReplicas to 1.
    expect(containerDefinitionSchema.safeParse({ ...service, volumes: [{ name: "data", mountPath: "/data", sizeGiB: 1 }] }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...worker, worker: { replicas: 1, maxReplicas: 2 }, volumes: [{ name: "data", mountPath: "/data", sizeGiB: 1 }] }).success).toBe(false);
    // Unsafe or reserved mount paths are rejected.
    for (const mountPath of ["/", "/work", "/work/sub", "/tmp", "/etc/app", "/var", "/var/run/x", "/data/", "/data/../etc", "/a b", "relative"]) {
      expect(containerDefinitionSchema.safeParse({ ...volService, volumes: [{ name: "data", mountPath, sizeGiB: 1 }] }).success, mountPath).toBe(false);
    }
    // Allowed sizes only, max 1 volume per workload, unique volume names across containers.
    expect(containerDefinitionSchema.safeParse({ ...volService, volumes: [{ name: "data", mountPath: "/data", sizeGiB: 3 }] }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({ ...volService, volumes: [{ name: "a", mountPath: "/a", sizeGiB: 1 }, { name: "b", mountPath: "/b", sizeGiB: 1 }] }).success).toBe(false);
    expect(() => parseManifest({ ...base, containers: [volService, { ...volWorker, volumes: [{ name: "data", mountPath: "/state", sizeGiB: 1 }] }] })).toThrow(/unique/i);
    // Capability check flags persistentVolumes when compute is on without volumes.
    const baseCaps = {
      jobs: true, services: true, workers: true, containerFrontend: true, persistentVolumes: false,
      appNetwork: false, rollingDeploys: false, volumeBackups: false, scalingRules: false,
      imageRegistry: false, imageBuilds: false,
    };
    expect(unsupportedComputeCapabilities(
      { frontend: { directory: "frontend" }, containers: [containerDefinitionSchema.parse(volService)] },
      baseCaps,
    )).toEqual(["persistentVolumes"]);
    expect(unsupportedComputeCapabilities(
      { frontend: { directory: "frontend" }, containers: [containerDefinitionSchema.parse(volService)] },
      { ...baseCaps, persistentVolumes: true },
    )).toEqual([]);
  });
  it("validates private app networks, worker TCP probes, acyclic dependsOn, stop policy, rolling deploys and declarative scaling rules", () => {
    const db = {
      name: "db",
      kind: "worker" as const,
      image: "postgres:16-alpine",
      egress: "none" as const,
      network: { enabled: true, ports: [{ port: 5432, protocol: "tcp" as const }] },
      stopSignal: "SIGINT" as const,
      stopGraceSeconds: 60,
      volumes: [{ name: "pgdata", mountPath: "/var/lib/postgresql/data", sizeGiB: 10 as const }],
      worker: {
        replicas: 1,
        maxReplicas: 1,
        startupProbe: { tcpPort: 5432, timeoutSeconds: 2 },
        readinessProbe: { tcpPort: 5432, timeoutSeconds: 2 },
      },
    };
    const api = {
      ...service,
      name: "api",
      network: { enabled: true, ports: [] },
      dependsOn: [{ name: "db", condition: "ready" as const }],
      service: {
        ...service.service,
        scaling: {
          minInstances: 1,
          maxInstances: 10,
          rules: [
            { type: "cpu" as const, thresholdPercent: 70, scaleUpForSeconds: 60, scaleDownCooldownSeconds: 300, stepSize: 1 },
            { type: "custom_metric" as const, metric: "pending_orders", threshold: 50 },
          ],
        },
      },
    };
    const queueWorker = {
      ...worker,
      name: "consumer",
      network: { enabled: true },
      dependsOn: [{ name: "db" }],
      worker: {
        replicas: 1,
        maxReplicas: 6,
        scaling: {
          minReplicas: 1,
          maxReplicas: 6,
          rules: [{ type: "queue_backlog" as const, queue: "emails", threshold: 100 }],
        },
      },
    };
    const parsed = parseManifest({
      ...base,
      deploy: { containerStrategy: "rolling" },
      functions: [{ name: "send-email", entrypoint: "functions/send-email.ts", access: "system" }],
      queues: [{ name: "emails", function: "send-email" }],
      observability: { metrics: [{ name: "pending_orders", type: "gauge" }] },
      containers: [db, api, queueWorker],
    });
    expect(parsed.schemaVersion).toBe(3);
    // Rejects scaling rules on volume-backed containers and open_requests on workers.
    expect(containerDefinitionSchema.safeParse({
      ...db,
      worker: { ...db.worker, scaling: { minReplicas: 1, maxReplicas: 1, rules: [{ type: "cpu", thresholdPercent: 70 }] } },
    }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({
      ...queueWorker,
      worker: { ...queueWorker.worker, scaling: { minReplicas: 1, maxReplicas: 4, rules: [{ type: "open_requests", threshold: 50 }] } },
    }).success).toBe(false);
    // Rejects cyclic dependsOn, self-dependency, and depending on a job.
    expect(() => parseManifest({
      ...base,
      containers: [
        { ...api, name: "a", service: { ...service.service }, dependsOn: [{ name: "b" }] },
        { ...api, name: "b", service: { ...service.service }, dependsOn: [{ name: "a" }] },
      ],
    })).toThrow(/acyclic/i);
    expect(() => parseManifest({
      ...base,
      containers: [{ ...api, service: { ...service.service }, dependsOn: [{ name: "batch" }] }, job],
    })).toThrow(/job/i);
    // Rejects worker probe port outside declared network.ports and privileged ports < 1024.
    expect(containerDefinitionSchema.safeParse({
      ...db,
      worker: { ...db.worker, readinessProbe: { tcpPort: 5433 } },
    }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({
      ...db,
      network: { enabled: true, ports: [{ port: 80 }] },
    }).success).toBe(false);
    // Capability checks flag appNetwork and scalingRules when off (rollingDeploys falls back to replace).
    const fullCaps = {
      jobs: true, services: true, workers: true, containerFrontend: true, persistentVolumes: true,
      appNetwork: false, rollingDeploys: false, volumeBackups: false, scalingRules: false,
      imageRegistry: false, imageBuilds: false,
    };
    if (parsed.schemaVersion === 3) {
      expect(unsupportedComputeCapabilities(parsed, fullCaps).sort()).toEqual(["appNetwork", "scalingRules"]);
      expect(unsupportedComputeCapabilities(parsed, { ...fullCaps, appNetwork: true, scalingRules: true })).toEqual([]);
    }

    // Finding #13: service with 8 private ports NOT including service.port exceeds protocol cap (9 > 8).
    const eightOtherPorts = Array.from({ length: 8 }, (_, i) => ({ port: 9001 + i, protocol: "tcp" as const }));
    expect(containerDefinitionSchema.safeParse({
      ...service,
      network: { enabled: true, ports: eightOtherPorts },
    }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({
      ...service,
      network: { enabled: true, ports: [...eightOtherPorts.slice(0, 7), { port: 8080, protocol: "tcp" as const }] },
    }).success).toBe(true);

    // Finding #6: worker with minReplicas: 0 requires a queue_backlog rule; duplicate rule types are rejected.
    expect(containerDefinitionSchema.safeParse({
      ...worker,
      worker: { scaling: { minReplicas: 0, maxReplicas: 4, rules: [{ type: "cpu", thresholdPercent: 70 }] } },
    }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({
      ...worker,
      worker: { scaling: { minReplicas: 0, maxReplicas: 4, rules: [{ type: "queue_backlog", queue: "emails", threshold: 10 }] } },
    }).success).toBe(true);
    expect(containerDefinitionSchema.safeParse({
      ...service,
      service: {
        ...service.service,
        scaling: {
          minInstances: 1,
          maxInstances: 4,
          rules: [{ type: "cpu", thresholdPercent: 70 }, { type: "cpu", thresholdPercent: 85 }],
        },
      },
    }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({
      ...worker,
      worker: {
        scaling: {
          minReplicas: 1,
          maxReplicas: 4,
          rules: [
            { type: "queue_backlog", queue: "emails", threshold: 10 },
            { type: "queue_backlog", queue: "emails", threshold: 20 },
          ],
        },
      },
    }).success).toBe(false);
    expect(containerDefinitionSchema.safeParse({
      ...worker,
      worker: {
        scaling: {
          minReplicas: 1,
          maxReplicas: 4,
          rules: [
            { type: "queue_backlog", queue: "emails", threshold: 10 },
            { type: "queue_backlog", queue: "billing", threshold: 20 },
          ],
        },
      },
    }).success).toBe(true);

    // Finding #20: dependsOn rejects minInstances: 0 services and 0-replica workers.
    expect(() => parseManifest({
      ...base,
      containers: [
        { ...service, name: "idle-svc", service: { ...service.service, scaling: { minInstances: 0, maxInstances: 2 } } },
        { ...service, name: "caller", dependsOn: [{ name: "idle-svc" }] },
      ],
    })).toThrow(/minInstances/);
    expect(() => parseManifest({
      ...base,
      containers: [
        { ...worker, name: "idle-wrk", worker: { replicas: 0, maxReplicas: 2 } },
        { ...service, name: "caller", dependsOn: [{ name: "idle-wrk" }] },
      ],
    })).toThrow(/at least 1 replica/);

    // Finding #21: stopSignal, stopGraceSeconds, dependsOn, and worker probes require appNetwork capability.
    expect(unsupportedComputeCapabilities(
      { frontend: { directory: "frontend" }, containers: [containerDefinitionSchema.parse({ ...worker, stopSignal: "SIGINT" })] },
      fullCaps,
    )).toEqual(["appNetwork"]);
    expect(unsupportedComputeCapabilities(
      { frontend: { directory: "frontend" }, containers: [containerDefinitionSchema.parse({ ...worker, stopGraceSeconds: 30 })] },
      fullCaps,
    )).toEqual(["appNetwork"]);
    expect(unsupportedComputeCapabilities(
      { frontend: { directory: "frontend" }, containers: [containerDefinitionSchema.parse({ ...worker, worker: { replicas: 1, readinessProbe: { tcpPort: 5432 } } })] },
      fullCaps,
    )).toEqual(["appNetwork"]);

    // Finding #40: custom_metric rejects counter metrics, worker.replicas must lie within scaling bounds.
    expect(() => parseManifest({
      ...base,
      observability: { metrics: [{ name: "req_total", type: "counter" }] },
      containers: [{
        ...service,
        service: {
          ...service.service,
          scaling: { minInstances: 1, maxInstances: 5, rules: [{ type: "custom_metric", metric: "req_total", threshold: 10 }] },
        },
      }],
    })).toThrow(/gauge/i);
    expect(containerDefinitionSchema.safeParse({
      ...worker,
      worker: { replicas: 5, scaling: { minReplicas: 1, maxReplicas: 3, rules: [{ type: "cpu", thresholdPercent: 70 }] } },
    }).success).toBe(false);
  });
});

describe("compute API errors and money", () => {
  it("validates full-size service bodies without a regex stack and bounds decoded bytes", () => {
    const maximumBytes = 4 * 1024 * 1024;
    expect(containerServiceRequestBodyBytes).toBe(maximumBytes);
    // The response is framed raw bytes (no Base64): its head bounds the declared length.
    expect(containerRuntimeServiceResponseSchema.safeParse({ status: 200, headers: {}, bodyBytes: 32 * 1024 * 1024 }).success).toBe(true);
    expect(containerRuntimeServiceResponseSchema.safeParse({ status: 200, headers: {}, bodyBytes: 32 * 1024 * 1024 + 1 }).success).toBe(false);
    const bytes = Buffer.alloc(maximumBytes + 1, 255);
    const bodyBase64 = bytes.subarray(0, maximumBytes).toString("base64");
    expect(containerRuntimeServiceRequestSchema.safeParse({ name: "web", path: "/", bodyBase64 }).success).toBe(true);
    const oversized = bytes.toString("base64");
    expect(oversized.length).toBe(bodyBase64.length);
    const result = containerRuntimeServiceRequestSchema.safeParse({ name: "web", path: "/", bodyBase64: oversized });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues).toEqual([expect.objectContaining({ code: "too_big", path: ["bodyBase64"], maximum: maximumBytes, message: "Decoded body exceeds 4 MiB" })]);
    const malformed = containerRuntimeServiceRequestSchema.safeParse({ name: "web", path: "/", bodyBase64: `${bodyBase64.slice(0, -1)}?` });
    expect(malformed.success).toBe(false);
    if (!malformed.success) expect(malformed.error.issues).toEqual([expect.objectContaining({ code: "custom", path: ["bodyBase64"] })]);
  });
  it("keeps service bodies canonical across alphabet, padding, length and unused bits", () => {
    for (const bodyBase64 of ["", "AA==", "AAA=", "AAAA", "/w==", "//8=", "+/8=", Buffer.from(Array.from({ length: 256 }, (_, value) => value)).toString("base64")]) {
      expect(containerRuntimeServiceRequestSchema.safeParse({ name: "web", path: "/", bodyBase64 }).success, bodyBase64).toBe(true);
    }
    for (const bodyBase64 of ["A", "AA", "AA=", "AA===", "=AAA", "AA=A", "====", "AB==", "AAB=", "AA_A", "AA-A", "AAAA\n", " AAA", "AAAé"]) {
      expect(containerRuntimeServiceRequestSchema.safeParse({ name: "web", path: "/", bodyBase64 }).success, bodyBase64).toBe(false);
    }
    expect(containerRuntimeServiceRequestSchema.safeParse({ name: "web", path: "/" }).success).toBe(true);
  });

  it("keeps every error stable and refuses unsafe detail fields", () => {
    for (const code of Object.keys(computeErrorCatalog) as (keyof typeof computeErrorCatalog)[]) {
      expect(computeErrorSchema.safeParse(classifyComputeError(code)).success).toBe(true);
    }
    const failure = classifyComputeError("COMPUTE_OUTCOME_UNKNOWN");
    expect(failure.details).toMatchObject({ retryable: false, retryScope: "observer_reconciliation", billingDisposition: "pending_evidence" });
    expect(computeErrorSchema.safeParse({ ...failure, details: { ...failure.details, hostPath: "/secret" } }).success).toBe(false);
    expect(computeErrorSchema.safeParse({ ...failure, statusCode: 500 }).success).toBe(false);
  });
  it("tells a container its credential is wrong apart from revoked authority", () => {
    // Missing, malformed or stale: the caller's to fix, by reading the file again.
    expect(classifyComputeError("COMPUTE_CAPABILITY_INVALID")).toMatchObject({
      statusCode: 401,
      details: { category: "authority", origin: "app", retryScope: "request", retryable: false, billingDisposition: "none" },
    });
    expect(isExpectedComputeError("COMPUTE_CAPABILITY_INVALID")).toBe(true);
    expect(classifyComputeError("COMPUTE_AUTHORITY_REVOKED").statusCode).toBe(403);
  });
  it("says why a waiting job has not started, from a small fixed set", () => {
    const usage = {
      quantities: { vcpuSeconds: "0", memoryGiBSeconds: "0", scratchGiBSeconds: "0" }, currency: null, grossEstimatedCostMinor: null,
      appliedCreditMinor: null, netEstimatedCostMinor: null, priceVersionIds: [], pendingEvidenceCount: 0, lastSettledAt: null,
      observedAt: "2026-11-19T12:00:00.000Z",
    };
    const execution = {
      executionId: "11111111-1111-4111-8111-111111111111", workloadName: "thumbnailer", revisionId: "22222222-2222-4222-8222-222222222222",
      environment: "production", developmentSessionId: null, state: "queued", waitReason: "host_unavailable",
      acceptedAt: "2026-11-19T12:00:00.000Z", queueDeadline: "2026-11-19T12:30:00.000Z", statusUrl: "/v1/apps/x/container-executions/y",
      attempt: 0, startedAt: null, finishedAt: null, executionDeadline: null, phaseDeadline: "2026-11-19T12:30:00.000Z", error: null,
      outputFileIds: [], completionDelivery: { state: "not_configured", attempts: 0, lastAttemptAt: null, nextAttemptAt: null, error: null }, usage,
    };
    expect(computeExecutionSchema.parse(execution).waitReason).toBe("host_unavailable");
    expect(computeExecutionSchema.parse({ ...execution, state: "running", waitReason: null }).waitReason).toBeNull();
    expect(computeExecutionSchema.safeParse({ ...execution, waitReason: "COMPUTE_NO_CAPACITY" }).success).toBe(false);
    const { waitReason: _omitted, ...withoutReason } = execution;
    expect(computeExecutionSchema.safeParse(withoutReason).success).toBe(false);
  });
  it("says another release replaced this one: a waiting job was cancelled, a stopping copy's Function call refused", () => {
    expect(classifyComputeError("COMPUTE_RELEASE_REPLACED")).toMatchObject({
      statusCode: 409,
      details: { category: "configuration", origin: "policy", phase: "admission", retryable: false, billingDisposition: "none" },
    });
    const message = classifyComputeError("COMPUTE_RELEASE_REPLACED").message;
    expect(message).toMatch(/replaced this one\. A job still waiting to start on it was cancelled/);
    expect(message).toMatch(/copy of it is stopping and can no longer call Functions/);
    // The customer's own release change: never a platform fault.
    expect(isExpectedComputeError("COMPUTE_RELEASE_REPLACED")).toBe(true);
  });
  it("tells a host that is down apart from hosts that are full, both worth a retry", () => {
    for (const code of ["COMPUTE_HOST_UNAVAILABLE", "COMPUTE_NO_CAPACITY"] as const)
      expect(classifyComputeError(code)).toMatchObject({
        statusCode: 503,
        details: { category: "capacity", origin: "platform", phase: "admission", retryable: true, billingDisposition: "none" },
      });
    expect(classifyComputeError("COMPUTE_HOST_UNAVAILABLE").message).toMatch(/No compute host is available/);
    expect(classifyComputeError("COMPUTE_NO_CAPACITY").message).toMatch(/full/);
  });
  it("tells a new release's copy to retry until it goes live, unlike revoked authority", () => {
    // Decision 19: refused before the deploy or sync switches, but retryable.
    expect(classifyComputeError("COMPUTE_NOT_LIVE")).toMatchObject({
      statusCode: 503,
      details: { category: "authority", origin: "policy", phase: "startup", retryScope: "request", retryable: true, billingDisposition: "none" },
    });
    expect(isExpectedComputeError("COMPUTE_NOT_LIVE")).toBe(true);
    expect(classifyComputeError("COMPUTE_AUTHORITY_REVOKED").details.retryable).toBe(false);
  });
  it("rejects runtime overrides and oversized inputs, normalizing file selection", () => {
    expect(computeJobSubmitRequestSchema.parse({})).toEqual({ input: {}, inputFileIds: [] });
    expect(computeJobSubmitRequestSchema.safeParse({ input: {}, image }).success).toBe(false);
    expect(computeJobSubmitRequestSchema.safeParse({ input: "x".repeat(65_536) }).success).toBe(false);
    expect(computeJobSubmitRequestSchema.safeParse({ inputFileIds: [appId, appId] }).success).toBe(false);
  });
  it("preserves request size statuses without granting replay or blaming the platform", () => {
    for (const [code, statusCode] of [["COMPUTE_REQUEST_TOO_LARGE", 413], ["COMPUTE_REQUEST_HEADERS_TOO_LARGE", 431]] as const) {
      const failure = classifyComputeError(code);
      expect(failure).toMatchObject({ statusCode, details: { origin: "app", phase: "ingress", retryable: false, retryScope: "none", billingDisposition: "confirmed_usage" } });
      expect(isExpectedComputeError(code)).toBe(true);
      expect(computeErrorSchema.parse({ ...failure, requestId: "compute-contracts-size-limit" }).requestId).toBe("compute-contracts-size-limit");
      expect(computeErrorSchema.safeParse({ ...failure, statusCode: 422 }).success).toBe(false);
    }
  });
  it("requires every precise price and fixed quantum, preserving explicit zeros", () => {
    expect(computePriceDefinitionSchema.parse(price).ratesMinorPerUnit.gib_scratch_second).toBe("0");
    for (const value of [0.004, "-1", "1e-3", "NaN", "0.0000000000001"]) expect(computePriceDefinitionSchema.safeParse({ ...price, ratesMinorPerUnit: { ...price.ratesMinorPerUnit, vcpu_second: value } }).success).toBe(false);
    expect(computePriceDefinitionSchema.safeParse({ ...price, ratesMinorPerUnit: { vcpu_second: "0" } }).success).toBe(false);
    expect(computePriceDefinitionSchema.safeParse({ ...price, quantumSeconds: 60 }).success).toBe(false);
  });
});

describe("the page a site visitor gets for a compute refusal", () => {
  it("tells the visitor plainly whether waiting helps, keeps the builder's message out, and escapes the request ID", () => {
    const paused = computeRefusalPage({ statusCode: 503, code: "COMPUTE_SERVICE_UNAVAILABLE", details: { retryable: false } }, "<id-1>");
    expect(paused).toContain('<meta name="color-scheme" content="light dark">');
    expect(paused).toContain("prefers-color-scheme:dark");
    expect(paused).toContain("<h1>This site isn't available right now</h1><p>Please try again later.</p>");
    expect(paused).toContain("COMPUTE_SERVICE_UNAVAILABLE · &#60;id-1&#62;");
    expect(paused).not.toMatch(/<script|<form|<a |http-equiv="refresh"|class="spinner"|OpenCloud|Sprout|containers get|service web/i);
    const starting = computeRefusalPage({ statusCode: 503, code: "COMPUTE_STARTING_PENDING", details: { retryable: true } }, "id-2");
    expect(starting).toContain('<meta http-equiv="refresh" content="3">');
    expect(starting).toContain('<div class="spinner" aria-hidden="true"></div>');
    expect(starting).toContain("<h1>Starting up, back in a moment</h1>");
    expect(starting).toContain("Please try again in a moment. This page will refresh automatically.");
    expect(starting).not.toMatch(/<script|<form|<a |OpenCloud|Sprout/i);
    const transient = computeRefusalPage({ statusCode: 503, code: "COMPUTE_HOST_UNAVAILABLE", details: { retryable: true } }, "id-2b");
    expect(transient).toContain('<meta http-equiv="refresh" content="3">');
    expect(transient).toContain("<h1>Back in a moment</h1>");
    const busy = computeRefusalPage({ statusCode: 429, code: "COMPUTE_CONCURRENCY_EXCEEDED", details: { retryable: true } }, "id-3");
    expect(busy).toContain("<h1>This site is busy right now</h1><p>Please try again in a moment.</p>");
    expect(busy).not.toMatch(/http-equiv="refresh"|class="spinner"/i);
  });
});

describe("authored container source builds", () => {
  const buildService = {
    name: "web",
    kind: "service" as const,
    build: {
      dockerfile: "containers/web/Dockerfile",
      args: { APP_ENV: "production" },
      timeoutSeconds: 1200,
    },
    service: { startupProbe: { path: "/ready" }, readinessProbe: { path: "/ready" } },
  };
  const pinnedDigest = `cr.example.test/apps/${appId}/web@sha256:${"a".repeat(64)}`;

  it("parses build declarations in authored manifests while keeping parseManifest strict", () => {
    const authored = parseAuthoredManifest({ ...base, frontend: { container: "web" }, containers: [buildService] });
    expect(authored.schemaVersion).toBe(3);
    if (authored.schemaVersion !== 3) return;
    expect(authored.containers?.[0]?.build).toEqual({
      dockerfile: "containers/web/Dockerfile",
      args: { APP_ENV: "production" },
      timeoutSeconds: 1200,
    });
    expect(resolvedContainerBuildContext(authored.containers![0]!.build!)).toBe("containers/web");
    expect(relativeDockerfilePathInContext(authored.containers![0]!.build!)).toBe("Dockerfile");
    expect(resolvedContainerBuildContext({ dockerfile: "Dockerfile" })).toBe(".");
    expect(relativeDockerfilePathInContext({ dockerfile: "containers/web/Dockerfile", context: "." })).toBe("containers/web/Dockerfile");

    // Stored/resolved parseManifest must continue rejecting `build`.
    expect(() => parseManifest({ ...base, frontend: { container: "web" }, containers: [buildService] })).toThrow();

    // Resolving replaces `build` with `image` and strips `build`.
    const resolved = resolveAuthoredManifest(authored, { web: pinnedDigest });
    expect(resolved.schemaVersion).toBe(3);
    if (resolved.schemaVersion !== 3) return;
    expect(resolved.containers?.[0]).toMatchObject({ name: "web", image: pinnedDigest });
    expect(resolved.containers?.[0]).not.toHaveProperty("build");
    expect(() => resolveAuthoredManifest(authored, {})).toThrow(/requires a built image digest/);
  });

  it("enforces mutual exclusion, context containment, reserved paths, and OCI-safe names", () => {
    // Both image and build
    expect(() => parseAuthoredManifest({ ...base, containers: [{ ...buildService, image }] })).toThrow(/cannot declare both/i);
    // Neither image nor build
    expect(() => parseAuthoredManifest({ ...base, containers: [{ name: "web", kind: "job", job: {} }] })).toThrow(/either image or build/i);
    // registryConnection with build
    expect(() => parseAuthoredManifest({ ...base, containers: [{ ...buildService, registryConnection: appId }] })).toThrow(/registryConnection cannot be used with build/i);
    // Dockerfile outside context
    expect(() => parseAuthoredManifest({
      ...base,
      containers: [{ ...buildService, build: { dockerfile: "containers/web/Dockerfile", context: "containers/api" } }],
    })).toThrow(/must live inside build context/i);
    // Dockerfile equal to context
    expect(() => parseAuthoredManifest({
      ...base,
      containers: [{ ...buildService, build: { dockerfile: "containers/web", context: "containers/web" } }],
    })).toThrow(/must live inside build context/i);
    // Reserved .opencloud path
    expect(() => parseAuthoredManifest({
      ...base,
      containers: [{ ...buildService, build: { dockerfile: ".opencloud/Dockerfile" } }],
    })).toThrow(/\.opencloud/);
    // Reserved oc- container name or double/trailing hyphens with build
    expect(() => parseAuthoredManifest({
      ...base,
      containers: [{ ...buildService, name: "oc-web" }],
    })).toThrow(/oc-/);
    expect(() => parseAuthoredManifest({
      ...base,
      containers: [{ ...buildService, name: "web--1" }],
    })).toThrow(/consecutive or trailing hyphens/);
    expect(() => parseAuthoredManifest({
      ...base,
      containers: [{ ...buildService, name: "web-" }],
    })).toThrow(/consecutive or trailing hyphens/);
    // Invalid timeoutSeconds
    expect(() => parseAuthoredManifest({
      ...base,
      containers: [{ ...buildService, build: { dockerfile: "containers/web/Dockerfile", timeoutSeconds: 30 } }],
    })).toThrow();
    expect(() => parseAuthoredManifest({
      ...base,
      containers: [{ ...buildService, build: { dockerfile: "containers/web/Dockerfile", timeoutSeconds: 1801 } }],
    })).toThrow();
  });

  it("omits permissions.realtime when unset so serialized manifests stay readable on Release N", () => {
    const legacyPermissions = z.object({
      functions: z.array(z.string()),
      metrics: z.array(z.string()),
    }).strict();
    const parsed = parseManifest({ ...base, containers: [service] });
    expect(parsed.schemaVersion).toBe(3);
    if (parsed.schemaVersion !== 3) return;
    const serialized = JSON.parse(JSON.stringify(parsed)) as {
      containers: Array<{ permissions: Record<string, unknown> }>;
    };
    expect(serialized.containers[0]!.permissions).not.toHaveProperty("realtime");
    expect(legacyPermissions.safeParse(serialized.containers[0]!.permissions).success).toBe(true);

    const withRealtime = parseManifest({
      ...base,
      containers: [{ ...service, permissions: { realtime: true } }],
    });
    if (withRealtime.schemaVersion !== 3) return;
    expect(withRealtime.containers![0]!.permissions.realtime).toBe(true);

    // Explicit default realtime: false and realtime: { publicAccess: "none" } normalize away
    // so stored manifests stay strictly readable by Release N parsers.
    const releaseNManifest = z.object({
      schemaVersion: z.literal(3),
      appId: z.string(),
      frontend: z.object({ directory: z.string(), spa: z.boolean() }).strict(),
      runtime: z.object({ sdk: z.object({ version: z.string() }).strict() }).strict(),
      migrations: z.array(z.unknown()),
      functions: z.array(z.unknown()),
      cron: z.array(z.unknown()),
      queues: z.array(z.unknown()),
      health: z.object({ path: z.string() }).strict(),
      secrets: z.record(z.string(), z.unknown()),
      integrations: z.record(z.string(), z.unknown()),
      containers: z.array(
        z.object({
          name: z.string(),
          kind: z.literal("service"),
          image: z.string(),
          permissions: legacyPermissions,
        }).passthrough(),
      ),
    }).strict();
    const withFalseRealtime = parseManifest({
      ...base,
      realtime: { publicAccess: "none" },
      containers: [{ ...service, permissions: { realtime: false } }],
    });
    expect("realtime" in withFalseRealtime).toBe(false);
    if (withFalseRealtime.schemaVersion !== 3) return;
    expect("realtime" in withFalseRealtime.containers![0]!.permissions).toBe(false);
    const roundTripped = JSON.parse(JSON.stringify(withFalseRealtime));
    expect(releaseNManifest.safeParse(roundTripped).success).toBe(true);
  });

  it("keeps reader tolerance for container websocket timeout fields up to 86400s", () => {
    const parsed = parseManifest({
      ...base,
      runtime: { sdk: { version: "2.10.0" } },
      containers: [{
        ...service,
        service: {
          ...service.service,
          websocketIdleTimeoutSeconds: 300,
          websocketMaxDurationSeconds: 86_400,
        },
      }],
    });
    expect(parsed.schemaVersion).toBe(3);
    if (parsed.schemaVersion !== 3) return;
    const container = parsed.containers![0]!;
    if (container.kind !== "service") return;
    expect(container.service.websocketIdleTimeoutSeconds).toBe(300);
    expect(container.service.websocketMaxDurationSeconds).toBe(86_400);
  });
});
