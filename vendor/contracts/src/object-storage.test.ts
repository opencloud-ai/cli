import { describe, expect, it } from "vitest";
import {
  manifestStorageSchema,
  normalizeManifestStorageS3,
  s3BucketEnvVarName,
  s3BucketNameSchema,
  s3LogicalBucketNameSchema,
  s3ObjectTagsSchema,
  s3UserMetadataSchema,
  S3_WORKSPACE_PLAN_LIMITS,
} from "./object-storage.js";
import { openCloudManifestSchema } from "./manifest.js";
import { renderInstallationSections, CANONICAL_INSTALLATION_FEATURES } from "./installation-sections.js";

const baseV3Manifest = {
  schemaVersion: 3 as const,
  appId: "11111111-1111-4111-8111-111111111111",
  frontend: { directory: "web", spa: true },
  runtime: { sdk: { version: "2.9.0" as const } },
};

describe("object-storage contracts", () => {
  it("validates bucket names without dots and logical names", () => {
    expect(s3BucketNameSchema.safeParse("uploads-k3x9q2").success).toBe(true);
    expect(s3BucketNameSchema.safeParse("abc").success).toBe(true);
    expect(s3BucketNameSchema.safeParse("has.dot").success).toBe(false);
    expect(s3BucketNameSchema.safeParse("Upper").success).toBe(false);
    expect(s3BucketNameSchema.safeParse("-leading").success).toBe(false);
    expect(s3BucketNameSchema.safeParse("ab").success).toBe(false);
    expect(s3BucketNameSchema.safeParse("xn--punycode").success).toBe(false);

    expect(s3LogicalBucketNameSchema.safeParse("uploads").success).toBe(true);
    expect(s3LogicalBucketNameSchema.safeParse("user-avatars").success).toBe(true);
    expect(s3LogicalBucketNameSchema.safeParse("user_avatars").success).toBe(false);
    expect(s3BucketEnvVarName("user-avatars")).toBe("OPENCLOUD_S3_BUCKET_USER_AVATARS");
  });

  it("normalizes storage.s3 manifest shapes and rejects duplicate buckets or AWS env collisions", () => {
    expect(normalizeManifestStorageS3(undefined)).toEqual({
      enabled: false,
      explicitlyDisabled: false,
      buckets: [],
      awsEnvironment: false,
    });
    expect(normalizeManifestStorageS3(manifestStorageSchema.parse({ s3: false }))).toEqual({
      enabled: false,
      explicitlyDisabled: true,
      buckets: [],
      awsEnvironment: false,
    });
    expect(normalizeManifestStorageS3(manifestStorageSchema.parse({ s3: true }))).toEqual({
      enabled: true,
      explicitlyDisabled: false,
      buckets: [],
      awsEnvironment: false,
    });
    expect(
      normalizeManifestStorageS3(
        manifestStorageSchema.parse({ s3: { buckets: ["uploads", "avatars"], awsEnvironment: true } }),
      ),
    ).toEqual({
      enabled: true,
      explicitlyDisabled: false,
      buckets: ["uploads", "avatars"],
      awsEnvironment: true,
    });

    const valid = openCloudManifestSchema.safeParse({
      ...baseV3Manifest,
      storage: { s3: { buckets: ["uploads", "avatars"], awsEnvironment: true } },
    });
    expect(valid.success).toBe(true);

    const dupBuckets = openCloudManifestSchema.safeParse({
      ...baseV3Manifest,
      storage: { s3: { buckets: ["uploads", "uploads"] } },
    });
    expect(dupBuckets.success).toBe(false);

    const awsCollision = openCloudManifestSchema.safeParse({
      ...baseV3Manifest,
      storage: { s3: { awsEnvironment: true } },
      containers: [
        {
          name: "worker",
          kind: "worker",
          image: "ghcr.io/example/worker:1.0@sha256:" + "a".repeat(64),
          cpu: 0.5,
          memoryMiB: 256,
          egress: "internet-http",
          env: { AWS_ACCESS_KEY_ID: "custom" },
          worker: { replicas: 1 },
        },
      ],
    });
    expect(awsCollision.success).toBe(false);
  });

  it("enforces S3 tag and user-metadata size limits", () => {
    expect(s3ObjectTagsSchema.safeParse({ a: "1", b: "2" }).success).toBe(true);
    const eleven = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, "v"]));
    expect(s3ObjectTagsSchema.safeParse(eleven).success).toBe(false);
    expect(s3ObjectTagsSchema.safeParse({ ["k".repeat(129)]: "v" }).success).toBe(false);
    expect(s3ObjectTagsSchema.safeParse({ k: "v".repeat(257) }).success).toBe(false);

    expect(s3UserMetadataSchema.safeParse({ author: "alice" }).success).toBe(true);
    expect(s3UserMetadataSchema.safeParse({ big: "x".repeat(2046) }).success).toBe(false);
  });

  it("disables S3 on Free and defines Pro and Enterprise workspace limits", () => {
    expect(S3_WORKSPACE_PLAN_LIMITS.free.enabled).toBe(false);
    expect(S3_WORKSPACE_PLAN_LIMITS.pro.enabled).toBe(true);
    expect(S3_WORKSPACE_PLAN_LIMITS.pro.downloadBytesPerDay).toBe("30000000000");
    expect(S3_WORKSPACE_PLAN_LIMITS.enterprise.buckets).toBe(500);
  });

  it("renders object-storage-s3 installation blocks", () => {
    const md = "A\n<!-- installation: object-storage-s3 -->\nS3\n<!-- /installation -->\n<!-- installation: no-object-storage-s3 -->\nNO_S3\n<!-- /installation -->\nB\n";
    expect(renderInstallationSections(md, CANONICAL_INSTALLATION_FEATURES)).toBe("A\nS3\nB\n");
    expect(renderInstallationSections(md, { ...CANONICAL_INSTALLATION_FEATURES, objectStorageS3: false })).toBe("A\nNO_S3\nB\n");
  });
});
