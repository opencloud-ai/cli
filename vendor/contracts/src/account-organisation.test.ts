import { describe, expect, it } from "vitest";
import { accountOrganisationContextSchema } from "./organisation-directory.js";
import { controlPlaneOperations } from "./control-plane.js";

describe("single organisation account contract", () => {
  it("exposes a user-only read without scopes or mutation intent", () => {
    const operation = controlPlaneOperations.getAccountOrganisationContext;
    expect(operation).toMatchObject({ method: "GET", path: "/v1/account/workspace", auth: "user", scopes: [], idempotency: "none" });
  });
  it("keeps inactive context minimal and distinguishes no assignment", () => {
    expect(accountOrganisationContextSchema.parse({ state: "onboarding_required", organisation: null })).toEqual({ state: "onboarding_required", organisation: null });
    for (const state of ["removed", "suspended"]) {
      const value = { state, organisation: { id: "11111111-1111-4111-8111-111111111111", name: "Example" } };
      expect(accountOrganisationContextSchema.safeParse(value).success).toBe(true);
      expect(accountOrganisationContextSchema.safeParse({ ...value, workspaces: [] }).success).toBe(false);
      expect(accountOrganisationContextSchema.safeParse({ ...value, organisation: null }).success).toBe(false);
    }
  });
});

describe("workspace placement on app creation", () => {
  const a = "11111111-1111-4111-8111-111111111111";
  const b = "22222222-2222-4222-8222-222222222222";
  it("accepts workspaceId, or organisationId as its older name, and refuses two different values", async () => {
    const { createAppRequestSchema, createPendingAppRequestSchema, operatorCreateAppRequestSchema, requestedWorkspaceId } = await import("./api.js");
    for (const schema of [createAppRequestSchema, operatorCreateAppRequestSchema]) {
      expect(requestedWorkspaceId(schema.parse({ name: "Notes", workspaceId: a }))).toBe(a);
      expect(requestedWorkspaceId(schema.parse({ name: "Notes", organisationId: a }))).toBe(a);
      expect(requestedWorkspaceId(schema.parse({ name: "Notes", workspaceId: a, organisationId: a }))).toBe(a);
      expect(requestedWorkspaceId(schema.parse({ name: "Notes" }))).toBeUndefined();
      const mismatch = schema.safeParse({ name: "Notes", workspaceId: a, organisationId: b });
      expect(mismatch.success).toBe(false);
      expect(mismatch.error?.issues[0]?.path).toEqual(["workspaceId"]);
    }
    expect(requestedWorkspaceId(createPendingAppRequestSchema.parse({ workspaceId: b }))).toBe(b);
    expect(createPendingAppRequestSchema.safeParse({ workspaceId: a, organisationId: b }).success).toBe(false);
  });
  it("exposes the workspace list to MCP as a read-only tool", () => {
    expect(controlPlaneOperations.listOrganisations.mcp).toMatchObject({
      toolName: "list_workspaces", readOnlyHint: true, destructiveHint: false, idempotentHint: true,
    });
  });
});

describe("workspace names on the workspace API (X-4)", () => {
  const a = "11111111-1111-4111-8111-111111111111";
  const b = "22222222-2222-4222-8222-222222222222";
  it("names workspace routes and their path input workspaceId", () => {
    for (const [id, operation] of Object.entries(controlPlaneOperations)) {
      expect(operation.path, id).not.toMatch(/^\/v1\/(organisations|organisation-invitations)(\/|$)|^\/v1\/account\/organisation$/);
      if (!operation.path.startsWith("/v1/workspaces/")) continue;
      expect(operation.path, id).toMatch(/^\/v1\/workspaces\/\{workspaceId\}/);
      expect(Object.keys((operation.input as unknown as { shape: Record<string, unknown> }).shape), id).toContain("workspaceId");
    }
    expect(controlPlaneOperations.resolveLegacyWorkspace.path).toBe("/v1/workspaces/{workspaceId}/legacy-workspaces/{legacyWorkspaceId}");
  });
  it("switches the active workspace by workspaceId, or organisationId as its older name", async () => {
    const { requestedWorkspaceId } = await import("./api.js");
    const { setActiveWorkspaceRequestSchema } = await import("./organisation-directory.js");
    expect(requestedWorkspaceId(setActiveWorkspaceRequestSchema.parse({ workspaceId: a }))).toBe(a);
    expect(requestedWorkspaceId(setActiveWorkspaceRequestSchema.parse({ organisationId: a }))).toBe(a);
    expect(requestedWorkspaceId(setActiveWorkspaceRequestSchema.parse({ workspaceId: a, organisationId: a }))).toBe(a);
    expect(setActiveWorkspaceRequestSchema.safeParse({ workspaceId: a, organisationId: b }).error?.issues[0]?.path).toEqual(["workspaceId"]);
    expect(setActiveWorkspaceRequestSchema.safeParse({}).success).toBe(false);
    expect(setActiveWorkspaceRequestSchema.safeParse({ workspaceId: a, extra: true }).success).toBe(false);
  });
  it("reads the welcome gate for workspaceId, or organisationId as its older name", () => {
    const input = controlPlaneOperations.getAccountWelcome.input;
    expect(input.parse({ query: { workspaceId: a } })).toEqual({ query: { workspaceId: a } });
    expect(input.parse({ query: { organisationId: a } })).toEqual({ query: { organisationId: a } });
    expect(input.safeParse({ query: { workspaceId: a, organisationId: b } }).success).toBe(false);
  });
  it("keeps organisationId in workspace responses beside workspaceId", async () => {
    const { withWorkspaceId, organisationDirectoryViewSchema, organisationMemberViewSchema } = await import("./organisation-directory.js");
    const membership = withWorkspaceId({ organisationId: a, userId: b, role: "admin" as const });
    expect(membership).toEqual({ organisationId: a, workspaceId: a, userId: b, role: "admin" });
    const view = organisationDirectoryViewSchema.parse({
      organisation: { id: a, name: "Acme", status: "active", policyVersion: "1", plan: "free" },
      membership,
      capabilities: { manageOrganisation: true, inviteMembers: true, manageLimits: true, leaveOrganisation: false },
    });
    expect(view.membership).toEqual(membership);
    // Older responses without workspaceId still parse.
    expect(organisationMemberViewSchema.parse({ organisationId: a, userId: b, role: "member", email: "ana@example.test", displayName: null }))
      .not.toHaveProperty("workspaceId");
    expect(controlPlaneOperations.getOrganisationCapacity.output.parse({ ...withWorkspaceId({ organisationId: a }), metrics: [] }))
      .toEqual({ organisationId: a, workspaceId: a, metrics: [] });
  });
});
