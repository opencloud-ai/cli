import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import * as tar from "tar";
import { afterEach, describe, expect, it } from "vitest";
import type { ContainerImageBuild } from "@opencloud/contracts/control-plane";
import {
  packImageBuildContext,
  parseImageBuildArgs,
  pollImageBuild,
  runDockerLogin,
} from "./images.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("parseImageBuildArgs", () => {
  it("parses valid KEY=VALUE pairs including values with =", () => {
    expect(parseImageBuildArgs(["NODE_ENV=production", "URL=https://a.test?x=1&y=2"])).toEqual({
      NODE_ENV: "production",
      URL: "https://a.test?x=1&y=2",
    });
  });

  it("rejects malformed names and excessive counts", () => {
    expect(() => parseImageBuildArgs(["MISSING_EQUALS"])).toThrow(/KEY=VALUE/);
    expect(() => parseImageBuildArgs(["1BAD=val"])).toThrow(/Invalid --build-arg name/);
    const tooMany = Array.from({ length: 33 }, (_, i) => `K_${i}=v`);
    expect(() => parseImageBuildArgs(tooMany)).toThrow(/At most 32/);
  });
});

describe("packImageBuildContext", () => {
  it("packs files honoring .dockerignore and produces a valid .tar.gz", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "cli-img-ctx-"));
    tempDirs.push(dir);
    await mkdir(path.join(dir, "node_modules", "pkg"), { recursive: true });
    await mkdir(path.join(dir, "src"), { recursive: true });
    await writeFile(path.join(dir, ".dockerignore"), "node_modules\n*.log\n!keep.log\n");
    await writeFile(path.join(dir, "Dockerfile"), "FROM alpine:3.21\nCOPY src /app/src\n");
    await writeFile(path.join(dir, "src", "index.js"), "console.log('ok');\n");
    await writeFile(path.join(dir, "node_modules", "pkg", "index.js"), "ignored");
    await writeFile(path.join(dir, "debug.log"), "ignored");
    await writeFile(path.join(dir, "keep.log"), "kept");

    const packed = await packImageBuildContext(dir, "Dockerfile");
    try {
      expect(packed.compressedBytes).toBeGreaterThan(0);
      const listed: string[] = [];
      await tar.t({
        file: packed.archivePath,
        onReadEntry(entry) {
          listed.push(entry.path);
        },
      });
      expect(listed.sort()).toEqual([".dockerignore", "Dockerfile", "keep.log", "src/index.js"]);
    } finally {
      await packed.cleanup();
    }
  });

  it("rejects missing Dockerfile and escaping symlinks", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "cli-img-err-"));
    const outside = await mkdtemp(path.join(os.tmpdir(), "cli-img-outside-"));
    tempDirs.push(dir, outside);
    await writeFile(path.join(outside, "secret.txt"), "nope");

    await expect(packImageBuildContext(dir, "Dockerfile")).rejects.toThrow(/was not found/);

    await writeFile(path.join(dir, "Dockerfile"), "FROM alpine:3.21\n");
    await symlink(path.join(outside, "secret.txt"), path.join(dir, "escape.txt"));
    await expect(packImageBuildContext(dir, "Dockerfile")).rejects.toThrow(/outside the build context/);
  });
});

describe("pollImageBuild", () => {
  const baseBuild = (status: ContainerImageBuild["status"]): ContainerImageBuild => ({
    id: "10000000-0000-4000-8000-000000000099",
    organisationId: "10000000-0000-4000-8000-000000000010",
    appId: "10000000-0000-4000-8000-000000000001",
    targetRepository: "apps/10000000-0000-4000-8000-000000000001/worker",
    targetTag: "v1",
    dockerfilePath: "Dockerfile",
    status,
    imageDigest: status === "succeeded" ? `cr.example.test/apps/10000000-0000-4000-8000-000000000001/worker@sha256:${"a".repeat(64)}` : null,
    contextUploadUrl: null,
    vcpu: 2,
    memoryMib: 2048,
    timeoutSeconds: 600,
    guestExitCode: status === "succeeded" ? 0 : null,
    errorCode: null,
    errorMessage: null,
    billedVcpuSeconds: "4",
    logTail: "done",
    logTruncated: false,
    startedAt: "2026-12-01T00:00:00.000Z",
    finishedAt: status === "succeeded" ? "2026-12-01T00:00:04.000Z" : null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:04.000Z",
  });

  it("polls until terminal status", async () => {
    const states: ContainerImageBuild["status"][] = ["queued", "running", "succeeded"];
    let calls = 0;
    const result = await pollImageBuild(async () => baseBuild(states[calls++]!), { intervalMs: 5, timeoutMs: 2_000 });
    expect(result.status).toBe("succeeded");
    expect(calls).toBe(3);
  });

  it("times out cleanly when build stays running", async () => {
    await expect(
      pollImageBuild(async () => baseBuild("running"), { intervalMs: 10, timeoutMs: 25 }),
    ).rejects.toThrow(/Timed out waiting for image build/);
  });
});

describe("runDockerLogin", () => {
  it("pipes the secret over stdin only and redacts it from stderr on failure", async () => {
    const secret = "ocrt_super_secret_value_123456";
    let capturedArgs: string[] = [];
    let stdinData = "";
    const fakeSpawn = ((_cmd: string, args: string[]) => {
      capturedArgs = args;
      const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stderr: PassThrough };
      child.stdin = new PassThrough();
      child.stderr = new PassThrough();
      child.stdin.on("data", (c) => { stdinData += String(c); });
      child.stdin.on("finish", () => {
        child.emit("close", 0);
      });
      return child;
    }) as never;

    await runDockerLogin("cr.opencloud.ai", "opencloud", secret, fakeSpawn);
    expect(capturedArgs).toEqual(["login", "--username", "opencloud", "--password-stdin", "cr.opencloud.ai"]);
    expect(capturedArgs.join(" ")).not.toContain(secret);
    expect(stdinData).toBe(secret);

    const failSpawn = (() => {
      const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stderr: PassThrough };
      child.stdin = new PassThrough();
      child.stderr = new PassThrough();
      child.stdin.on("finish", () => {
        child.stderr.write(`bad token ${secret}`);
        child.stderr.end();
        child.emit("close", 1);
      });
      return child;
    }) as never;
    await expect(runDockerLogin("cr.opencloud.ai", "opencloud", secret, failSpawn)).rejects.toThrow("[REDACTED]");
  });
});
