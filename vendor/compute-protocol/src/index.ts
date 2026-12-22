import { z } from "zod";

/** Version 1 is fail-closed. A peer must negotiate before sending any work. */
export const COMPUTE_PROTOCOL_VERSION = 1 as const;
export const computeProtocolVersionSchema = z.literal(COMPUTE_PROTOCOL_VERSION);
export const computeIdSchema = z.uuid();
export const computeNameSchema = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/);
export const computeSha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
/** Integers remain lossless across JSON, JavaScript and PostgreSQL. */
export const computeIntegerSchema = z.string().regex(/^(0|[1-9][0-9]{0,29})$/);
export const computeTimestampSchema = z.iso.datetime({ offset: true });
export const computeKindSchema = z.enum(["job", "service", "worker"]);
/** Legacy ingress protocol 1 (numeric concurrency 1..1,000 only). */
export const COMPUTE_INGRESS_PROTOCOL = 1 as const;
/** Ingress protocol 2 adds nullable and expanded (1..10,000) per-instance concurrency in route tables and route grants. */
export const COMPUTE_INGRESS_PROTOCOL_V2 = 2 as const;
/** Ingress protocol 3 adds WebSocket-specific idle timeout and up-to-24h max duration in signed route intents. */
export const COMPUTE_INGRESS_PROTOCOL_V3 = 3 as const;
/** Ingress protocol versions spoken by current gateways, workers, and Control. */
export const COMPUTE_SUPPORTED_INGRESS_PROTOCOLS = Object.freeze([
  COMPUTE_INGRESS_PROTOCOL,
  COMPUTE_INGRESS_PROTOCOL_V2,
  COMPUTE_INGRESS_PROTOCOL_V3,
] as const);
export const computeIngressProtocolSchema = z.number().int().min(1).max(1_000);
/** Maximum explicit per-instance HTTP request concurrency (`null` means unlimited, bounded by the host). */
export const COMPUTE_MAX_SERVICE_CONCURRENCY = 10_000 as const;
/** Maximum per-instance concurrency accepted by older workers before `capabilities.unlimitedServiceConcurrency`. */
export const COMPUTE_LEGACY_MAX_LAUNCH_CONCURRENCY = 100 as const;
/** Maximum per-instance concurrency accepted by ingress protocol 1 gateways and workers. */
export const COMPUTE_LEGACY_MAX_INGRESS_CONCURRENCY = 1_000 as const;
export const computeServiceConcurrencySchema = z.number().int().min(1).max(COMPUTE_MAX_SERVICE_CONCURRENCY).nullable();
/** True for concurrency values older workers accept on launch (1..100). */
export function isLegacyLaunchConcurrency(concurrency: number | null): boolean {
  return concurrency !== null && concurrency >= 1 && concurrency <= COMPUTE_LEGACY_MAX_LAUNCH_CONCURRENCY;
}
/** True for concurrency values ingress protocol 1 gateways and workers accept (1..1,000). */
export function isLegacyIngressConcurrency(concurrency: number | null): boolean {
  return concurrency !== null && concurrency >= 1 && concurrency <= COMPUTE_LEGACY_MAX_INGRESS_CONCURRENCY;
}
/** Minimum ingress protocol version required for a revision or route grant carrying `concurrency`. */
export function requiredIngressProtocolForConcurrency(concurrency: number | null): 1 | 2 {
  return isLegacyIngressConcurrency(concurrency) ? COMPUTE_INGRESS_PROTOCOL : COMPUTE_INGRESS_PROTOCOL_V2;
}
/** Highest ingress protocol shared by gateway and copy that satisfies `concurrency` and `minimumProtocol`, or null if incompatible. */
export function negotiatedCopyIngressProtocol(
  copyProtocols: readonly number[],
  concurrency: number | null,
  gatewayProtocols: readonly number[] = COMPUTE_SUPPORTED_INGRESS_PROTOCOLS,
  minimumProtocol = 1,
): number | null {
  const minimum = Math.max(requiredIngressProtocolForConcurrency(concurrency), minimumProtocol);
  let best: number | null = null;
  for (const version of gatewayProtocols) {
    if (version >= minimum && copyProtocols.includes(version) && (best === null || version > best)) best = version;
  }
  return best;
}
export const computeEnvironmentSchema = z.enum(["production", "development"]);
/**
 * Container sizes come in quarter steps (capacity PRD R6): 0.25–8 vCPU and
 * 256 MiB–32 GiB of memory, each in steps of a quarter; scratch is one of the
 * listed sizes. Quarters are exact binary fractions, so the arithmetic on them
 * stays exact.
 */
export const COMPUTE_SCRATCH_MIB_SIZES = [256, 1024, 2048, 5120, 10240, 20480] as const;
export const computeResourceAllocationSchema = z
  .object({
    vcpu: z.number().min(0.25).max(8).multipleOf(0.25),
    memoryMib: z.number().int().min(256).max(32768).multipleOf(256),
    scratchMib: z.union(COMPUTE_SCRATCH_MIB_SIZES.map((size) => z.literal(size))),
  })
  .strict();
export type ComputeResourceAllocation = z.infer<typeof computeResourceAllocationSchema>;

const WHOLE_VCPU = new Set([1, 2, 4, 8]);
const WHOLE_MEMORY_MIB = new Set([1024, 2048, 4096, 8192, 16384, 32768]);
const WHOLE_SCRATCH_MIB = new Set([1024, 2048, 5120, 10240, 20480]);
/**
 * True for the sizes every worker has always accepted (1/2/4/8 vCPU, 1–32 GiB
 * in doublings, 1/2/5/10/20 GiB scratch). Any other size goes only to hosts
 * that advertise `capabilities.fractionalSizes` (capacity PRD R6 rollout).
 */
export function isWholeComputeAllocation(allocation: ComputeResourceAllocation): boolean {
  return (
    WHOLE_VCPU.has(allocation.vcpu) &&
    WHOLE_MEMORY_MIB.has(allocation.memoryMib) &&
    WHOLE_SCRATCH_MIB.has(allocation.scratchMib)
  );
}

export const computeEnvironmentBindingSchema = z.discriminatedUnion("environment", [
  z.object({ environment: z.literal("production"), developmentSessionId: z.null() }).strict(),
  z.object({ environment: z.literal("development"), developmentSessionId: computeIdSchema }).strict(),
]);
const bindingFields = {
  installationId: computeIdSchema,
  workerId: computeIdSchema,
  workerBootId: computeIdSchema,
  appId: computeIdSchema,
  revisionId: computeIdSchema,
  instanceId: computeIdSchema,
  generation: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  policyVersion: z.literal(1),
  launchId: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/),
};
export const computeInstanceBindingSchema = z.discriminatedUnion("environment", [
  computeEnvironmentBindingSchema.options[0].extend(bindingFields).strict(),
  computeEnvironmentBindingSchema.options[1].extend(bindingFields).strict(),
]);
export type ComputeInstanceBinding = z.infer<typeof computeInstanceBindingSchema>;

const noNul = z.string().refine((value) => !value.includes("\0"), "NUL is forbidden");
export const computeCommandSchema = z
  .array(
    noNul
      .max(4_096)
      .refine((value) => new TextEncoder().encode(value).length <= 4_096, "Argument exceeds 4096 UTF-8 bytes"),
  )
  .max(128);
export const computeEnvironmentNameSchema = z.string().regex(/^[A-Z][A-Z0-9_]{0,127}$/);
export const computeEnvironmentValuesSchema = z
  .record(computeEnvironmentNameSchema, noNul.max(65_536))
  .refine((value) => Object.keys(value).length <= 192, "At most 192 environment entries");
export const computeApplicationPathSchema = z
  .string()
  .min(1)
  .max(2_048)
  .refine((value) => {
    if (!value.startsWith("/") || value.startsWith("//") || /[\\?#\u0000-\u001f\u007f]/.test(value)) return false;
    try {
      return value.split("/").every((part) => {
        const decoded = decodeURIComponent(part);
        return decoded !== "." && decoded !== ".." && !/[\\/\u0000-\u001f\u007f]/.test(decoded);
      });
    } catch {
      return false;
    }
  }, "Expected an absolute application path without traversal, query or fragment");
export const computeProbeSchema = z
  .object({
    path: computeApplicationPathSchema,
    timeoutSeconds: z.number().int().min(1).max(5).default(2),
  })
  .strict();
export const computeHttpPortProbeSchema = z
  .object({
    path: computeApplicationPathSchema,
    port: z.number().int().min(1024).max(65_535),
    timeoutSeconds: z.number().int().min(1).max(5).default(2),
  })
  .strict();
export const computeTcpProbeSchema = z
  .object({
    tcpPort: z.number().int().min(1024).max(65_535),
    timeoutSeconds: z.number().int().min(1).max(5).default(2),
  })
  .strict();
export const computeWorkerProbeSchema = z.union([computeHttpPortProbeSchema, computeTcpProbeSchema]);
export type ComputeWorkerProbe = z.infer<typeof computeWorkerProbeSchema>;
export const computeStopSignalSchema = z.enum(["SIGTERM", "SIGINT", "SIGQUIT"]);
export type ComputeStopSignal = z.infer<typeof computeStopSignalSchema>;
export const computeStopGraceSecondsSchema = z.number().int().min(10).max(120);
export const computePrivatePortSchema = z
  .object({
    port: z.number().int().min(1024).max(65_535),
    protocol: z.enum(["tcp", "udp"]).default("tcp"),
  })
  .strict();
export type ComputePrivatePort = z.infer<typeof computePrivatePortSchema>;
export const computeAppNetworkScopeIdSchema = z.string().regex(/^[a-f0-9]{16}$/);
export const computeAppNetworkSchema = z
  .object({
    scopeId: computeAppNetworkScopeIdSchema,
    ports: z.array(computePrivatePortSchema).max(8).default([]),
  })
  .strict();
export type ComputeAppNetwork = z.infer<typeof computeAppNetworkSchema>;
const UUID_SCOPE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
/** Pure browser-safe FIPS 180-4 SHA-256 hex digest (zero Node built-ins). */
function sha256HexUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(paddedLen);
  data.set(bytes);
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15]! >>> 7) | (w[i - 15]! << 25)) ^ ((w[i - 15]! >>> 18) | (w[i - 15]! << 14)) ^ (w[i - 15]! >>> 3);
      const s1 = ((w[i - 2]! >>> 17) | (w[i - 2]! << 15)) ^ ((w[i - 2]! >>> 19) | (w[i - 2]! << 13)) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, "0")).join("");
}
/** Fail-closed deterministic private app network scope identifier. */
export function deriveComputeAppNetworkScopeId(input: {
  installationId: string;
  appId: string;
  environment: "production" | "development";
  developmentSessionId: string | null;
}): string {
  if (typeof input.installationId !== "string" || !UUID_SCOPE_RE.test(input.installationId)) {
    throw new Error("App network scope requires a valid UUID installationId");
  }
  if (typeof input.appId !== "string" || !UUID_SCOPE_RE.test(input.appId)) {
    throw new Error("App network scope requires a valid UUID appId");
  }
  if (input.environment === "production") {
    if (input.developmentSessionId !== null) {
      throw new Error("Production app network scope cannot carry a developmentSessionId");
    }
  } else if (typeof input.developmentSessionId !== "string" || !UUID_SCOPE_RE.test(input.developmentSessionId)) {
    throw new Error("Development app network scope requires a valid UUID developmentSessionId");
  }
  const key =
    input.environment === "production"
      ? `${input.installationId}:${input.appId}:production`
      : `${input.installationId}:${input.appId}:development:${input.developmentSessionId}`;
  return sha256HexUtf8(key).slice(0, 16);
}
export const computeImageReferenceSchema = z
  .string()
  .min(1)
  .max(512)
  .regex(
    /^(?:(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::[0-9]{1,5})?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}|@sha256:[a-f0-9]{64})?$/,
    "Expected a container image reference, without a URL scheme or credentials",
  );
export const computePinnedImageSchema = computeImageReferenceSchema.refine(
  (value) => /@sha256:[a-f0-9]{64}$/.test(value),
  "Launches require an immutable sha256 image reference",
);
export const computeBoundedJsonSchema = z
  .json()
  .refine((value) => new TextEncoder().encode(JSON.stringify(value)).length <= 65_536, "JSON input exceeds 64 KiB");

/**
 * A container keeps running on its last lease while the control plane can't
 * renew it, as during a platform update, then stops: SIGTERM at expiry and
 * SIGKILL at the kill deadline. Funding covers the whole lease plus that grace.
 */
export const COMPUTE_LEASE_MILLISECONDS = 300_000;
export const COMPUTE_STOP_GRACE_MILLISECONDS = 10_000;
export const COMPUTE_MAX_STOP_GRACE_MILLISECONDS = 120_000;
export const COMPUTE_FUNDING_MILLISECONDS = COMPUTE_LEASE_MILLISECONDS + COMPUTE_STOP_GRACE_MILLISECONDS + 5_000;
export const COMPUTE_MAX_FUNDING_MILLISECONDS =
  COMPUTE_LEASE_MILLISECONDS + COMPUTE_MAX_STOP_GRACE_MILLISECONDS + 5_000;
/**
 * A running instance reports cumulative usage at most this often, and again on
 * every state change (start, stop). The charge is allocation × time, so a
 * finer cadence adds rows, not accuracy; live cost estimates lag by up to this.
 */
export const COMPUTE_USAGE_SAMPLE_MILLISECONDS = 60_000;
/** The signature covers this lease AND the complete instance binding. */
export const computeLeaseSchema = z
  .object({
    leaseId: computeIdSchema,
    leaseSequence: computeIntegerSchema,
    issuedAt: computeTimestampSchema,
    expiresAt: computeTimestampSchema,
    killAfter: computeTimestampSchema,
    fundedUntil: computeTimestampSchema,
    /** Explicit stop grace (10..120s) when a stateful workload opts past the 10s default. */
    stopGraceSeconds: computeStopGraceSecondsSchema.optional(),
    signature: z.string().min(32).max(4_096),
  })
  .strict()
  .superRefine((lease, context) => {
    const issued = Date.parse(lease.issuedAt),
      expires = Date.parse(lease.expiresAt);
    const kill = Date.parse(lease.killAfter),
      funded = Date.parse(lease.fundedUntil);
    const maxGraceMs =
      lease.stopGraceSeconds === undefined ? COMPUTE_STOP_GRACE_MILLISECONDS : lease.stopGraceSeconds * 1_000;
    const maxFundingMs =
      lease.stopGraceSeconds === undefined
        ? COMPUTE_FUNDING_MILLISECONDS
        : COMPUTE_LEASE_MILLISECONDS + maxGraceMs + 5_000;
    if (expires <= issued || expires - issued > COMPUTE_LEASE_MILLISECONDS)
      context.addIssue({ code: "custom", path: ["expiresAt"], message: "Lease must last at most 5 minutes" });
    if (kill < expires || kill - expires > maxGraceMs)
      context.addIssue({
        code: "custom",
        path: ["killAfter"],
        message: `Kill deadline must be within ${maxGraceMs / 1_000} seconds of expiry`,
      });
    if (funded < kill || funded - issued > maxFundingMs || funded - issued > COMPUTE_MAX_FUNDING_MILLISECONDS)
      context.addIssue({
        code: "custom",
        path: ["fundedUntil"],
        message: "Funding must cover termination within the signed funding horizon",
      });
  });
export type ComputeLease = z.infer<typeof computeLeaseSchema>;
/** Signature covers the complete binding plus allowance. It cannot outlive a live execution lease.
 * External bytes aggregate upload/download, excluding Files/image transfer. */
export const computeNetworkAllowanceSchema = z
  .object({
    allowanceId: computeIdSchema,
    bytes: computeIntegerSchema,
    expiresAt: computeTimestampSchema,
    throughputMbitPerSecond: z.number().int().min(1).max(100),
    signature: z.string().min(32).max(4_096),
  })
  .strict();
export const computeOutputPolicySchema = z
  .object({
    directory: z
      .string()
      .min(7)
      .max(240)
      .refine(
        (value) =>
          value.startsWith("/work/") &&
          value !== "/work/inputs" &&
          !value.startsWith("/work/inputs/") &&
          value
            .split("/")
            .slice(1)
            .every((part) => part !== "" && part !== "." && part !== "..") &&
          !/[\\%\u0000-\u001f\u007f]/.test(value),
        "Outputs must be a safe subtree of /work outside inputs",
      ),
    maxFiles: z.number().int().min(1).max(16),
    maxTotalGiB: z.number().int().min(1).max(10),
  })
  .strict();
export const computeInputGrantSchema = z
  .object({
    fileId: computeIdSchema,
    contentGeneration: computeIntegerSchema.refine((value) => value !== "0", "Content generation must be positive"),
    transferId: computeIdSchema,
    sizeBytes: computeIntegerSchema,
    sha256: computeSha256Schema,
    name: z
      .string()
      .min(1)
      .max(255)
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value))
      .optional(),
    contentType: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => !/[\r\n\0]/.test(value))
      .optional(),
    // No per-file token: the worker fetches each input over its mTLS lane by
    // binding, execution, current lease and transferId (POST /v1/files/input).
  })
  .strict();
export const COMPUTE_VOLUME_RESERVED_MOUNT_ROOTS = Object.freeze([
  "/bin",
  "/boot",
  "/dev",
  "/etc",
  "/lib",
  "/lib64",
  "/opencloud",
  "/proc",
  "/root",
  "/run",
  "/sbin",
  "/sys",
  "/tmp",
  "/usr",
  "/work",
  "/var/run",
  "/var/lock",
  "/var/tmp",
] as const);
export {
  createTarVolumePathScanner,
  imageVolumeAncestorPrefixes,
  type TarVolumePathScanner,
  type TarVolumeScanResult,
} from "./tar-volume-scanner.js";
export const COMPUTE_MAX_IMAGE_VOLUMES = 16;
/** Image `VOLUME` targets already covered by fixed platform mounts (`/tmp`, `/run` tmpfs and `/work` scratch). */
export const COMPUTE_PLATFORM_COVERED_IMAGE_VOLUMES = Object.freeze(["/tmp", "/run", "/work"] as const);
const PLATFORM_COVERED_IMAGE_VOLUME_SET = new Set<string>(COMPUTE_PLATFORM_COVERED_IMAGE_VOLUMES);
const IMAGE_VOLUME_PATH_PATTERN = /^\/[A-Za-z0-9._+-]+(?:\/[A-Za-z0-9._+-]+)*$/;

export const computeImageVolumePathSchema = z
  .string()
  .min(2)
  .max(240)
  .regex(IMAGE_VOLUME_PATH_PATTERN, "Image volume path must be a normalized absolute POSIX path")
  .refine(
    (value) => value.split("/").slice(1).every((segment) => segment !== "." && segment !== ".."),
    "Image volume path must not contain relative segments",
  )
  .refine(
    (value) =>
      PLATFORM_COVERED_IMAGE_VOLUME_SET.has(value) ||
      (value !== "/var" &&
        COMPUTE_VOLUME_RESERVED_MOUNT_ROOTS.every((root) => value !== root && !value.startsWith(`${root}/`))),
    "Image volume path targets a reserved system or runtime directory",
  );
export const computeImageVolumePathsSchema = z.array(computeImageVolumePathSchema).max(COMPUTE_MAX_IMAGE_VOLUMES);

function compareMountPathsByDepth(a: string, b: string): number {
  const depthDiff = a.split("/").length - b.split("/").length;
  return depthDiff !== 0 ? depthDiff : a.localeCompare(b);
}

function isPlainEmptyObject(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value as Record<string, unknown>).length === 0
  );
}

/**
 * Validates and canonicalizes OCI/Docker image `config.Volumes` entries.
 * Enforces the OCI empty-object value shape (`{}`) and permits bounded non-reserved POSIX paths
 * (plus exact platform-mounted `/tmp`, `/run`, `/work`), allowing a single trailing slash
 * (matching Moby `path.Clean`) while rejecting reserved system roots, relative segments,
 * duplicate slashes, control characters, malformed values, and excessive counts.
 */
export function normalizeImageVolumePaths(
  volumes: unknown,
): { readonly ok: true; readonly paths: readonly string[] } | { readonly ok: false; readonly reason: string } {
  if (volumes === undefined || volumes === null) {
    return { ok: true, paths: [] };
  }
  if (typeof volumes !== "object" || Array.isArray(volumes) || Object.getPrototypeOf(volumes) !== Object.prototype) {
    return { ok: false, reason: "invalid_type" };
  }
  const entries = Object.entries(volumes as Record<string, unknown>);
  if (entries.length > COMPUTE_MAX_IMAGE_VOLUMES) {
    return { ok: false, reason: "too_many_volumes" };
  }
  const normalized = new Set<string>();
  for (const [raw, val] of entries) {
    if (!isPlainEmptyObject(val)) {
      return { ok: false, reason: "invalid_value" };
    }
    if (
      typeof raw !== "string" ||
      raw.length < 2 ||
      raw.length > 241 ||
      raw.includes("//") ||
      raw.includes("\\") ||
      /[\u0000-\u001f\u007f]/.test(raw)
    ) {
      return { ok: false, reason: "invalid_path" };
    }
    const candidate = raw.endsWith("/") ? raw.slice(0, -1) : raw;
    if (
      candidate.length < 2 ||
      candidate.length > 240 ||
      !IMAGE_VOLUME_PATH_PATTERN.test(candidate) ||
      candidate.split("/").slice(1).some((segment) => segment === "." || segment === "..")
    ) {
      return { ok: false, reason: "invalid_path" };
    }
    if (!PLATFORM_COVERED_IMAGE_VOLUME_SET.has(candidate)) {
      if (
        candidate === "/var" ||
        COMPUTE_VOLUME_RESERVED_MOUNT_ROOTS.some(
          (root) => candidate === root || candidate.startsWith(`${root}/`),
        )
      ) {
        return { ok: false, reason: "reserved_path" };
      }
    }
    normalized.add(candidate);
  }
  return { ok: true, paths: [...normalized].sort(compareMountPathsByDepth) };
}

/**
 * Resolves which validated image `VOLUME` targets require scratch-backed ephemeral bind mounts
 * so Docker never provisions unquota'd anonymous volumes or runs root `copyData` copy-up.
 * Rejects any uncovered image `VOLUME` nested strictly inside a declared persistent volume.
 */
export function computeImageEphemeralVolumePaths(
  imageVolumePaths: readonly string[],
  persistentMountPaths: readonly string[],
):
  | { readonly ok: true; readonly ephemeralPaths: readonly string[] }
  | { readonly ok: false; readonly conflictingPath: string; readonly persistentPath: string } {
  const persistentSet = new Set(persistentMountPaths);
  const ephemeral = new Set<string>();
  for (const volumePath of imageVolumePaths) {
    if (PLATFORM_COVERED_IMAGE_VOLUME_SET.has(volumePath) || persistentSet.has(volumePath)) {
      continue;
    }
    for (const persistentPath of persistentMountPaths) {
      if (volumePath.startsWith(`${persistentPath}/`)) {
        return { ok: false, conflictingPath: volumePath, persistentPath };
      }
    }
    ephemeral.add(volumePath);
  }
  return { ok: true, ephemeralPaths: [...ephemeral].sort(compareMountPathsByDepth) };
}
export const computeVolumeSizeGiBSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(5),
  z.literal(10),
  z.literal(20),
  z.literal(50),
]);
export type ComputeVolumeSizeGiB = z.infer<typeof computeVolumeSizeGiBSchema>;
export const computeVolumeSizeMibSchema = z.union([
  z.literal(1024),
  z.literal(2048),
  z.literal(5120),
  z.literal(10240),
  z.literal(20480),
  z.literal(51200),
]);
export type ComputeVolumeSizeMib = z.infer<typeof computeVolumeSizeMibSchema>;
export const computeVolumeMountPathSchema = z
  .string()
  .min(2)
  .max(240)
  .regex(
    /^\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/,
    "Mount path must be a normalized absolute POSIX path without spaces or trailing slash",
  )
  .refine(
    (value) => value.split("/").slice(1).every((segment) => segment !== "." && segment !== ".."),
    "Mount path must not contain relative segments",
  )
  .refine(
    (value) =>
      value !== "/var" &&
      COMPUTE_VOLUME_RESERVED_MOUNT_ROOTS.every((root) => value !== root && !value.startsWith(`${root}/`)),
    "Mount path targets a reserved system or runtime directory",
  );
export function volumeMaxInodes(sizeGiB: number): number {
  return Math.min(2_000_000, sizeGiB * 131_072);
}
export const computeVolumeMountSchema = z
  .object({
    volumeId: computeIdSchema,
    mountPath: computeVolumeMountPathSchema,
    sizeMib: computeVolumeSizeMibSchema,
    maxInodes: z.number().int().min(65_536).max(2_000_000),
    expect: z.enum(["create", "existing"]),
  })
  .strict();
export type ComputeVolumeMount = z.infer<typeof computeVolumeMountSchema>;

export const computeRegistryAuthorizationSchema = z
  .object({
    registryHost: z
      .string()
      .min(1)
      .max(253)
      .regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/),
    username: z.string().min(1).max(1_024),
    password: z.string().min(1).max(16_384),
  })
  .strict();
export type ComputeRegistryAuthorization = z.infer<typeof computeRegistryAuthorizationSchema>;
export const computeVerifiedImageReceiptSchema = z
  .object({
    compressedBytes: computeIntegerSchema.refine(
      (value) => /^(0|[1-9][0-9]*)$/.test(value) && BigInt(value) <= 5n * 1_073_741_824n,
    ),
    unpackedBytes: computeIntegerSchema.refine(
      (value) => /^(0|[1-9][0-9]*)$/.test(value) && BigInt(value) <= 10n * 1_073_741_824n,
    ),
    os: z.literal("linux"),
    architecture: z.literal("amd64"),
    /** Normalized non-reserved image `VOLUME` paths retained from verification; omitted when empty. */
    imageVolumes: computeImageVolumePathsSchema.optional(),
  })
  .strict();
export type ComputeVerifiedImageReceipt = z.infer<typeof computeVerifiedImageReceiptSchema>;
export const computeLaunchRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    binding: computeInstanceBindingSchema,
    workloadName: computeNameSchema,
    kind: computeKindSchema,
    imageDigest: computePinnedImageSchema,
    allocation: computeResourceAllocationSchema,
    allocationHash: computeSha256Schema,
    command: computeCommandSchema.optional(),
    args: computeCommandSchema.optional(),
    /** Resolved values travel only over the authenticated worker channel. Never log them. */
    env: computeEnvironmentValuesSchema.default({}),
    /**
     * The `env` entries that carry resolved secrets, each with its immutable
     * secret version (a development session's generated value names its
     * secret instead). The launch identity names these versions in place of
     * the values, so no stored digest can be used to guess a secret.
     */
    secretVersions: z
      .record(computeEnvironmentNameSchema, z.string().min(1).max(200))
      .refine((value) => Object.keys(value).length <= 192, "At most 192 secret entries")
      .optional(),
    egress: z.enum(["internet-http", "none"]),
    startupTimeoutSeconds: z.number().int().min(1).max(300),
    lease: computeLeaseSchema,
    networkAllowance: computeNetworkAllowanceSchema,
    executionDeadline: computeTimestampSchema.nullable(),
    /** First process start anchors this duration. Retries retain the original absolute deadline. */
    executionTimeoutSeconds: z.number().int().min(1).max(86_400).nullable(),
    executionId: computeIdSchema.nullable(),
    attempt: z.number().int().min(1).max(5).nullable(),
    replicaSlot: z.number().int().min(0).max(19).nullable(),
    input: computeBoundedJsonSchema.optional(),
    inputs: z.array(computeInputGrantSchema).max(16).default([]),
    outputs: computeOutputPolicySchema.optional(),
    volumes: z.array(computeVolumeMountSchema).min(1).max(1).optional(),
    appNetwork: computeAppNetworkSchema.optional(),
    stopSignal: computeStopSignalSchema.optional(),
    stopGraceSeconds: computeStopGraceSecondsSchema.optional(),
    workerProbes: z
      .object({
        startupProbe: computeWorkerProbeSchema.optional(),
        readinessProbe: computeWorkerProbeSchema.optional(),
        livenessProbe: computeWorkerProbeSchema.optional(),
      })
      .strict()
      .optional(),
    service: z
      .object({
        port: z.number().int().min(1024).max(65_535),
        concurrency: computeServiceConcurrencySchema,
        startupProbe: computeProbeSchema,
        readinessProbe: computeProbeSchema,
        livenessProbe: computeProbeSchema.optional(),
      })
      .strict()
      .optional(),
    /** Opaque instance-scoped capability; never an owner credential. */
    capabilityToken: z.string().min(32).max(8_192).optional(),
    /** Short-lived repo-scoped pull credential for customer/B2-retained registry images (never hashed into launch identity). */
    imageRegistryAuthorization: computeRegistryAuthorizationSchema.optional(),
    /** Control-supplied verified receipt for customer/B2-retained registry images (never hashed into launch identity). */
    imageVerifiedReceipt: computeVerifiedImageReceiptSchema.optional(),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.kind === "job") {
      if (request.executionId === null || request.attempt === null || request.replicaSlot !== null)
        context.addIssue({ code: "custom", message: "Jobs require an execution and attempt, without a replica slot" });
      if (request.executionTimeoutSeconds === null)
        context.addIssue({
          code: "custom",
          path: ["executionTimeoutSeconds"],
          message: "Jobs require a locally enforced execution duration",
        });
      if (request.attempt !== null && request.attempt > 1 && request.executionDeadline === null)
        context.addIssue({
          code: "custom",
          path: ["executionDeadline"],
          message: "Retries retain the original first-start deadline",
        });
      if (request.volumes?.length)
        context.addIssue({
          code: "custom",
          path: ["volumes"],
          message: "Jobs cannot mount persistent volumes",
        });
    } else if (
      request.executionId !== null ||
      request.attempt !== null ||
      request.replicaSlot === null ||
      request.input !== undefined ||
      request.inputs.length ||
      request.outputs
    ) {
      context.addIssue({
        code: "custom",
        message: "Steady instances require a replica slot and cannot carry job input or outputs",
      });
    }
    if (request.volumes?.length && request.replicaSlot !== 0)
      context.addIssue({
        code: "custom",
        path: ["replicaSlot"],
        message: "Volume-backed instances require replicaSlot 0",
      });
    if (request.kind !== "job" && (request.executionTimeoutSeconds !== null || request.executionDeadline !== null))
      context.addIssue({ code: "custom", message: "Steady instances cannot carry job execution deadlines" });
    if ((request.kind === "service") !== (request.service !== undefined))
      context.addIssue({ code: "custom", path: ["service"], message: "Only services require an HTTP policy" });
    if (request.workerProbes && request.kind !== "worker")
      context.addIssue({ code: "custom", path: ["workerProbes"], message: "Only workers accept workerProbes" });
    if (request.kind === "job" && request.appNetwork?.ports.length)
      context.addIssue({ code: "custom", path: ["appNetwork", "ports"], message: "Jobs cannot expose private ports" });
    if (request.kind === "job" && (request.stopSignal !== undefined || request.stopGraceSeconds !== undefined))
      context.addIssue({ code: "custom", path: ["stopSignal"], message: "Jobs cannot customize stop policy" });
    if (request.appNetwork) {
      const seenPorts = new Set<string>();
      for (const [index, entry] of request.appNetwork.ports.entries()) {
        const key = `${entry.protocol}:${entry.port}`;
        if (seenPorts.has(key)) {
          context.addIssue({
            code: "custom",
            path: ["appNetwork", "ports", index],
            message: "Private app network ports must be unique",
          });
        }
        seenPorts.add(key);
      }
    }
    if (request.workerProbes) {
      const declaredTcpPorts = new Set(
        (request.appNetwork?.ports ?? []).filter((entry) => entry.protocol === "tcp").map((entry) => entry.port),
      );
      const probeEntries = [
        ["startupProbe", request.workerProbes.startupProbe],
        ["readinessProbe", request.workerProbes.readinessProbe],
        ["livenessProbe", request.workerProbes.livenessProbe],
      ] as const;
      const distinctPorts = new Set<number>();
      for (const [name, probe] of probeEntries) {
        if (!probe) continue;
        const port = "tcpPort" in probe ? probe.tcpPort : probe.port;
        distinctPorts.add(port);
        if (request.appNetwork && !declaredTcpPorts.has(port)) {
          context.addIssue({
            code: "custom",
            path: ["workerProbes", name],
            message: "Worker probe port must match a declared private TCP port",
          });
        }
      }
      if (distinctPorts.size > 1) {
        context.addIssue({
          code: "custom",
          path: ["workerProbes"],
          message: "Worker probes must target a single TCP port",
        });
      }
    }
    if (Object.keys(request.secretVersions ?? {}).some((name) => !(name in request.env)))
      context.addIssue({ code: "custom", path: ["secretVersions"], message: "A secret version names a missing entry" });
    if (
      new TextEncoder().encode(JSON.stringify({ command: request.command, args: request.args, env: request.env }))
        .length > 65_536
    )
      context.addIssue({ code: "custom", path: ["env"], message: "Runtime configuration exceeds 64 KiB" });
  });
export type ComputeLaunchRequest = z.infer<typeof computeLaunchRequestSchema>;

/** Exact legacy launch-identity bytes, not signature canonicalization. Owners SHA256
 * this payload; Control stores the digest and the worker journals it. A secret
 * appears in it only as its version (`secretVersions`), never its value; a
 * launch without secrets keeps its legacy bytes. */
export function computeLaunchIdentityPayload(raw: unknown): string {
  const {
    lease,
    networkAllowance,
    capabilityToken,
    imageRegistryAuthorization,
    imageVerifiedReceipt,
    inputs,
    secretVersions,
    ...configuration
  } = computeLaunchRequestSchema.parse(raw);
  const secrets = Object.keys(secretVersions ?? {}).sort();
  if (!secrets.length) return JSON.stringify({ ...configuration, inputs });
  const env = Object.fromEntries(Object.entries(configuration.env).filter(([name]) => !secrets.includes(name)));
  return JSON.stringify({
    ...configuration,
    env,
    secretVersions: Object.fromEntries(secrets.map((name) => [name, secretVersions![name]!])),
    inputs,
  });
}

export const computeInstanceStateSchema = z.enum([
  "preparing",
  "starting",
  "running",
  "ready",
  "unready",
  "draining",
  "stopping",
  "stopped",
  "failed",
  "lost",
]);
/** Trusted Runtime/watchdog evidence; never derived from tenant log content. */
export const computeTerminationReasonSchema = z.enum(["timeout", "lease_expired", "startup_timeout", "liveness"]);
export type ComputeTerminationReason = z.infer<typeof computeTerminationReasonSchema>;
/** Safe catalog codes from trusted preparation, never remote text or tenant output. */
export const computePreparationErrorCodeSchema = z.enum([
  "COMPUTE_UNSUPPORTED_IMAGE",
  "COMPUTE_IMAGE_TOO_LARGE",
  "COMPUTE_IMAGE_NOT_FOUND",
  "COMPUTE_IMAGE_ACCESS_DENIED",
  "COMPUTE_IMAGE_PULL_FAILED",
  "COMPUTE_INPUT_UNAVAILABLE",
  "COMPUTE_INPUT_TRANSFER_FAILED",
  "COMPUTE_NO_CAPACITY",
  "COMPUTE_RUNTIME_UNAVAILABLE",
]);
export type ComputePreparationErrorCode = z.infer<typeof computePreparationErrorCodeSchema>;
export const computePreparationErrorReasonSchema = z.enum(["volume_missing"]);
export type ComputePreparationErrorReason = z.infer<typeof computePreparationErrorReasonSchema>;
/** Whose limit an out-of-memory kill came from, when it was the platform's
 * fault: "pool" when the compute host's shared memory ceiling ran out while the
 * container was within its own limit, "host" when the host itself ran out and
 * its own out-of-memory killer chose the container. Absent for the container's
 * own limit. */
export const computeOomCauseSchema = z.enum(["pool", "host"]);
export type ComputeOomCause = z.infer<typeof computeOomCauseSchema>;
export const computeInspectionSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    binding: computeInstanceBindingSchema,
    state: computeInstanceStateSchema,
    observedAt: computeTimestampSchema,
    processStartedAt: computeTimestampSchema.nullable(),
    processStoppedAt: computeTimestampSchema.nullable(),
    exitCode: z.number().int().min(0).max(255).nullable(),
    signal: z
      .string()
      .regex(/^SIG[A-Z0-9]{1,20}$/)
      .nullable(),
    oomKilled: z.boolean(),
    /** Only with `oomKilled`; absent means the container's own limit. */
    oomCause: computeOomCauseSchema.optional(),
    scratchExhausted: z.boolean(),
    stopConfirmed: z.boolean(),
    terminationReason: computeTerminationReasonSchema.nullable().default(null),
    preparationErrorCode: computePreparationErrorCodeSchema.nullable().default(null),
    preparationErrorReason: computePreparationErrorReasonSchema.optional(),
    /** Durable observation sequence, independent of usage. Replays preserve the
     * complete snapshot, including observedAt, until inspection-visible facts change. */
    sourceSequence: computeIntegerSchema,
  })
  .strict()
  .superRefine((inspection, context) => {
    if (
      inspection.preparationErrorCode !== null &&
      (inspection.state !== "failed" ||
        !inspection.stopConfirmed ||
        inspection.processStartedAt !== null ||
        inspection.processStoppedAt !== null ||
        inspection.exitCode !== null ||
        inspection.signal !== null ||
        inspection.oomKilled ||
        inspection.scratchExhausted ||
        inspection.terminationReason !== null)
    ) {
      context.addIssue({
        code: "custom",
        path: ["preparationErrorCode"],
        message: "Preparation errors require terminal confirmed no-start failure evidence",
      });
    }
    if (inspection.oomCause !== undefined && !inspection.oomKilled) {
      context.addIssue({ code: "custom", path: ["oomCause"], message: "An out-of-memory cause requires oomKilled" });
    }
    if (inspection.preparationErrorReason !== undefined && inspection.preparationErrorCode === null) {
      context.addIssue({
        code: "custom",
        path: ["preparationErrorReason"],
        message: "Preparation error reason requires a preparationErrorCode",
      });
    }
  });
export type ComputeInspection = z.infer<typeof computeInspectionSchema>;
const requestFields = { protocolVersion: computeProtocolVersionSchema, binding: computeInstanceBindingSchema };
export const computeInspectRequestSchema = z.object(requestFields).strict();
export const computeInspectResponseSchema = z.object({ instance: computeInspectionSchema.nullable() }).strict();
export const computeLaunchResponseSchema = z
  .object({ instance: computeInspectionSchema, replayed: z.boolean() })
  .strict();
export const computeLeaseRenewRequestSchema = z
  .object({
    ...requestFields,
    lease: computeLeaseSchema,
    networkAllowance: computeNetworkAllowanceSchema.optional(),
    capabilityToken: z.string().min(32).max(8_192).optional(),
  })
  .strict();
export const computeLeaseRenewResponseSchema = z
  .object({ leaseId: computeIdSchema, expiresAt: computeTimestampSchema, accepted: z.literal(true) })
  .strict();
export const computeStopRequestSchema = z
  .object({
    ...requestFields,
    reason: z.enum([
      "cancelled",
      "lease_expired",
      "authority_revoked",
      "budget",
      "rollout",
      "scale_down",
      "shutdown",
      "liveness",
      "timeout",
    ]),
    deadline: computeTimestampSchema,
  })
  .strict();
export const computeStopResponseSchema = z
  .object({ instance: computeInspectionSchema, accepted: z.literal(true) })
  .strict();
/** Controller-only retirement metadata never contains executable configuration or secrets. */
export const computeRetireUnstartedRequestSchema = z
  .object({
    ...requestFields,
    requestHash: computeSha256Schema,
    launch: z
      .object({
        workloadName: computeNameSchema,
        kind: computeKindSchema,
        imageDigest: computePinnedImageSchema,
        allocation: computeResourceAllocationSchema,
        allocationHash: computeSha256Schema,
      })
      .strict(),
    lease: computeLeaseSchema,
    networkAllowances: z.array(computeNetworkAllowanceSchema).min(1).max(100),
  })
  .strict()
  .superRefine((request, context) => {
    const ids = new Set<string>();
    request.networkAllowances.forEach((allowance, index) => {
      if (ids.has(allowance.allowanceId))
        context.addIssue({
          code: "custom",
          path: ["networkAllowances", index, "allowanceId"],
          message: "Retirement requires unique signed allowance IDs",
        });
      ids.add(allowance.allowanceId);
    });
  });
export const computeRetireUnstartedResponseSchema = z
  .object({
    instance: computeInspectionSchema,
    retired: z.boolean(),
  })
  .strict()
  .superRefine((response, context) => {
    if (
      response.retired &&
      (!response.instance.stopConfirmed ||
        response.instance.processStartedAt !== null ||
        !["stopped", "failed"].includes(response.instance.state))
    ) {
      context.addIssue({
        code: "custom",
        path: ["retired"],
        message: "Retirement requires terminal confirmed no-start evidence",
      });
    }
  });
/** Controller-only terminal reconciliation cannot issue a lease or revive a grant. */
export const computeRetireUndeliveredAllowancesRequestSchema = z
  .object({
    ...requestFields,
    networkAllowances: z.array(computeNetworkAllowanceSchema).min(1).max(100),
  })
  .strict()
  .superRefine((request, context) => {
    const ids = new Set<string>();
    request.networkAllowances.forEach((allowance, index) => {
      if (ids.has(allowance.allowanceId))
        context.addIssue({
          code: "custom",
          path: ["networkAllowances", index, "allowanceId"],
          message: "Retirement requires unique signed allowance IDs",
        });
      ids.add(allowance.allowanceId);
    });
  });
export const computeRetireUndeliveredAllowancesResponseSchema = computeStopResponseSchema.superRefine(
  (response, context) => {
    if (!response.instance.stopConfirmed || !["stopped", "failed"].includes(response.instance.state)) {
      context.addIssue({
        code: "custom",
        path: ["instance"],
        message: "Allowance retirement requires confirmed terminal stop evidence",
      });
    }
  },
);
export const computeListManagedRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    cursor: z.string().max(2_048).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();
export const computeListManagedResponseSchema = z
  .object({
    instances: z.array(computeInspectionSchema).max(100),
    nextCursor: z.string().max(2_048).nullable(),
  })
  .strict();
export const computePrepareImageRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    imageDigest: computePinnedImageSchema,
    deadline: computeTimestampSchema,
    /** Short-lived repo-scoped pull credential for B2-backed customer/retained registry images (M3). */
    registryAuthorization: computeRegistryAuthorizationSchema.optional(),
    /** Control-supplied verified receipt metadata replacing local mirror `opencloud-retention` lookup (M3). */
    verifiedReceipt: computeVerifiedImageReceiptSchema.optional(),
  })
  .strict();
export const computePrepareImageResponseSchema = computeVerifiedImageReceiptSchema
  .extend({
    imageDigest: computePinnedImageSchema,
  })
  .strict();

/** Financial authority comes from the stored binding, never a report's claimed payer. */
export const computeUsageReportSchema = z
  .object({
    ...requestFields,
    sourceSequence: computeIntegerSchema,
    eventType: z.enum(["started", "sample", "stopped"]),
    allocation: computeResourceAllocationSchema,
    allocationHash: computeSha256Schema,
    cumulativeElapsedNanoseconds: computeIntegerSchema,
    observedAt: computeTimestampSchema,
    processStartedAt: computeTimestampSchema,
    processStoppedAt: computeTimestampSchema.nullable(),
    exitCode: z.number().int().min(0).max(255).nullable(),
    signal: z
      .string()
      .regex(/^SIG[A-Z0-9]{1,20}$/)
      .nullable(),
  })
  .strict()
  .superRefine((report, context) => {
    if ((report.eventType === "stopped") !== (report.processStoppedAt !== null))
      context.addIssue({
        code: "custom",
        path: ["processStoppedAt"],
        message: "Only stopped evidence has a stop timestamp",
      });
    if (report.eventType !== "stopped" && (report.exitCode !== null || report.signal !== null))
      context.addIssue({ code: "custom", message: "Nonterminal samples cannot claim an exit" });
    if (report.eventType === "started" && report.cumulativeElapsedNanoseconds !== "0")
      context.addIssue({
        code: "custom",
        path: ["cumulativeElapsedNanoseconds"],
        message: "Start evidence begins at zero elapsed time",
      });
    if (report.processStoppedAt && Date.parse(report.processStoppedAt) < Date.parse(report.processStartedAt))
      context.addIssue({ code: "custom", path: ["processStoppedAt"], message: "Stop precedes start" });
  });
export type ComputeUsageReport = z.infer<typeof computeUsageReportSchema>;
export const computeUsageBatchSchema = z
  .object({ reports: z.array(computeUsageReportSchema).min(1).max(100) })
  .strict();
export const computeUsageAcknowledgementSchema = z
  .object({ accepted: z.number().int().min(0).max(100), duplicates: z.number().int().min(0).max(100) })
  .strict();
/** Sequence is local to the original worker boot + instance generation. New observer boots
 * authenticate their own channel, then replay the unchanged journal binding and sequence. */
export const computeCollectUsageRequestSchema = z
  .object({
    ...requestFields,
    afterSequence: computeIntegerSchema.nullable().default(null),
    limit: z.number().int().min(1).max(100).default(100),
  })
  .strict();
export const computeCollectUsageResponseSchema = z
  .object({
    reports: z.array(computeUsageReportSchema).max(100),
    nextAfterSequence: computeIntegerSchema.nullable(),
    acknowledgedThroughSequence: computeIntegerSchema.nullable(),
  })
  .strict();
/** Only committed, contiguous evidence can be acknowledged. Ack never creates usage. */
export const computeAcknowledgeUsageRequestSchema = z
  .object({
    ...requestFields,
    throughSequence: computeIntegerSchema,
  })
  .strict();
export const computeAcknowledgeUsageResponseSchema = z
  .object({
    acknowledgedThroughSequence: computeIntegerSchema,
  })
  .strict();

export const computeLogEnvelopeSchema = z
  .object({
    ...requestFields,
    sourceSequence: computeIntegerSchema,
    observedAt: computeTimestampSchema,
    stream: z.enum(["stdout", "stderr"]),
    message: z
      .string()
      .max(16_384)
      .refine((value) => new TextEncoder().encode(value).length <= 16_384, "Log line exceeds 16 KiB"),
    truncated: z.boolean(),
    /** Trusted gateway correlation only; customer JSON is content. */
    requestId: z.string().min(1).max(200).nullable(),
  })
  .strict();
export type ComputeLogEnvelope = z.infer<typeof computeLogEnvelopeSchema>;
export const computeLogBatchSchema = z
  .object({
    lines: z.array(computeLogEnvelopeSchema).max(100),
    gaps: z
      .array(
        z
          .object({
            binding: computeInstanceBindingSchema,
            from: computeTimestampSchema,
            to: computeTimestampSchema,
            droppedLines: computeIntegerSchema,
            /** `quota`: the instance exceeded its accepted log rate. Absent: the platform lost the lines. */
            reason: z.literal("quota").optional(),
          })
          .strict(),
      )
      .max(100)
      .default([]),
  })
  .strict();
/** Individual measurement times survive a terminal observation assembled from
 * retained counters and freshly measured scratch. Null means unobserved. */
export const computeResourceSamplingSchema = z
  .object({
    phase: z.enum(["running", "terminal"]),
    cpuObservedAt: computeTimestampSchema.nullable(),
    memoryObservedAt: computeTimestampSchema.nullable(),
    peakMemoryObservedAt: computeTimestampSchema.nullable(),
    scratchObservedAt: computeTimestampSchema.nullable(),
    networkObservedAt: computeTimestampSchema.nullable(),
  })
  .strict();
export type ComputeResourceSampling = z.infer<typeof computeResourceSamplingSchema>;
export const computeResourceSampleSchema = z
  .object({
    observedAt: computeTimestampSchema,
    cpuUsageNs: computeIntegerSchema.nullable(),
    memoryBytes: computeIntegerSchema.nullable(),
    peakMemoryBytes: computeIntegerSchema.nullable(),
    scratchBytes: computeIntegerSchema.nullable(),
    network: z
      .object({
        ingressBytes: computeIntegerSchema.nullable(),
        egressBytes: computeIntegerSchema.nullable(),
        coverage: z.enum(["complete", "partial", "unavailable"]),
      })
      .strict(),
    sampling: computeResourceSamplingSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.sampling) return;
    const counters = [
      ["cpuObservedAt", value.cpuUsageNs !== null],
      ["memoryObservedAt", value.memoryBytes !== null],
      ["peakMemoryObservedAt", value.peakMemoryBytes !== null],
      ["scratchObservedAt", value.scratchBytes !== null],
      ["networkObservedAt", value.network.ingressBytes !== null || value.network.egressBytes !== null],
    ] as const;
    for (const [field, measured] of counters) {
      const timestamp = value.sampling[field];
      if (measured !== (timestamp !== null))
        context.addIssue({
          code: "custom",
          path: ["sampling", field],
          message: "Measurement and timestamp must both be known or both be null",
        });
      if (timestamp !== null && Date.parse(timestamp) > Date.parse(value.observedAt))
        context.addIssue({
          code: "custom",
          path: ["sampling", field],
          message: "Measurement time cannot follow its observation",
        });
    }
  });
export type ComputeResourceSample = z.infer<typeof computeResourceSampleSchema>;
export const computeResourceObservationSchema = computeResourceSampleSchema.safeExtend(requestFields).strict();
/** One immutable terminal receipt per binding and requestId, accepted only from trusted ingress. */
export const computeHttpObservationSchema = z
  .object({
    ...requestFields,
    requestId: z.string().min(1).max(200),
    observedAt: computeTimestampSchema,
    statusCode: z.number().int().min(100).max(599).nullable(),
    queueMilliseconds: z.number().finite().nonnegative(),
    durationMilliseconds: z.number().finite().nonnegative(),
    outcome: z.enum(["completed", "deadline", "client_disconnect", "revoked", "upstream_failed"]),
  })
  .strict();
export type ComputeHttpObservation = z.infer<typeof computeHttpObservationSchema>;
/** Control authenticates ingress, then resolves workload identity from the captured instance binding. */
export const computeHttpObservationOperation = {
  method: "POST",
  path: "/v1/observations/http",
  input: computeHttpObservationSchema,
  output: z.object({ accepted: z.literal(true) }).strict(),
} as const;
/** At most this many items travel in one batch call. */
export const COMPUTE_BATCH_LIMIT = 100;
/**
 * One result per input item, in input order. Control checks and applies each
 * item on its own, so one bad item never holds back the rest: `accepted` and
 * `rejected` (a permanent refusal, such as a revoked binding or a malformed
 * item) are final and the sender drops the item; `retry` keeps it queued.
 */
export const computeBatchResultSchema = z
  .object({
    results: z
      .array(
        z
          .object({
            outcome: z.enum(["accepted", "rejected", "retry"]),
            code: z
              .string()
              .regex(/^[A-Z][A-Z0-9_]{0,63}$/)
              .optional(),
          })
          .strict(),
      )
      .max(COMPUTE_BATCH_LIMIT),
  })
  .strict();
export type ComputeBatchResult = z.infer<typeof computeBatchResultSchema>;
/** Terminal HTTP observations from the gateway; each item is a `computeHttpObservationSchema`. */
export const computeHttpObservationBatchOperation = {
  method: "POST",
  path: "/v1/observations/http-batch",
  input: z
    .object({
      protocolVersion: computeProtocolVersionSchema,
      observations: z.array(z.unknown()).min(1).max(COMPUTE_BATCH_LIMIT),
    })
    .strict(),
  output: computeBatchResultSchema,
} as const;
const networkUsageObservationFields = {
  ...requestFields,
  sourceSequence: computeIntegerSchema,
  allowanceId: computeIdSchema,
  grantedBytes: computeIntegerSchema,
  expiresAt: computeTimestampSchema,
  observedAt: computeTimestampSchema,
};
const measuredNetworkUsageObservationSchema = z
  .object({
    ...networkUsageObservationFields,
    accounting: z.literal("measured").optional(),
    consumedBytes: computeIntegerSchema,
    remainingBytes: computeIntegerSchema,
    closedAt: computeTimestampSchema.nullable(),
    closeReason: z.enum(["expired", "revoked", "exhausted", "stopped"]).nullable(),
    fenceConfirmed: z.boolean(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      [value.grantedBytes, value.consumedBytes, value.remainingBytes].every((bytes) =>
        /^(0|[1-9][0-9]*)$/.test(bytes),
      ) &&
      BigInt(value.grantedBytes) !== BigInt(value.consumedBytes) + BigInt(value.remainingBytes)
    )
      context.addIssue({
        code: "custom",
        path: ["remainingBytes"],
        message: "Consumed and remaining bytes must equal the signed grant",
      });
    if (
      (value.closedAt !== null) !== (value.closeReason !== null) ||
      (value.closedAt !== null) !== value.fenceConfirmed
    )
      context.addIssue({
        code: "custom",
        path: ["closedAt"],
        message: "Closing an allowance requires a reason and confirmed traffic fence",
      });
  });
const forfeitedNetworkUsageObservationSchema = z
  .object({
    ...networkUsageObservationFields,
    accounting: z.literal("forfeited"),
    consumedBytes: z.null(),
    remainingBytes: z.null(),
    quotaForfeitedBytes: computeIntegerSchema,
    closedAt: computeTimestampSchema,
    closeReason: z.literal("counter_lost"),
    fenceConfirmed: z.literal(true),
    fenceEvidence: z.literal("retired_allowance"),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.quotaForfeitedBytes !== value.grantedBytes)
      context.addIssue({
        code: "custom",
        path: ["quotaForfeitedBytes"],
        message: "Lost counters forfeit the entire signed grant against daily quota",
      });
  });
const unusedNetworkUsageObservationSchema = z
  .object({
    ...networkUsageObservationFields,
    accounting: z.literal("unused"),
    consumedBytes: z.literal("0"),
    remainingBytes: computeIntegerSchema,
    closedAt: computeTimestampSchema,
    closeReason: z.literal("never_started"),
    fenceConfirmed: z.literal(true),
    fenceEvidence: z.literal("durable_no_start"),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.remainingBytes !== value.grantedBytes)
      context.addIssue({
        code: "custom",
        path: ["remainingBytes"],
        message: "A never-started allowance retains the entire signed grant",
      });
  });
const neverAdmittedNetworkUsageObservationSchema = z
  .object({
    ...networkUsageObservationFields,
    accounting: z.literal("unused"),
    consumedBytes: z.literal("0"),
    remainingBytes: computeIntegerSchema,
    closedAt: computeTimestampSchema,
    closeReason: z.literal("never_admitted"),
    fenceConfirmed: z.literal(true),
    fenceEvidence: z.literal("durable_grant_non_admission"),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.remainingBytes !== value.grantedBytes)
      context.addIssue({
        code: "custom",
        path: ["remainingBytes"],
        message: "A never-admitted allowance retains the entire signed grant",
      });
  });
const stoppedInstanceNetworkUsageObservationSchema = z
  .object({
    ...networkUsageObservationFields,
    accounting: z.literal("forfeited"),
    consumedBytes: z.null(),
    remainingBytes: z.null(),
    quotaForfeitedBytes: computeIntegerSchema,
    closedAt: computeTimestampSchema,
    closeReason: z.literal("counter_unavailable"),
    fenceConfirmed: z.literal(true),
    fenceEvidence: z.literal("stopped_instance"),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.quotaForfeitedBytes !== value.grantedBytes)
      context.addIssue({
        code: "custom",
        path: ["quotaForfeitedBytes"],
        message: "Unavailable counters forfeit the entire signed grant against daily quota",
      });
  });
/** Authoritative quota evidence is separate from diagnostic bytes and monetary usage.
 * Unknown counters require explicit guard-retired or terminal instance fence evidence. */
export const computeNetworkUsageObservationSchema = z.union([
  measuredNetworkUsageObservationSchema,
  forfeitedNetworkUsageObservationSchema,
  unusedNetworkUsageObservationSchema,
  neverAdmittedNetworkUsageObservationSchema,
  stoppedInstanceNetworkUsageObservationSchema,
]);
export const computeNetworkUsagePageSchema = z
  .object({
    observations: z.array(computeNetworkUsageObservationSchema).max(100),
    nextAfterSequence: computeIntegerSchema.nullable(),
  })
  .strict();
export type ComputeNetworkUsageObservation = z.infer<typeof computeNetworkUsageObservationSchema>;
export type ComputeNetworkUsagePage = z.infer<typeof computeNetworkUsagePageSchema>;
export const computeWorkerPoolSchema = z
  .object({
    physical: z.object({ cpu: z.number().int().min(1).max(65_536), memoryGiB: z.number().int().min(1).max(1_048_576) }).strict(),
    overcommit: z
      .object({
        cpuRatio: z.number().finite().min(1).max(4),
        memoryRatio: z.number().finite().min(1).max(2),
        memoryGuardPercent: z.number().int().min(50).max(95),
      })
      .strict(),
    /** The compute host's cgroup: working set (usage minus inactive file cache) and ceiling; null when unreadable. */
    memory: z
      .object({
        workingSetMib: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        limitMib: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        /** Times the pool's own ceiling forced an out-of-memory kill since the compute host started. */
        oomEvents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type ComputeWorkerPool = z.infer<typeof computeWorkerPoolSchema>;

export const computeWorkerHelloSchema = z
  .object({
    protocolVersions: z.array(computeProtocolVersionSchema).min(1).max(1),
    installationId: computeIdSchema,
    workerId: computeIdSchema,
    workerBootId: computeIdSchema,
    observedAt: computeTimestampSchema,
    clockUncertaintyMilliseconds: z.number().int().min(0).max(5_000),
    capabilities: z
      .object({
        operatingSystem: z.literal("linux"),
        architecture: z.literal("amd64"),
        sandbox: z.literal("runsc"),
        policyVersion: z.literal(1),
        scratchQuota: z.literal(true),
        egressGuard: z.literal(true),
        independentWatchdog: z.literal(true),
        /** Ingress protocol versions this worker serves; absent before versioning. */
        ingressProtocols: z.array(computeIngressProtocolSchema).min(1).max(8).optional(),
        /** Advertised only when the host is opted into persistent volumes (`volumeGiB > 0`). */
        persistentVolumes: z.boolean().optional(),
        /** Advertised only when the host supports per-scope private app networks & scoped DNS. */
        appNetworks: z.boolean().optional(),
        /** Advertised only when the host supports live XFS volume snapshots & restores. */
        volumeBackups: z.boolean().optional(),
        /** Advertised by workers that run containers sized in quarter steps
         * (capacity PRD R6); without it the host only gets whole sizes. */
        fractionalSizes: z.boolean().optional(),
        /** Advertised by workers that cover validated OCI image `VOLUME` targets safely
         * without anonymous Docker volumes. */
        imageVolumes: z.boolean().optional(),
        /** Advertised by workers that accept nullable and expanded (1..10,000) service concurrency. */
        unlimitedServiceConcurrency: z.boolean().optional(),
        /** Advertised by workers that support `/_opencloud/containers/publish-realtime`. */
        realtimePublish: z.boolean().optional(),
      })
      .strict(),
    capacity: z
      .object({
        /** Sold vCPU and memory, in quarter steps (older workers send whole numbers). */
        cpu: z.number().min(1).max(65_536).multipleOf(0.25),
        memoryGiB: z.number().min(1).max(1_048_576).multipleOf(0.25),
        scratchGiB: z.number().int().min(1).max(1_048_576),
        instances: z.number().int().min(1).max(10_000),
        volumeGiB: z.number().int().min(0).max(1_048_576).optional(),
      })
      .strict(),
    /** What stands behind `capacity`: the physical size, the operator's
     * overcommit and the compute pool's measured memory. `capacity` is the
     * sold size, lowered while the pool is too full for oversold starts. */
    pool: computeWorkerPoolSchema.optional(),
  })
  .strict();
export type ComputeWorkerHello = z.infer<typeof computeWorkerHelloSchema>;

/** A fresh challenge requests evidence only; it never changes host admission. */
export const computeProveHostQuiescenceRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    installationId: computeIdSchema,
    workerId: computeIdSchema,
    workerBootId: computeIdSchema,
    challengeId: computeIdSchema,
  })
  .strict();
export const computeProveHostQuiescenceResponseSchema = computeProveHostQuiescenceRequestSchema
  .extend({
    hostBootId: computeIdSchema,
    observedAt: computeTimestampSchema,
    expiresAt: computeTimestampSchema,
    // A preview may run an uncommitted build; it says so rather than naming a
    // commit it doesn't match. Releases always carry the exact commit.
    configSha256: computeSha256Schema,
    sourceRevision: z.string().regex(/^[a-f0-9]{40}(-dirty)?$/),
    journal: z
      .object({
        sha256: computeSha256Schema,
        headHash: computeSha256Schema,
        records: z.number().int().min(0).max(1_000_000),
        /** Every instance the journal ever held, as Control counts its history. */
        cleanedInstances: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        /** Of those, cleaned instances dropped from the journal after their
         * retention window; only the rest have retained records. */
        droppedInstances: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
      })
      .strict(),
    daemon: z
      .object({
        id: z
          .string()
          .min(1)
          .max(200)
          .regex(/^[\x20-\x7e]+$/),
        inventoryScope: z.literal("all_containers_in_dedicated_daemon"),
        containers: z.array(z.never()).length(0),
      })
      .strict(),
    guard: z
      .object({
        revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        policySha256: computeSha256Schema,
        receiptSha256: computeSha256Schema,
        hostBootId: computeIdSchema,
        workerBootId: computeIdSchema,
        activeInstances: z.literal(0),
        unacknowledgedRetiredAllowances: z.literal(0),
        remainingAllowanceRecords: z.literal(0),
      })
      .strict(),
    safety: z
      .object({
        watchdogObservedMonotonicNs: computeIntegerSchema,
        workerPid: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        workerStartTicks: computeIntegerSchema,
      })
      .strict(),
    preparationCount: z.literal(0),
    tails: z
      .object({
        usage: z.literal(0),
        network: z.literal(0),
        resources: z.literal(0),
        ingressClose: z.literal(0),
        liveSlotReservations: z.literal(0),
      })
      .strict(),
    logs: z
      .object({
        pendingBatches: z.literal(0),
        pendingGaps: z.literal(0),
        historicalCoverageLost: z.boolean().nullable(),
      })
      .strict(),
  })
  .strict()
  .superRefine((proof, context) => {
    const duration = Date.parse(proof.expiresAt) - Date.parse(proof.observedAt);
    if (duration <= 0 || duration > 5_000)
      context.addIssue({
        code: "custom",
        path: ["expiresAt"],
        message: "Host proof must expire within five seconds of observation",
      });
    for (const field of ["hostBootId", "workerBootId"] as const) {
      if (proof.guard[field] !== proof[field])
        context.addIssue({
          code: "custom",
          path: ["guard", field],
          message: "Guard and host proof must name the same boot",
        });
    }
    if (
      proof.journal.droppedInstances > proof.journal.cleanedInstances ||
      proof.journal.cleanedInstances - proof.journal.droppedInstances > proof.journal.records
    )
      context.addIssue({
        code: "custom",
        path: ["journal", "cleanedInstances"],
        message: "Retained cleaned instances require retained journal records",
      });
  });
export type ComputeProveHostQuiescenceRequest = z.infer<typeof computeProveHostQuiescenceRequestSchema>;
export type ComputeProveHostQuiescenceResponse = z.infer<typeof computeProveHostQuiescenceResponseSchema>;

/** Required live consumer check, after authenticating the transport. The schema
 * alone stays deterministic for audit replay; no clock tolerance grants authority. */
/**
 * Why a worker refused to prove its host quiescent, as it says in its refusal's
 * `details.reason`: a closed list of stable codes, so an authenticated worker
 * still can't put its own text into Control's answer or logs. The runtime's
 * own refusals come first, then each check of the host capture.
 */
export const computeHostQuiescenceRefusalReasonSchema = z.enum([
  "worker_starting",
  "quiescence_capture_unavailable",
  "admission_pending",
  "instance_operation_pending",
  "preparation_pending",
  "network_delivery_pending",
  "resource_delivery_pending",
  "host_identity_mismatch",
  "proof_invalid",
  "capture_failed",
  "background_delivery_pending",
  "log_mutation_pending",
  "ingress_delivery_pending",
  "volume_operation_pending",
  "allowance_identity",
  "allowance_retirement_conflict",
  "allowance_retirement_disposition",
  "allowance_retirement_identity",
  "allowance_retirement_shape",
  "close_ack_identity",
  "configuration_identity",
  "daemon_changed_during_capture",
  "daemon_inventory_not_empty",
  "dedicated_daemon_identity",
  "duplicate_allowance_retirement",
  "guard_policy_not_empty",
  "guard_receipt_not_empty",
  "guard_state_not_acknowledged",
  "health_timestamp",
  "hex",
  "host_boot_identity",
  "host_changed_during_capture",
  "ingress_close_pending",
  "instance_bound",
  "instance_meter_cursor",
  "instance_not_cleaned",
  "journal_binding",
  "journal_payload",
  "journal_record_bound",
  "log_delivery_or_unknown_file_pending",
  "missing_config",
  "missing_final_usage",
  "missing_resource_observation",
  "network_identity",
  "network_not_fenced",
  "network_settlement",
  "orphan_journal_evidence",
  "orphan_network_evidence",
  "resource_ack_identity",
  "resource_observation_pending",
  "retention_summary",
  "slot_identity",
  "slot_receipt_or_deadline_pending",
  "stale_host_evidence",
  "state_file_bound_or_type",
  "state_file_growth",
  "unknown_journal_record",
  "unknown_start_evidence",
  "usage_not_acknowledged",
  "usage_replay_conflict",
  "usage_sequence",
  "usage_tail_or_binding",
  "watchdog_identity",
  "worker_health_identity",
  "worker_log_health",
]);
export type ComputeHostQuiescenceRefusalReason = z.infer<typeof computeHostQuiescenceRefusalReasonSchema>;

export function validateComputeHostQuiescenceProof(
  request: unknown,
  response: unknown,
  nowMilliseconds: number,
): ComputeProveHostQuiescenceResponse {
  const expected = computeProveHostQuiescenceRequestSchema.parse(request);
  const proof = computeProveHostQuiescenceResponseSchema.parse(response);
  for (const field of ["protocolVersion", "installationId", "workerId", "workerBootId", "challengeId"] as const) {
    if (proof[field] !== expected[field]) throw new Error("Host proof does not match its request");
  }
  if (
    !Number.isFinite(nowMilliseconds) ||
    Date.parse(proof.observedAt) > nowMilliseconds ||
    nowMilliseconds >= Date.parse(proof.expiresAt)
  ) {
    throw new Error("Host proof is not current");
  }
  return proof;
}

export type ComputeInspectRequest = z.infer<typeof computeInspectRequestSchema>;
export type ComputeInspectResponse = z.infer<typeof computeInspectResponseSchema>;
export type ComputeLaunchResponse = z.infer<typeof computeLaunchResponseSchema>;
export type ComputeLeaseRenewRequest = z.infer<typeof computeLeaseRenewRequestSchema>;
export type ComputeLeaseRenewResponse = z.infer<typeof computeLeaseRenewResponseSchema>;
export type ComputeStopRequest = z.infer<typeof computeStopRequestSchema>;
export type ComputeStopResponse = z.infer<typeof computeStopResponseSchema>;
export type ComputeRetireUnstartedRequest = z.infer<typeof computeRetireUnstartedRequestSchema>;
export type ComputeRetireUnstartedResponse = z.infer<typeof computeRetireUnstartedResponseSchema>;
export type ComputeRetireUndeliveredAllowancesRequest = z.infer<typeof computeRetireUndeliveredAllowancesRequestSchema>;
export type ComputeRetireUndeliveredAllowancesResponse = z.infer<
  typeof computeRetireUndeliveredAllowancesResponseSchema
>;
export type ComputePrepareImageRequest = z.infer<typeof computePrepareImageRequestSchema>;
export type ComputePrepareImageResponse = z.infer<typeof computePrepareImageResponseSchema>;
export type ComputeListManagedRequest = z.infer<typeof computeListManagedRequestSchema>;
export type ComputeListManagedResponse = z.infer<typeof computeListManagedResponseSchema>;
export type ComputeResourceObservation = z.infer<typeof computeResourceObservationSchema>;
export type ComputeLogBatch = z.infer<typeof computeLogBatchSchema>;
export type ComputeInputGrant = z.infer<typeof computeInputGrantSchema>;
export type ComputeCollectUsageRequest = z.infer<typeof computeCollectUsageRequestSchema>;
export type ComputeCollectUsageResponse = z.infer<typeof computeCollectUsageResponseSchema>;
export type ComputeAcknowledgeUsageRequest = z.infer<typeof computeAcknowledgeUsageRequestSchema>;
export type ComputeAcknowledgeUsageResponse = z.infer<typeof computeAcknowledgeUsageResponseSchema>;

/** No Data credential is issued by this identity projection. */
export const computeCallerContextSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("anonymous"), userId: z.null(), functionName: z.null() }).strict(),
  z.object({ kind: z.literal("user"), userId: computeIdSchema, functionName: z.null() }).strict(),
  z
    .object({ kind: z.literal("function"), userId: computeIdSchema.nullable(), functionName: computeNameSchema })
    .strict(),
]);

/**
 * Ingress protocol versions. A worker lists the versions it serves in `hello`
 * (`capabilities.ingressProtocols`); the gateway names the negotiated version
 * on every proxied request and routes only to hosts that list a compatible
 * version. A worker refuses any other with COMPUTE_PROTOCOL_UNSUPPORTED.
 * Version 1: Control-signed route intents, per-instance route grants and
 * numeric worker-side concurrency (1..1,000). Version 2: adds nullable
 * (unlimited) and expanded (1..10,000) per-instance concurrency.
 */
export const COMPUTE_INGRESS_HEADERS = Object.freeze({
  protocol: "x-opencloud-compute-ingress",
  intent: "x-opencloud-compute-intent",
  route: "x-opencloud-compute-route",
  request: "x-opencloud-compute-request",
});
const computeMethodSchema = z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
const computeAppUriSchema = z
  .string()
  .min(1)
  .max(4_096)
  .refine(
    (value) => value.startsWith("/") && !value.startsWith("//") && !/[\\#\u0000-\u001f\u007f]/.test(value),
    "Expected an app-relative request URI",
  );
const computeGenerationSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
/**
 * A route intent: Control's per-request authority decision, signed with its
 * Ed25519 key as `<base64url JSON>.<base64url signature>`. The edge (or Control
 * itself, for health checks and Function requests) obtains one per request;
 * the gateway and the worker verify it with Control's public key. It must be
 * admitted before `expiresAt` and the request ends by `requestDeadline`. The
 * nonce makes it single use: the gateway and each worker refuse a nonce they
 * have seen until the intent expires. `authority` is Control's own (the
 * caller's retained authority, or a health check's operation), which it
 * rechecks for long-lived streams; the gateway and worker never interpret it.
 */
const computeRouteIntentBaseFields = {
  purpose: z.literal("opencloud.compute.v1.route"),
  appId: computeIdSchema,
  environment: computeEnvironmentSchema,
  developmentSessionId: computeIdSchema.nullable(),
  revisionId: computeIdSchema,
  sourceId: computeIdSchema,
  workloadName: computeNameSchema,
  routeGeneration: computeGenerationSchema,
  /** Health checks may reach a deploy's candidate copies; ordinary requests never. */
  candidate: z.boolean(),
  method: computeMethodSchema,
  uri: computeAppUriSchema,
  caller: computeCallerContextSchema,
  forwardAuthorization: z.boolean(),
  authority: z.record(z.string(), z.unknown()),
  nonce: computeIdSchema,
  issuedAt: computeTimestampSchema,
  requestDeadline: computeTimestampSchema,
  expiresAt: computeTimestampSchema,
};
const computeRouteIntentV1Schema = z
  .object({
    ...computeRouteIntentBaseFields,
    ingressProtocol: z.literal(COMPUTE_INGRESS_PROTOCOL),
  })
  .strict();
const computeRouteIntentV3Schema = z
  .object({
    ...computeRouteIntentBaseFields,
    ingressProtocol: z.literal(COMPUTE_INGRESS_PROTOCOL_V3),
    websocket: z.boolean(),
    websocketIdleTimeoutMs: z.number().int().min(15_000).max(3_600_000).optional(),
  })
  .strict();
export const computeRouteIntentSchema = z
  .discriminatedUnion("ingressProtocol", [
    computeRouteIntentV1Schema,
    computeRouteIntentV3Schema,
  ])
  .superRefine((intent, context) => {
    const issued = Date.parse(intent.issuedAt),
      admission = Date.parse(intent.expiresAt) - issued,
      request = Date.parse(intent.requestDeadline) - issued;
    const maxRequestMs =
      intent.ingressProtocol === COMPUTE_INGRESS_PROTOCOL_V3 && intent.websocket
        ? 86_400_000
        : 3_600_000;
    if (admission <= 0 || admission > 60_000 || request < admission || request > maxRequestMs)
      context.addIssue({ code: "custom", path: ["expiresAt"], message: "Route intent deadlines are out of bounds" });
  });
export type ComputeRouteIntent = z.infer<typeof computeRouteIntentSchema>;
/** Splits a Control-signed token into its signed body and signature, without
 * verifying anything; callers verify the signature with Control's public key. */
export function splitComputeToken(token: string): { body: string; signature: string } | null {
  if (token.length > 16_384) return null;
  const [body, signature, extra] = token.split(".");
  if (
    !body ||
    !signature ||
    extra !== undefined ||
    !/^[A-Za-z0-9_-]+$/.test(body) ||
    !/^[A-Za-z0-9_-]+$/.test(signature)
  )
    return null;
  return { body, signature };
}
/**
 * A per-instance route grant, issued with every route table: Control attests
 * that this exact instance serves this route generation until `expiresAt`. The
 * gateway forwards it with each request; the worker accepts a request only if
 * the grant names its instance and the intent's app, revision and route
 * generation match it. Signed with purpose `opencloud.compute.v1.route-grant`.
 * A candidate copy (a deploy's, before publication) takes only intents that
 * may reach candidates.
 */
export const computeRouteGrantSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    binding: computeInstanceBindingSchema,
    workloadName: computeNameSchema,
    routeGeneration: computeGenerationSchema,
    candidate: z.boolean(),
    concurrency: computeServiceConcurrencySchema,
    issuedAt: computeTimestampSchema,
    expiresAt: computeTimestampSchema,
    signature: z.string().min(32).max(4_096),
  })
  .strict()
  .superRefine((grant, context) => {
    const duration = Date.parse(grant.expiresAt) - Date.parse(grant.issuedAt);
    if (duration <= 0 || duration > 120_000)
      context.addIssue({ code: "custom", path: ["expiresAt"], message: "Route grants last at most two minutes" });
  });
export type ComputeRouteGrant = z.infer<typeof computeRouteGrantSchema>;
/** One revision in the gateway's table: the workload's active and pending
 * (candidate) revisions, even without instances, and a retired revision while
 * copies of it still drain. Only `ready` instances of an active or candidate
 * revision take new requests; `draining` ones (draining, unready or on a
 * draining host, but not stopped) keep their open streams. */
export const computeRouteRevisionSchema = z
  .object({
    revisionId: computeIdSchema,
    appId: computeIdSchema,
    environment: computeEnvironmentSchema,
    developmentSessionId: computeIdSchema.nullable(),
    workloadName: computeNameSchema,
    routeGeneration: computeGenerationSchema,
    serving: z.enum(["active", "candidate", "retired"]),
    paused: z.boolean(),
    /** Why no copy of an active revision can be placed now, when that is the
     * platform's: every host down, quarantined or out of contact, or every
     * host full. A request that waits its admission deadline without a ready
     * copy is answered with it (nothing billed), not as a slow start. */
    unavailable: z.enum(["COMPUTE_HOST_UNAVAILABLE", "COMPUTE_NO_CAPACITY"]).optional(),
    concurrency: computeServiceConcurrencySchema,
    instances: z
      .array(
        z
          .object({
            state: z.enum(["ready", "draining"]),
            endpoint: z.url(),
            ingressProtocols: z.array(computeIngressProtocolSchema).max(8),
            grant: computeRouteGrantSchema,
          })
          .strict(),
      )
      .max(100),
  })
  .strict();
export type ComputeRouteRevision = z.infer<typeof computeRouteRevisionSchema>;
/**
 * The gateway's routing table. The gateway asks again at least every couple of
 * seconds, passing the `signal` it last saw; Control answers at once when its
 * routes changed since (publication, pause, fence, drain, readiness), or after
 * a short wait otherwise. `signingKeys` verify route intents.
 */
export const computeRouteTableOperation = {
  method: "POST",
  path: "/v1/ingress/routes",
  input: z
    .object({
      protocolVersion: computeProtocolVersionSchema,
      ingressProtocols: z.array(computeIngressProtocolSchema).min(1).max(8),
      after: z.number().int().min(-1).max(Number.MAX_SAFE_INTEGER),
    })
    .strict(),
  output: z
    .object({
      protocolVersion: computeProtocolVersionSchema,
      signal: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      generatedAt: computeTimestampSchema,
      signingKeys: z.array(z.string().min(1).max(4_096)).min(1).max(2),
      revisions: z.array(computeRouteRevisionSchema).max(5_000),
    })
    .strict(),
} as const;
export type ComputeRouteTable = z.infer<typeof computeRouteTableOperation.output>;
export type ComputeRouteCopy = ComputeRouteRevision["instances"][number];
export type ComputeRouteDecision =
  | { kind: "route"; copies: ComputeRouteCopy[] }
  /** `starting`: no ready copy yet (a wakeup); `stale`: the table predates the intent. */
  | { kind: "wait"; reason: "starting" | "stale" }
  | {
      kind: "refuse";
      code: "COMPUTE_REVISION_UNAVAILABLE" | "COMPUTE_SERVICE_UNAVAILABLE" | "COMPUTE_AUTHORITY_REVOKED";
    };
/**
 * How a gateway treats a verified route intent against its table: route it to
 * one of the copies listed, wait (for a cold start, or for a table newer than
 * the intent), or refuse it. A table generated after the intent was issued is
 * authoritative: a revision missing from it, or whose route generation moved
 * on, no longer serves. Only `ready` copies that serve `protocol` take new
 * requests, candidate copies only for intents that may reach them.
 */
export function computeRouteDecision(
  table: Pick<ComputeRouteTable, "generatedAt">,
  revision: ComputeRouteRevision | undefined,
  intent: ComputeRouteIntent,
  protocol: number | readonly number[] = COMPUTE_SUPPORTED_INGRESS_PROTOCOLS,
): ComputeRouteDecision {
  const current = Date.parse(table.generatedAt) >= Date.parse(intent.issuedAt);
  if (!revision)
    return current ? { kind: "refuse", code: "COMPUTE_REVISION_UNAVAILABLE" } : { kind: "wait", reason: "stale" };
  if (
    revision.appId !== intent.appId ||
    revision.environment !== intent.environment ||
    revision.developmentSessionId !== intent.developmentSessionId ||
    revision.workloadName !== intent.workloadName
  )
    return { kind: "refuse", code: "COMPUTE_AUTHORITY_REVOKED" };
  if (revision.routeGeneration > intent.routeGeneration)
    return { kind: "refuse", code: "COMPUTE_REVISION_UNAVAILABLE" };
  if (revision.routeGeneration < intent.routeGeneration) return { kind: "wait", reason: "stale" };
  if (revision.serving === "retired" || (revision.serving === "candidate" && !intent.candidate))
    return { kind: "refuse", code: "COMPUTE_REVISION_UNAVAILABLE" };
  if (revision.paused && !intent.candidate) return { kind: "refuse", code: "COMPUTE_SERVICE_UNAVAILABLE" };
  const supported = Array.isArray(protocol) ? protocol : [protocol];
  const copies = revision.instances.filter(
    (copy) =>
      copy.state === "ready" &&
      negotiatedCopyIngressProtocol(copy.ingressProtocols, revision.concurrency, supported) !== null &&
      negotiatedCopyIngressProtocol(copy.ingressProtocols, copy.grant.concurrency, supported) !== null &&
      copy.grant.binding.revisionId === revision.revisionId &&
      (!copy.grant.candidate || intent.candidate),
  );
  return copies.length ? { kind: "route", copies } : { kind: "wait", reason: "starting" };
}
/**
 * Demand per revision as one gateway sees it: requests in flight, requests
 * waiting for a slot, and wakeups (a request that found no ready instance)
 * since its last report. Control sums fresh reports to scale services and wake
 * one scaled to zero.
 */
export const computeIngressDemandOperation = {
  method: "POST",
  path: "/v1/ingress/demand",
  input: z
    .object({
      protocolVersion: computeProtocolVersionSchema,
      revisions: z
        .array(
          z
            .object({
              revisionId: computeIdSchema,
              active: z.number().int().min(0).max(1_000_000),
              waiting: z.number().int().min(0).max(1_000_000),
              wakeups: z.number().int().min(0).max(1_000_000),
            })
            .strict(),
        )
        .max(1_000),
    })
    .strict(),
  output: z.object({ accepted: z.literal(true) }).strict(),
} as const;
export type ComputeIngressDemand = z.infer<typeof computeIngressDemandOperation.input>;
/**
 * Long-lived streams: Control rechecks each intent's caller authority (a
 * revoked session, an app no longer public). `accepted` keeps a stream,
 * `rejected` ends it, `retry` leaves it for the next round.
 */
export const computeStreamCheckOperation = {
  method: "POST",
  path: "/v1/ingress/streams",
  input: z
    .object({
      protocolVersion: computeProtocolVersionSchema,
      intents: z.array(z.string().min(1).max(16_384)).min(1).max(COMPUTE_BATCH_LIMIT),
    })
    .strict(),
  output: computeBatchResultSchema,
} as const;

export type ComputeNetworkAllowance = z.infer<typeof computeNetworkAllowanceSchema>;

/** The collector never restarts customer code. Its authority is distinct from a running lease. */
export const computeOutputCollectionRequestSchema = z
  .object({
    ...requestFields,
    executionId: computeIdSchema,
    attempt: z.number().int().min(1).max(5),
    publicationId: computeIdSchema,
    outputs: computeOutputPolicySchema,
    collectionDeadline: computeTimestampSchema,
    /** Files token names the winning stopped instance, generation and publication. */
    collectionToken: z.string().min(32).max(8_192),
  })
  .strict();
export const computeOutputFileSchema = z
  .object({
    path: z
      .string()
      .min(1)
      .max(240)
      .refine(
        (value) =>
          !value.startsWith("/") &&
          !/[\\\u0000-\u001f\u007f]/.test(value) &&
          value.split("/").every((part) => part !== "" && part !== "." && part !== ".."),
      ),
    contentType: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => !/[\r\n\0]/.test(value)),
    sizeBytes: computeIntegerSchema,
    sha256: computeSha256Schema,
  })
  .strict();
export const computeOutputCollectionResponseSchema = z
  .object({
    publicationId: computeIdSchema,
    state: z.enum(["collecting", "published"]),
    outputFileIds: z.array(computeIdSchema).max(16),
  })
  .strict();
export type ComputeOutputCollectionRequest = z.infer<typeof computeOutputCollectionRequestSchema>;
export type ComputeOutputCollectionResponse = z.infer<typeof computeOutputCollectionResponseSchema>;
/** Control releases retained stopped scratch only after output disposition and committed usage. */
export const computeCleanupRequestSchema = z
  .object({
    ...requestFields,
    usageThroughSequence: computeIntegerSchema,
    outputPublicationId: computeIdSchema.nullable(),
  })
  .strict();
export const computeCleanupResponseSchema = z.object({ released: z.literal(true) }).strict();
export type ComputeCleanupRequest = z.infer<typeof computeCleanupRequestSchema>;
export type ComputeCleanupResponse = z.infer<typeof computeCleanupResponseSchema>;

export const computeRemoveVolumeRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    installationId: computeIdSchema,
    workerId: computeIdSchema,
    volumeId: computeIdSchema,
  })
  .strict();
export const computeRemoveVolumeResponseSchema = z.object({ removed: z.boolean() }).strict();
export type ComputeRemoveVolumeRequest = z.infer<typeof computeRemoveVolumeRequestSchema>;
export type ComputeRemoveVolumeResponse = z.infer<typeof computeRemoveVolumeResponseSchema>;

/** Control owns connection authorization and credential custody. Its trusted runtime
 * fetcher receives host-scoped credentials over mTLS and retains OCI bytes. Sandbox
 * launches receive only the resulting mirrored digest, never registry credentials. */
export const computeResolveImageRequestSchema = z
  .object({
    /** Control allocates and persists this identity before resolving a mutable tag. */
    retentionId: computeIdSchema,
    sourceReference: computeImageReferenceSchema,
    registryConnectionId: computeIdSchema.optional(),
  })
  .strict();
export const computeResolvedImageSchema = computePrepareImageResponseSchema.extend({ retentionId: computeIdSchema });
/** Secret transport only, supplied by Control after checking connection custody and host scope. */
export const computeImageFetchRequestSchema = computeResolveImageRequestSchema
  .omit({ registryConnectionId: true })
  .extend({
    registryAuthorization: computeRegistryAuthorizationSchema.optional(),
  })
  .strict();
export type ComputeResolvedImage = z.infer<typeof computeResolvedImageSchema>;
export type ComputeImageFetchRequest = z.infer<typeof computeImageFetchRequestSchema>;
export const computeReleaseImageRequestSchema = z
  .object({
    retentionId: computeIdSchema,
    /** Null requires an unresolved retention under the shared resolve/release lock;
     * a completed resolution must match its exact pinned digest. */
    imageDigest: computePinnedImageSchema.nullable(),
    /** Durable Control receipt proving no retained definition, release, dev or execution references. */
    proofId: computeIdSchema,
  })
  .strict();
export const computeReleaseImageResponseSchema = z.object({ released: z.literal(true) }).strict();
export type ComputeReleaseImageRequest = z.infer<typeof computeReleaseImageRequestSchema>;
export type ComputeReleaseImageResponse = z.infer<typeof computeReleaseImageResponseSchema>;
export interface ComputeImageResolver {
  resolve(request: z.infer<typeof computeResolveImageRequestSchema>): Promise<ComputeResolvedImage>;
}
export interface ComputeImageFetcher {
  resolveAndRetain(request: ComputeImageFetchRequest): Promise<ComputeResolvedImage>;
  release(request: ComputeReleaseImageRequest): Promise<ComputeReleaseImageResponse>;
}
/** Separate installation fetcher port; worker transports cannot resolve or release images. */
export const computeImageFetcherOperations = {
  resolveAndRetain: {
    method: "POST",
    path: "/v1/images/resolve",
    input: computeImageFetchRequestSchema,
    output: computeResolvedImageSchema,
  },
  release: {
    method: "POST",
    path: "/v1/images/release",
    input: computeReleaseImageRequestSchema,
    output: computeReleaseImageResponseSchema,
  },
} as const;

export const CONTAINER_RUNTIME_ENV = Object.freeze({
  gatewayUrl: "OPENCLOUD_CONTAINER_GATEWAY_URL",
  capabilityToken: "OPENCLOUD_CONTAINER_CAPABILITY",
  capabilityFile: "OPENCLOUD_CONTAINER_CAPABILITY_FILE",
  instanceId: "OPENCLOUD_CONTAINER_INSTANCE_ID",
  executionId: "OPENCLOUD_EXECUTION_ID",
  executionAttempt: "OPENCLOUD_EXECUTION_ATTEMPT",
});

export type ComputeSignaturePurpose =
  | "opencloud.compute.v1.lease"
  | "opencloud.compute.v1.network"
  | "opencloud.compute.v1.route-grant";
/** Control signs leases, network allowances and route grants with its Ed25519
 * key (route intents are tokens, signed over their encoded body). Sign UTF-8
 * bytes; only the outer signature is omitted. */
export function canonicalComputeSignaturePayload(
  purpose: ComputeSignaturePurpose,
  binding: ComputeInstanceBinding,
  payload: object,
): string {
  if (
    !["opencloud.compute.v1.lease", "opencloud.compute.v1.network", "opencloud.compute.v1.route-grant"].includes(
      purpose,
    )
  )
    throw new TypeError("Unsupported compute signature purpose");
  const seen = new Set<object>();
  const canonical = (value: unknown): unknown => {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value !== "object" || !value || seen.has(value))
      throw new TypeError("Signature payload must be finite acyclic JSON");
    seen.add(value);
    let result: unknown;
    if (Array.isArray(value)) result = value.map(canonical);
    else {
      if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
        throw new TypeError("Signature payload must contain plain JSON objects");
      result = Object.fromEntries(
        Object.entries(value)
          .filter(([, entry]) => entry !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([key, entry]) => [key, canonical(entry)]),
      );
    }
    seen.delete(value);
    return result;
  };
  const unsigned = Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "signature"));
  return JSON.stringify(
    canonical({ purpose, binding: computeInstanceBindingSchema.parse(binding), payload: unsigned }),
  );
}

/** All routes require the authenticated installation/worker transport binding. */
export const computeWorkerOperations = {
  proveHostQuiescence: {
    method: "POST",
    path: "/v1/host/quiescence-proof",
    input: computeProveHostQuiescenceRequestSchema,
    output: computeProveHostQuiescenceResponseSchema,
  },
  prepareImage: {
    method: "POST",
    path: "/v1/images/prepare",
    input: computePrepareImageRequestSchema,
    output: computePrepareImageResponseSchema,
  },
  start: {
    method: "POST",
    path: "/v1/instances/start",
    input: computeLaunchRequestSchema,
    output: computeLaunchResponseSchema,
  },
  inspect: {
    method: "POST",
    path: "/v1/instances/inspect",
    input: computeInspectRequestSchema,
    output: computeInspectResponseSchema,
  },
  renewLease: {
    method: "POST",
    path: "/v1/instances/lease",
    input: computeLeaseRenewRequestSchema,
    output: computeLeaseRenewResponseSchema,
  },
  stop: {
    method: "POST",
    path: "/v1/instances/stop",
    input: computeStopRequestSchema,
    output: computeStopResponseSchema,
  },
  retireUnstarted: {
    method: "POST",
    path: "/v1/instances/retire-unstarted",
    input: computeRetireUnstartedRequestSchema,
    output: computeRetireUnstartedResponseSchema,
  },
  retireUndeliveredAllowances: {
    method: "POST",
    path: "/v1/instances/retire-undelivered-allowances",
    input: computeRetireUndeliveredAllowancesRequestSchema,
    output: computeRetireUndeliveredAllowancesResponseSchema,
  },
  listManaged: {
    method: "POST",
    path: "/v1/instances/list",
    input: computeListManagedRequestSchema,
    output: computeListManagedResponseSchema,
  },
  collectUsage: {
    method: "POST",
    path: "/v1/instances/usage",
    input: computeCollectUsageRequestSchema,
    output: computeCollectUsageResponseSchema,
  },
  acknowledgeUsage: {
    method: "POST",
    path: "/v1/instances/usage/acknowledge",
    input: computeAcknowledgeUsageRequestSchema,
    output: computeAcknowledgeUsageResponseSchema,
  },
  collectOutputs: {
    method: "POST",
    path: "/v1/instances/outputs",
    input: computeOutputCollectionRequestSchema,
    output: computeOutputCollectionResponseSchema,
  },
  observeResources: {
    method: "POST",
    path: "/v1/instances/resources",
    input: computeInspectRequestSchema,
    output: computeResourceObservationSchema.nullable(),
  },
  cleanup: {
    method: "POST",
    path: "/v1/instances/cleanup",
    input: computeCleanupRequestSchema,
    output: computeCleanupResponseSchema,
  },
  removeVolume: {
    method: "POST",
    path: "/v1/volumes/remove",
    input: computeRemoveVolumeRequestSchema,
    output: computeRemoveVolumeResponseSchema,
  },
  collectNetworkUsage: {
    method: "POST",
    path: "/v1/instances/network-usage",
    input: computeCollectUsageRequestSchema,
    output: computeNetworkUsagePageSchema,
  },
} as const;

/** Runtime adapters implement this port; orchestration and prices belong elsewhere. */
export interface ComputeBackend {
  proveHostQuiescence(request: ComputeProveHostQuiescenceRequest): Promise<ComputeProveHostQuiescenceResponse>;
  prepareImage(request: ComputePrepareImageRequest): Promise<ComputePrepareImageResponse>;
  start(request: ComputeLaunchRequest): Promise<ComputeLaunchResponse>;
  inspect(request: ComputeInspectRequest): Promise<ComputeInspectResponse>;
  renewLease(request: ComputeLeaseRenewRequest): Promise<ComputeLeaseRenewResponse>;
  stop(request: ComputeStopRequest): Promise<ComputeStopResponse>;
  retireUnstarted(request: ComputeRetireUnstartedRequest): Promise<ComputeRetireUnstartedResponse>;
  retireUndeliveredAllowances(
    request: ComputeRetireUndeliveredAllowancesRequest,
  ): Promise<ComputeRetireUndeliveredAllowancesResponse>;
  listManaged(request: ComputeListManagedRequest): Promise<ComputeListManagedResponse>;
  collectUsage(request: ComputeCollectUsageRequest): Promise<ComputeCollectUsageResponse>;
  acknowledgeUsage(request: ComputeAcknowledgeUsageRequest): Promise<ComputeAcknowledgeUsageResponse>;
  collectOutputs(request: ComputeOutputCollectionRequest): Promise<ComputeOutputCollectionResponse>;
  observeResources(request: ComputeInspectRequest): Promise<ComputeResourceObservation | null>;
  cleanup(request: ComputeCleanupRequest): Promise<ComputeCleanupResponse>;
  removeVolume(request: ComputeRemoveVolumeRequest): Promise<ComputeRemoveVolumeResponse>;
  collectNetworkUsage(request: ComputeCollectUsageRequest): Promise<ComputeNetworkUsagePage>;
}

// ---------------------------------------------------------------------------
// Customer Image Building (ImageBuilderBackend), Verifier & Registry Gate (ADR 0007)
// ---------------------------------------------------------------------------

const computeRepositoryNameSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9]+(?:[._/-][a-z0-9]+)*$/);
const computeImageTagSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/);
const computeDigestSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const computeRegistryHostSchema = z
  .string()
  .min(1)
  .max(253)
  .regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/);
const computeDockerfilePathSchema = z
  .string()
  .min(1)
  .max(256)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.includes("\\") &&
      !value.includes("\u0000") &&
      !value.split("/").some((segment) => segment === "" || segment === "." || segment === ".."),
    "Dockerfile path must be a normalized relative path inside the build context",
  );

export const computeImageBuildStartRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    buildId: computeIdSchema,
    organisationId: computeIdSchema,
    appId: computeIdSchema.nullable(),
    registryHost: computeRegistryHostSchema,
    stagingRepository: computeRepositoryNameSchema,
    stagingTag: computeImageTagSchema.default("candidate"),
    cacheRepository: computeRepositoryNameSchema.nullable(),
    dockerfilePath: computeDockerfilePathSchema.default("Dockerfile"),
    buildArgs: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/), z.string().max(4_096)).default({}),
    /** Dispatch-minted 1-hour staging-only Bearer JWT mounted into guest /dev/vdc docker config. */
    stagingToken: z.string().min(16).max(49_152),
    /** Base64-encoded validated .tar.gz build context or control-plane fetch URL. */
    contextTarGzBase64: z.string().max(150 * 1024 * 1024).optional(),
    contextSha256: computeSha256Schema,
    contextBytes: z.number().int().min(1).max(100 * 1024 * 1024),
    contextFileCount: z.number().int().min(1).max(20_000),
    vcpu: z.number().int().min(1).max(4).default(2),
    memoryMib: z.number().int().min(512).max(8_192).default(4_096),
    scratchGib: z.number().int().min(1).max(20).default(15),
    timeoutSeconds: z.number().int().min(30).max(1_800).default(900),
    leaseExpiresAt: computeTimestampSchema,
  })
  .strict();
export type ComputeImageBuildStartRequest = z.infer<typeof computeImageBuildStartRequestSchema>;

export const computeImageBuildStartResponseSchema = z
  .object({
    buildId: computeIdSchema,
    builderId: z.string().min(1).max(128),
    accepted: z.literal(true),
    startedAt: computeTimestampSchema,
  })
  .strict();
export type ComputeImageBuildStartResponse = z.infer<typeof computeImageBuildStartResponseSchema>;

export const computeImageBuildIdRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    buildId: computeIdSchema,
  })
  .strict();
export type ComputeImageBuildIdRequest = z.infer<typeof computeImageBuildIdRequestSchema>;

export const computeImageBuildRuntimeStateSchema = z.enum([
  "starting",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "timed_out",
  "not_found",
]);
export type ComputeImageBuildRuntimeState = z.infer<typeof computeImageBuildRuntimeStateSchema>;

export const computeImageBuildInspectResponseSchema = z
  .object({
    buildId: computeIdSchema,
    state: computeImageBuildRuntimeStateSchema,
    exitCode: z.number().int().min(0).max(255).nullable(),
    startedAt: computeTimestampSchema.nullable(),
    finishedAt: computeTimestampSchema.nullable(),
    errorCode: z.string().max(128).nullable(),
    errorMessage: z.string().max(1_024).nullable(),
    logBytes: z.number().int().min(0),
    logsTruncated: z.boolean(),
  })
  .strict();
export type ComputeImageBuildInspectResponse = z.infer<typeof computeImageBuildInspectResponseSchema>;

export const computeImageBuildLogsRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    buildId: computeIdSchema,
    cursor: z.number().int().min(0).default(0),
    limitBytes: z.number().int().min(1_024).max(1_048_576).default(262_144),
  })
  .strict();
export type ComputeImageBuildLogsRequest = z.infer<typeof computeImageBuildLogsRequestSchema>;

export const computeImageBuildLogsResponseSchema = z
  .object({
    buildId: computeIdSchema,
    cursor: z.number().int().min(0),
    nextCursor: z.number().int().min(0),
    chunk: z.string(),
    truncated: z.boolean(),
    done: z.boolean(),
  })
  .strict();
export type ComputeImageBuildLogsResponse = z.infer<typeof computeImageBuildLogsResponseSchema>;

export const computeImageBuildActionResponseSchema = z
  .object({
    buildId: computeIdSchema,
    ok: z.literal(true),
  })
  .strict();
export type ComputeImageBuildActionResponse = z.infer<typeof computeImageBuildActionResponseSchema>;

export const computeImageBuilderOperations = {
  startBuild: {
    method: "POST",
    path: "/v1/builds/start",
    input: computeImageBuildStartRequestSchema,
    output: computeImageBuildStartResponseSchema,
  },
  inspectBuild: {
    method: "POST",
    path: "/v1/builds/inspect",
    input: computeImageBuildIdRequestSchema,
    output: computeImageBuildInspectResponseSchema,
  },
  streamLogs: {
    method: "POST",
    path: "/v1/builds/logs",
    input: computeImageBuildLogsRequestSchema,
    output: computeImageBuildLogsResponseSchema,
  },
  cancelBuild: {
    method: "POST",
    path: "/v1/builds/cancel",
    input: computeImageBuildIdRequestSchema,
    output: computeImageBuildActionResponseSchema,
  },
  cleanup: {
    method: "POST",
    path: "/v1/builds/cleanup",
    input: computeImageBuildIdRequestSchema,
    output: computeImageBuildActionResponseSchema,
  },
} as const;

export interface ImageBuilderBackend {
  startBuild(request: ComputeImageBuildStartRequest): Promise<ComputeImageBuildStartResponse>;
  inspectBuild(request: ComputeImageBuildIdRequest): Promise<ComputeImageBuildInspectResponse>;
  streamLogs(request: ComputeImageBuildLogsRequest): Promise<ComputeImageBuildLogsResponse>;
  cancelBuild(request: ComputeImageBuildIdRequest): Promise<ComputeImageBuildActionResponse>;
  cleanup(request: ComputeImageBuildIdRequest): Promise<ComputeImageBuildActionResponse>;
}

export const computeVerifiedBlobRecordSchema = z
  .object({
    digest: computeDigestSchema,
    sizeBytes: z.number().int().min(0),
    mediaType: z.string().min(1).max(256),
    /** True when sizeBytes came from registry:3 HEAD or verifier byte counting (never client manifest JSON). */
    headVerified: z.boolean().default(true),
  })
  .strict();
export type ComputeVerifiedBlobRecord = z.infer<typeof computeVerifiedBlobRecordSchema>;

export const computeImageVerifyPromoteRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    buildId: computeIdSchema,
    organisationId: computeIdSchema,
    appId: computeIdSchema.nullable(),
    expectedOwnershipVersion: z.string().regex(/^[1-9][0-9]*$/).nullable(),
    stagingRepository: computeRepositoryNameSchema,
    stagingTag: computeImageTagSchema.default("candidate"),
    targetRepository: computeRepositoryNameSchema,
    targetTag: computeImageTagSchema,
    /** Short-lived 1h verifier JWT minted by Control strictly for this verification & promotion. */
    verifierToken: z.string().min(16).max(16_384),
    maxCompressedBytes: z.number().int().min(1).max(5 * 1024 ** 3).default(5 * 1024 ** 3),
    maxUnpackedBytes: z.number().int().min(1).max(10 * 1024 ** 3).default(10 * 1024 ** 3),
    remainingQuotaBytes: z.number().int().min(0),
    existingWorkspaceDigests: z.array(computeDigestSchema).max(100_000).default([]),
  })
  .strict();
export type ComputeImageVerifyPromoteRequest = z.infer<typeof computeImageVerifyPromoteRequestSchema>;

export const computeImageVerifyPromoteResponseSchema = z
  .object({
    digest: computeDigestSchema,
    stagedTopLevelDigest: computeDigestSchema,
    stagedManifestDigest: computeDigestSchema,
    configDigest: computeDigestSchema,
    mediaType: z.string().min(1).max(256),
    compressedBytes: z.number().int().min(0),
    unpackedBytes: z.number().int().min(0),
    os: z.literal("linux"),
    architecture: z.literal("amd64"),
    blobs: z.array(computeVerifiedBlobRecordSchema).max(300),
    imageVolumes: computeImageVolumePathsSchema.optional(),
    promoted: z.literal(true),
  })
  .strict();
export type ComputeImageVerifyPromoteResponse = z.infer<typeof computeImageVerifyPromoteResponseSchema>;

export const computeImageVerifyDirectRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    repository: computeRepositoryNameSchema,
    reference: z.string().min(1).max(256),
    verifierToken: z.string().min(16).max(16_384),
    maxCompressedBytes: z.number().int().min(1).max(5 * 1024 ** 3).default(5 * 1024 ** 3),
    maxUnpackedBytes: z.number().int().min(1).max(10 * 1024 ** 3).default(10 * 1024 ** 3),
  })
  .strict();
export type ComputeImageVerifyDirectRequest = z.infer<typeof computeImageVerifyDirectRequestSchema>;

export const computeImageVerifyDirectResponseSchema = z
  .object({
    digest: computeDigestSchema,
    /** Top-level OCI image index / manifest list digest when the verified reference resolved through an index. */
    indexDigest: computeDigestSchema.nullable().optional(),
    configDigest: computeDigestSchema,
    mediaType: z.string().min(1).max(256),
    compressedBytes: z.number().int().min(0),
    unpackedBytes: z.number().int().min(0),
    os: z.literal("linux"),
    architecture: z.literal("amd64"),
    blobs: z.array(computeVerifiedBlobRecordSchema).max(300),
    imageVolumes: computeImageVolumePathsSchema.optional(),
  })
  .strict();
export type ComputeImageVerifyDirectResponse = z.infer<typeof computeImageVerifyDirectResponseSchema>;

export const computeImageRetainExternalRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    sourceReference: computeImageReferenceSchema,
    /** Exact target repository (`oc-retained/<sha256>`) matching the non-wildcard verifier JWT grant. */
    retainedRepository: computeRepositoryNameSchema,
    pinTag: computeImageTagSchema,
    registryAuthorization: computeRegistryAuthorizationSchema.optional(),
    verifierToken: z.string().min(16).max(16_384),
    allowedRegistryHosts: z.array(computeRegistryHostSchema).min(1).max(100),
    maxCompressedBytes: z.number().int().min(1).max(5 * 1024 ** 3).default(5 * 1024 ** 3),
    maxUnpackedBytes: z.number().int().min(1).max(10 * 1024 ** 3).default(10 * 1024 ** 3),
    remainingQuotaBytes: z.number().int().min(0).optional(),
    existingWorkspaceDigests: z.array(computeDigestSchema).max(100_000).default([]),
  })
  .strict();
export type ComputeImageRetainExternalRequest = z.infer<typeof computeImageRetainExternalRequestSchema>;

export const computeImageRetainExternalResponseSchema = computeImageVerifyDirectResponseSchema.extend({
  retainedRepository: computeRepositoryNameSchema,
  pinTag: computeImageTagSchema,
});
export type ComputeImageRetainExternalResponse = z.infer<typeof computeImageRetainExternalResponseSchema>;

export const computeImagePinTagRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    repository: computeRepositoryNameSchema,
    digest: computeDigestSchema,
    pinTag: computeImageTagSchema,
    verifierToken: z.string().min(16).max(16_384),
  })
  .strict();
export type ComputeImagePinTagRequest = z.infer<typeof computeImagePinTagRequestSchema>;

export const computeImageDeleteManifestRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    repository: computeRepositoryNameSchema,
    reference: z.string().min(1).max(256),
    verifierToken: z.string().min(16).max(16_384),
  })
  .strict();
export type ComputeImageDeleteManifestRequest = z.infer<typeof computeImageDeleteManifestRequestSchema>;

export const computeImageHeadBlobRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    repository: computeRepositoryNameSchema,
    digest: computeDigestSchema,
    verifierToken: z.string().min(16).max(16_384),
  })
  .strict();
export type ComputeImageHeadBlobRequest = z.infer<typeof computeImageHeadBlobRequestSchema>;

export const computeImageHeadBlobResponseSchema = z
  .object({
    exists: z.boolean(),
    sizeBytes: z.number().int().min(0).nullable(),
  })
  .strict();
export type ComputeImageHeadBlobResponse = z.infer<typeof computeImageHeadBlobResponseSchema>;

export const computeImageVerifierOperations = {
  verifyAndPromote: {
    method: "POST",
    path: "/v1/verifier/verify-promote",
    input: computeImageVerifyPromoteRequestSchema,
    output: computeImageVerifyPromoteResponseSchema,
  },
  verifyDirect: {
    method: "POST",
    path: "/v1/verifier/verify-direct",
    input: computeImageVerifyDirectRequestSchema,
    output: computeImageVerifyDirectResponseSchema,
  },
  retainExternal: {
    method: "POST",
    path: "/v1/verifier/retain-external",
    input: computeImageRetainExternalRequestSchema,
    output: computeImageRetainExternalResponseSchema,
  },
  pinTag: {
    method: "POST",
    path: "/v1/verifier/pin-tag",
    input: computeImagePinTagRequestSchema,
    output: z.object({ pinned: z.literal(true), digest: computeDigestSchema }).strict(),
  },
  deleteManifest: {
    method: "POST",
    path: "/v1/verifier/delete-manifest",
    input: computeImageDeleteManifestRequestSchema,
    output: z.object({ deleted: z.boolean() }).strict(),
  },
  headBlob: {
    method: "POST",
    path: "/v1/verifier/head-blob",
    input: computeImageHeadBlobRequestSchema,
    output: computeImageHeadBlobResponseSchema,
  },
} as const;

export const computeRegistryGateAuthorizeRequestSchema = z
  .object({
    method: z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]),
    repository: computeRepositoryNameSchema,
    action: z.enum(["pull", "push", "delete"]),
    subject: z.string().min(1).max(256),
    role: z.enum(["member", "app_editor", "app_owner_agent", "worker", "build", "verifier"]),
    organisationId: computeIdSchema.nullable(),
    appId: computeIdSchema.nullable(),
    ownershipVersion: z.string().regex(/^[1-9][0-9]*$/).nullable(),
    buildId: computeIdSchema.nullable(),
    mountFromRepository: computeRepositoryNameSchema.nullable().default(null),
    mountDigest: computeDigestSchema.nullable().default(null),
    declaredBytes: z.number().int().min(0).nullable().default(null),
  })
  .strict();
export type ComputeRegistryGateAuthorizeRequest = z.infer<typeof computeRegistryGateAuthorizeRequestSchema>;

export const computeRegistryGateAuthorizeResponseSchema = z
  .object({
    allowed: z.boolean(),
    status: z.number().int().min(200).max(599),
    code: z.string().max(128).optional(),
    message: z.string().max(512).optional(),
    organisationId: computeIdSchema.nullable().default(null),
    remainingQuotaBytes: z.number().int().min(0).nullable().default(null),
  })
  .strict();
export type ComputeRegistryGateAuthorizeResponse = z.infer<typeof computeRegistryGateAuthorizeResponseSchema>;

export const computeRegistryGateRecordBlobRequestSchema = z
  .object({
    organisationId: computeIdSchema,
    repository: computeRepositoryNameSchema,
    digest: computeDigestSchema,
    sizeBytes: z.number().int().min(0).nullable(),
    mediaType: z.string().min(1).max(256).default("application/octet-stream"),
    headVerified: z.boolean(),
    declaredBytes: z.number().int().min(0).nullable().default(null),
  })
  .strict();
export type ComputeRegistryGateRecordBlobRequest = z.infer<typeof computeRegistryGateRecordBlobRequestSchema>;

export const computeRegistryGateCommitManifestRequestSchema = z
  .object({
    organisationId: computeIdSchema,
    appId: computeIdSchema.nullable(),
    repository: computeRepositoryNameSchema,
    reference: z.string().min(1).max(256),
    digest: computeDigestSchema,
    mediaType: z.string().min(1).max(256),
    configDigest: computeDigestSchema.nullable(),
    blobs: z.array(computeVerifiedBlobRecordSchema).max(2_000),
    childManifestDigests: z.array(computeDigestSchema).max(256).default([]),
    updatedBy: z.string().min(1).max(256),
    buildId: computeIdSchema.nullable().default(null),
    verified: z.boolean().default(false),
    unpackedBytes: z.number().int().min(0).default(0),
    os: z.string().max(64).nullable().default(null),
    architecture: z.string().max(64).nullable().default(null),
    imageVolumes: computeImageVolumePathsSchema.optional(),
  })
  .strict();
export type ComputeRegistryGateCommitManifestRequest = z.infer<typeof computeRegistryGateCommitManifestRequestSchema>;

export const computeRegistryGateBuildControlRequestSchema = z
  .object({
    buildId: computeIdSchema,
    status: z.enum(["verifying", "succeeded", "failed", "cancelled", "expired"]),
  })
  .strict();
export type ComputeRegistryGateBuildControlRequest = z.infer<typeof computeRegistryGateBuildControlRequestSchema>;

export const computeRegistryGateRollbackManifestRequestSchema = z
  .object({
    organisationId: computeIdSchema,
    repository: computeRepositoryNameSchema,
    digest: computeDigestSchema,
  })
  .strict();
export type ComputeRegistryGateRollbackManifestRequest = z.infer<
  typeof computeRegistryGateRollbackManifestRequestSchema
>;

export const computeSnapshotMethodSchema = z.enum(["xfs_ficlone_paused", "xfs_ficlone_unattached"]);
export type ComputeSnapshotMethod = z.infer<typeof computeSnapshotMethodSchema>;

export const computeSnapshotVolumeRequestSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    snapshotId: computeIdSchema,
    volumeId: computeIdSchema,
    maxFreezeMs: z.number().int().min(100).max(10_000).default(5_000),
    pauseContainerInstanceId: computeIdSchema.optional(),
  })
  .strict();
export type ComputeSnapshotVolumeRequest = z.infer<typeof computeSnapshotVolumeRequestSchema>;

export const computeRestoreVolumeHeadersSchema = z
  .object({
    volumeId: computeIdSchema,
    bytes: z
      .number()
      .int()
      .refine((value) => computeVolumeSizeGiBSchema.safeParse(value / 1024 ** 3).success, {
        message: "Volume bytes must match an allowed GiB tier",
      }),
    maxInodes: z.number().int().min(65_536).max(2_000_000),
    expectedSha256: computeSha256Schema,
  })
  .strict();
export type ComputeRestoreVolumeHeaders = z.infer<typeof computeRestoreVolumeHeadersSchema>;

export const computeRestoreVolumeResponseSchema = z
  .object({
    protocolVersion: computeProtocolVersionSchema,
    volumeId: computeIdSchema,
    bytes: z.number().int().positive(),
    maxInodes: z.number().int().positive(),
    archiveBytes: z.number().int().min(0),
    sha256: computeSha256Schema,
  })
  .strict();
export type ComputeRestoreVolumeResponse = z.infer<typeof computeRestoreVolumeResponseSchema>;
