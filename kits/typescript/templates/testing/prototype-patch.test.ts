import { beforeEach, describe, expect, it, vi } from "vitest";

import { patchPrototype } from "./prototype-patch.ts";

describe("prototype cleanup", { shuffle: false, concurrent: false }, () => {
  class Order {
    status(): string {
      return "original";
    }
  }
  const original = Object.getOwnPropertyDescriptor(Order.prototype, "status");
  // Mirror restoreMocks even when this pair runs under the default Vitest config.
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("spies on a temporary descriptor", () => {
    patchPrototype(Order.prototype, "status", { value: () => "patched", writable: true });
    vi.spyOn(Order.prototype, "status").mockReturnValue("spied");
    expect(new Order().status()).toBe("spied");
  });

  it("does not reinstall the temporary descriptor at the next test boundary", () => {
    expect(new Order().status()).toBe("original");
    expect(Object.getOwnPropertyDescriptor(Order.prototype, "status")).toStrictEqual(original);
  });
});
