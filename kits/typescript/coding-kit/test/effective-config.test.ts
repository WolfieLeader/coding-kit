import { describe, expect, it } from "vitest";

import { checkEffectiveConfig, type EffectiveConfigCheckOptions } from "../src/oxlint/effective-config.ts";
import { defineCodingKitConfig, override } from "../src/oxlint/index.ts";

type Json = Record<string, unknown>;

const STACK = { runtime: ["node"], style: "plain", kind: "service" } as const;

/** What the check says about a config the kit wrote, as `oxlint --print-config` prints it, with some keys replaced. */
function violationsAfter(change: (config: Json) => Json, options?: EffectiveConfigCheckOptions): string {
  const written = JSON.stringify(defineCodingKitConfig(STACK));
  const config = JSON.parse(written) as Json;
  return checkEffectiveConfig({ ...config, ...change(config) }, options).violations.join("\n");
}

const rootRule = (name: string, value: unknown) => (config: Json) => ({
  rules: { ...(config["rules"] as Json), [name]: value },
});

const REASON = "This file is the one place that talks to the shell.";

const overriding =
  (files: readonly string[], rules: Json, exception?: Json) =>
  (config: Json): Json => ({
    overrides: [...(config["overrides"] as unknown[]), { files, rules }],
    settings: { "coding-kit": { managed: true, exceptions: exception === undefined ? [] : [exception] } },
  });

describe("checkEffectiveConfig()", () => {
  it("accepts what defineCodingKitConfig() writes", () => {
    expect(violationsAfter(() => ({}))).toBe("");
  });

  it("refuses a config that is not an object", () => {
    for (const printed of [undefined, null, [], "{}"]) {
      expect(checkEffectiveConfig(printed)).toMatchObject({ ok: false, exceptionCount: 0 });
    }
  });

  it.each<[string, (config: Json) => Json, string]>([
    ["no options", () => ({ options: undefined }), "missing the required `options` block"],
    ["type-aware rules off", () => ({ options: { denyWarnings: true } }), "options.typeAware must be true"],
    ["warnings let through", () => ({ options: { typeAware: true } }), "options.denyWarnings must be true"],
    [
      "unused disable comments let through",
      () => ({ options: { typeAware: true, denyWarnings: true, reportUnusedDisableDirectives: "warn" } }),
      "options.reportUnusedDisableDirectives must be",
    ],
    ["no plugin list", () => ({ jsPlugins: undefined }), "missing `jsPlugins`"],
    ["no plugins at all", () => ({ jsPlugins: [] }), "(found: (none))"],
    ["a plugin entry without a specifier", () => ({ jsPlugins: [{ name: "coding-kit" }] }), "(found: (none))"],
    ["an ignore pattern for the source tree", () => ({ ignorePatterns: ["src/**"] }), "broad source-excluding pattern"],
    ["an empty ignore pattern", () => ({ ignorePatterns: ["./"] }), "broad source-excluding pattern"],
    [
      "a locked rule off",
      rootRule("coding-kit/no-shell-exec", "off"),
      "locked security rule 'coding-kit/no-shell-exec'",
    ],
    ["a kit rule as a warning", rootRule("coding-kit/no-inline-styles", ["warn"]), "downgrades 'coding-kit/no-inline-"],
    [
      "short reasons for disabling a rule",
      rootRule("coding-kit/disable-needs-reason", ["error", { minReasonLength: 3 }]),
      "`minReasonLength` below 10 (3)",
    ],
    [
      "no locked rules",
      rootRule("coding-kit/disable-needs-reason", ["error", { lockedRules: [] }]),
      "setting `lockedRules: []`",
    ],
    [
      "one text of a secret accepted everywhere",
      rootRule("coding-kit/no-plain-secret-compare", ["error", { allowLiterals: ["dev"] }]),
      "globally with `allowLiterals`",
    ],
    // Every rule that takes `allowPaths` can be switched off by naming the whole source tree in it.
    ...["no-type-predicates", "no-dynamic-member-write", "no-redacted-value"].map(
      (name): [string, (config: Json) => Json, string] => [
        `the whole source tree allowed on ${name}`,
        rootRule(`coding-kit/${name}`, ["error", { allowPaths: ["src/**"] }]),
        `weakens 'coding-kit/${name}' with catch-all \`allowPaths\``,
      ],
    ),
    // An entry is a folder too, so each of these holds nearly all of the code.
    ...["src", "**/src", "{src,apps,packages}", "{src,lib}/", "s*", "?rc", "*"].map(
      (path): [string, (config: Json) => Json, string] => [
        `\`${path}\` as an allowed path`,
        rootRule("coding-kit/no-redacted-value", ["error", { allowPaths: [path] }]),
        "with catch-all `allowPaths`",
      ],
    ),
  ])("refuses %s", (_name, change, expected) => {
    expect(violationsAfter(change)).toContain(expected);
  });

  it("accepts a folder of the code as an allowed path", () => {
    const allowPaths = ["src/core/schemas", "src/core/dom/**", "packages/*/src/schemas", "src/env.ts"];
    expect(violationsAfter(rootRule("coding-kit/no-redacted-value", ["error", { allowPaths }]))).toBe("");
  });

  it("reads an override as one for tests only when all of its files are", () => {
    const rules = { "coding-kit/no-plain-secret-compare": "off" };
    expect(violationsAfter(overriding(["src/**/*.test.ts"], rules))).toBe("");
    for (const files of [["src/**/*.test.ts", "src/login.ts"], []]) {
      expect(violationsAfter(overriding(files, rules)), files.join()).toContain("no-plain-secret-compare");
    }
  });

  it.each<[string, readonly string[], Json, string]>([
    [
      "a locked rule",
      ["src/shell.ts"],
      { "coding-kit/no-shell-exec": "off" },
      "locked rule 'coding-kit/no-shell-exec'",
    ],
    ["a kit rule", ["src/page.tsx"], { "coding-kit/no-inline-styles": "off" }, "weakens 'coding-kit/no-inline-styles'"],
    [
      "a secret's text",
      ["src/login.ts"],
      { "coding-kit/no-plain-secret-compare": ["error", { allowLiterals: ["dev"] }] },
      "sets `allowLiterals`",
    ],
  ])("lets an override lift %s only with a declared reason", (_name, files, rules, expected) => {
    const exception = { files, rules: Object.keys(rules), reason: REASON };
    expect(violationsAfter(overriding(files, rules))).toContain(expected);
    expect(violationsAfter(overriding(files, rules, exception))).toBe("");
    // A reason for other files, or an entry that names no files, no rules or is no entry at all, excuses nothing.
    for (const other of [{ ...exception, files: ["src/other.ts"] }, { ...exception, files: [] }, { reason: REASON }]) {
      expect(violationsAfter(overriding(files, rules, other))).toContain(expected);
    }
    expect(violationsAfter(overriding(files, rules, { ...exception, reason: "todo" }))).toContain(
      "non-meaningful reason",
    );
  });

  it("refuses an override of the whole source tree, whatever its reason", () => {
    const over = (rules: Json): string =>
      violationsAfter(overriding(["src/**"], rules, { files: ["src/**"], rules: Object.keys(rules), reason: REASON }));
    expect(over({ "coding-kit/no-shell-exec": "off" })).toContain("over a catch-all source glob");
    expect(over({ "coding-kit/no-plain-secret-compare": ["error", { allowLiterals: ["dev"] }] })).toContain(
      "`allowLiterals` over a catch-all source glob",
    );
  });

  describe("a whole package", () => {
    const reasoned = (files: readonly string[], rule: string): string =>
      violationsAfter(overriding(files, { [rule]: "off" }, { files, rules: [rule], reason: REASON }));

    it.each([
      "apps/backend/**",
      "./apps/backend/**",
      "apps/backend/**/*",
      "apps/backend/**/*.ts",
      "apps/backend/**/*.{ts,tsx}",
      "apps/backend/*/**",
      "packages/ui/**/*.tsx",
      "services/*/**",
      "services/billing/src/**",
      "{apps,services}/billing/**",
      "apps/backend/src/*/**",
      "*/backend/**",
      "apps/**/backend/**",
      // Oxlint reads it as every file but these, tests or not.
      "!zzz/**",
      "!apps/other/**",
      "!src/**/*.test.ts",
    ])("keeps every locked rule on in %s, whatever the reason", (glob) => {
      expect(reasoned([glob], "coding-kit/no-shell-exec")).toContain("over a catch-all source glob");
      expect(reasoned(["apps/e2e/**", glob], "coding-kit/no-shell-exec")).toContain("over a catch-all source glob");
    });

    it.each([
      // The tests' own packages.
      ["apps/e2e/**", "coding-kit/no-shell-exec"],
      ["packages/test-utils/**", "coding-kit/no-raw-sql-sinks"],
      ["apps/web-e2e/**", "coding-kit/no-shell-exec"],
      ["apps/*-e2e/**", "coding-kit/no-shell-exec"],
      ["packages/test-helpers/**", "coding-kit/no-shell-exec"],
      // A folder or a file of the package.
      ["apps/backend/src/shell/**", "coding-kit/no-shell-exec"],
      ["apps/backend/src/*/*.ts", "coding-kit/no-shell-exec"],
      ["apps/*/migrations/**", "coding-kit/no-raw-sql-sinks"],
      ["apps/backend/drizzle.config.ts", "coding-kit/no-shell-exec"],
      ["apps/backend/**/*.sql.ts", "coding-kit/no-raw-sql-sinks"],
      // What to think of a design system's code is up to the repository.
      ["packages/ui/**", "coding-kit/no-inline-styles"],
    ])("lets %s turn %s off with a reason", (glob, rule) => {
      expect(reasoned([glob], rule)).toBe("");
    });

    it("of tests can stand in `paths.tests`, and an app that only sounds like one can't", () => {
      const configFor = (glob: string) => defineCodingKitConfig({ ...STACK, paths: { tests: [glob] } });
      for (const glob of ["apps/web-e2e/**", "packages/test-helpers/**"]) {
        expect(checkEffectiveConfig(structuredClone(configFor(glob))).violations, glob).toEqual([]);
      }
      for (const glob of ["apps/test-prep/**", "apps/e2e-crypto/**", "!apps/web-e2e/**", "!src/**/*.test.ts"]) {
        expect(() => configFor(glob), glob).toThrow("not an explicit test path");
      }
    });

    it("of scripts is told about `paths.scripts`", () => {
      expect(reasoned(["packages/scripts/**"], "coding-kit/no-shell-exec")).toContain("`paths.scripts`");
    });

    it("may turn a locked rule off when `paths.scripts` names it, and no other package may", () => {
      const scripts = ["packages/scripts/**"];
      const config = defineCodingKitConfig({ ...STACK, paths: { scripts } });
      expect(checkEffectiveConfig(structuredClone(config)).violations).toEqual([]);
      const off = (files: readonly string[], rule: string): string => {
        const overrides = [override({ files, rules: { [rule]: "off" }, reason: REASON })];
        const more = defineCodingKitConfig({ ...STACK, paths: { scripts }, overrides });
        return checkEffectiveConfig(structuredClone(more)).violations.join("\n");
      };
      expect(off(scripts, "coding-kit/no-shell-exec")).toBe("");
      expect(off(["apps/backend/**"], "coding-kit/safe-redirect")).toContain("over a catch-all source glob");
    });

    it("may be left out with a reason, such as a generated client", () => {
      const ignorePatterns = [{ files: ["packages/api-client/**"], reason: "Generated from the OpenAPI document." }];
      const config = defineCodingKitConfig({ ...STACK, ignorePatterns });
      expect(checkEffectiveConfig(structuredClone(config)).violations).toEqual([]);
    });
  });

  it.each(["**/*.md", "*.{md,mdx}", "**/*.json", "src/**/*.css"])(
    "accepts an ignore of %s, which Oxlint never lints",
    (pattern) => {
      expect(violationsAfter(() => ({ ignorePatterns: [pattern] }))).toBe("");
    },
  );

  // https://github.com/oxc-project/oxc/blob/oxlint_v1.99.0/crates/oxc_linter/src/loader/partial_loader/mod.rs#L20-L25
  it.each(["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "vue", "astro", "svelte", "{md,ts}", "*", "m*", "TS"])(
    "refuses an ignore of **/*.%s",
    (extension) => {
      expect(violationsAfter(() => ({ ignorePatterns: [`**/*.${extension}`] }))).toContain("broad source-excluding");
    },
  );

  it("refuses an override that replaces the root's import bans, but not one that keeps them", () => {
    const bans = (paths: unknown) => ["error", { paths }];
    const replaced = (paths: unknown): string =>
      violationsAfter((config) => ({
        rules: { ...(config["rules"] as Json), "eslint/no-restricted-imports": bans(["moment", { name: "lodash" }]) },
        overrides: [{ files: ["src/page.ts"], rules: { "eslint/no-restricted-imports": bans(paths) } }],
      }));
    expect(replaced([{ name: "lodash" }])).toContain(
      "without preserving 1 root restricted import path(s) (e.g. 'moment')",
    );
    expect(replaced(undefined)).toContain("without preserving 2 root restricted import path(s)");
    expect(replaced([{ name: "moment" }, "lodash", "dayjs"])).toBe("");
  });

  it("holds the extra rules a repository requires, in the root config and in overrides", () => {
    const options = { requiredRules: ["no-console"] };
    expect(violationsAfter(rootRule("eslint/no-console", "error"), options)).toBe("");
    expect(violationsAfter(rootRule("eslint/no-console", "off"), options)).toContain(
      "required rule 'eslint/no-console'",
    );
    expect(violationsAfter(overriding(["src/log.ts"], { "no-console": "off" }), options)).toContain(
      "weakens 'eslint/no-console'",
    );
  });

  it("reads past overrides that hold no rules", () => {
    expect(violationsAfter(() => ({ overrides: ["src/**", { files: ["src/**"] }] }))).toBe("");
  });
});
