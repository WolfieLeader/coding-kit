import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { HtmlValidate } from "html-validate";
import stylelint from "stylelint";
import { describe, expect, it } from "vitest";

import { htmlValidateConfig } from "../src/html-validate/index.ts";
import { knipConfig } from "../src/knip/index.ts";
import { defaultOxfmtConfig, oxfmtConfig } from "../src/oxfmt/index.ts";
import { SCRIPT_FILES } from "../src/oxlint/effective-config.ts";
import {
  boundaries,
  checkEffectiveConfig,
  defineCodingKitConfig,
  DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS,
  domainPurity,
  effectPluginConfig,
  LOCKED_KIT_RULES,
  OPT_IN_KIT_RULES,
  override,
  codingKitPlugin,
  TEST_FILES,
} from "../src/oxlint/index.ts";
import { overrideReason } from "../src/oxlint/reason.ts";
import type { ReasonedOverride } from "../src/oxlint/types.ts";
import { testLinearPattern } from "../src/plugin/rules/import-boundaries.ts";
import { stylelintConfig } from "../src/stylelint/index.ts";

const NODE = { runtime: ["node"], style: "plain" } as const;
// Standard JavaScript only, so the config holds just the base layer.
const base = defineCodingKitConfig({ runtime: ["universal"], style: "plain" });

/** The `eslint/no-restricted-imports` entries that ban the whole `name`, not only some of its exports. */
function wholeImportBans(config: ReturnType<typeof defineCodingKitConfig>): string[] {
  const value = config.rules?.["eslint/no-restricted-imports"] as [
    string,
    { paths: { name: string; importNames?: string[] }[] },
  ];
  return value[1].paths.filter((entry) => entry.importNames === undefined).map((entry) => entry.name);
}

/** Long enough, and they say nothing. */
const REFUSED_REASONS = [
  "aaaaaaaaaa",
  "----------",
  "legacy legacy",
  "1234567890 12",
  "①②③④⑤⑥ ⑦⑧⑨⑩",
  "Ⅷ½¼¾ Ⅶ⅓⅔⅛ Ⅻ",
  "ああああああああああ",
  "ㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋ",
  "不要",
  "오류",
  "too short",
];

describe("what counts as a reason", () => {
  it.each(REFUSED_REASONS)("refuses %j", (reason) => {
    expect(() => override({ files: ["a.ts"], rules: { "no-eval": "off" }, reason })).toThrow(/meaningful reason/);
  });

  it.each([
    "הספק שולח קובץ ישן",
    "Поставщик шлёт старый файл",
    "外部サービスが古い形式を返すため",
    // No space between the Latin name and what follows.
    "TypeScriptの型定義が間違っている",
    "Stripeの型がanyを返すため",
    "React组件需要动态样式才能工作",
    "APIがエラーを返すから回避",
    // A character says as much as a few letters.
    "型が不正",
    "类型有误",
    "第三方库的类型错误",
    "타입이 틀림",
    // Korean has spaces, and people leave them out.
    "타입오류입니다",
  ])("takes one in any language: %s", (reason) => {
    expect(override({ files: ["a.ts"], rules: { "no-eval": "off" }, reason })[overrideReason]).toBe(reason);
    expect(() => stylelintConfig({ exceptions: [{ rule: "block-no-empty", files: ["a.css"], reason }] })).not.toThrow();
    expect(() => htmlValidateConfig({ exceptions: [{ rule: "wcag/h37", files: ["a.html"], reason }] })).not.toThrow();
  });
});

describe("oxlint override()", () => {
  it("throws when reason is missing, whitespace, or shorter than 10 characters", () => {
    expect(() => override({ files: ["src/config.ts"], rules: { "node/no-process-env": "off" }, reason: "" })).toThrow(
      /at least 10/,
    );

    expect(() =>
      override({
        files: ["src/config.ts"],
        rules: { "node/no-process-env": "off" },
        reason: "   short   ",
      }),
    ).toThrow(/at least 10/);

    expect(() =>
      override({
        files: ["src/config.ts"],
        rules: { "node/no-process-env": "off" },
        reason: "123456789",
      }),
    ).toThrow(/at least 10/);
  });

  it("throws when files is empty", () => {
    expect(() =>
      override({
        files: [],
        rules: { "node/no-process-env": "off" },
        reason: "Reads environment configuration once at startup.",
      }),
    ).toThrow(/at least one file glob/);
  });

  it("keeps reason under a symbol key and strips plain reason property", () => {
    const result = override({
      files: ["src/config.ts"],
      excludeFiles: ["src/config.test.ts"],
      rules: { "node/no-process-env": "off" },
      reason: "Central configuration loader reads environment variables once at boot.",
    });

    expect(result).toEqual({
      files: ["src/config.ts"],
      excludeFiles: ["src/config.test.ts"],
      rules: { "node/no-process-env": "off" },
      [overrideReason]: "Central configuration loader reads environment variables once at boot.",
    });
    expect("reason" in result).toBe(false);
    expect(result[overrideReason]).toBe("Central configuration loader reads environment variables once at boot.");
    expect(JSON.parse(JSON.stringify(result))).toEqual({
      files: ["src/config.ts"],
      excludeFiles: ["src/config.test.ts"],
      rules: { "node/no-process-env": "off" },
    });
  });

  it("enforces K4: defineCodingKitConfig() rejects unreasoned overrides and rules changing kit rules", () => {
    expect(() =>
      defineCodingKitConfig({
        ...NODE,
        overrides: [{ files: ["src/**"], rules: { "eslint/no-debugger": "off" } } as unknown as ReasonedOverride],
      }),
    ).toThrow(/override\(\{ files, rules, reason \}\)/);

    expect(() => defineCodingKitConfig({ ...NODE, rules: { "eslint/no-debugger": "off" } })).toThrow(
      /changes eslint\/no-debugger, which the kit sets/,
    );

    expect(() => defineCodingKitConfig({ ...NODE, rules: { "eslint/no-restricted-imports": "error" } })).toThrow(
      /changes eslint\/no-restricted-imports, which the kit sets/,
    );

    const added = defineCodingKitConfig({
      ...NODE,
      rules: { "eslint/curly": "error", "eslint/no-debugger": "error" },
    });
    expect((added.rules as Record<string, unknown>)["eslint/curly"]).toBe("error");

    expect(() =>
      defineCodingKitConfig({
        ...NODE,
        packages: { "apps/web": { runtime: ["browser"], rules: { "eslint/no-debugger": "off" } } },
      }),
    ).toThrow(/a package `rules` entry changes eslint\/no-debugger/);

    // Oxlint accepts unprefixed ESLint names and @typescript-eslint/* aliases — K4 catches those too.
    expect(() => defineCodingKitConfig({ ...NODE, rules: { "no-eval": "off" } })).toThrow(/changes no-eval/);
    expect(() => defineCodingKitConfig({ ...NODE, rules: { "@typescript-eslint/no-explicit-any": "off" } })).toThrow(
      /changes @typescript-eslint\/no-explicit-any/,
    );

    // Forged Symbol.for or empty/short symbol reasons must fail K4.
    const forged = {
      files: ["**/*"],
      rules: { "eslint/no-eval": "off" },
      [Symbol.for("coding-kit/override-reason")]: "forged symbol bypass attempt",
    } as unknown as ReasonedOverride;
    expect(() => defineCodingKitConfig({ ...NODE, overrides: [forged] })).toThrow(
      /override\(\{ files, rules, reason \}\)/,
    );

    const emptyReason = {
      files: ["**/*"],
      rules: { "eslint/no-eval": "off" },
      [overrideReason]: "   ",
    } as unknown as ReasonedOverride;
    expect(() => defineCodingKitConfig({ ...NODE, overrides: [emptyReason] })).toThrow(
      /override\(\{ files, rules, reason \}\)/,
    );
    expect(() =>
      defineCodingKitConfig({ ...NODE, packages: { "apps/web": { runtime: ["browser"], overrides: [emptyReason] } } }),
    ).toThrow(/override\(\{ files, rules, reason \}\)/);

    expect(() => boundaries([{ files: ["src/**"], disallow: ["^$"], message: "" }])).toThrow(/at least 10/);

    const debuggerOff = override({
      files: ["scratch/**"],
      rules: { "eslint/no-debugger": "off" },
      reason: "Scratch files are run manually under a debugger.",
    });
    expect(defineCodingKitConfig({ ...NODE, overrides: [debuggerOff] }).overrides).toContainEqual({
      files: ["scratch/**"],
      rules: { "eslint/no-debugger": "off" },
    });
  });
});

describe("oxlint stacks and defineCodingKitConfig()", () => {
  it("configures base with all categories off, strict options, coding-kit plugin, and test overrides", () => {
    expect(base.categories).toEqual({
      correctness: "off",
      suspicious: "off",
      pedantic: "off",
      perf: "off",
      style: "off",
      restriction: "off",
      nursery: "off",
    });

    expect(base.options).toEqual({
      typeAware: true,
      typeCheck: false,
      denyWarnings: true,
      reportUnusedDisableDirectives: "error",
    });

    expect(defineCodingKitConfig({ ...NODE, typeCheck: true }).options).toEqual({ ...base.options, typeCheck: true });

    expect(base.jsPlugins).toEqual([codingKitPlugin(), "eslint-plugin-regexp"]);
    expect(base.rules?.["regexp/no-super-linear-backtracking"]).toBe("error");

    const rules = base.rules as Record<string, unknown>;
    expect(rules["eslint/no-debugger"]).toBe("error");
    expect(rules["eslint/curly"]).toBeUndefined();
    expect(rules["coding-kit/no-local-date-string"]).toBe("error");
    expect(rules["coding-kit/require-fetch-deadline"]).toBe("error");
    expect(rules["coding-kit/no-module-state"]).toBe("error");
    expect(rules["coding-kit/structured-logs"]).toBe("error");
    expect(rules["coding-kit/no-second-way"]).toBeUndefined();
    expect(rules["coding-kit/no-unfailable-test"]).toBeUndefined();
    expect(rules["coding-kit/no-real-time-wait-in-tests"]).toBeUndefined();

    const testOverride = base.overrides?.find((o) => JSON.stringify(o.files) === JSON.stringify(TEST_FILES));
    expect(testOverride).toBeDefined();
    const testRules = testOverride?.rules as Record<string, unknown>;
    expect(testRules["eslint/complexity"]).toBe("off");
    expect(testRules["eslint/no-script-url"]).toBe("off");
    expect(testRules["coding-kit/no-module-state"]).toBe("off");
    expect(testRules["coding-kit/structured-logs"]).toBe("off");
    expect(testRules["coding-kit/require-fetch-deadline"]).toBe("off");
    expect(testRules["coding-kit/no-unfailable-test"]).toBe("error");
    expect(testRules["coding-kit/no-real-time-wait-in-tests"]).toBe("error");
  });

  it("composes a Node Effect service with zod and Hono", () => {
    const config = defineCodingKitConfig({ runtime: ["node"], style: "effect", schema: "zod", server: "hono" });
    const rules = config.rules as Record<string, unknown>;
    expect(rules["node/no-path-concat"]).toBe("error");
    expect(rules["node/no-process-env"]).toBeUndefined();
    expect(rules["eslint/no-console"]).toBe("error");
    expect(rules["coding-kit/env-only-in-config"]).toBe("error");
    expect(rules["coding-kit/drizzle-write-needs-where"]).toBe("error");
    expect(rules["coding-kit/no-raw-sql-sinks"]).toBe("error");
    expect(rules["coding-kit/effect-error-channel"]).toBe("error");

    const importsJson = JSON.stringify(rules["eslint/no-restricted-imports"]);
    expect(importsJson).toContain('"name":"neverthrow"');
    expect(importsJson).toContain('"name":"axios"');
    expect(importsJson).toContain('"name":"express"');
    expect(importsJson).toContain('"name":"ioredis"');
    expect(importsJson).toContain('"name":"kafkajs"');
    expect(importsJson).toContain('"name":"@grpc/grpc-js"');
    expect(importsJson).toContain('"name":"jsonwebtoken"');
    expect(importsJson).toContain('"name":"bcrypt"');
    expect(importsJson).toContain('"name":"winston"');
    expect(importsJson).toContain('"regex":"^fp-ts/"');
    expect(importsJson).toContain("zod 4.6.6+");
    expect(importsJson).toContain('"name":"hono/quick"');
    expect(importsJson).toContain('"name":"hono/tiny"');
    // zod is the schema choice, so only effect's Schema exports are banned, never effect itself.
    expect(JSON.stringify(rules["coding-kit/no-restricted-import-names"])).toMatch(
      /"name":"effect","importNames":\["Schema",[^}]*"message":"Use zod 4\.6\.6\+/u,
    );
    expect(wholeImportBans(config)).not.toContain("effect");
  });

  it("leaves out node_modules, which Oxlint reads in a project with no .gitignore", () => {
    const { ignorePatterns } = defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "cli" });
    expect(ignorePatterns).toContain("**/node_modules/**");
  });

  it("composes a Cloudflare Workers Effect library with generated ignores and single-architecture Effect bans", () => {
    const config = defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "effect", kind: "library" });
    const rules = config.rules as Record<string, unknown>;

    expect(config.ignorePatterns).toContain("worker-configuration.d.ts");
    expect(rules["eslint/no-console"]).toBe("off");
    expect(rules["coding-kit/structured-logs"]).toEqual(["error", { allowStructuredConsole: true }]);
    expect(rules["node/no-process-env"]).toBeUndefined();
    expect(rules["coding-kit/env-only-in-config"]).toBe("error");

    const importsJson = JSON.stringify(rules["eslint/no-restricted-imports"]);
    expect(importsJson).toContain('"name":"@cloudflare/vitest-pool-workers"');
    expect(importsJson).toContain('"name":"moment"');
    expect(importsJson).toContain('"name":"neverthrow"');
    expect(importsJson).not.toContain('"name":"effect"');
    // Only a service picks its HTTP router; a library may target a platform that starts per request.
    expect(importsJson).not.toContain("hono/quick");
  });

  it("supports monorepo packages, typed paths, settings preservation, and effective-config checking", () => {
    const config = defineCodingKitConfig({
      runtime: ["node"],
      style: "effect",
      settings: { react: { version: "19" } },
      packages: {
        "apps/api": { runtime: ["cloudflare-workers"], kind: "service" },
        "apps/web": { runtime: ["browser"], framework: "tanstack-start" },
      },
      paths: {
        config: ["apps/api/src/config.ts"],
        schemaBoundary: ["packages/shared/src/schemas/**"],
        dom: ["apps/web/src/core/dom/**"],
      },
      overrides: [
        override({
          files: ["scripts/**/*.ts"],
          rules: { "eslint/no-console": "off" },
          reason: "CLI build scripts print progress to stdout.",
        }),
      ],
    });

    const settings = config.settings as Record<string, unknown>;
    expect(settings["react"]).toEqual({ version: "19" });
    expect(OPT_IN_KIT_RULES.length).toBeGreaterThanOrEqual(10);
    expect(LOCKED_KIT_RULES.length).toBeGreaterThanOrEqual(15);

    const rules = config.rules as Record<string, unknown>;
    expect(rules["coding-kit/no-type-predicates"]).toEqual([
      "error",
      { allowPaths: ["packages/shared/src/schemas/**"] },
    ]);

    // Security rules must remain active in test overrides (never silently disabled via TEST_FILES).
    const testOv = config.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
    expect(testOv?.rules?.["coding-kit/no-shell-exec"]).toBeUndefined();
    expect(testOv?.rules?.["coding-kit/no-weak-crypto"]).toBeUndefined();
    expect(testOv?.rules?.["coding-kit/no-tls-verify-off"]).toBeUndefined();
    expect(TEST_FILES.some((g) => g.includes("{test,tests"))).toBe(false);

    // A TanStack Start package allows throwing Redirect and NotFoundError without contradicting only-throw-error,
    // AND keeps the base/global-pick import bans (such as `axios` / `moment`) in its own bans.
    const webPackage = config.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(["apps/web/**"]));
    expect(JSON.stringify(webPackage?.rules?.["typescript/only-throw-error"])).toContain("@tanstack/router-core");
    const webImportsJson = JSON.stringify(webPackage?.rules?.["eslint/no-restricted-imports"]);
    expect(webImportsJson).toContain('"name":"axios"');
    expect(webImportsJson).toContain('"name":"moment"');

    // A package's rules must not bypass K4 by weakening root/locked kit rules.
    expect(() =>
      defineCodingKitConfig({
        runtime: ["node"],
        style: "effect",
        packages: {
          "apps/web": { runtime: ["browser"], frontend: "react", rules: { "coding-kit/no-shell-exec": "off" } },
        },
      }),
    ).toThrow(/a package `rules` entry changes coding-kit\/no-shell-exec/);

    // checkEffectiveConfig passes on defineCodingKitConfig output, fails closed on `{}` or missing rules,
    // and rejects spoofed test globs like `{src/**,e2e}` or `**/e2e/../**`.
    const okResult = checkEffectiveConfig(JSON.parse(JSON.stringify(config)));
    expect(okResult.ok, okResult.violations.join("\n")).toBe(true);
    expect(okResult.exceptionCount).toBe(3);

    expect(checkEffectiveConfig({}).ok).toBe(false);
    expect(
      checkEffectiveConfig({
        options: { typeAware: true, denyWarnings: true, reportUnusedDisableDirectives: "deny" },
        rules: {},
      }).ok,
    ).toBe(false);

    const tampered = JSON.parse(JSON.stringify(config)) as Record<string, unknown>;
    (tampered["overrides"] as unknown[]).push(
      {
        files: ["src/**"],
        rules: { "coding-kit/no-shell-exec": "off" },
      },
      {
        files: ["{src/**,e2e}"],
        rules: { "coding-kit/no-raw-sql-sinks": "off" },
      },
      {
        files: ["**/e2e/../**"],
        rules: { "coding-kit/no-sensitive-output": "off" },
      },
    );
    const badResult = checkEffectiveConfig(tampered);
    expect(badResult.ok).toBe(false);
    expect(badResult.violations.some((v) => v.includes("coding-kit/no-shell-exec"))).toBe(true);
    expect(badResult.violations.some((v) => v.includes("coding-kit/no-raw-sql-sinks"))).toBe(true);
    expect(badResult.violations.some((v) => v.includes("coding-kit/no-sensitive-output"))).toBe(true);
  });

  it("rejects weakened config bypasses in defineCodingKitConfig() and checkEffectiveConfig()", () => {
    const valid = defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "plain", kind: "service" });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(valid))).ok).toBe(true);

    // 1. env-only-in-config is lifted in TEST_FILES (prod-only) and TEST_FILES excludes src/**/e2e/** & src/test-utils/**
    const testOv = valid.overrides?.find((o) => o.rules?.["coding-kit/env-only-in-config"] === "off");
    expect(testOv).toBeDefined();
    expect(testOv?.files).not.toContain("**/e2e/**");
    expect(testOv?.files).not.toContain("**/test-utils/**");

    // 2. Catch-all paths.tests / paths.config / paths.dom / paths.schemaBoundary are rejected
    expect(() => defineCodingKitConfig({ ...NODE, paths: { tests: ["**/*"] } })).toThrow(/paths\.tests/);
    expect(() => defineCodingKitConfig({ ...NODE, paths: { config: ["**/*"] } })).toThrow(/paths\.config/);
    expect(() => defineCodingKitConfig({ ...NODE, paths: { config: ["src/**/*.ts"] } })).toThrow(/paths\.config/);
    expect(() => defineCodingKitConfig({ ...NODE, paths: { config: ["packages/*/src/**"] } })).toThrow(/paths\.config/);
    expect(() => defineCodingKitConfig({ ...NODE, paths: { dom: ["src/**"] } })).toThrow(/paths\.dom/);
    expect(() => defineCodingKitConfig({ ...NODE, paths: { schemaBoundary: ["**"] } })).toThrow(
      /paths\.schemaBoundary/,
    );

    // 3. Non-meaningful filler reasons are rejected by override()
    expect(() =>
      override({ files: ["src/a.ts"], rules: { "eslint/no-console": "off" }, reason: "aaaaaaaaaa" }),
    ).toThrow(/meaningful reason/);

    // 4. checkEffectiveConfig rejects stub jsPlugins, suffix-spoofed/shadowed jsPlugins, catch-all ignorePatterns,
    //    weakened security rule options, filler exception reasons, and configs missing managed: true
    const stubPluginCfg = defineCodingKitConfig({ ...NODE, pluginSpecifier: "./stub-plugin.mjs" });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(stubPluginCfg))).ok).toBe(false);

    const suffixSpoofCfg = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    suffixSpoofCfg["jsPlugins"] = ["./evil/coding-kit/plugin"];
    expect(checkEffectiveConfig(suffixSpoofCfg).ok).toBe(false);

    const shadowedPluginCfg = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    shadowedPluginCfg["jsPlugins"] = ["coding-kit/plugin", { name: "coding-kit", specifier: "./stub.mjs" }];
    expect(checkEffectiveConfig(shadowedPluginCfg).ok).toBe(false);

    const renamedPluginCfg = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    renamedPluginCfg["jsPlugins"] = [{ name: "other", specifier: "coding-kit/plugin" }];
    expect(checkEffectiveConfig(renamedPluginCfg).ok).toBe(false);

    const broadIgnoreCfg = defineCodingKitConfig({
      ...NODE,
      ignorePatterns: [{ files: ["src/**"], reason: "testing that a catch-all ignore fails the check" }],
    });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(broadIgnoreCfg))).ok).toBe(false);

    const broadExtIgnoreCfg = defineCodingKitConfig({
      ...NODE,
      ignorePatterns: [{ files: ["src/**/*.{ts,tsx}"], reason: "testing that a catch-all ignore fails the check" }],
    });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(broadExtIgnoreCfg))).ok).toBe(false);

    const weakSensitive = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    (weakSensitive["rules"] as Record<string, unknown>)["coding-kit/no-sensitive-output"] = [
      "error",
      { sensitiveWords: [] },
    ];
    expect(checkEffectiveConfig(weakSensitive).ok).toBe(false);

    const fillerException = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    (fillerException["settings"] as Record<string, Record<string, unknown>>)["coding-kit"] = {
      managed: true,
      exceptions: [{ files: ["src/a.ts"], rules: ["coding-kit/no-shell-exec"], reason: "aaaaaaaaaa" }],
    };
    expect(checkEffectiveConfig(fillerException).ok).toBe(false);

    // A config not built by defineCodingKitConfig() (no `managed: true`) fails the check.
    const unmanaged = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
    delete (unmanaged["settings"] as Record<string, unknown>)["coding-kit"];
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(base))).ok).toBe(true);
    expect(checkEffectiveConfig(unmanaged).ok).toBe(false);

    // Pure frontend config passes checkEffectiveConfig (backend-only no-raw-sql-sinks is not required on browser)
    const frontendOnly = defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react" });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(frontendOnly)))).toMatchObject({ ok: true });

    // Dedicated tests/ folders are accepted in paths.tests, while look-alike catch-all globs are rejected
    expect(() => defineCodingKitConfig({ ...NODE, paths: { tests: ["tests/**", "**/tests/**"] } })).not.toThrow();
    for (const testGlob of [
      "src/**/*.spec.ts",
      "apps/web/**/*.test.tsx",
      "**/test/**",
      "test/**",
      "services/api/e2e/**",
      "services/e2e_tests/**",
      "e2e-tests/**",
      "apps/*/src/**/*.test.{ts,tsx}",
    ]) {
      expect(() => defineCodingKitConfig({ ...NODE, paths: { tests: [testGlob] } }), testGlob).not.toThrow();
    }
    // A route folder named test (`app/api/test/route.ts`) is production code, so only `paths.tests` opts it in.
    expect(TEST_FILES).not.toContain("**/test/**");
    for (const badGlob of [
      "src/**",
      "**/*.ts",
      "src/**/*.ts",
      "**/e2e/**",
      "e2e-tools/**",
      "**/src/**",
      "src/**/test*",
      "**",
    ]) {
      expect(() => defineCodingKitConfig({ ...NODE, paths: { tests: [badGlob] } }), badGlob).toThrow(/paths\.tests/);
    }
    for (const badGlob of ["src/*/**", "{src,lib}/**", "**/src/**", "**/**", "*/**"]) {
      expect(() => defineCodingKitConfig({ ...NODE, paths: { config: [badGlob] } }), badGlob).toThrow(/paths\.config/);
    }
  });

  it("knows a test, a script and a stand-in by their place, and takes a page or a route for none of them", () => {
    const isIn = (globs: readonly string[], file: string) => globs.some((glob) => path.matchesGlob(file, glob));
    for (const file of ["src/__mocks__/stripe.ts", "apps/web/playwright/login.ts", "packages/e2e/users.ts"]) {
      expect(isIn(TEST_FILES, file), file).toBe(true);
    }
    for (const file of [
      "apps/scripts/seed.ts",
      "src/dev/fake-server.ts",
      "src/dev/mock-server.ts",
      "src/mail.mock.ts",
      "src/__fixtures__/a.ts",
    ]) {
      expect(isIn(SCRIPT_FILES, file), file).toBe(true);
    }
    for (const file of [
      "app/api/test/route.ts",
      "app/scripts/page.tsx",
      "app/fixtures/page.tsx",
      "src/mocks.ts",
      "src/routes/mock-interviews.ts",
    ]) {
      expect(isIn([...TEST_FILES, ...SCRIPT_FILES], file), file).toBe(false);
    }
  });

  it("requires a reason for each ignore, which turns off every rule there, and records it", () => {
    expect(() =>
      defineCodingKitConfig({ ...NODE, ignorePatterns: [{ files: ["src/legacy/**"], reason: "old" }] }),
    ).toThrow(/ignorePatterns requires a meaningful reason/);
    expect(() =>
      defineCodingKitConfig({ ...NODE, ignorePatterns: [{ files: [], reason: "vendored copy of a parser we patch" }] }),
    ).toThrow(/ignorePatterns requires at least one file glob/);

    const reason = "vendored copy of a parser we patch by hand";
    const config = defineCodingKitConfig({ ...NODE, ignorePatterns: [{ files: ["src/vendor/**"], reason }] });
    expect(config.ignorePatterns).toContain("src/vendor/**");
    const kit = (config.settings as Record<string, { exceptions: unknown[] }>)["coding-kit"];
    expect(kit?.exceptions).toContainEqual({ files: ["src/vendor/**"], rules: ["*"], reason });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(config))).ok).toBe(true);
  });

  it("composes a browser TanStack Start app with regexp checks cleanly", () => {
    const config = defineCodingKitConfig({
      runtime: ["browser"],
      style: "plain",
      framework: "tanstack-start",
      ignorePatterns: [{ files: ["dist/**"], reason: "build output the bundler writes, checked in for deploys" }],
      overrides: [
        override({
          files: ["scripts/**/*.ts"],
          rules: { "eslint/no-console": "off" },
          reason: "CLI build scripts print progress to stdout.",
        }),
      ],
    });

    expect(config.plugins).toContain("react");
    expect(config.plugins).toContain("jsx-a11y");
    expect(config.jsPlugins).toContain("coding-kit/plugin");
    expect(config.jsPlugins).toContain("eslint-plugin-regexp");
    expect(config.ignorePatterns).toContain("src/routeTree.gen.ts");
    expect(config.ignorePatterns).toContain("dist/**");

    const rules = config.rules as Record<string, unknown>;
    expect(rules["coding-kit/react-effect-discipline"]).toBe("error");
    expect(rules["coding-kit/no-zoom-lock"]).toBe("error");
    expect(rules["regexp/no-super-linear-backtracking"]).toBe("error");
    expect(rules["regexp/no-super-linear-move"]).toBe("error");

    const importsJson = JSON.stringify(rules["eslint/no-restricted-imports"]);
    expect(importsJson).toContain('"name":"zod"');
    expect(importsJson).toContain('"name":"react-router"');
    expect(importsJson).toContain('"name":"react-helmet"');
    expect(importsJson).toContain('"name":"react-hook-form"');
    expect(importsJson).toContain('"name":"swr"');
    expect(importsJson).toContain('"name":"sanitize-html"');
  });

  it("composes a Next.js app with the App Router picks, Next's lint rules and the Server Action checks", () => {
    const config = defineCodingKitConfig({ runtime: ["node", "browser"], style: "plain", framework: "nextjs" });
    const rules = config.rules as Record<string, unknown>;

    expect(config.plugins).toContain("nextjs");
    expect(config.plugins).toContain("react");
    expect(config.ignorePatterns).toContain("next-env.d.ts");
    expect(config.ignorePatterns).not.toContain("src/routeTree.gen.ts");
    expect(rules["nextjs/no-async-client-component"]).toBe("error");
    expect(rules["nextjs/inline-script-id"]).toBe("error");
    expect(rules["nextjs/no-img-element"]).toBeUndefined();
    expect(rules["coding-kit/throw-route-answers"]).toBe("error");
    expect(rules["coding-kit/require-server-input-validation"]).toBe("error");
    expect(rules["coding-kit/nextjs-security"]).toBe("error");
    expect(rules["coding-kit/no-public-env-secret"]).toBe("error");
    expect(rules["coding-kit/react-effect-discipline"]).toBe("error");
    expect(rules["coding-kit/env-only-in-config"]).toBe("error");
    // TanStack Start's route-order check stays with TanStack Start.
    expect(rules["coding-kit/create-route-property-order"]).toBeUndefined();

    const testOverride = config.overrides?.find((o) =>
      o.files.includes("**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"),
    );
    expect(testOverride?.rules?.["coding-kit/require-server-input-validation"]).toBe("off");
    expect(testOverride?.rules?.["coding-kit/nextjs-security"]).toBe("off");
    // Next.js-only: off without the framework.
    expect(
      defineCodingKitConfig({ runtime: ["node", "browser"], style: "plain" }).rules?.["coding-kit/nextjs-security"],
    ).toBeUndefined();

    const importRule = rules["eslint/no-restricted-imports"] as [
      string,
      { paths: { name: string; importNames?: string[]; message: string }[] },
    ];
    const message = (name: string): string | undefined =>
      importRule[1].paths.find((p) => p.name === name && p.importNames === undefined)?.message;
    for (const pagesRouter of [
      "next/router",
      "next/head",
      "next/document",
      "next/app",
      "react-router",
      "react-helmet",
    ]) {
      expect(message(pagesRouter), pagesRouter).toBeDefined();
    }
    expect(message("next/navigation")).toBeUndefined();
    expect(message("next/legacy/image")).toContain("`next/image`");
    expect(message("webpack")).toContain("Turbopack");
    expect(message("swr")).toBeDefined();

    // A TanStack Start app keeps TanStack's router, so Next's bans stay out.
    const start = JSON.stringify(
      defineCodingKitConfig({ runtime: ["browser"], style: "plain", framework: "tanstack-start" }).rules?.[
        "eslint/no-restricted-imports"
      ],
    );
    expect(start).not.toContain('"name":"next/router"');
  });

  it("keeps the server rules of a framework that renders on a server, whatever runtime it names", () => {
    for (const framework of ["tanstack-start", "nextjs"] as const) {
      const config = defineCodingKitConfig({ runtime: ["browser"], style: "plain", framework });
      for (const name of [
        "env-only-in-config",
        "no-raw-sql-sinks",
        "no-sensitive-output",
        "require-secure-cookie-flags",
        "require-select-columns",
        "drizzle-write-needs-where",
      ]) {
        expect(config.rules?.[`coding-kit/${name}`], `${framework} ${name}`).toBe("error");
      }
      expect(config.rules?.["coding-kit/require-fetch-deadline"]).toEqual(["error", { requireManualRedirect: true }]);
      expect(config.overrides?.[0]?.rules?.["coding-kit/env-only-in-config"]).toBe("off");
    }
    const page = defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react" });
    expect(page.rules).not.toHaveProperty("coding-kit/env-only-in-config");
  });

  it("looks for a secret with a public prefix wherever code reaches a browser", () => {
    const rule = "coding-kit/no-public-env-secret";
    for (const options of [
      { runtime: ["node", "browser"], framework: "astro" },
      { runtime: ["node"], framework: "astro" },
      { runtime: ["browser"] },
      { runtime: ["browser"], kind: "library" },
      { runtime: ["browser"], frontend: "react" },
    ] as const) {
      const config = defineCodingKitConfig({ style: "plain", ...options });
      expect(config.rules?.[rule], JSON.stringify(options)).toBe("error");
      expect(config.overrides?.[0]?.rules?.[rule], JSON.stringify(options)).toBe("off");
    }
    expect(defineCodingKitConfig({ runtime: ["node"], style: "plain" }).rules).not.toHaveProperty(rule);
  });

  it("keeps on what a kit rule leaves to Oxlint", () => {
    for (const style of ["effect", "plain"] as const) {
      const { rules = {} } = defineCodingKitConfig({ runtime: ["node"], style });
      // `require-catch-binding` leaves an empty and an unread catch, and `no-json-parse-cast` a plain cast.
      expect(rules["eslint/no-empty"]).toBe("error");
      expect(rules["eslint/no-unused-vars"]).toEqual(["error", expect.objectContaining({ caughtErrors: "all" })]);
      expect(rules["typescript/no-unsafe-assignment"]).toBe("error");
      expect(rules["typescript/no-unsafe-return"]).toBe("error");
      expect(rules["typescript/no-unsafe-type-assertion"]).toBe("error");
    }
  });

  it("leaves a blanket disable to disable-needs-reason alone", () => {
    const { rules = {} } = defineCodingKitConfig({ runtime: ["node"], style: "plain" });
    expect(rules["coding-kit/disable-needs-reason"]).toBeDefined();
    expect(rules["unicorn/no-abusive-eslint-disable"] ?? "off").toBe("off");
  });

  it("runs the Effect rules only where the project uses Effect", () => {
    const names = ["effect-error-channel", "try-holds-only-io"];
    const on = (style: "effect" | "plain"): string[] => {
      const { rules = {} } = defineCodingKitConfig({ runtime: ["node"], style });
      return names.filter((name) => rules[`coding-kit/${name}`] !== undefined);
    };
    expect(on("plain")).toEqual([]);
    expect(on("effect")).toEqual(names);
  });

  it.each(["ioredis", "kafkajs", "nats", "winston"])("bans %s for a program on Bun as on Node", (name) => {
    for (const runtime of ["node", "bun", "bun-compile"] as const) {
      const { rules = {} } = defineCodingKitConfig({ runtime: [runtime], style: "plain" });
      expect(JSON.stringify(rules["eslint/no-restricted-imports"]), runtime).toContain(`"name":"${name}"`);
    }
  });

  it("skips the files coding-kit zod-prebuild and effect-prebuild write in lint and format", () => {
    for (const pattern of ["**/*.zod.gen.js", "**/*.zod.gen.d.ts", "**/*.effect.gen.js", "**/*.effect.gen.d.ts"]) {
      expect(base.ignorePatterns).toContain(pattern);
      expect(defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "plain" }).ignorePatterns).toContain(
        pattern,
      );
      expect(defaultOxfmtConfig.ignorePatterns).toContain(pattern);
    }
  });

  it("composes a Bun service like a Node service", () => {
    const rules = defineCodingKitConfig({ runtime: ["bun"], style: "plain", kind: "service" }).rules as Record<
      string,
      unknown
    >;
    expect(rules["node/no-path-concat"]).toBe("error");
    expect(rules["coding-kit/drizzle-write-needs-where"]).toBe("error");
    expect(rules["coding-kit/env-only-in-config"]).toBe("error");
    expect(rules["coding-kit/require-fetch-deadline"]).toEqual(["error", { requireManualRedirect: true }]);

    const bunCli = defineCodingKitConfig({ runtime: ["bun"], style: "plain", kind: "cli" }).rules as Record<
      string,
      unknown
    >;
    expect(bunCli["node/no-path-concat"]).toBe("error");
    expect(bunCli["coding-kit/drizzle-write-needs-where"]).toBe("error");
    expect(bunCli["coding-kit/structured-logs"]).toEqual(["error", { allowConsole: true }]);
  });

  it("composes a Node CLI and allows console in structured-logs", () => {
    const config = defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "cli" });
    const rules = config.rules as Record<string, unknown>;
    expect(rules["eslint/no-console"]).toBeUndefined();
    expect(rules["node/no-path-concat"]).toBe("error");
    expect(rules["coding-kit/structured-logs"]).toEqual(["error", { allowConsole: true }]);
  });

  it("generates @effect/language-service plugin config from effect diagnostics", () => {
    const defaultEffect = effectPluginConfig({ runtime: ["node"], style: "effect" });
    expect(defaultEffect.name).toBe("@effect/language-service");
    expect(defaultEffect.ignoreEffectErrorsInTscExitCode).toBe(false);
    expect(defaultEffect.diagnosticSeverity["floatingEffect"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["missingEffectContext"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["globalFetchInEffect"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["unstableApiUsage"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["unnecessaryArrowBlock"]).toBe("off");
    expect(defaultEffect.diagnosticSeverity["preferSchemaOverJson"]).toBeUndefined();
    expect(defaultEffect.allowedUnstableApis).toEqual([...DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS]);
    expect(DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS).toContain("effect/http-api");

    const customEffect = effectPluginConfig(
      { runtime: ["node"], style: "effect" },
      { allowedUnstableApis: ["effect/http"] },
    );
    expect(customEffect.allowedUnstableApis).toEqual(["effect/http"]);

    const libEffect = effectPluginConfig({ runtime: ["node"], style: "effect", kind: "library" });
    expect(libEffect.diagnosticSeverity["apiStabilityLeak"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["apiStabilityLeak"]).toBe("off");
  });

  it("turns on shutdown-handles-sigterm only for Node or Bun services (not CLIs or Workers)", () => {
    const nodeService = defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" });
    const bunService = defineCodingKitConfig({ runtime: ["bun"], style: "plain", kind: "service" });
    const bunCli = defineCodingKitConfig({ runtime: ["bun"], style: "plain", kind: "cli" });
    const nodeCli = defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "cli" });
    const workerService = defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "plain", kind: "service" });

    expect(nodeService.rules?.["coding-kit/shutdown-handles-sigterm"]).toBe("error");
    expect(nodeCli.rules?.["coding-kit/shutdown-handles-sigterm"]).toBeUndefined();
    expect(bunService.rules?.["coding-kit/shutdown-handles-sigterm"]).toBe("error");
    expect(bunCli.rules?.["coding-kit/shutdown-handles-sigterm"]).toBeUndefined();
    expect(workerService.rules?.["coding-kit/shutdown-handles-sigterm"]).toBeUndefined();
    expect(nodeService.rules?.["coding-kit/safe-telemetry-keys"]).toBe("error");
    expect(workerService.rules?.["coding-kit/safe-telemetry-keys"]).toBe("error");
  });

  it("turns on no-cwd-relative-read for service + node or bun, and lifts it in test files", () => {
    const rule = "coding-kit/no-cwd-relative-read";
    const nodeService = defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" });
    expect(nodeService.rules?.[rule]).toBe("error");
    expect(defineCodingKitConfig({ runtime: ["bun"], style: "plain", kind: "service" }).rules?.[rule]).toBe("error");
    expect(defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "cli" }).rules?.[rule]).toBeUndefined();
    expect(
      defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "plain", kind: "service" }).rules?.[rule],
    ).toBeUndefined();
    const testOv = nodeService.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
    expect(testOv?.rules?.[rule]).toBe("off");
  });

  it("refuses module-scope socket clients only on cloudflare-workers, and lifts it in test files", () => {
    const rule = "coding-kit/no-module-state";
    const worker = defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "plain", kind: "service" });
    expect(worker.rules?.[rule]).toEqual(["error", { socketClients: true }]);
    expect(defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" }).rules?.[rule]).toBe("error");
    const testOv = worker.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
    expect(testOv?.rules?.[rule]).toBe("off");
  });

  it("requires an explicit Drizzle `ssl` on Node and Bun, where the URL would otherwise decide", () => {
    const rule = "coding-kit/no-tls-verify-off";
    const explicit = ["error", { drizzleExplicitSsl: true }];
    expect(defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" }).rules?.[rule]).toEqual(
      explicit,
    );
    expect(defineCodingKitConfig({ runtime: ["bun-compile"], style: "plain", kind: "cli" }).rules?.[rule]).toEqual(
      explicit,
    );
    expect(
      defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "plain", kind: "service" }).rules?.[rule],
    ).toBe("error");
  });

  it("turns on effect-ui-security for effect-ui packages and effect-server-security for backends, both lifted in tests", () => {
    const ui = defineCodingKitConfig({ runtime: ["browser"], style: "effect", frontend: "effect-ui" });
    expect(ui.rules?.["coding-kit/effect-ui-security"]).toBe("error");
    expect(ui.rules?.["coding-kit/effect-server-security"]).toBeUndefined();
    const react = defineCodingKitConfig({ runtime: ["browser"], style: "effect", frontend: "react" });
    expect(react.rules?.["coding-kit/effect-ui-security"]).toBeUndefined();
    const api = defineCodingKitConfig({ runtime: ["bun"], style: "effect", server: "effect-server" });
    expect(api.rules?.["coding-kit/effect-server-security"]).toBe("error");
    expect(api.rules?.["coding-kit/effect-ui-security"]).toBeUndefined();
    for (const [config, rule] of [
      [ui, "coding-kit/effect-ui-security"],
      [api, "coding-kit/effect-server-security"],
    ] as const) {
      const testOv = config.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
      expect(testOv?.rules?.[rule]).toBe("off");
    }
  });

  it("turns on no-raw-html-sinks wherever code runs in the browser, Astro pages included, and lifts it in tests", () => {
    const rule = "coding-kit/no-raw-html-sinks";
    for (const config of [
      defineCodingKitConfig({ runtime: ["browser"], style: "plain" }),
      defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react" }),
      defineCodingKitConfig({ runtime: ["browser"], style: "effect", frontend: "effect-ui" }),
      defineCodingKitConfig({ runtime: ["node"], style: "plain", framework: "astro" }),
    ]) {
      expect(config.rules?.[rule]).toBe("error");
      const testOv = config.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
      expect(testOv?.rules?.[rule]).toBe("off");
    }
    expect(defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" }).rules?.[rule]).toBeUndefined();
  });

  it("turns on no-zoom-lock wherever a page can set its viewport, and not on a server", () => {
    const rule = "coding-kit/no-zoom-lock";
    for (const config of [
      defineCodingKitConfig({ runtime: ["browser"], style: "plain" }),
      defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "vue" }),
      defineCodingKitConfig({ runtime: ["browser"], style: "effect", frontend: "effect-ui" }),
      defineCodingKitConfig({ runtime: ["node"], style: "plain", framework: "astro" }),
      defineCodingKitConfig({ runtime: ["node"], style: "plain", framework: "nextjs" }),
    ]) {
      expect(config.rules?.[rule]).toBe("error");
    }
    expect(defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" }).rules?.[rule]).toBeUndefined();
  });

  it("turns on the WebSocket and Connect server checks on every server runtime, not in the browser, and lifts them in tests", () => {
    for (const rule of ["coding-kit/websocket-server-security", "coding-kit/require-server-input-validation"]) {
      for (const runtime of ["node", "bun", "bun-compile", "cloudflare-workers"] as const) {
        const config = defineCodingKitConfig({ runtime: [runtime], style: "plain", kind: "service" });
        expect(config.rules?.[rule], `${rule} ${runtime}`).toBe("error");
        const testOv = config.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
        expect(testOv?.rules?.[rule], `${rule} ${runtime}`).toBe("off");
      }
      expect(defineCodingKitConfig({ runtime: ["browser"], style: "plain" }).rules?.[rule], rule).toBeUndefined();
    }
  });

  it("turns on astro-security only under framework astro, and lifts it in tests", () => {
    const rule = "coding-kit/astro-security";
    for (const runtime of ["node", "cloudflare-workers"] as const) {
      const config = defineCodingKitConfig({ runtime: [runtime, "browser"], style: "plain", framework: "astro" });
      expect(config.rules?.[rule], runtime).toBe("error");
      const testOv = config.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
      expect(testOv?.rules?.[rule], runtime).toBe("off");
    }
    expect(defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" }).rules?.[rule]).toBeUndefined();
    expect(
      defineCodingKitConfig({ runtime: ["node", "browser"], style: "plain", framework: "nextjs" }).rules?.[rule],
    ).toBeUndefined();
  });

  it("turns on no-blocking-kdf for service + node or bun, and lifts it in test files", () => {
    const rule = "coding-kit/no-blocking-kdf";
    const nodeService = defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" });
    const bunService = defineCodingKitConfig({ runtime: ["bun"], style: "plain", kind: "service" });
    expect(nodeService.rules?.[rule]).toBe("error");
    expect(bunService.rules?.[rule]).toBe("error");
    expect(defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "cli" }).rules?.[rule]).toBeUndefined();
    expect(
      defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "plain", kind: "service" }).rules?.[rule],
    ).toBeUndefined();
    const testOv = nodeService.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
    expect(testOv?.rules?.[rule]).toBe("off");
  });

  it("asks for a linear regex in what is shipped, and not in tests and scripts", () => {
    const rule = "regexp/no-super-linear-move";
    const config = defineCodingKitConfig({ ...NODE, paths: { scripts: ["tools/**"] } });
    expect(config.rules?.[rule]).toBe("error");
    const lifts = config.overrides?.filter((entry) => entry.rules?.[rule] === "off").map((entry) => entry.files);
    expect(lifts).toEqual([[...TEST_FILES], [...SCRIPT_FILES], ["tools/**"]]);
    // A pattern that can hang freezes a test and a script too.
    expect(JSON.stringify(config.overrides)).not.toContain("regexp/no-super-linear-backtracking");
    const checked = checkEffectiveConfig(JSON.parse(JSON.stringify(config)), { requiredRules: [rule] });
    expect(checked.violations).toEqual([]);
  });

  it("lifts the rules on code that serves people in the folders that `paths.scripts` names, and declares why", () => {
    const config = defineCodingKitConfig({ ...NODE, paths: { scripts: ["tools/**"] } });
    const lift = config.overrides?.find((entry) => entry.files.includes("tools/**"));
    expect(lift?.rules).toMatchObject({ "coding-kit/env-only-in-config": "off", "coding-kit/safe-redirect": "off" });
    expect(lift?.rules).not.toHaveProperty("coding-kit/no-shell-exec");
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(config)))).toMatchObject({ ok: true, exceptionCount: 1 });
    expect(() => defineCodingKitConfig({ ...NODE, paths: { scripts: ["src/**"] } })).toThrow(
      /`paths\.scripts` glob 'src/,
    );
  });

  it("loads a project's own JS plugins beside the kit's, each once", () => {
    const own = { name: "own", specifier: "./lint/own.ts" };
    const { jsPlugins } = defineCodingKitConfig({ ...NODE, jsPlugins: [own, "coding-kit/plugin", own] });
    expect(jsPlugins?.filter((entry) => entry === "coding-kit/plugin")).toHaveLength(1);
    expect(jsPlugins?.filter((entry) => typeof entry !== "string")).toEqual([own]);
  });

  describe("restriction lists, which Oxlint replaces instead of merging", () => {
    const reason = "Dates in this folder come from the shared clock.";
    const dates = { files: ["src/dates.ts"], reason };
    const dateParse = { object: "Date", property: "parse", message: "Use the clock." };
    const globals: ["error", string] = ["error", "event"];

    it("keeps the kit's bans in an override that adds its own, under either name of the rule", () => {
      const config = defineCodingKitConfig({
        ...NODE,
        overrides: [
          override({
            ...dates,
            rules: { "no-restricted-properties": ["error", dateParse], "no-restricted-globals": globals },
          }),
        ],
      });
      const rules = config.overrides?.at(-1)?.rules;
      const kitBans = config.rules?.["eslint/no-restricted-properties"] as readonly unknown[];
      expect(rules?.["eslint/no-restricted-properties"]).toEqual([...kitBans, dateParse]);
      expect(rules?.["eslint/no-restricted-globals"]).toEqual(globals);
    });

    it("leaves a list that an override turns off", () => {
      const off = override({
        ...dates,
        rules: { "eslint/no-restricted-properties": "off", "no-restricted-globals": [0] },
      });
      const rules = defineCodingKitConfig({ ...NODE, overrides: [off] }).overrides?.at(-1)?.rules;
      expect(rules).toEqual({ "eslint/no-restricted-properties": "off", "eslint/no-restricted-globals": [0] });
    });

    it("refuses one override that names a rule twice", () => {
      const twice = { "no-restricted-globals": globals, "eslint/no-restricted-globals": globals };
      expect(() => defineCodingKitConfig({ ...NODE, overrides: [override({ ...dates, rules: twice })] })).toThrow(
        "an override sets 'eslint/no-restricted-globals' twice",
      );
    });

    it("refuses a second override of the same list, at the root and in a package", () => {
      const entry = override({ ...dates, rules: { "no-restricted-globals": globals } });
      expect(() => defineCodingKitConfig({ ...NODE, overrides: [entry, entry] })).toThrow(
        "multiple overrides set 'eslint/no-restricted-globals'",
      );
      const packages = { "apps/api": { runtime: ["node"] as const, overrides: [entry, entry] } };
      expect(() => defineCodingKitConfig({ ...NODE, packages })).toThrow(
        "multiple overrides in one package set 'eslint/no-restricted-globals'",
      );
    });

    it("refuses a root override that would replace the packages' import bans", () => {
      const imports = override({ ...dates, rules: { "no-restricted-imports": ["error", "luxon"] } });
      const packages = { "apps/api": { runtime: ["node"] as const } };
      expect(() => defineCodingKitConfig({ ...NODE, packages, overrides: [imports] })).toThrow(
        "top-level override sets 'eslint/no-restricted-imports' while `packages` also configure",
      );
    });

    it("refuses an override that doesn't say why", () => {
      const bare = {
        files: ["src/dates.ts"],
        rules: { "no-restricted-globals": globals },
      } as unknown as ReasonedOverride;
      expect(() => defineCodingKitConfig({ ...NODE, overrides: [bare] })).toThrow("every entry in `overrides`");
      const packages = { "apps/api": { runtime: ["node"] as const, overrides: [bare] } };
      expect(() => defineCodingKitConfig({ ...NODE, packages })).toThrow("every entry in a package's `overrides`");
    });
  });

  it("builds native Oxlint overrides from domainPurity() and boundaries()", () => {
    const purity = domainPurity({
      files: ["src/domain/**/*.ts"],
      extraBannedImports: ["^drizzle-orm"],
    });
    expect(purity.files).toEqual(["src/domain/**/*.ts"]);
    expect(purity.rules?.["eslint/no-restricted-imports"]).toBeDefined();
    expect(purity.rules?.["eslint/no-restricted-globals"]).toBeDefined();
    const properties = JSON.stringify(purity.rules?.["eslint/no-restricted-properties"]);
    for (const [object, property] of [
      ["performance", "now"],
      ["crypto", "randomUUID"],
      ["crypto", "getRandomValues"],
      ["Temporal", "Now"],
      ["globalThis", "fetch"],
      ["globalThis", "process"],
      ["globalThis", "setTimeout"],
      ["globalThis", "crypto"],
      ["window", "fetch"],
    ]) {
      expect(properties, `${object}.${property}`).toContain(`"object":"${object}","property":"${property}"`);
    }
    expect(JSON.stringify(purity.rules?.["eslint/no-restricted-globals"])).toContain('"name":"Bun"');
    const imports = purity.rules?.["eslint/no-restricted-imports"] as [string, { patterns: { regex: string }[] }];
    const isBanned = (name: string): boolean => imports[1].patterns.some(({ regex }) => testLinearPattern(regex, name));
    expect(["bun", "bun:sqlite", "cloudflare:workers", "node:fs", "bundle"].map(isBanned)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
    const loose = domainPurity({ files: ["src/domain/**"], allowDate: true, allowMathRandom: true });
    expect(JSON.stringify(loose.rules)).not.toMatch(/"now"|Temporal|crypto|"random"/);

    const boundaryOverrides = boundaries([
      {
        files: ["src/features/billing/**/*.ts"],
        disallow: ["^\\.\\./auth/internal/"],
        message: "Import auth public API instead.",
      },
    ]);
    expect(boundaryOverrides).toHaveLength(1);
    expect(boundaryOverrides[0]?.files).toEqual(["src/features/billing/**/*.ts"]);
    expect(boundaryOverrides[0]?.rules?.["eslint/no-restricted-imports"]).toEqual([
      "error",
      {
        patterns: [{ regex: "^\\.\\./auth/internal/", message: "Import auth public API instead." }],
      },
    ]);
  });
});

describe("domainPurity() in a config", () => {
  it("bans the time of day through import-boundaries, unless allowDate is on", () => {
    const written = (allowDate: boolean): string => {
      const overrides = [domainPurity({ files: ["src/domain/**"], allowDate })];
      return JSON.stringify(defineCodingKitConfig({ ...NODE, overrides }).rules?.["coding-kit/import-boundaries"]);
    };
    expect(written(false)).toContain('"banNow":true');
    expect(written(true)).not.toContain("banNow");
  });
});

describe("oxfmtConfig()", () => {
  it("provides strict default formatting settings", () => {
    expect(defaultOxfmtConfig).toEqual({
      printWidth: 120,
      sortImports: true,
      ignorePatterns: [
        "**/*.md",
        "pnpm-lock.yaml",
        "**/*.zod.gen.js",
        "**/*.zod.gen.d.ts",
        "**/*.effect.gen.js",
        "**/*.effect.gen.d.ts",
        "**/routeTree.gen.ts",
        "**/worker-configuration.d.ts",
        "**/next-env.d.ts",
        "**/expo-env.d.ts",
      ],
    });
  });

  it("adds normalized sortTailwindcss and deduplicates ignorePatterns", () => {
    const config = oxfmtConfig({
      tailwindStylesheet: "src/styles/app.css",
      ignorePatterns: ["**/*.md", "dist/**", "src/routeTree.gen.ts"],
    });

    expect(config).toEqual({
      printWidth: 120,
      sortImports: true,
      ignorePatterns: [
        "**/*.md",
        "pnpm-lock.yaml",
        "**/*.zod.gen.js",
        "**/*.zod.gen.d.ts",
        "**/*.effect.gen.js",
        "**/*.effect.gen.d.ts",
        "**/routeTree.gen.ts",
        "**/worker-configuration.d.ts",
        "**/next-env.d.ts",
        "**/expo-env.d.ts",
        "dist/**",
        "src/routeTree.gen.ts",
      ],
      sortTailwindcss: {
        stylesheet: "./src/styles/app.css",
      },
    });
  });
});

describe("stylelintConfig()", () => {
  it("enables baseline, logical, tailwind, and motion layers cleanly", async () => {
    const config = stylelintConfig({
      baseline: "newly",
      logical: true,
      tailwind: true,
      motion: true,
      ignoreFiles: ["dist/**"],
      exceptions: [
        {
          rule: "no-descending-specificity",
          files: ["src/legacy.css"],
          reason: "Third-party widget stylesheet requires legacy selector ordering.",
        },
      ],
    });

    expect(config.plugins).toEqual(["stylelint-plugin-use-baseline"]);
    expect(config.ignoreFiles).toEqual(["dist/**"]);
    expect(config.rules?.["plugin/use-baseline"]).toEqual([true, { available: "newly" }]);
    expect(config.rules?.["property-layout-mappings"]).toBe("flow-relative");
    expect(config.rules?.["unit-layout-mappings"]).toBe("flow-relative");
    expect(config.rules?.["value-keyword-layout-mappings"]).toEqual([
      "flow-relative",
      { ignoreProperties: ["resize"] },
    ]);
    expect(config.rules?.["at-rule-no-unknown"]).toEqual([
      true,
      {
        ignoreAtRules: ["theme", "source", "utility", "variant", "custom-variant", "reference", "plugin", "config"],
      },
    ]);
    expect(config.rules?.["at-rule-prelude-no-invalid"]).toEqual([
      true,
      { ignoreAtRules: ["media", "apply", "import"] },
    ]);

    const badMotion = await stylelint.lint({
      code: ".card { transition: all 200ms ease-out; }",
      config: stylelintConfig({ motion: true }),
    });
    expect(badMotion.errored).toBe(true);
    expect(badMotion.results[0]?.warnings.some((w) => w.rule === "declaration-property-value-disallowed-list")).toBe(
      true,
    );

    const goodMotion = await stylelint.lint({
      code: ".card { transition: transform 200ms ease-out, opacity 200ms ease-out; }",
      config: stylelintConfig({ motion: true }),
    });
    expect(goodMotion.errored).toBe(false);
  });

  it.each(REFUSED_REASONS)("refuses the reason %j, as override() does", (reason) => {
    expect(() => stylelintConfig({ exceptions: [{ rule: "block-no-empty", files: ["a.css"], reason }] })).toThrow(
      /"block-no-empty" requires a meaningful reason/,
    );
  });

  describe("Tailwind 4", () => {
    const rulesOf = async (code: string, tailwind = true): Promise<readonly string[]> => {
      const { results } = await stylelint.lint({ code, config: stylelintConfig({ tailwind }) });
      expect(results.flatMap(({ invalidOptionWarnings }) => invalidOptionWarnings)).toEqual([]);
      return results.flatMap(({ warnings }) => warnings.map(({ rule }) => rule));
    };

    // https://tailwindcss.com/docs/functions-and-directives and https://tailwindcss.com/docs/adding-custom-styles
    it.each([
      ["at-rule-no-unknown", '@config "../../tailwind.config.js";'],
      ["nesting-selector-no-missing-scoping-root", "@utility x { &::-webkit-scrollbar { display: none; } }"],
      ["nesting-selector-no-missing-scoping-root", "@custom-variant hov { &:hover { @slot; } }"],
    ])("lets its own at-rules pass %s: %s", async (rule, code) => {
      expect(await rulesOf(code)).toEqual([]);
      expect(await rulesOf(code, false)).toContain(rule);
    });

    it.each(["&:hover { color: red; }", "@media (width >= 40rem) { &:hover { color: red; } }"])(
      "still stops an `&` with no parent: %s",
      async (code) => {
        expect(await rulesOf(code)).toEqual(["nesting-selector-no-missing-scoping-root"]);
      },
    );
  });

  it("rejects exceptions with short reasons", () => {
    expect(() =>
      stylelintConfig({
        exceptions: [{ rule: "block-no-empty", files: ["a.css"], reason: "short" }],
      }),
    ).toThrow(/at least 10/);
  });
});

describe("htmlValidateConfig()", () => {
  it("flags invalid HTML and accepts valid HTML", async () => {
    const validator = new HtmlValidate(htmlValidateConfig());

    const bad = await validator.validateString('<img src="hero.png">');
    expect(bad.valid).toBe(false);

    const good = await validator.validateString(
      '<!doctype html><html lang="en"><head><title>Home</title></head><body><img src="hero.png" alt="Hero"></body></html>',
    );
    expect(good.valid).toBe(true);
  });

  // `elements` replaces html-validate's default, `["html5"]`, and without that it knows no element of HTML.
  it.each([
    [["html5", { "x-card": { flow: true } }]],
    [[{ "x-card": { flow: true } }]],
    [[{ "x-card": { flow: true } }, "html5"]],
  ])("still knows HTML with the elements %j", async (elements) => {
    const config = htmlValidateConfig({ elements });
    expect(config.elements).toEqual(["html5", { "x-card": { flow: true } }]);
    const report = await new HtmlValidate(config).validateString("<ul><p>no item</p></ul>");
    expect(report.results.flatMap(({ messages }) => messages.map(({ ruleId }) => ruleId))).toContain(
      "element-permitted-content",
    );
  });

  it.each(REFUSED_REASONS)("refuses the reason %j, as override() does", (reason) => {
    expect(() => htmlValidateConfig({ exceptions: [{ rule: "wcag/h37", reason }] })).toThrow(
      /"wcag\/h37" requires a meaningful reason/,
    );
  });

  it("supports justified exceptions and rejects short reasons", async () => {
    expect(() => htmlValidateConfig({ exceptions: [{ rule: "wcag/h37", reason: "nope" }] })).toThrow(/at least 10/);

    const config = htmlValidateConfig({
      exceptions: [{ rule: "wcag/h37", reason: "Email template uses decorative pixel tracking image." }],
    });
    expect(config.rules?.["wcag/h37"]).toBe("off");
  });
});

describe("knipConfig()", () => {
  it("returns strict defaults and merges overrides", () => {
    const config = knipConfig({
      entry: ["src/index.ts"],
      ignoreFiles: ["custom/generated.ts"],
      ignoreIssues: { "**/*.gen.ts": ["exports"], "src/api.ts": ["types"] },
      rules: { duplicates: "off" },
    });

    expect(config.treatConfigHintsAsErrors).toBe(true);
    expect(config.treatTagHintsAsErrors).toBe(true);
    expect(config.entry).toEqual(["src/index.ts"]);
    expect(config.ignoreFiles).toEqual(["custom/generated.ts"]);
    expect(config.ignoreIssues).toEqual({
      "**/*.gen.ts": ["files", "exports"],
      "**/routeTree.gen.ts": ["files"],
      "worker-configuration.d.ts": ["files"],
      ".claude/hooks/*": ["files"],
      "src/api.ts": ["types"],
    });
    expect(config.rules?.files).toBe("error");
    expect(config.rules?.exports).toBe("error");
    expect(config.rules?.duplicates).toBe("off");
  });
});

describe("src/tsconfig presets", () => {
  const tsconfigDir = path.resolve(import.meta.dirname, "../src/tsconfig");
  const expectedFiles = [
    "base.json",
    "node.json",
    "bun.json",
    "cloudflare-workers.json",
    "browser.json",
    "react.json",
    "tanstack-start.json",
    "nextjs.json",
    "vue.json",
    "react-native.json",
    "library.json",
  ];

  it("ships valid JSON for every composable tsconfig preset and opt-in local-time.json", () => {
    expect(fs.existsSync(path.join(tsconfigDir, "local-time.d.ts"))).toBe(true);
    const localTimePreset = JSON.parse(fs.readFileSync(path.join(tsconfigDir, "local-time.json"), "utf8")) as {
      files?: string[];
    };
    expect(localTimePreset.files).toEqual(["./local-time.d.ts"]);

    for (const file of expectedFiles) {
      const parsed = JSON.parse(fs.readFileSync(path.join(tsconfigDir, file), "utf8")) as {
        compilerOptions?: Record<string, unknown>;
        files?: string[];
      };
      expect(parsed.compilerOptions, `${file} compilerOptions`).toBeDefined();
      if (file === "bun.json") {
        expect(parsed.compilerOptions?.["types"]).toEqual(["bun"]);
      }
      // `base.json` has no types, and a server component reads `process.env`.
      if (file === "nextjs.json") {
        expect(parsed.compilerOptions?.["types"]).toEqual(["node"]);
      }
      if (file === "base.json") {
        expect(parsed.files).toBeUndefined();
        expect(parsed.compilerOptions?.["allowImportingTsExtensions"]).toBe(true);
      }
    }
  });

  it("keeps the settings of vue-tsc and of the Svelte content mapper through extends", () => {
    const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(tsconfigDir, file), "utf8"));
    // Without it, vue-tsc lets a misspelled component, prop or event in a template pass.
    expect(read("vue.json")).toMatchObject({ vueCompilerOptions: { strictTemplates: true } });
    // With it, `tsrs --runExternalCode` checks .svelte files too.
    expect(read("svelte.json")).toMatchObject({ contentMappers: [{ package: "@sveltejs/ts-content-mapper" }] });
  });

  it("typechecks consumer files even without explicit include and supports opt-in local-time.json under tsrs", () => {
    const tsrsBin = path.resolve(import.meta.dirname, "../node_modules/.bin/tsrs");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-tsconfig-test-"));
    try {
      fs.mkdirSync(path.join(tmp, "src"));
      fs.writeFileSync(path.join(tmp, "worker-configuration.d.ts"), "declare const BINDING: string;\n");
      fs.writeFileSync(
        path.join(tmp, "tsconfig.json"),
        JSON.stringify({
          extends: [path.join(tsconfigDir, "base.json"), path.join(tsconfigDir, "cloudflare-workers.json")],
          compilerOptions: { types: ["./worker-configuration.d.ts"] },
        }),
      );
      fs.writeFileSync(path.join(tmp, "src/index.ts"), 'export const broken: number = "wrong";\n');

      // Without explicit "include", base.json must STILL check consumer files and catch TS2322.
      let caught = "";
      try {
        execFileSync(tsrsBin, ["--noEmit", "-p", path.join(tmp, "tsconfig.json")], { encoding: "utf8" });
      } catch (err: unknown) {
        const e = err as { stdout?: string; stderr?: string };
        caught = `${e.stdout ?? ""}\n${e.stderr ?? ""}`;
      }
      expect(caught).toContain("TS2322");

      // Fix the error and also verify opt-in local-time.json resolves local-time.d.ts cleanly.
      fs.writeFileSync(path.join(tmp, "src/index.ts"), "export const value: string = BINDING;\n");
      fs.writeFileSync(
        path.join(tmp, "tsconfig.json"),
        JSON.stringify({
          extends: [
            path.join(tsconfigDir, "base.json"),
            path.join(tsconfigDir, "cloudflare-workers.json"),
            path.join(tsconfigDir, "local-time.json"),
          ],
          compilerOptions: { types: ["./worker-configuration.d.ts"] },
          include: ["src/**/*.ts"],
        }),
      );

      const shown = execFileSync(tsrsBin, ["--showConfig", "-p", path.join(tmp, "tsconfig.json")], {
        encoding: "utf8",
      });
      expect(shown).toContain("local-time.d.ts");

      execFileSync(tsrsBin, ["--noEmit", "-p", path.join(tmp, "tsconfig.json")], {
        encoding: "utf8",
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
