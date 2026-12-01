import { describe, expect, it } from "vitest";
import {
  containerImageBuildCreateBodySchema,
  containerImageDockerfilePathSchema,
  containerImageNameSchema,
  containerImageTagSchema,
  computeImageControlPlaneOperations,
} from "./compute-images.js";

describe("compute image contracts", () => {
  it("validates image repository names and rejects reserved oc-* prefixes", () => {
    expect(containerImageNameSchema.safeParse("pdf-worker").success).toBe(true);
    expect(containerImageNameSchema.safeParse("team/pdf-worker").success).toBe(true);
    expect(containerImageNameSchema.safeParse("oc-staging/foo").success).toBe(false);
    expect(containerImageNameSchema.safeParse("oc-cache/foo").success).toBe(false);
    expect(containerImageNameSchema.safeParse("UPPER").success).toBe(false);
  });

  it("validates image tags and rejects reserved oc-pin-* tags", () => {
    expect(containerImageTagSchema.safeParse("v1.0.0").success).toBe(true);
    expect(containerImageTagSchema.safeParse("oc-pin-abcdef123456").success).toBe(false);
  });

  it("rejects traversal and absolute dockerfile paths", () => {
    expect(containerImageDockerfilePathSchema.safeParse("Dockerfile").success).toBe(true);
    expect(containerImageDockerfilePathSchema.safeParse("containers/worker/Dockerfile").success).toBe(true);
    expect(containerImageDockerfilePathSchema.safeParse("/etc/passwd").success).toBe(false);
    expect(containerImageDockerfilePathSchema.safeParse("../Dockerfile").success).toBe(false);
    expect(containerImageDockerfilePathSchema.safeParse("a\\Dockerfile").success).toBe(false);
  });

  it("exposes MCP metadata on all seven app-level image tools and no workspace image tools", () => {
    expect(computeImageControlPlaneOperations.listContainerImages.mcp?.toolName).toBe("list_container_images");
    expect(computeImageControlPlaneOperations.deleteContainerImageTag.mcp?.toolName).toBe("delete_container_image_tag");
    expect(computeImageControlPlaneOperations.buildContainerImage.mcp?.toolName).toBe("build_container_image");
    expect(computeImageControlPlaneOperations.listContainerImageBuilds.mcp?.toolName).toBe("list_container_image_builds");
    expect(computeImageControlPlaneOperations.getContainerImageBuild.mcp?.toolName).toBe("get_container_image_build");
    expect(computeImageControlPlaneOperations.getContainerImageBuildLogs.mcp?.toolName).toBe("get_container_image_build_logs");
    expect(computeImageControlPlaneOperations.cancelContainerImageBuild.mcp?.toolName).toBe("cancel_container_image_build");
    expect("mcp" in computeImageControlPlaneOperations.listWorkspaceImages).toBe(false);
    expect(containerImageBuildCreateBodySchema.parse({ name: "worker" })).toMatchObject({
      name: "worker",
      tag: "latest",
      dockerfilePath: "Dockerfile",
    });
  });
});
