import path from "node:path";
import {
  buildBundle as buildPackageBundle,
  type BuiltBundle,
  type BundleOptions,
} from "@opencloud/bundler";
import type { OpenCloudManifest } from "@opencloud/contracts";
import { sdkVersionAtLeast } from "@opencloud/contracts";
import { CONTAINER_SDK_VERSION, DEFAULT_SDK_VERSION } from "./sdk-version.js";

export * from "@opencloud/bundler";

/**
 * The bundler's buildBundle, with the CLI choosing the SDK version a manifest
 * that pins none gets (SDK 2.10.0; see ./sdk-version.ts). A pinned version is
 * never changed.
 */
export async function buildBundle(
  directory: string,
  options: BundleOptions = {},
): Promise<BuiltBundle> {
  return buildPackageBundle(directory, {
    ...options,
    defaultSdkVersion: options.defaultSdkVersion ?? DEFAULT_SDK_VERSION,
  });
}

/** A warning this CLI adds to the bundler's, in the same shape. */
export interface CliBundleWarning {
  code: "CONTAINERS_NEED_SDK_2_9";
  path: string;
  message: string;
}

/**
 * A manifest that declares containers but pins an SDK older than 2.9.0, the
 * first whose Functions can call them (and what an unpinned one with
 * containers gets). OpenCloud accepts it, so this warns and names the fix.
 */
export function cliBundleWarnings(bundle: BuiltBundle): CliBundleWarning[] {
  const manifest = bundle.manifest;
  if (manifest.schemaVersion !== 3 || !manifest.containers?.length) return [];
  const version = manifest.runtime.sdk.version;
  if (sdkVersionAtLeast(version, CONTAINER_SDK_VERSION)) return [];
  return [{
    code: "CONTAINERS_NEED_SDK_2_9",
    path: bundle.sourceManifest,
    message: `${bundle.sourceManifest} declares containers but pins runtime SDK ${version}; Functions can call containers only from SDK ${CONTAINER_SDK_VERSION}. Set runtime.sdk.version: ${CONTAINER_SDK_VERSION} in ${bundle.sourceManifest}.`,
  }];
}

/** CLI draft/recovery transport uses the same optional-field omissions as bundles. */
export function serializeBundleManifest(manifest: OpenCloudManifest): string {
  const archiveManifest: Record<string, unknown> = { ...manifest };
  if (manifest.queues.length === 0) delete archiveManifest.queues;
  if (Object.keys(manifest.integrations).length === 0) delete archiveManifest.integrations;
  return `${JSON.stringify(archiveManifest, null, 2)}\n`;
}
