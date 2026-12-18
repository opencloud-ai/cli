/**
 * Streaming, O(1)-memory OCI tar layer scanner that detects symlinks and non-directory
 * entries at any declared image `VOLUME` path or any of its ancestor prefixes across
 * stacked OCI layers (including `.wh.<name>` and `.wh..wh..opq` whiteouts).
 *
 * Security invariant: if no prefix of a normalized `VOLUME` path `/s1/s2/.../sk` is a
 * symlink (or non-directory) in the merged image filesystem, then container runtime path
 * resolution (including gVisor `runsc` bind-mount setup) resolves strictly to the exact
 * lexical path without redirecting into a persistent volume or reserved system directory.
 */

const TAR_BLOCK_SIZE = 512;
const MAX_EXTENDED_HEADER_BYTES = 64 * 1024;
/** Go `archive/tar` `isHeaderOnlyType`: link, symlink, char, block, dir, fifo never carry data blocks. */
const HEADER_ONLY_TYPEFLAGS = new Set(["1", "2", "3", "4", "5", "6"]);

export type TarVolumeScanResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "symlink" | "non_directory" | "malformed_tar"; readonly path?: string };

type PathEntryKind = "dir" | "symlink" | "other";

export function imageVolumeAncestorPrefixes(volumePaths: readonly string[]): string[] {
  const prefixes = new Set<string>();
  for (const volumePath of volumePaths) {
    const segments = volumePath.split("/").filter(Boolean);
    let current = "";
    for (const segment of segments) {
      current += `/${segment}`;
      prefixes.add(current);
    }
  }
  return [...prefixes].sort((a, b) => {
    const depthDiff = a.split("/").length - b.split("/").length;
    return depthDiff !== 0 ? depthDiff : a.localeCompare(b);
  });
}

function readCString(buf: Buffer, start: number, length: number): string {
  const end = buf.indexOf(0, start);
  const stop = end >= 0 && end < start + length ? end : start + length;
  return buf.subarray(start, stop).toString("utf8");
}

function parseTarSize(buf: Buffer): number | null {
  const first = buf[124]!;
  // GNU base-256 big-endian binary size encoding (high bit 0x80 set, positive sign).
  if ((first & 0x80) !== 0) {
    if ((first & 0x40) !== 0) return null; // Negative sizes are invalid.
    let size = BigInt(first & 0x3f);
    for (let i = 125; i < 136; i++) {
      size = (size << 8n) | BigInt(buf[i]!);
    }
    if (size > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(size);
  }
  const raw = readCString(buf, 124, 12).trim();
  if (!raw) return 0;
  if (!/^[0-7]+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 8);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function verifyTarChecksum(header: Buffer): boolean {
  const raw = readCString(header, 148, 8).trim();
  if (!raw || !/^[0-7]+$/.test(raw)) return false;
  const expected = Number.parseInt(raw, 8);
  let unsignedSum = 0;
  let signedSum = 0;
  for (let i = 0; i < TAR_BLOCK_SIZE; i++) {
    const b = i >= 148 && i < 156 ? 0x20 : header[i]!;
    unsignedSum += b;
    signedSum += b >= 128 ? b - 256 : b;
  }
  return expected === unsignedSum || expected === signedSum;
}

interface PaxMetadata {
  /** `string` overrides path; `null` (empty `path=`) clears any prior global PAX path override. */
  path?: string | null;
  /** `number` overrides size; `null` (empty `size=`) clears any prior global PAX size override. */
  size?: number | null;
}

function parsePaxRecords(payload: Buffer): PaxMetadata | null {
  let offset = 0;
  const meta: PaxMetadata = {};
  while (offset < payload.length) {
    const space = payload.indexOf(0x20, offset);
    if (space <= offset) return null;
    const lenStr = payload.subarray(offset, space).toString("ascii");
    if (!/^[1-9][0-9]*$/.test(lenStr)) return null;
    const recordLen = Number.parseInt(lenStr, 10);
    if (
      !Number.isSafeInteger(recordLen) ||
      recordLen <= space - offset + 1 ||
      offset + recordLen > payload.length ||
      payload[offset + recordLen - 1] !== 0x0a
    ) {
      return null;
    }
    const body = payload.subarray(space + 1, offset + recordLen - 1);
    const eq = body.indexOf(0x3d);
    if (eq <= 0) return null;
    const key = body.subarray(0, eq).toString("utf8");
    const val = body.subarray(eq + 1).toString("utf8");
    if (key === "path") {
      meta.path = val.length === 0 ? null : val;
    } else if (key === "size") {
      if (val.length === 0) {
        meta.size = null;
      } else if (/^[0-9]+$/.test(val)) {
        const parsed = Number.parseInt(val, 10);
        if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
        meta.size = parsed;
      } else {
        return null;
      }
    }
    offset += recordLen;
  }
  return meta;
}

function normalizeTarEntryPath(rawPath: string): string | "invalid" | null {
  if (!rawPath) return null;
  if (rawPath.includes("\0")) return "invalid";
  const segments = rawPath.split("/").filter((s) => s.length > 0 && s !== ".");
  if (segments.length === 0) return "/";
  if (segments.some((s) => s === "..")) return "invalid";
  return `/${segments.join("/")}`;
}

export interface TarVolumePathScanner {
  readonly enabled: boolean;
  startLayer(): void;
  write(chunk: Buffer): void;
  endLayer(): void;
  result(): TarVolumeScanResult;
}

/**
 * Creates a streaming multi-layer tar scanner bound to `volumePaths`.
 * When `volumePaths` is empty, `enabled` is `false` and all methods are cheap no-ops.
 */
export function createTarVolumePathScanner(volumePaths: readonly string[]): TarVolumePathScanner {
  const watchedList = imageVolumeAncestorPrefixes(volumePaths);
  if (watchedList.length === 0) {
    return {
      enabled: false,
      startLayer() {},
      write() {},
      endLayer() {},
      result: () => ({ ok: true }),
    };
  }
  const watchedSet = new Set<string>(watchedList);
  const merged = new Map<string, PathEntryKind>();

  let failure: TarVolumeScanResult | null = null;
  let inLayer = false;

  // Per-layer state applied atomically at `endLayer()` (whiteouts first, then new entries).
  let layerOpaqueDirs = new Set<string>();
  let layerWhiteouts = new Set<string>();
  let layerEntries = new Map<string, PathEntryKind>();

  // Streaming tar parser state within the current layer.
  let headerBuf = Buffer.alloc(TAR_BLOCK_SIZE);
  let headerFill = 0;
  let zeroBlocks = 0;
  let skipDataBytes = 0;
  let skipPadBytes = 0;
  let captureKind: "gnu_longname" | "pax_next" | "pax_global" | null = null;
  let captureChunks: Buffer[] = [];
  let captureRemaining = 0;
  let nextPaxPath: string | null = null;
  let nextPaxPathCleared = false;
  let globalPaxPath: string | null = null;
  let nextPaxSize: number | null = null;
  let nextPaxSizeCleared = false;
  let globalPaxSize: number | null = null;
  let nextGnuLongName: string | null = null;

  const fail = (reason: "symlink" | "non_directory" | "malformed_tar", path?: string) => {
    if (!failure) {
      failure = path ? { ok: false, reason, path } : { ok: false, reason };
    }
  };

  const recordMember = (rawPath: string, typeflag: string) => {
    const normalized = normalizeTarEntryPath(rawPath);
    if (normalized === "invalid") {
      fail("malformed_tar");
      return;
    }
    if (!normalized || normalized === "/") return;
    const lastSlash = normalized.lastIndexOf("/");
    const parent = lastSlash === 0 ? "/" : normalized.slice(0, lastSlash);
    const base = normalized.slice(lastSlash + 1);

    if (base === ".wh..wh..opq") {
      if (parent === "/" || watchedSet.has(parent) || watchedList.some((p) => p.startsWith(`${parent}/`))) {
        layerOpaqueDirs.add(parent);
      }
      return;
    }
    if (base.startsWith(".wh.")) {
      const targetName = base.slice(4);
      if (targetName && targetName !== "." && targetName !== "..") {
        const targetPath = parent === "/" ? `/${targetName}` : `${parent}/${targetName}`;
        if (watchedSet.has(targetPath) || watchedList.some((p) => p.startsWith(`${targetPath}/`))) {
          layerWhiteouts.add(targetPath);
        }
      }
      return;
    }

    if (!watchedSet.has(normalized)) return;
    const kind: PathEntryKind = typeflag === "5" ? "dir" : typeflag === "2" ? "symlink" : "other";
    const priorInLayer = layerEntries.get(normalized);
    // Stay fail-closed if a layer declares a symlink or non-directory (including a hardlink
    // targeting an unwatched symlink) and later re-mentions the path as a directory without whiteout.
    if (priorInLayer !== undefined && priorInLayer !== "dir" && kind === "dir") return;
    layerEntries.set(normalized, kind);
  };

  const processHeaderBlock = (block: Buffer) => {
    let allZero = true;
    for (let i = 0; i < TAR_BLOCK_SIZE; i++) {
      if (block[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) {
      zeroBlocks += 1;
      return;
    }
    // Fail closed on any non-zero block following an EOF zero block (both Go archive/tar's
    // 1-zero-block ErrHeader and post-EOF smuggling after 2 zero blocks).
    if (zeroBlocks > 0) {
      fail("malformed_tar");
      return;
    }

    if (!verifyTarChecksum(block)) {
      fail("malformed_tar");
      return;
    }
    const typeByte = block[156]!;
    const typeflag = typeByte === 0 ? "0" : String.fromCharCode(typeByte);
    const headerSize = parseTarSize(block);
    if (headerSize === null) {
      fail("malformed_tar");
      return;
    }

    if (typeflag === "L" || typeflag === "x" || typeflag === "g") {
      if (headerSize > MAX_EXTENDED_HEADER_BYTES) {
        fail("malformed_tar");
        return;
      }
      captureKind = typeflag === "L" ? "gnu_longname" : typeflag === "x" ? "pax_next" : "pax_global";
      captureChunks = [];
      captureRemaining = headerSize;
      skipPadBytes = (TAR_BLOCK_SIZE - (headerSize % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;
      if (headerSize === 0) {
        finalizeCapture();
      }
      return;
    }

    // Fail closed on old GNU sparse headers ('S'), which may carry variable extension blocks.
    if (typeflag === "S") {
      fail("malformed_tar");
      return;
    }

    // GNU LongLink ('K') or volume header ('V') don't define a filesystem path of their own.
    if (typeflag === "K" || typeflag === "V") {
      skipDataBytes = headerSize;
      skipPadBytes = (TAR_BLOCK_SIZE - (headerSize % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;
      return;
    }

    const resolvedSize =
      nextPaxSize !== null ? nextPaxSize : nextPaxSizeCleared ? headerSize : (globalPaxSize ?? headerSize);
    nextPaxSize = null;
    nextPaxSizeCleared = false;
    // Match Go archive/tar `isHeaderOnlyType`: link/symlink/dev/dir/fifo headers have zero data blocks.
    const dataSize = HEADER_ONLY_TYPEFLAGS.has(typeflag) ? 0 : resolvedSize;
    const pad = (TAR_BLOCK_SIZE - (dataSize % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;

    const isPosixUstar = block.subarray(257, 262).toString("ascii") === "ustar" && block[262] === 0;
    const isStar =
      isPosixUstar &&
      block.subarray(263, 265).toString("ascii") === "00" &&
      block[508] === 0x74 &&
      block[509] === 0x61 &&
      block[510] === 0x72 &&
      block[511] === 0x00;
    const ustarName = readCString(block, 0, 100);
    const ustarPrefix = isStar
      ? readCString(block, 345, 131)
      : isPosixUstar
        ? readCString(block, 345, 155)
        : "";
    const defaultName = ustarPrefix ? `${ustarPrefix}/${ustarName}` : ustarName;
    const effectivePath =
      nextPaxPath !== null
        ? nextPaxPath
        : nextPaxPathCleared
          ? (nextGnuLongName ?? defaultName)
          : (nextGnuLongName ?? globalPaxPath ?? defaultName);
    nextPaxPath = null;
    nextPaxPathCleared = false;
    nextGnuLongName = null;

    recordMember(effectivePath, typeflag);
    skipDataBytes = dataSize;
    skipPadBytes = pad;
  };

  const finalizeCapture = () => {
    const payload = Buffer.concat(captureChunks);
    if (captureKind === "gnu_longname") {
      const name = readCString(payload, 0, payload.length);
      nextGnuLongName = name.length > 0 ? name : null;
    } else if (captureKind === "pax_next") {
      const meta = parsePaxRecords(payload);
      if (meta === null) {
        fail("malformed_tar");
      } else {
        if ("path" in meta) {
          if (meta.path === null) {
            nextPaxPath = null;
            nextPaxPathCleared = true;
          } else {
            nextPaxPath = meta.path ?? null;
            nextPaxPathCleared = false;
          }
        }
        if ("size" in meta) {
          if (meta.size === null) {
            nextPaxSize = null;
            nextPaxSizeCleared = true;
          } else {
            nextPaxSize = meta.size ?? null;
            nextPaxSizeCleared = false;
          }
        }
      }
    } else if (captureKind === "pax_global") {
      const meta = parsePaxRecords(payload);
      if (meta === null) {
        fail("malformed_tar");
      } else {
        if ("path" in meta) globalPaxPath = meta.path ?? null;
        if ("size" in meta) globalPaxSize = meta.size ?? null;
      }
    }
    captureKind = null;
    captureChunks = [];
    captureRemaining = 0;
  };

  return {
    enabled: true,
    startLayer() {
      if (failure) return;
      if (inLayer) {
        fail("malformed_tar");
        return;
      }
      inLayer = true;
      layerOpaqueDirs = new Set();
      layerWhiteouts = new Set();
      layerEntries = new Map();
      headerBuf = Buffer.alloc(TAR_BLOCK_SIZE);
      headerFill = 0;
      zeroBlocks = 0;
      skipDataBytes = 0;
      skipPadBytes = 0;
      captureKind = null;
      captureChunks = [];
      captureRemaining = 0;
      nextPaxPath = null;
      nextPaxPathCleared = false;
      globalPaxPath = null;
      nextPaxSize = null;
      nextPaxSizeCleared = false;
      globalPaxSize = null;
      nextGnuLongName = null;
    },
    write(chunk: Buffer) {
      if (failure || !inLayer || chunk.length === 0) return;
      let offset = 0;
      while (offset < chunk.length && !failure) {
        if (captureRemaining > 0) {
          const take = Math.min(captureRemaining, chunk.length - offset);
          captureChunks.push(Buffer.from(chunk.subarray(offset, offset + take)));
          offset += take;
          captureRemaining -= take;
          if (captureRemaining === 0) {
            finalizeCapture();
          }
          continue;
        }
        if (skipDataBytes > 0) {
          const take = Math.min(skipDataBytes, chunk.length - offset);
          offset += take;
          skipDataBytes -= take;
          continue;
        }
        if (skipPadBytes > 0) {
          const take = Math.min(skipPadBytes, chunk.length - offset);
          offset += take;
          skipPadBytes -= take;
          continue;
        }
        const need = TAR_BLOCK_SIZE - headerFill;
        const take = Math.min(need, chunk.length - offset);
        chunk.copy(headerBuf, headerFill, offset, offset + take);
        headerFill += take;
        offset += take;
        if (headerFill === TAR_BLOCK_SIZE) {
          headerFill = 0;
          processHeaderBlock(headerBuf);
        }
      }
    },
    endLayer() {
      if (failure) {
        inLayer = false;
        return;
      }
      if (!inLayer) {
        fail("malformed_tar");
        return;
      }
      inLayer = false;
      if (headerFill !== 0 || skipDataBytes !== 0 || skipPadBytes !== 0 || captureRemaining !== 0) {
        fail("malformed_tar");
        return;
      }
      // 1. Apply whiteouts from this layer against prior merged layers.
      for (const opaqueDir of layerOpaqueDirs) {
        const prefix = opaqueDir === "/" ? "/" : `${opaqueDir}/`;
        for (const key of [...merged.keys()]) {
          if (key.startsWith(prefix)) merged.delete(key);
        }
      }
      for (const whiteout of layerWhiteouts) {
        for (const key of [...merged.keys()]) {
          if (key === whiteout || key.startsWith(`${whiteout}/`)) merged.delete(key);
        }
      }
      // 2. Apply this layer's watched entries. A prior-layer symlink or non-directory (such as a
      // hardlink targeting an unwatched symlink) is NOT cleared by a plain directory entry unless
      // an explicit whiteout deleted it above (fail-closed against overlayfs extraction semantics).
      for (const [path, kind] of layerEntries) {
        const prior = merged.get(path);
        if (prior !== undefined && prior !== "dir" && kind === "dir") continue;
        merged.set(path, kind);
      }
    },
    result(): TarVolumeScanResult {
      if (failure) return failure;
      if (inLayer) return { ok: false, reason: "malformed_tar" };
      for (const prefix of watchedList) {
        const kind = merged.get(prefix);
        if (kind === "symlink") return { ok: false, reason: "symlink", path: prefix };
        if (kind === "other") return { ok: false, reason: "non_directory", path: prefix };
      }
      return { ok: true };
    },
  };
}
