import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkEffectiveConfig, defineCodingKitConfig, override } from "../src/oxlint/index.ts";
import type { ReasonedIgnore } from "../src/oxlint/types.ts";
import { defineVitePlusCodingKit } from "../src/vite-plus.ts";

const NODE = { runtime: ["node"], style: "plain" } as const;
const TODAY = "2027-01-02";

const reason = "The old client sends no id with its requests.";
const until = { expires: "2027-01-20", issue: "#42", deleteWhen: "Remove once Foo migrates to Bar" };
const target = { files: ["src/legacy/a.ts", "src/legacy/b.ts"], rules: { "eslint/no-eval": "off" } } as const;

type Options = Parameters<typeof defineCodingKitConfig>[0];
/** As somebody who writes JavaScript may give it. */
type Given = Readonly<Partial<Record<keyof typeof until, unknown>>>;

/** Each way to write a temporary exception, with the text that names it in an error. */
const WAYS: readonly (readonly [name: string, options: (given: Given) => Options, names: readonly string[]])[] = [
  [
    "override()",
    (given) => ({ ...NODE, overrides: [override({ ...target, reason, ...(given as typeof until) })] }),
    [...target.files, "eslint/no-eval"],
  ],
  [
    "override() of a package",
    (given) => {
      const overrides = [override({ ...target, reason, ...(given as typeof until) })];
      return { ...NODE, packages: { "apps/api": { runtime: ["node"], overrides } } };
    },
    ["apps/api/src/legacy/a.ts", "eslint/no-eval"],
  ],
  [
    "ignorePatterns",
    (given) => ({
      ...NODE,
      ignorePatterns: [{ files: ["src/legacy/**"], reason, ...(given as typeof until) }],
    }),
    ["src/legacy/**"],
  ],
];

function exceptionsOf(config: ReturnType<typeof defineCodingKitConfig>): readonly unknown[] {
  return (config.settings as Record<string, { exceptions: unknown[] }>)["coding-kit"]?.exceptions ?? [];
}

const asPrinted = (config: object): unknown => JSON.parse(JSON.stringify(config));

describe("a temporary exception", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(`${TODAY}T23:59:59Z`), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each(WAYS)("in %s", (_name, options, names) => {
    const write = (given: Given) => defineCodingKitConfig(options(given));

    it("holds until its date", () => {
      expect(() => write(until)).not.toThrow();
      vi.setSystemTime(new Date("2027-01-20T23:59:59Z"));
      expect(() => write(until)).not.toThrow();
    });

    it("fails the lint config from the day after, and names all there is to know", () => {
      vi.setSystemTime(new Date("2027-01-21T00:00:00Z"));
      for (const text of [...names, until.expires, until.issue, until.deleteWhen]) {
        expect(() => write(until)).toThrow(text);
      }
    });

    it("doesn't stop a build with Vite+ then: it is left out, and the lint reports what it hid", () => {
      vi.setSystemTime(new Date("2027-01-21T00:00:00Z"));
      const { lint } = defineVitePlusCodingKit({ lint: options(until) });
      const without = defineVitePlusCodingKit({ lint: options({}) }).lint;
      const isLeftOut = (entry: string): boolean =>
        !JSON.stringify([lint.overrides, lint.ignorePatterns]).includes(entry);
      expect(names.filter((name) => name.includes("/legacy/")).every(isLeftOut)).toBe(true);
      expect([lint.overrides, lint.ignorePatterns]).not.toEqual([without.overrides, without.ignorePatterns]);

      const { ok, violations } = checkEffectiveConfig(asPrinted(lint));
      expect(ok).toBe(false);
      for (const text of [...names, until.expires, until.issue, until.deleteWhen]) {
        expect(violations.join("\n")).toContain(text);
      }
    });

    it("holds with Vite+ until its date", () => {
      const { lint } = defineVitePlusCodingKit({ lint: options(until) });
      const { lint: permanent } = defineVitePlusCodingKit({ lint: options({}) });
      expect([lint.overrides, lint.ignorePatterns]).toEqual([permanent.overrides, permanent.ignorePatterns]);
    });

    describe.each([
      ["a lint config", write],
      ["Vite+", (given: Given) => defineVitePlusCodingKit({ lint: options(given) })],
    ])("for %s", (_tool, build) => {
      it.each(["2027-02-30", "2027-13-01", "2027/01/20", "01-20-2027", "2027-01-20T00:00:00Z", "soon", "", 20270120])(
        "refuses the date %j",
        (expires) => {
          expect(() => build({ ...until, expires })).toThrow(/real calendar date/);
        },
      );

      it.each([undefined, "", "42", 42, "orders#42", "#42 and #43", "#0", "https://", "https://example.com/orders"])(
        "refuses the issue %j",
        (issue) => {
          expect(() => build({ ...until, issue })).toThrow(/`issue`/);
        },
      );

      it.each([undefined, "", "later", "aaaaaaaaaaaa"])("refuses %j as what ends it", (deleteWhen) => {
        expect(() => build({ ...until, deleteWhen })).toThrow(/`deleteWhen`/);
      });

      it("takes a date of today, and one 30 days ahead at most", () => {
        expect(() => build({ ...until, expires: TODAY })).not.toThrow();
        expect(() => build({ ...until, expires: "2027-02-01" })).not.toThrow();
        expect(() => build({ ...until, expires: "2027-02-02" })).toThrow(/more than 30 days ahead/);
      });
    });

    it.each(["#42", "example/orders#42", "https://example.com/orders/issues/42"])("takes the issue %s", (issue) => {
      expect(exceptionsOf(write({ ...until, issue }))).toContainEqual(expect.objectContaining({ issue }));
    });

    it("stays permanent without a date", () => {
      vi.setSystemTime(new Date("2099-01-01T00:00:00Z"));
      expect(() => write({})).not.toThrow();
      expect(() => write({ issue: until.issue, deleteWhen: until.deleteWhen })).not.toThrow();
    });
  });

  it("needs its issue and its trigger for the compiler too", () => {
    const { expires, ...rest } = until;
    // @ts-expect-error -- a date alone
    expect(() => override({ ...target, reason, expires })).toThrow(/`issue`/);
    // @ts-expect-error -- a date without what ends it
    expect(() => override({ ...target, reason, expires, issue: "#42" })).toThrow(/`deleteWhen`/);
    // @ts-expect-error -- a date alone
    const ignored: ReasonedIgnore = { files: ["src/legacy/**"], reason, expires };
    expect(() => defineCodingKitConfig({ ...NODE, ignorePatterns: [ignored] })).toThrow(/`issue`/);
    expect(() => override({ ...target, reason, ...rest })).not.toThrow();
  });

  it("is in the record of exceptions, at the root and in a package", () => {
    const config = defineCodingKitConfig({
      ...NODE,
      ignorePatterns: [{ files: ["src/vendor/**"], reason, ...until, deleteWhen: ` ${until.deleteWhen} ` }],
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
    expect(checkEffectiveConfig(asPrinted(config)).violations).toEqual([]);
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
