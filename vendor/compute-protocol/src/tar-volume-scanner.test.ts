import { describe, expect, it } from "vitest";
import { createTarVolumePathScanner, imageVolumeAncestorPrefixes } from "./tar-volume-scanner.js";

function tarBlock(fields: {
  name: string;
  typeflag: string;
  size?: number;
  prefix?: string;
  linkname?: string;
}): Buffer {
  const buf = Buffer.alloc(512);
  buf.write(fields.name, 0, Math.min(100, Buffer.byteLength(fields.name)), "utf8");
  buf.write("0000755\0", 100, 8, "ascii");
  buf.write("0000000\0", 108, 8, "ascii");
  buf.write("0000000\0", 116, 8, "ascii");
  const sizeOctal = `${(fields.size ?? 0).toString(8).padStart(11, "0")}\0`;
  buf.write(sizeOctal, 124, 12, "ascii");
  buf.write("00000000000\0", 136, 12, "ascii");
  buf.fill(0x20, 148, 156);
  buf.write(fields.typeflag, 156, 1, "ascii");
  if (fields.linkname) {
    buf.write(fields.linkname, 157, Math.min(100, Buffer.byteLength(fields.linkname)), "utf8");
  }
  buf.write("ustar\0", 257, 6, "ascii");
  buf.write("00", 263, 2, "ascii");
  if (fields.prefix) {
    buf.write(fields.prefix, 345, Math.min(155, Buffer.byteLength(fields.prefix)), "utf8");
  }
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += buf[i]!;
  buf.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return buf;
}

function tarEntry(fields: {
  name: string;
  typeflag: string;
  content?: Buffer;
  prefix?: string;
  linkname?: string;
}): Buffer {
  const data = fields.content ?? Buffer.alloc(0);
  const pad = (512 - (data.length % 512)) % 512;
  return Buffer.concat([
    tarBlock({ ...fields, size: data.length }),
    data,
    Buffer.alloc(pad),
  ]);
}

function paxRecord(key: string, value: string): Buffer {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body) + 1;
  while (Buffer.byteLength(`${len}${body}`) !== len) {
    len = Buffer.byteLength(`${len}${body}`);
  }
  return Buffer.from(`${len}${body}`, "utf8");
}

function buildTar(entries: Buffer[]): Buffer {
  return Buffer.concat([...entries, Buffer.alloc(1024)]);
}

describe("createTarVolumePathScanner", () => {
  it("computes deduplicated depth-ordered ancestor prefixes", () => {
    expect(imageVolumeAncestorPrefixes(["/var/lib/postgresql/data", "/var/lib/mysql"])).toEqual([
      "/var",
      "/var/lib",
      "/var/lib/mysql",
      "/var/lib/postgresql",
      "/var/lib/postgresql/data",
    ]);
  });

  it("passes clean directory trees and unrelated symlinks", () => {
    const scanner = createTarVolumePathScanner(["/var/lib/postgresql/data"]);
    const layer = buildTar([
      tarEntry({ name: "var/", typeflag: "5" }),
      tarEntry({ name: "var/lib/", typeflag: "5" }),
      tarEntry({ name: "var/lib/postgresql/", typeflag: "5" }),
      tarEntry({ name: "var/lib/postgresql/data/", typeflag: "5" }),
      tarEntry({ name: "bin/sh", typeflag: "2", linkname: "/bin/busybox" }),
    ]);
    scanner.startLayer();
    // Feed in tiny odd-sized chunks to test streaming boundary handling.
    for (let i = 0; i < layer.length; i += 73) {
      scanner.write(layer.subarray(i, i + 73));
    }
    scanner.endLayer();
    expect(scanner.result()).toEqual({ ok: true });
  });

  it("rejects symlink at exact VOLUME destination or any ancestor prefix", () => {
    const exactScanner = createTarVolumePathScanner(["/alias"]);
    exactScanner.startLayer();
    exactScanner.write(buildTar([tarEntry({ name: "alias", typeflag: "2", linkname: "/var/lib/postgresql/data/pg_wal" })]));
    exactScanner.endLayer();
    expect(exactScanner.result()).toEqual({ ok: false, reason: "symlink", path: "/alias" });

    const ancestorScanner = createTarVolumePathScanner(["/var/lib/app/data"]);
    ancestorScanner.startLayer();
    ancestorScanner.write(
      buildTar([
        tarEntry({ name: "var/", typeflag: "5" }),
        tarEntry({ name: "var/lib/", typeflag: "5" }),
        tarEntry({ name: "var/lib/app", typeflag: "2", linkname: "/etc" }),
      ]),
    );
    ancestorScanner.endLayer();
    expect(ancestorScanner.result()).toEqual({ ok: false, reason: "symlink", path: "/var/lib/app" });
  });

  it("rejects regular files at VOLUME paths and handles PAX extended paths and GNU LongName", () => {
    const fileScanner = createTarVolumePathScanner(["/data/store"]);
    fileScanner.startLayer();
    fileScanner.write(
      buildTar([
        tarEntry({ name: "data/", typeflag: "5" }),
        tarEntry({ name: "data/store", typeflag: "0", content: Buffer.from("not a dir") }),
      ]),
    );
    fileScanner.endLayer();
    expect(fileScanner.result()).toEqual({ ok: false, reason: "non_directory", path: "/data/store" });

    const longPath = `/opt/${"a".repeat(60)}/${"b".repeat(60)}/data`;
    const paxScanner = createTarVolumePathScanner([longPath]);
    paxScanner.startLayer();
    paxScanner.write(
      buildTar([
        tarEntry({ name: "pax", typeflag: "x", content: paxRecord("path", longPath.slice(1)) }),
        tarEntry({ name: "truncated", typeflag: "2", linkname: "/etc" }),
      ]),
    );
    paxScanner.endLayer();
    expect(paxScanner.result()).toEqual({ ok: false, reason: "symlink", path: longPath });

    const gnuScanner = createTarVolumePathScanner([longPath]);
    gnuScanner.startLayer();
    gnuScanner.write(
      buildTar([
        tarEntry({ name: "././@LongLink", typeflag: "L", content: Buffer.from(`${longPath.slice(1)}\0`) }),
        tarEntry({ name: "truncated", typeflag: "2", linkname: "/opencloud" }),
      ]),
    );
    gnuScanner.endLayer();
    expect(gnuScanner.result()).toEqual({ ok: false, reason: "symlink", path: longPath });
  });

  it("keeps prior-layer symlinks fail-closed without whiteout, and honors explicit whiteouts and opaque whiteouts", () => {
    // Without whiteout: later dir entry does not clear a prior symlink.
    const noWh = createTarVolumePathScanner(["/data/sub"]);
    noWh.startLayer();
    noWh.write(buildTar([tarEntry({ name: "data", typeflag: "2", linkname: "/etc" })]));
    noWh.endLayer();
    noWh.startLayer();
    noWh.write(buildTar([tarEntry({ name: "data/", typeflag: "5" }), tarEntry({ name: "data/sub/", typeflag: "5" })]));
    noWh.endLayer();
    expect(noWh.result()).toEqual({ ok: false, reason: "symlink", path: "/data" });

    // With explicit whiteout: clearing symlink and creating real dir passes.
    const withWh = createTarVolumePathScanner(["/data/sub"]);
    withWh.startLayer();
    withWh.write(buildTar([tarEntry({ name: "data", typeflag: "2", linkname: "/etc" })]));
    withWh.endLayer();
    withWh.startLayer();
    withWh.write(
      buildTar([
        tarEntry({ name: ".wh.data", typeflag: "0" }),
        tarEntry({ name: "data/", typeflag: "5" }),
        tarEntry({ name: "data/sub/", typeflag: "5" }),
      ]),
    );
    withWh.endLayer();
    expect(withWh.result()).toEqual({ ok: true });

    // With opaque whiteout on parent directory.
    const opaque = createTarVolumePathScanner(["/var/app/data"]);
    opaque.startLayer();
    opaque.write(
      buildTar([
        tarEntry({ name: "var/", typeflag: "5" }),
        tarEntry({ name: "var/app", typeflag: "2", linkname: "/etc" }),
      ]),
    );
    opaque.endLayer();
    opaque.startLayer();
    opaque.write(
      buildTar([
        tarEntry({ name: "var/.wh..wh..opq", typeflag: "0" }),
        tarEntry({ name: "var/app/", typeflag: "5" }),
        tarEntry({ name: "var/app/data/", typeflag: "5" }),
      ]),
    );
    opaque.endLayer();
    expect(opaque.result()).toEqual({ ok: true });
  });

  it("honors PAX size overrides and fails closed on relative traversal or truncated layers", () => {
    const paxSizedData = Buffer.alloc(600, 0x41);
    const paxSizeBlock = tarBlock({ name: "blob.bin", typeflag: "0", size: 0 });
    const paxPad = Buffer.alloc((512 - (paxSizedData.length % 512)) % 512);
    const paxSizeScanner = createTarVolumePathScanner(["/data"]);
    paxSizeScanner.startLayer();
    paxSizeScanner.write(
      buildTar([
        tarEntry({ name: "pax", typeflag: "x", content: paxRecord("size", String(paxSizedData.length)) }),
        Buffer.concat([paxSizeBlock, paxSizedData, paxPad]),
        tarEntry({ name: "data", typeflag: "2", linkname: "/etc" }),
      ]),
    );
    paxSizeScanner.endLayer();
    expect(paxSizeScanner.result()).toEqual({ ok: false, reason: "symlink", path: "/data" });

    const traversal = createTarVolumePathScanner(["/data"]);
    traversal.startLayer();
    traversal.write(buildTar([tarEntry({ name: "../escape", typeflag: "0" })]));
    traversal.endLayer();
    expect(traversal.result()).toEqual({ ok: false, reason: "malformed_tar" });

    const truncated = createTarVolumePathScanner(["/data"]);
    truncated.startLayer();
    truncated.write(Buffer.alloc(100, 1));
    truncated.endLayer();
    expect(truncated.result()).toEqual({ ok: false, reason: "malformed_tar" });
  });

  it("defeats Go archive/tar parser differentials (header-only size, post-EOF zero blocks, empty/corrupt PAX, STAR prefix, GNU sparse, hardlink stickiness)", () => {
    // 1. Header-only typeflag ('5' dir) with non-zero size must NOT skip the next 512-byte symlink header.
    const dirWithFakeSize = tarBlock({ name: "other/", typeflag: "5", size: 512 });
    const hiddenSymlink = tarEntry({ name: "alias", typeflag: "2", linkname: "/etc" });
    const headerOnlyScanner = createTarVolumePathScanner(["/alias"]);
    headerOnlyScanner.startLayer();
    headerOnlyScanner.write(buildTar([dirWithFakeSize, hiddenSymlink]));
    headerOnlyScanner.endLayer();
    expect(headerOnlyScanner.result()).toEqual({ ok: false, reason: "symlink", path: "/alias" });

    // 2. Non-zero blocks after 1 or 2 zero blocks fail closed (prevents post-EOF whiteout smuggling).
    const postEofScanner = createTarVolumePathScanner(["/alias"]);
    postEofScanner.startLayer();
    postEofScanner.write(buildTar([tarEntry({ name: "alias", typeflag: "2", linkname: "/etc" })]));
    postEofScanner.endLayer();
    postEofScanner.startLayer();
    postEofScanner.write(
      Buffer.concat([
        Buffer.alloc(1024),
        tarEntry({ name: ".wh.alias", typeflag: "0" }),
        tarEntry({ name: "alias/", typeflag: "5" }),
        Buffer.alloc(1024),
      ]),
    );
    postEofScanner.endLayer();
    expect(postEofScanner.result()).toEqual({ ok: false, reason: "malformed_tar" });

    // 3. Empty PAX `path=` unsets override so USTAR name applies (and clears global PAX `path`),
    // while malformed PAX records fail closed.
    const emptyPaxScanner = createTarVolumePathScanner(["/alias"]);
    emptyPaxScanner.startLayer();
    emptyPaxScanner.write(
      buildTar([
        tarEntry({ name: "pax-g", typeflag: "g", content: paxRecord("path", "benign") }),
        tarEntry({ name: "pax-x", typeflag: "x", content: paxRecord("path", "") }),
        tarEntry({ name: "alias", typeflag: "2", linkname: "/etc" }),
      ]),
    );
    emptyPaxScanner.endLayer();
    expect(emptyPaxScanner.result()).toEqual({ ok: false, reason: "symlink", path: "/alias" });

    const corruptPaxScanner = createTarVolumePathScanner(["/alias"]);
    corruptPaxScanner.startLayer();
    corruptPaxScanner.write(
      buildTar([
        tarEntry({ name: "pax-bad", typeflag: "x", content: Buffer.from("not-valid-pax") }),
        tarEntry({ name: "alias", typeflag: "2", linkname: "/etc" }),
      ]),
    );
    corruptPaxScanner.endLayer();
    expect(corruptPaxScanner.result()).toEqual({ ok: false, reason: "malformed_tar" });

    // 4. STAR format (`tar\0` at 508..512) bounds prefix read to 131 bytes (ignoring STAR atime/ctime at 476..500),
    // and GNU old sparse (`S`) fails closed.
    const starPrefix = `${"a".repeat(65)}/${"b".repeat(65)}`; // exact 131 bytes, no NUL at byte 476!
    expect(starPrefix.length).toBe(131);
    const starHeader = Buffer.alloc(512);
    starHeader.write("vol", 0, 3, "utf8");
    starHeader.write("0000755\0", 100, 8, "ascii");
    starHeader.write("0000000\0", 108, 8, "ascii");
    starHeader.write("0000000\0", 116, 8, "ascii");
    starHeader.write("00000000000\0", 124, 12, "ascii");
    starHeader.write("00000000000\0", 136, 12, "ascii");
    starHeader.fill(0x20, 148, 156);
    starHeader.write("2", 156, 1, "ascii");
    starHeader.write("/etc", 157, 4, "utf8");
    starHeader.write("ustar\0", 257, 6, "ascii");
    starHeader.write("00", 263, 2, "ascii");
    starHeader.write(starPrefix, 345, 131, "ascii");
    starHeader.write("12345670000\0", 476, 12, "ascii"); // STAR atime immediately after 131-byte prefix
    starHeader.write("tar\0", 508, 4, "ascii");
    let starSum = 0;
    for (let i = 0; i < 512; i++) starSum += starHeader[i]!;
    starHeader.write(`${starSum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");

    const starVolPath = `/${starPrefix}/vol`;
    const starScanner = createTarVolumePathScanner([starVolPath]);
    starScanner.startLayer();
    starScanner.write(buildTar([starHeader]));
    starScanner.endLayer();
    expect(starScanner.result()).toEqual({ ok: false, reason: "symlink", path: starVolPath });

    const sparseScanner = createTarVolumePathScanner(["/data"]);
    sparseScanner.startLayer();
    sparseScanner.write(buildTar([tarBlock({ name: "sparse.bin", typeflag: "S", size: 512 })]));
    sparseScanner.endLayer();
    expect(sparseScanner.result()).toEqual({ ok: false, reason: "malformed_tar" });

    // 5. Hardlink ('1') to an unwatched symlink stays sticky against an un-whiteouted dir overwrite.
    const hardlinkScanner = createTarVolumePathScanner(["/alias"]);
    hardlinkScanner.startLayer();
    hardlinkScanner.write(
      buildTar([
        tarEntry({ name: "unwatched-link", typeflag: "2", linkname: "/etc" }),
        tarEntry({ name: "alias", typeflag: "1", linkname: "unwatched-link" }),
      ]),
    );
    hardlinkScanner.endLayer();
    hardlinkScanner.startLayer();
    hardlinkScanner.write(buildTar([tarEntry({ name: "alias/", typeflag: "5" })]));
    hardlinkScanner.endLayer();
    expect(hardlinkScanner.result()).toEqual({ ok: false, reason: "non_directory", path: "/alias" });
  });
});
