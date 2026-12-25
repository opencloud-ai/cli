import { describe, expect, it } from "vitest";
import {
  MAX_ASSISTANT_ATTACHMENT_BYTES,
  MAX_ASSISTANT_MESSAGE_ATTACHMENTS,
  assistantAttachmentSchema,
  assistantMessageSchema,
  assistantSendMessageRequestSchema,
  assistantUploadBatchSchema,
  validateAssistantRenderSpec,
} from "./assistant.js";

describe("validateAssistantRenderSpec", () => {
  it("accepts a valid card spec with allowed components and informational actions", () => {
    const result = validateAssistantRenderSpec({
      root: "card",
      elements: {
        card: {
          type: "Card",
          props: { title: "Workspace overview", tone: "info" },
          children: ["stack"],
        },
        stack: {
          type: "Stack",
          props: { direction: "vertical", gap: "sm" },
          children: ["meter", "kv", "btn"],
        },
        meter: {
          type: "Meter",
          props: { label: "Apps used", value: 80, valueLabel: "4 / 5", tone: "warning" },
        },
        kv: {
          type: "KeyValueList",
          props: {
            items: [
              { label: "Plan", value: "Pro", badgeTone: "info" },
              { label: "Extra usage", value: "Off (included limits)" },
            ],
          },
        },
        btn: {
          type: "Button",
          props: { label: "Open Billing", variant: "outline" },
          on: {
            press: {
              action: "open_route",
              params: { routeKey: "organisation-billing" },
            },
          },
        },
      },
    });
    expect(result.ok).toBe(true);
  });

  it("rejects unknown component types", () => {
    const result = validateAssistantRenderSpec({
      root: "evil",
      elements: {
        evil: {
          type: "ScriptInjector",
          props: { code: "alert(1)" },
        },
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Unknown component type");
    }
  });

  it("rejects unknown action names on buttons", () => {
    const result = validateAssistantRenderSpec({
      root: "btn",
      elements: {
        btn: {
          type: "Button",
          props: { label: "Delete everything" },
          on: {
            press: {
              action: "delete_workspace",
              params: {},
            },
          },
        },
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Invalid action binding");
    }
  });

  it("rejects actions on non-Button components", () => {
    const result = validateAssistantRenderSpec({
      root: "txt",
      elements: {
        txt: {
          type: "Text",
          props: { text: "Hi" },
          on: {
            press: {
              action: "ask_assistant",
              params: { prompt: "hi" },
            },
          },
        },
      },
    });
    expect(result.ok).toBe(false);
  });

  it("rejects cyclic element graphs and dangling children", () => {
    const cyclic = validateAssistantRenderSpec({
      root: "a",
      elements: {
        a: { type: "Stack", props: {}, children: ["b"] },
        b: { type: "Stack", props: {}, children: ["a"] },
      },
    });
    expect(cyclic.ok).toBe(false);
    if (!cyclic.ok) expect(cyclic.error).toContain("cycle");

    const dangling = validateAssistantRenderSpec({
      root: "a",
      elements: {
        a: { type: "Stack", props: {}, children: ["missing"] },
      },
    });
    expect(dangling.ok).toBe(false);
    if (!dangling.ok) expect(dangling.error).toContain("does not exist");

    const duplicateChild = validateAssistantRenderSpec({
      root: "a",
      elements: {
        a: { type: "Stack", props: {}, children: ["b", "b"] },
        b: { type: "Text", props: { text: "leaf" } },
      },
    });
    expect(duplicateChild.ok).toBe(false);
    if (!duplicateChild.ok) expect(duplicateChild.error).toContain("more than once");

    const diamond = validateAssistantRenderSpec({
      root: "a",
      elements: {
        a: { type: "Stack", props: {}, children: ["b", "c"] },
        b: { type: "Stack", props: {}, children: ["d"] },
        c: { type: "Stack", props: {}, children: ["d"] },
        d: { type: "Text", props: { text: "shared" } },
      },
    });
    expect(diamond.ok).toBe(false);
    if (!diamond.ok) expect(diamond.error).toContain("more than once");
  });

  it("rejects unknown dashboard routes in open_route action", () => {
    const result = validateAssistantRenderSpec({
      root: "btn",
      elements: {
        btn: {
          type: "Button",
          props: { label: "Go" },
          on: {
            press: {
              action: "open_route",
              params: { routeKey: "javascript:alert(1)" },
            },
          },
        },
      },
    });
    expect(result.ok).toBe(false);
  });
});

describe("assistant attachment contracts", () => {
  const REQ_ID = "11111111-1111-4111-8111-111111111111";
  const ATT_ID_1 = "22222222-2222-4222-8222-222222222222";
  const ATT_ID_2 = "33333333-3333-4333-8333-333333333333";
  const SHA = "a".repeat(64);

  it("allows attachment-only send requests and defaults text to empty string", () => {
    const parsed = assistantSendMessageRequestSchema.parse({
      requestId: REQ_ID,
      attachmentIds: [ATT_ID_1],
    });
    expect(parsed.text).toBe("");
    expect(parsed.attachmentIds).toEqual([ATT_ID_1]);
  });

  it("rejects empty text with empty or missing attachmentIds", () => {
    expect(
      assistantSendMessageRequestSchema.safeParse({
        requestId: REQ_ID,
        text: "   ",
      }).success,
    ).toBe(false);
    expect(
      assistantSendMessageRequestSchema.safeParse({
        requestId: REQ_ID,
        text: "",
        attachmentIds: [],
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate attachmentIds and enforces max attachment count", () => {
    const dup = assistantSendMessageRequestSchema.safeParse({
      requestId: REQ_ID,
      text: "Check these",
      attachmentIds: [ATT_ID_1, ATT_ID_1.toUpperCase()],
    });
    expect(dup.success).toBe(false);

    const tooMany = assistantSendMessageRequestSchema.safeParse({
      requestId: REQ_ID,
      attachmentIds: Array.from(
        { length: MAX_ASSISTANT_MESSAGE_ATTACHMENTS + 1 },
        (_, i) => `22222222-2222-4222-8222-22222222220${i}`,
      ),
    });
    expect(tooMany.success).toBe(false);
  });

  it("defaults attachments to [] on assistantMessageSchema and validates size caps", () => {
    const msg = assistantMessageSchema.parse({
      id: REQ_ID,
      seq: 1,
      role: "user",
      text: "Hello",
      createdAt: "2026-12-05T00:00:00.000Z",
    });
    expect(msg.attachments).toEqual([]);

    const validAtt = assistantAttachmentSchema.safeParse({
      id: ATT_ID_1,
      name: "report.pdf",
      size: MAX_ASSISTANT_ATTACHMENT_BYTES,
      mediaType: "application/pdf",
      sha256: SHA,
    });
    expect(validAtt.success).toBe(true);

    const tooLarge = assistantAttachmentSchema.safeParse({
      id: ATT_ID_2,
      name: "huge.bin",
      size: MAX_ASSISTANT_ATTACHMENT_BYTES + 1,
      mediaType: "application/octet-stream",
      sha256: SHA,
    });
    expect(tooLarge.success).toBe(false);

    const batchTooLarge = assistantUploadBatchSchema.safeParse({
      files: [
        {
          id: ATT_ID_2,
          name: "huge.bin",
          size: MAX_ASSISTANT_ATTACHMENT_BYTES + 1,
          mediaType: "application/octet-stream",
        },
      ],
    });
    expect(batchTooLarge.success).toBe(false);
  });
});
