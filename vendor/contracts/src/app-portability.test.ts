import { describe, expect, it } from "vitest";
import { installAppPackageRequestSchema } from "./app-portability.js";

const validUuid = "04ce9a8f-1111-4111-8111-111111111111";

describe("app-portability contracts", () => {
  it("accepts clean UUID identityMappings keys and explains quoted keys clearly", () => {
    expect(
      installAppPackageRequestSchema.safeParse({
        name: "Restored App",
        identityMappings: { [validUuid]: validUuid },
      }).success,
    ).toBe(true);

    const invalid = installAppPackageRequestSchema.safeParse({
      name: "Restored App",
      identityMappings: { [`"${validUuid}"`]: validUuid },
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.error.issues[0]?.message).toContain("unquoted UUID");
      expect(invalid.error.issues[0]?.message).toContain(validUuid);
    }
  });
});
