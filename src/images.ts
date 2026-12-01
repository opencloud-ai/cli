import { spawn } from "node:child_process";
import { lstat, mkdtemp, opendir, readFile, realpath, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ignore from "ignore";
import * as tar from "tar";
import {
  containerImageDockerfilePathSchema,
  type ContainerImageBuild,
} from "@opencloud/contracts/control-plane";
import { callerFailure } from "./caller-failure.js";
import { CliContractError } from "./cli-contract-error.js";

/** Compressed .tar.gz threshold below which base64 fits inside the 32 MiB inline JSON build body. */
export const IMAGE_BUILD_INLINE_MAX_COMPRESSED_BYTES = 24 * 1024 * 1024;
/** Server maximum compressed .tar.gz context size for PUT .../context uploads. */
export const IMAGE_BUILD_CONTEXT_MAX_COMPRESSED_BYTES = 100 * 1024 * 1024;
/** Server maximum unpacked context size. */
export const IMAGE_BUILD_CONTEXT_MAX_UNPACKED_BYTES = 512 * 1024 * 1024;
/** Server maximum file count inside a build context archive. */
export const IMAGE_BUILD_CONTEXT_MAX_FILES = 20_000;

export const IMAGE_BUILD_TERMINAL_STATUSES = new Set<ContainerImageBuild["status"]>([
  "succeeded",
  "failed",
  "cancelled",
  "expired",
]);

export function parseImageBuildArgs(values: readonly string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (const raw of values) {
    const equals = raw.indexOf("=");
    if (equals <= 0) {
      throw callerFailure(
        new CliContractError(
          "INVALID_BUILD_ARG",
          `Invalid --build-arg ${JSON.stringify(raw)}: expected KEY=VALUE`,
        ),
      );
    }
    const key = raw.slice(0, equals);
    const value = raw.slice(equals + 1);
    if (key.length > 128 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw callerFailure(
        new CliContractError(
          "INVALID_BUILD_ARG",
          `Invalid --build-arg name ${JSON.stringify(key)}: use letters, digits, and underscores starting with a letter or underscore`,
        ),
      );
    }
    if (value.length > 2_048) {
      throw callerFailure(
        new CliContractError(
          "INVALID_BUILD_ARG",
          `--build-arg ${key} exceeds the 2048-character value limit`,
        ),
      );
    }
    args[key] = value;
  }
  if (Object.keys(args).length > 32) {
    throw callerFailure(
      new CliContractError(
        "INVALID_BUILD_ARG",
        "At most 32 --build-arg entries may be supplied",
      ),
    );
  }
  return args;
}

export interface PackedImageBuildContext {
  readonly archivePath: string;
  readonly compressedBytes: number;
  readonly unpackedBytes: number;
  readonly fileCount: number;
  readonly cleanup: () => Promise<void>;
}

function isWithinRoot(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function packImageBuildContext(
  contextDirectory: string,
  dockerfilePathRaw: string,
): Promise<PackedImageBuildContext> {
  let dockerfilePath: string;
  try {
    dockerfilePath = containerImageDockerfilePathSchema.parse(dockerfilePathRaw);
  } catch (error) {
    throw callerFailure(error);
  }

  let root: string;
  try {
    const rootStat = await stat(contextDirectory);
    if (!rootStat.isDirectory()) {
      throw new CliContractError("INVALID_BUILD_CONTEXT", `Build context path is not a directory: ${contextDirectory}`);
    }
    root = await realpath(contextDirectory);
  } catch (error) {
    if (error instanceof CliContractError) throw callerFailure(error);
    throw callerFailure(
      new CliContractError("INVALID_BUILD_CONTEXT", `Build context directory is unreadable: ${contextDirectory}`),
    );
  }

  const dockerfileAbsolute = path.resolve(root, ...dockerfilePath.split("/"));
  try {
    const dockerfileReal = await realpath(dockerfileAbsolute);
    const dockerfileStat = await stat(dockerfileReal);
    if (!isWithinRoot(root, dockerfileReal) || !dockerfileStat.isFile()) {
      throw new CliContractError(
        "INVALID_DOCKERFILE",
        `Dockerfile ${dockerfilePath} must be a regular file inside the build context`,
      );
    }
  } catch (error) {
    if (error instanceof CliContractError) throw callerFailure(error);
    throw callerFailure(
      new CliContractError(
        "INVALID_DOCKERFILE",
        `Dockerfile ${dockerfilePath} was not found in ${contextDirectory}`,
      ),
    );
  }

  const dockerignore = ignore();
  let hasNegation = false;
  try {
    const dockerignorePath = path.join(root, ".dockerignore");
    const dockerignoreStat = await lstat(dockerignorePath);
    if (dockerignoreStat.isFile()) {
      const text = await readFile(dockerignorePath, "utf8");
      const lines = text.split(/\r?\n/);
      hasNegation = lines.some((line) => line.trimStart().startsWith("!"));
      dockerignore.add(lines);
    }
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) {
      throw callerFailure(error);
    }
  }

  const entries: string[] = [];
  let unpackedBytes = 0;

  async function walk(directory: string, relativePrefix: string): Promise<void> {
    const stream = await opendir(directory);
    const names: string[] = [];
    for await (const dirent of stream) names.push(dirent.name);
    names.sort();
    for (const name of names) {
      const relative = relativePrefix ? `${relativePrefix}/${name}` : name;
      const absolute = path.join(directory, name);
      const metadata = await lstat(absolute);
      const isDir = metadata.isDirectory();
      const ignored =
        relative !== dockerfilePath &&
        relative !== ".dockerignore" &&
        dockerignore.ignores(isDir ? `${relative}/` : relative);
      if (ignored && (!isDir || !hasNegation)) continue;
      if (isDir) {
        await walk(absolute, relative);
        continue;
      }
      if (ignored) continue;
      if (metadata.isSymbolicLink()) {
        const resolved = await realpath(absolute).catch(() => null);
        if (!resolved || !isWithinRoot(root, resolved)) {
          throw callerFailure(
            new CliContractError(
              "INVALID_BUILD_CONTEXT",
              `Symlink ${relative} points outside the build context directory`,
            ),
          );
        }
        entries.push(relative);
      } else if (metadata.isFile()) {
        unpackedBytes += metadata.size;
        if (unpackedBytes > IMAGE_BUILD_CONTEXT_MAX_UNPACKED_BYTES) {
          throw callerFailure(
            new CliContractError(
              "BUILD_CONTEXT_TOO_LARGE",
              `Build context exceeds the 512 MiB unpacked limit (add large artifacts to .dockerignore)`,
            ),
          );
        }
        entries.push(relative);
      } else {
        throw callerFailure(
          new CliContractError(
            "INVALID_BUILD_CONTEXT",
            `Unsupported file type in build context: ${relative}`,
          ),
        );
      }
      if (entries.length > IMAGE_BUILD_CONTEXT_MAX_FILES) {
        throw callerFailure(
          new CliContractError(
            "BUILD_CONTEXT_TOO_LARGE",
            `Build context exceeds the ${IMAGE_BUILD_CONTEXT_MAX_FILES}-file limit (add build/dependency directories to .dockerignore)`,
          ),
        );
      }
    }
  }

  await walk(root, "");
  if (!entries.includes(dockerfilePath)) entries.push(dockerfilePath);
  entries.sort();

  const tempDirectory = await mkdtemp(path.join(os.tmpdir(), "opencloud-image-context-"));
  const archivePath = path.join(tempDirectory, "context.tar.gz");
  const cleanup = async () => {
    await rm(tempDirectory, { recursive: true, force: true });
  };
  try {
    await tar.c(
      {
        gzip: true,
        portable: true,
        noMtime: true,
        cwd: root,
        file: archivePath,
      },
      entries,
    );
    const archiveStat = await stat(archivePath);
    if (archiveStat.size > IMAGE_BUILD_CONTEXT_MAX_COMPRESSED_BYTES) {
      throw callerFailure(
        new CliContractError(
          "BUILD_CONTEXT_TOO_LARGE",
          `Compressed build context (${archiveStat.size} bytes) exceeds the 100 MiB upload limit`,
        ),
      );
    }
    return {
      archivePath,
      compressedBytes: archiveStat.size,
      unpackedBytes,
      fileCount: entries.length,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export async function pollImageBuild(
  fetchBuild: () => Promise<ContainerImageBuild>,
  options: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<ContainerImageBuild> {
  const intervalMs = options.intervalMs ?? 2_000;
  const timeoutMs = options.timeoutMs ?? 20 * 60_000;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const current = await fetchBuild();
    if (IMAGE_BUILD_TERMINAL_STATUSES.has(current.status)) return current;
    if (Date.now() >= deadline) {
      throw new CliContractError(
        "IMAGE_BUILD_WAIT_TIMEOUT",
        `Timed out waiting for image build ${current.id} (current status: ${current.status}). Inspect it later with opencloud images build-get.`,
        { details: { buildId: current.id, status: current.status } },
      );
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(intervalMs, Math.max(50, deadline - Date.now()))));
  }
}

export async function runDockerLogin(
  registryHost: string,
  username: string,
  secret: string,
  spawnProcess: typeof spawn = spawn,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawnProcess(
      "docker",
      ["login", "--username", username, "--password-stdin", registryHost],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer | string) => {
      if (stderr.length < 2_000) stderr += String(chunk);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        reject(
          callerFailure(
            new CliContractError(
              "DOCKER_NOT_FOUND",
              "The docker CLI was not found in PATH. Install Docker, or create a workspace registry token with opencloud images tokens create.",
            ),
          ),
        );
        return;
      }
      reject(new CliContractError("DOCKER_LOGIN_FAILED", `docker login failed: ${error.message}`));
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      const sanitized = stderr.replaceAll(secret, "[REDACTED]").trim().slice(0, 400);
      reject(
        new CliContractError(
          "DOCKER_LOGIN_FAILED",
          sanitized
            ? `docker login failed (exit ${code ?? "unknown"}): ${sanitized}`
            : `docker login failed with exit code ${code ?? "unknown"}`,
        ),
      );
    });
    child.stdin?.end(secret);
  });
}
