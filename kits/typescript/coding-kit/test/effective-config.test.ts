import { describe, expect, it } from "vitest";

import { checkEffectiveConfig, type EffectiveConfigCheckOptions } from "../src/oxlint/effective-config.ts";
import { defineCodingKitConfig, domainPurity, override } from "../src/oxlint/index.ts";
import { DEFAULT_LOCKED_RULES } from "../src/plugin/rules/disable-needs-reason.ts";
import { DEFAULT_SENSITIVE_WORDS } from "../src/plugin/rules/no-sensitive-output.ts";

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
      "a list of locked rules that leaves built-in ones out",
      rootRule("coding-kit/disable-needs-reason", ["error", { lockedRules: ["coding-kit/no-shell-exec"] }]),
      "without coding-kit/disable-needs-reason, coding-kit/no-tls-verify-off",
    ],
    [
      "a list of sensitive words that leaves built-in ones out",
      rootRule("coding-kit/no-sensitive-output", ["error", { sensitiveWords: ["phone"] }]),
      "`sensitiveWords: […]` without",
    ],
    [
      "no sensitive words",
      rootRule("coding-kit/no-sensitive-output", ["error", { sensitiveWords: [] }]),
      "setting `sensitiveWords: []`",
    ],
    [
      "no locked rules",
      rootRule("coding-kit/disable-needs-reason", ["error", { lockedRules: [] }]),
      "setting `lockedRules: []`",
    ],
    [
      "a day that never ends, so that no disable comment expires",
      rootRule("coding-kit/disable-needs-reason", ["error", { today: "2020-01-01" }]),
      "setting `today`",
    ],
    [
      "disable comments that may last longer than 30 days",
      rootRule("coding-kit/disable-needs-reason", ["error", { maxExpiryDays: 31 }]),
      "setting `maxExpiryDays: 31`",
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

  it("accepts more locked rules and sensitive words on top of the built-in ones", () => {
    const lockedRules = [...DEFAULT_LOCKED_RULES, "eslint/no-eval"];
    const sensitiveWords = [...DEFAULT_SENSITIVE_WORDS, "phone"];
    expect(violationsAfter(rootRule("coding-kit/disable-needs-reason", ["error", { lockedRules }]))).toBe("");
    expect(violationsAfter(rootRule("coding-kit/no-sensitive-output", ["error", { sensitiveWords }]))).toBe("");
  });

  it("accepts disable comments that last less than 30 days", () => {
    const shorter = rootRule("coding-kit/disable-needs-reason", ["error", { maxExpiryDays: 14 }]);
    expect(violationsAfter(shorter)).toBe("");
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
      "backend/**",
      "./backend/**/*.ts",
      "{backend,worker}/**",
      "backend/src/**",
      "apps/web/app/**",
      "apps/web/pages/**",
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
      ["backend/shell/**", "coding-kit/no-shell-exec"],
      ["migrations/**", "coding-kit/no-raw-sql-sinks"],
      ["tools/**", "coding-kit/no-shell-exec"],
      ["src/shell/**", "coding-kit/no-shell-exec"],
      ["apps/web/app/admin/**", "coding-kit/no-shell-exec"],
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
      // Naming a program that serves people there makes it no script.
      for (const folder of ["apps/backend/**", "backend/**", "services/*/**"]) {
        const spread = defineCodingKitConfig({ ...STACK, paths: { scripts: [folder] } });
        expect(checkEffectiveConfig(structuredClone(spread)).violations.join("\n"), folder).toContain(
          "catch-all source glob",
        );
      }
    });

    it.each(["docs", "demo", "demos", "dev", "sandbox", "playground"])(
      "of %s is read by people, so `paths.scripts` frees no locked rule there",
      (folder) => {
        const freed = (glob: string): string => {
          const config = defineCodingKitConfig({ ...STACK, paths: { scripts: [glob] } });
          return checkEffectiveConfig(structuredClone(config)).violations.join("\n");
        };
        expect(freed(`apps/${folder}/**`)).toContain("catch-all source glob");
        expect(freed(`apps/${folder}/scripts/**`)).toBe("");
        expect(freed(`${folder}/**`)).toBe("");
      },
    );

    describe("in `ignorePatterns`", () => {
      const left = (glob: string): string => {
        const ignorePatterns = [{ files: [glob], reason: "Generated from the OpenAPI document." }];
        const config = defineCodingKitConfig({ ...STACK, ignorePatterns });
        return checkEffectiveConfig(structuredClone(config)).violations.join("\n");
      };
      it.each([
        "apps/backend/**",
        "apps/backend",
        "apps/backend/",
        "./apps/backend/**/*.ts",
        "apps/docs/**",
        "packages/api-client/**",
        "packages/{core,ui}/**",
        "services/*/**",
        "backend/**",
        "**/backend/**",
        "**/apps/backend/**",
        "libs/core/**",
        "libs/**",
        "modules/auth/**",
        "{libs,modules}/**",
        "**/{backend,web}/**",
      ])("is refused with a reason too: %s", (glob) => {
        expect(left(glob)).toContain("leaves out a whole package");
      });
      it.each([
        "packages/api-client/src/generated/**",
        "packages/generated/**",
        "packages/*/dist/**",
        "apps/web/src/routeTree.gen.ts",
        "apps/web/public/**",
        "packages/scripts/**",
        "apps/web-e2e/**",
        "public/**",
        "android/**",
        "storybook-static/**",
        "legacy/**",
        "**/generated/**",
        "**/legacy/**",
        "libs/core/src/generated/**",
        "libs/generated/**",
        "{libs,modules}/generated/**",
        "modules/auth/dist/**",
      ])("takes a reason for a part of one, for what a tool writes, and for no package: %s", (glob) => {
        expect(left(glob)).toBe("");
      });
    });
  });

  it.each(["**/*.md", "*.{md,mdx}", "**/*.json", "src/**/*.css"])(
    "accepts an ignore of %s, which Oxlint never lints",
    (pattern) => {
      expect(violationsAfter(() => ({ ignorePatterns: [pattern] }))).toBe("");
    },
  );

  // https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/loader/partial_loader/mod.rs#L20-L25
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

  describe("the rules that draw a boundary", () => {
    const BOUNDARY_RULES = [
      "eslint/no-restricted-imports",
      "eslint/no-restricted-globals",
      "eslint/no-restricted-properties",
      "coding-kit/no-restricted-import-names",
      "coding-kit/import-boundaries",
    ];
    it.each(BOUNDARY_RULES)(
      "keeps %s on without a reason, and in the root and the whole source tree with one",
      (rule) => {
        const off = (files: readonly string[], value: unknown, exception?: Json): string =>
          violationsAfter(overriding(files, { [rule]: value }, exception));
        const files = ["src/legacy/db.ts"];
        const exception = { files, rules: [rule], reason: REASON };
        for (const value of ["off", "warn", ["warn", {}], 0]) expect(off(files, value)).toContain(`'${rule}'`);
        expect(off(files, "off", exception)).toBe("");
        expect(off(["src/**"], "off", { ...exception, files: ["src/**"] })).toContain("over a catch-all source glob");
        expect(violationsAfter(rootRule(rule, "off"))).toContain(`'${rule}'`);
        // ESLint's own name for it, as `--print-config` writes it.
        expect(violationsAfter(overriding(files, { [rule.replace("eslint/", "")]: "off" }))).toContain(`'${rule}'`);
      },
    );

    describe("in the override of domainPurity()", () => {
      const DOMAIN = ["src/domain/**"];
      const GLOBALS = "eslint/no-restricted-globals";
      const PROPERTIES = "eslint/no-restricted-properties";
      const purity = domainPurity({ files: DOMAIN });
      const after = (raw: readonly Json[], ...own: Parameters<typeof defineCodingKitConfig>[0]["overrides"] & {}) => {
        const config = defineCodingKitConfig({ ...STACK, overrides: [purity, ...own] });
        const written = JSON.parse(JSON.stringify(config)) as { overrides: Json[] };
        return checkEffectiveConfig({ ...written, overrides: [...written.overrides, ...raw] }).violations.join("\n");
      };
      const written = defineCodingKitConfig({ ...STACK, overrides: [purity] }).overrides ?? [];
      const keeping = (rule: string, count?: number): readonly unknown[] => {
        const value = written.find(({ files, rules }) => files[0] === DOMAIN[0] && rules?.[rule] !== undefined);
        return (value?.rules?.[rule] as readonly unknown[]).slice(0, count);
      };

      it("accepts the kit's own, twice too, and one that adds a ban", () => {
        expect(after([])).toBe("");
        expect(after([], domainPurity({ files: DOMAIN, allowDate: true, allowMathRandom: true }))).toBe("");
        const added = [...keeping(GLOBALS), { name: "alert", message: "No." }];
        expect(after([{ files: DOMAIN, rules: { [GLOBALS]: added } }])).toBe("");
      });

      it.each([GLOBALS, PROPERTIES])("lets no raw override lift %s with the reason of the kit", (rule) => {
        const off = `weakens '${rule}' without a declared override(`;
        for (const value of ["off", "warn"])
          expect(after([{ files: DOMAIN, rules: { [rule]: value } }])).toContain(off);
        const dropped = `without 1 of the bans of domainPurity()`;
        const short = keeping(rule, -1);
        expect(after([{ files: DOMAIN, rules: { [rule]: short } }])).toContain(dropped);
        expect(after([{ files: ["src/domain/clock.ts"], rules: { [rule]: short } }])).toContain(dropped);
        expect(after([{ files: DOMAIN, rules: { [rule]: "error" } }])).toContain("of the bans of domainPurity()");
        expect(after([{ files: ["src/server/**"], rules: { [rule]: short } }])).toBe("");
      });

      it.each([
        "src/**",
        "**/*.ts",
        "*.ts",
        "./src/**",
        "src/**/*.{ts,tsx}",
        "src/{domain,server}/**",
        "src/d*/**",
        "**/domain/**",
        "!src/server/**",
        "**/orders/**",
        "**/ord*/items/**",
        "**/*.service.ts",
        "**/*.mts",
        "**/*.js",
        "src/*/*/*/*.ts",
      ])("lets no wider glob replace its bans: %s", (glob) => {
        const dropped = "of the bans of domainPurity()";
        const alert = ["error", { name: "alert" }];
        expect(after([{ files: [glob], rules: { [GLOBALS]: alert } }])).toContain(dropped);
        // Oxlint never reads the domain's files with this one, or keeps every ban there.
        expect(after([{ files: [glob], excludeFiles: DOMAIN, rules: { [GLOBALS]: alert } }])).toBe("");
        expect(after([{ files: [glob], rules: { [GLOBALS]: [...keeping(GLOBALS), { name: "alert" }] } }])).toBe("");
      });

      it("reads a domain in each package, and leaves out what only tests or another folder match", () => {
        const files = ["packages/*/src/domain/**/*.{ts,tsx}"];
        const config = defineCodingKitConfig({ ...STACK, overrides: [domainPurity({ files })] });
        const adding = (glob: string): string => {
          const raw = { files: [glob], rules: { [GLOBALS]: ["error", { name: "alert" }] } };
          const { overrides, ...rest } = JSON.parse(JSON.stringify(config)) as { overrides: Json[] };
          return checkEffectiveConfig({ ...rest, overrides: [...overrides, raw] }).violations.join("\n");
        };
        for (const glob of ["packages/**", "packages/*/src/**", "**/*.tsx"]) {
          expect(adding(glob), glob).toContain("of the bans of domainPurity()");
        }
        for (const glob of ["**/*.test.ts", "packages/*/src/routes/**", "apps/**", "**/*.vue", "!packages/**"]) {
          expect(adding(glob), glob).toBe("");
        }
      });

      it("takes no reason for a whole source tree, unless domainPurity() comes after it", () => {
        const wide = override({
          files: ["src/**"],
          rules: { [GLOBALS]: ["error", { name: "alert", message: "Use the dialog." }] },
          reason: "The app has a dialog of its own.",
        });
        expect(after([], wide)).toContain("of the bans of domainPurity()");
        const config = defineCodingKitConfig({ ...STACK, overrides: [wide, purity] });
        expect(checkEffectiveConfig(structuredClone(config)).violations).toEqual([]);
      });

      it("takes the reason that an override() of the same files gives", () => {
        const rules = { [GLOBALS]: "off" } as const;
        const files = ["src/domain/clock.ts"];
        expect(after([], override({ files, rules, reason: "The one clock of the domain reads the time." }))).toBe("");
      });
    });

    const POLICY = { files: ["src/domain/**"], patterns: [{ regex: "^node:", message: "Keep the domain pure." }] };
    const NAMES = { name: "react", importNames: ["useMemo"], message: "The compiler does it." };
    it.each([
      ["coding-kit/import-boundaries", "policies", POLICY],
      ["coding-kit/no-restricted-import-names", "paths", NAMES],
    ])("refuses an override that drops an entry of %s", (rule, key, entry) => {
      const given = (value: unknown, exception?: Json): string =>
        violationsAfter((config) => ({
          ...rootRule(rule, ["error", { [key]: [entry] }])(config),
          ...overriding(["src/domain/a.ts"], { [rule]: value }, exception)(config),
        }));
      const dropped = `replaces '${rule}' without 1 of the root's \`${key}\``;
      for (const value of [["error", { [key]: [] }], "error", ["error"], ["error", {}]]) {
        expect(given(value)).toContain(dropped);
      }
      expect(given(["error", { [key]: [entry, { ...entry, message: "Another one." }] }])).toBe("");
      expect(given(["error", { [key]: [] }], { files: ["src/domain/a.ts"], rules: [rule], reason: REASON })).toBe("");
    });

    it("lets a package without the root's bans on import names say so", () => {
      const packages = {
        "apps/web": { runtime: ["browser"], frontend: "react" },
        "apps/api": { runtime: ["node"], kind: "service" },
      } as const;
      const config = defineCodingKitConfig({ runtime: ["node"], style: "plain", packages });
      expect(checkEffectiveConfig(structuredClone(config)).violations).toEqual([]);
    });
  });

  describe("ignored files", () => {
    const declared = (files: readonly string[]): string => {
      const ignorePatterns = [{ files, reason: "Generated from the OpenAPI document." }];
      return checkEffectiveConfig(structuredClone(defineCodingKitConfig({ ...STACK, ignorePatterns }))).violations.join(
        "\n",
      );
    };
    it.each([
      [["src/routes/**", "src/core/**", "src/index.ts"]],
      [["src/routes/**", "src/core/**"]],
      [["apps/server/src/index.ts", "apps/server/src/routes/**"]],
    ])("refuses patterns that hold most of the code together: %j", (files) => {
      expect(declared(files)).toContain("together skip production code");
    });
    it("accepts one folder of generated code in each package", () => {
      expect(declared(["apps/server/src/gen/**", "packages/api/src/gen/**", "src/vendor/**"])).toBe("");
    });
    it("asks for a reason in the config, unless Oxlint lints no such file or the kit wrote it", () => {
      const added = (pattern: string): string =>
        violationsAfter((config) => ({ ignorePatterns: [...(config["ignorePatterns"] as string[]), pattern] }));
      expect(added("src/vendor/**")).toContain("'src/vendor/**' without a declared reason");
      expect(added("src/legacy.ts")).toContain("'src/legacy.ts' without a declared reason");
      expect(added("**/*.md")).toBe("");
      for (const framework of ["nextjs", "tanstack-start", "astro"] as const) {
        const config = defineCodingKitConfig({ runtime: ["node"], style: "plain", framework });
        expect(checkEffectiveConfig(structuredClone(config)).violations, framework).toEqual([]);
        const mono = defineCodingKitConfig({
          runtime: ["node"],
          style: "plain",
          packages: { "apps/web": { runtime: ["node"], framework } },
        });
        expect(checkEffectiveConfig(structuredClone(mono)).violations, framework).toEqual([]);
      }
    });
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
