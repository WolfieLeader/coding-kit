import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkEffectiveConfig, defineCodingKitConfig, override } from "../src/oxlint/index.ts";
import { validateTemporaryException } from "../src/oxlint/temporary-exception.ts";

const NODE = { runtime: ["node"], style: "plain" } as const;
const TODAY = "2027-01-02";

const reason = "The old client sends no id with its requests.";
const until = { expires: "2027-01-20", issue: "#42", deleteWhen: "Remove once Foo migrates to Bar" };
const target = { files: ["src/legacy/a.ts", "src/legacy/b.ts"], rules: { "eslint/no-eval": "off" } } as const;

type Given = Parameters<typeof validateTemporaryException>[0];

/** Each way to write a temporary exception, with the text that names it in an error. */
const WAYS: readonly (readonly [name: string, write: (given: Given) => unknown, names: readonly string[]])[] = [
  ["override()", (given) => override({ ...target, reason, ...given }), [...target.files, "eslint/no-eval"]],
  [
    "ignorePatterns",
    (given) => defineCodingKitConfig({ ...NODE, ignorePatterns: [{ files: ["src/legacy/**"], reason, ...given }] }),
    ["src/legacy/**"],
  ],
];

function exceptionsOf(config: ReturnType<typeof defineCodingKitConfig>): readonly unknown[] {
  return (config.settings as Record<string, { exceptions: unknown[] }>)["coding-kit"]?.exceptions ?? [];
}

describe("validateTemporaryException()", () => {
  const check = (given: Given, limits = {}) => validateTemporaryException(given, "x", { today: TODAY, ...limits });

  it("returns what it was given, trimmed", () => {
    expect(check({ ...until, deleteWhen: `  ${until.deleteWhen} ` })).toStrictEqual(until);
    expect(check({})).toStrictEqual({});
    expect(check({ issue: "#42" })).toStrictEqual({ issue: "#42" });
  });

  it("holds until the last day is over, and for 30 days at most", () => {
    expect(() => check({ ...until, expires: TODAY })).not.toThrow();
    expect(() => check({ ...until, expires: "2027-01-01" })).toThrow(/expired on 2027-01-01/);
    expect(() => check({ ...until, expires: "2027-02-01" })).not.toThrow();
    expect(() => check({ ...until, expires: "2027-02-02" })).toThrow(/more than 30 days ahead/);
    expect(() => check({ ...until, expires: "2027-02-02" }, { maxDays: 31 })).not.toThrow();
  });

  it.each(["#42", "example/orders#42", "https://example.com/orders/issues/42"])("takes the issue %s", (issue) => {
    expect(check({ ...until, issue })).toStrictEqual({ ...until, issue });
  });
});

describe("a temporary exception", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(`${TODAY}T23:59:59Z`), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each(WAYS)("in %s", (_name, write, names) => {
    it("holds until its date", () => {
      expect(() => write(until)).not.toThrow();
      vi.setSystemTime(new Date("2027-01-20T23:59:59Z"));
      expect(() => write(until)).not.toThrow();
    });

    it("fails from the day after, and names all there is to know", () => {
      vi.setSystemTime(new Date("2027-01-21T00:00:00Z"));
      for (const text of [...names, until.expires, until.issue, until.deleteWhen]) {
        expect(() => write(until)).toThrow(text);
      }
    });

    it.each(["2027-02-30", "2027-13-01", "2027/01/20", "01-20-2027", "2027-01-20T00:00:00Z", "soon", ""])(
      "refuses the date %j",
      (expires) => {
        expect(() => write({ ...until, expires })).toThrow(/real calendar date/);
      },
    );

    it.each([undefined, "", "42", "orders#42", "#42 and #43", "#0", "https://", "https://example.com/orders"])(
      "refuses the issue %j",
      (issue) => {
        expect(() => write({ ...until, issue } as Given)).toThrow(/`issue`/);
      },
    );

    it.each([undefined, "", "later", "aaaaaaaaaaaa"])("refuses %j as what ends it", (deleteWhen) => {
      expect(() => write({ ...until, deleteWhen } as Given)).toThrow(/`deleteWhen`/);
    });

    it("refuses a date more than 30 days ahead", () => {
      expect(() => write({ ...until, expires: "2027-02-02" })).toThrow(/more than 30 days ahead/);
    });

    it("stays permanent without a date", () => {
      vi.setSystemTime(new Date("2099-01-01T00:00:00Z"));
      expect(() => write({})).not.toThrow();
    });
  });

  it("is in the record of exceptions, at the root and in a package", () => {
    const config = defineCodingKitConfig({
      ...NODE,
      ignorePatterns: [{ files: ["src/vendor/**"], reason, ...until }],
      overrides: [override({ ...target, reason, ...until }), override({ ...target, files: ["src/c.ts"], reason })],
      packages: {
        "apps/api": { runtime: ["node"], overrides: [override({ ...target, files: ["src/d.ts"], reason, ...until })] },
      },
    });
    const rules = ["eslint/no-eval"];
    expect(exceptionsOf(config)).toStrictEqual([
      { files: ["src/vendor/**"], rules: ["*"], reason, ...until },
      { files: ["apps/api/src/d.ts"], rules, reason, ...until },
      { files: [...target.files], rules, reason, ...until },
      { files: ["src/c.ts"], rules, reason },
    ]);
    // `vp check` keeps no snapshot of a config that has a Symbol in it.
    expect(config.overrides?.flatMap((entry) => Object.getOwnPropertySymbols(entry))).toEqual([]);
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(config))).violations).toEqual([]);
  });

  it("fails checkEffectiveConfig() when a written config outlives it", () => {
    const config = defineCodingKitConfig({ ...NODE, overrides: [override({ ...target, reason, ...until })] });
    const written = JSON.stringify(config);
    vi.setSystemTime(new Date("2027-01-21T00:00:00Z"));
    const { ok, violations } = checkEffectiveConfig(JSON.parse(written));
    expect(ok).toBe(false);
    for (const text of [...target.files, "eslint/no-eval", until.expires, until.issue, until.deleteWhen]) {
      expect(violations.join("\n")).toContain(text);
    }
    expect(checkEffectiveConfig(JSON.parse(written.replace('"#42"', "42"))).violations.join("\n")).toContain("`issue`");
  });
});
