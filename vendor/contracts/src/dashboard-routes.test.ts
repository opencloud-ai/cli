import { describe, expect, it } from "vitest";
import { workspaceDashboardPath } from "./dashboard-routes.js";

describe("workspaceDashboardPath", () => {
  it("builds the canonical /workspaces path, encoding the ID", () => {
    expect(workspaceDashboardPath("org-1")).toBe("/workspaces/org-1");
    expect(workspaceDashboardPath("org-1", "billing")).toBe("/workspaces/org-1/billing");
    expect(workspaceDashboardPath("a/b?c", "ai/connect")).toBe("/workspaces/a%2Fb%3Fc/ai/connect");
  });
});
