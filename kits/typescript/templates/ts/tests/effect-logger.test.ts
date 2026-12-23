import { describe, expect, it } from "vitest";

import { redactEffectLogPayload } from "../effect-logger.ts";

describe("redactEffectLogPayload", () => {
  it("recursively redacts sensitive keys while preserving safe fields", () => {
    const out = redactEffectLogPayload({
      requestId: "req_123",
      headers: {
        authorization: "Bearer top-secret",
        "x-trace-id": "abc",
      },
      nested: [{ apiKey: "sk-live-secret", count: 2 }],
    });

    const serialized = JSON.stringify(out);
    expect(serialized).toContain("req_123");
    expect(serialized).toContain("abc");
    expect(serialized).toContain("[REDACTED]");
    expect(serialized).not.toContain("top-secret");
    expect(serialized).not.toContain("sk-live-secret");
  });
});
