import { describe, expect, it } from "vitest";

import { DEFAULT_ID_LENGTH, generateId, isValidId, parseId } from "../ids.ts";

describe("ids", () => {
  it("generates unique prefixed opaque IDs with valid format", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const id = generateId("usr");
      expect(isValidId(id, "usr", DEFAULT_ID_LENGTH)).toBe(true);
      seen.add(id);
    }
    expect(seen.size).toBe(200);
  });

  it("parses valid IDs and rejects invalid prefixes, characters, or lengths", () => {
    const id = generateId("ord", 20);
    const parsed = parseId(id, 20);
    expect(parsed?.prefix).toBe("ord");
    expect(parsed?.token).toHaveLength(20);

    expect(isValidId(id, "usr")).toBe(false);
    expect(isValidId("usr_short")).toBe(false);
    expect(isValidId("USR_0123456789abcdefghjkmnpq")).toBe(false);
    expect(isValidId("usr_0123456789abcdefghjkmnpq_extra")).toBe(false);
    expect(isValidId("usr_0123456789abcdefghjkmnp!")).toBe(false);
    expect(isValidId("no_underscore_short")).toBe(false);
    expect(parseId("usr_abcd", 4)).toBeNull();
    expect(parseId(`usr_${"0".repeat(65)}`, 65)).toBeNull();
    expect(parseId(id, 19.5)).toBeNull();
  });

  it("throws on invalid generator prefix or length bounds", () => {
    expect(() => generateId("BadPrefix")).toThrow(RangeError);
    expect(() => generateId("a")).toThrow(RangeError);
    expect(() => generateId("usr", 8)).toThrow(RangeError);
    expect(() => generateId("usr", 100)).toThrow(RangeError);
  });
});
