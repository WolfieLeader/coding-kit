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
import {
  base,
  boundaries,
  browser,
  bun,
  checkEffectiveConfig,
  cli,
  defineCodingKitConfig,
  domainPurity,
  effect,
  effectPluginConfig,
  library,
  LOCKED_KIT_RULES,
  node,
  OPT_IN_KIT_RULES,
  override,
  codingKitPlugin,
  react,
  regexp,
  service,
  tanstackStart,
  TEST_FILES,
  webApp,
  workers,
} from "../src/oxlint/index.ts";
import { overrideReason } from "../src/oxlint/reason.ts";
import type { ReasonedOverride } from "../src/oxlint/types.ts";
import { stylelintConfig } from "../src/stylelint/index.ts";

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
        overrides: [{ files: ["src/**"], rules: { "eslint/no-debugger": "off" } } as unknown as ReasonedOverride],
      }),
    ).toThrow(/override\(\{ files, rules, reason \}\)/);

    expect(() => defineCodingKitConfig({ rules: { "eslint/no-debugger": "off" } })).toThrow(
      /changes eslint\/no-debugger, which the kit sets/,
    );

    expect(() => defineCodingKitConfig({ rules: { "eslint/no-restricted-imports": "error" } })).toThrow(
      /changes eslint\/no-restricted-imports, which the kit sets/,
    );

    const added = defineCodingKitConfig({
      rules: { "eslint/curly": "error", "eslint/no-debugger": "error" },
    });
    expect((added.rules as Record<string, unknown>)["eslint/curly"]).toBe("error");

    expect(() => defineCodingKitConfig({ layers: [{ rules: { "eslint/no-debugger": "off" } }] })).toThrow(
      /changes eslint\/no-debugger/,
    );

    // Oxlint accepts unprefixed ESLint names and @typescript-eslint/* aliases — K4 catches those too.
    expect(() => defineCodingKitConfig({ rules: { "no-eval": "off" } })).toThrow(/changes no-eval/);
    expect(() => defineCodingKitConfig({ rules: { "@typescript-eslint/no-explicit-any": "off" } })).toThrow(
      /changes @typescript-eslint\/no-explicit-any/,
    );

    // Forged Symbol.for or empty/short symbol reasons must fail K4.
    const forged = {
      files: ["**/*"],
      rules: { "eslint/no-eval": "off" },
      [Symbol.for("coding-kit/override-reason")]: "forged symbol bypass attempt",
    } as unknown as ReasonedOverride;
    expect(() => defineCodingKitConfig({ overrides: [forged] })).toThrow(/override\(\{ files, rules, reason \}\)/);

    const emptyReason = {
      files: ["**/*"],
      rules: { "eslint/no-eval": "off" },
      [overrideReason]: "   ",
    } as unknown as ReasonedOverride;
    expect(() => defineCodingKitConfig({ overrides: [emptyReason] })).toThrow(/override\(\{ files, rules, reason \}\)/);
    expect(() => defineCodingKitConfig({ layers: [{ overrides: [emptyReason] }] })).toThrow(/changes eslint\/no-eval/);

    expect(() => boundaries([{ files: ["src/**"], disallow: ["^$"], message: "" }])).toThrow(/at least 10/);

    const debuggerOff = override({
      files: ["scratch/**"],
      rules: { "eslint/no-debugger": "off" },
      reason: "Scratch files are run manually under a debugger.",
    });
    const customLayer = defineCodingKitConfig({ layers: [{ overrides: [debuggerOff] }] });
    expect(customLayer.overrides).toContain(debuggerOff);
  });
});

describe("oxlint layers and defineCodingKitConfig()", () => {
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

    expect(base.jsPlugins).toEqual([codingKitPlugin()]);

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

  it("composes node + effect + service layers by name or by preset reference identically", () => {
    const byName = defineCodingKitConfig({ layers: ["node", "effect", "service"] });
    const byPreset = defineCodingKitConfig({ layers: [node, effect, service] });
    expect(byName).toEqual(byPreset);

    const rules = byName.rules as Record<string, unknown>;
    expect(rules["node/no-path-concat"]).toBe("error");
    expect(rules["node/no-process-env"]).toBeUndefined();
    expect(rules["eslint/no-console"]).toBe("error");
    expect(rules["coding-kit/env-only-in-config"]).toBe("error");
    expect(rules["coding-kit/drizzle-write-needs-where"]).toBe("error");
    expect(rules["coding-kit/no-raw-sql-sinks"]).toBe("error");
    expect(rules["coding-kit/effect-pipe"]).toBe("error");
    expect(rules["coding-kit/effect-error-channel"]).toBe("error");

    const importsJson = JSON.stringify(rules["eslint/no-restricted-imports"]);
    expect(importsJson).toContain('"name":"neverthrow"');
    expect(importsJson).toContain('"name":"axios"');
    expect(importsJson).toContain('"name":"express"');
    expect(importsJson).toContain('"name":"ioredis"');
    expect(importsJson).toContain('"name":"kafkajs"');
    expect(importsJson).toContain('"name":"jsonwebtoken"');
    expect(importsJson).toContain('"name":"bcrypt"');
    expect(importsJson).toContain('"name":"winston"');
    expect(importsJson).toContain('"regex":"^fp-ts/"');
    expect(importsJson).toContain("zod 4.6.6+");
    expect(importsJson).toContain('"name":"hono/quick"');
    expect(importsJson).toContain('"name":"hono/tiny"');
    expect(importsJson).not.toContain('"name":"effect"');
  });

  it("composes workers + effect + library with generated ignores and single-architecture Effect bans", () => {
    const config = defineCodingKitConfig({ layers: [workers, effect, library] });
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

  it("supports monorepo scopes, typed paths, settings preservation, and effective-config checking", () => {
    const config = defineCodingKitConfig({
      layers: ["effect", "regexp"],
      settings: { react: { version: "19" } },
      scopes: [
        { files: ["apps/api/**/*.ts"], layers: ["workers", "service"] },
        { files: ["apps/web/**/*.{ts,tsx}"], layers: ["browser", "react", "tanstackStart", "webApp"] },
      ],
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

    // TanStack Start scope allows throwing Redirect and NotFoundError without contradicting only-throw-error,
    // AND preserves root base/global-pick import bans (such as `axios` / `moment`) when emitting scope bans.
    const webScope = config.overrides?.find(
      (ov) => JSON.stringify(ov.files) === JSON.stringify(["apps/web/**/*.{ts,tsx}"]),
    );
    expect(JSON.stringify(webScope?.rules?.["typescript/only-throw-error"])).toContain("@tanstack/router-core");
    const webImportsJson = JSON.stringify(webScope?.rules?.["eslint/no-restricted-imports"]);
    expect(webImportsJson).toContain('"name":"axios"');
    expect(webImportsJson).toContain('"name":"moment"');

    // scope.rules must not bypass K4 by weakening root/locked kit rules.
    expect(() =>
      defineCodingKitConfig({
        layers: ["effect"],
        scopes: [
          {
            files: ["apps/web/**"],
            layers: ["react"],
            rules: { "coding-kit/no-shell-exec": "off" },
          },
        ],
      }),
    ).toThrow(/scope `rules` entry changes coding-kit\/no-shell-exec/);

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

  it("rejects all 7 weakened config bypasses in defineCodingKitConfig() and checkEffectiveConfig()", () => {
    const valid = defineCodingKitConfig({ layers: ["workers", "service"] });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(valid))).ok).toBe(true);

    // 1. env-only-in-config is lifted in TEST_FILES (prod-only) and TEST_FILES excludes src/**/e2e/** & src/test-utils/**
    const testOv = valid.overrides?.find((o) => o.rules?.["coding-kit/env-only-in-config"] === "off");
    expect(testOv).toBeDefined();
    expect(testOv?.files).not.toContain("**/e2e/**");
    expect(testOv?.files).not.toContain("**/test-utils/**");

    // 2. Unsupported keys on custom layers throw loudly instead of silently dropping
    expect(() =>
      defineCodingKitConfig({
        layers: [{ options: { typeAware: false } } as never],
      }),
    ).toThrow(/not supported/);

    // 3. Catch-all paths.tests / paths.config / paths.dom / paths.schemaBoundary are rejected
    expect(() => defineCodingKitConfig({ paths: { tests: ["**/*"] } })).toThrow(/paths\.tests/);
    expect(() => defineCodingKitConfig({ paths: { config: ["**/*"] } })).toThrow(/paths\.config/);
    expect(() => defineCodingKitConfig({ paths: { config: ["src/**/*.ts"] } })).toThrow(/paths\.config/);
    expect(() => defineCodingKitConfig({ paths: { config: ["packages/*/src/**"] } })).toThrow(/paths\.config/);
    expect(() => defineCodingKitConfig({ paths: { dom: ["src/**"] } })).toThrow(/paths\.dom/);
    expect(() => defineCodingKitConfig({ paths: { schemaBoundary: ["**"] } })).toThrow(/paths\.schemaBoundary/);

    // 4. Non-meaningful filler reasons are rejected by override()
    expect(() =>
      override({ files: ["src/a.ts"], rules: { "eslint/no-console": "off" }, reason: "aaaaaaaaaa" }),
    ).toThrow(/meaningful reason/);

    // 5. checkEffectiveConfig rejects stub jsPlugins, suffix-spoofed/shadowed jsPlugins, catch-all ignorePatterns,
    //    weakened security rule options, filler exception reasons, and raw `extends: [base, ...]` missing managed: true
    const stubPluginCfg = defineCodingKitConfig({ layers: ["node"], pluginSpecifier: "./stub-plugin.mjs" });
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

    const broadIgnoreCfg = defineCodingKitConfig({ layers: ["node"], ignorePatterns: ["src/**"] });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(broadIgnoreCfg))).ok).toBe(false);

    const broadExtIgnoreCfg = defineCodingKitConfig({ layers: ["node"], ignorePatterns: ["src/**/*.{ts,tsx}"] });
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

    // Raw `base` without defineCodingKitConfig() fails `managed` check (catches `extends: [base, node, service]`)
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(base))).ok).toBe(false);

    // Pure frontend config passes checkEffectiveConfig (backend-only no-raw-sql-sinks is not required on browser)
    const frontendOnly = defineCodingKitConfig({ layers: ["browser", "react", "webApp"] });
    expect(checkEffectiveConfig(JSON.parse(JSON.stringify(frontendOnly)))).toMatchObject({ ok: true });

    // Dedicated tests/ folders are accepted in paths.tests, while look-alike catch-all globs are rejected
    expect(() => defineCodingKitConfig({ paths: { tests: ["tests/**", "**/tests/**"] } })).not.toThrow();
    for (const badGlob of ["src/*/**", "{src,lib}/**", "**/src/**", "**/**", "*/**"]) {
      expect(() => defineCodingKitConfig({ paths: { config: [badGlob] } }), badGlob).toThrow(/paths\.config/);
    }
  });

  it("composes browser + react + tanstackStart + webApp + regexp layers cleanly", () => {
    const config = defineCodingKitConfig({
      layers: [browser, react, tanstackStart, webApp, regexp],
      ignorePatterns: ["dist/**"],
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

  it("skips the files coding-kit zod-prebuild and effect-prebuild write in lint and format", () => {
    for (const pattern of ["**/*.zod.gen.js", "**/*.zod.gen.d.ts", "**/*.effect.gen.js", "**/*.effect.gen.d.ts"]) {
      expect(base.ignorePatterns).toContain(pattern);
      expect(defineCodingKitConfig({ layers: ["workers"] }).ignorePatterns).toContain(pattern);
      expect(defaultOxfmtConfig.ignorePatterns).toContain(pattern);
    }
  });

  it("composes bun + service like node + service, by name or by preset reference", () => {
    const byName = defineCodingKitConfig({ layers: ["bun", "service"] });
    expect(byName).toEqual(defineCodingKitConfig({ layers: [bun, service] }));

    const rules = byName.rules as Record<string, unknown>;
    expect(rules["node/no-path-concat"]).toBe("error");
    expect(rules["coding-kit/drizzle-write-needs-where"]).toBe("error");
    expect(rules["coding-kit/env-only-in-config"]).toBe("error");
    expect(rules["coding-kit/require-fetch-deadline"]).toEqual(["error", { requireManualRedirect: true }]);

    const bunCli = defineCodingKitConfig({ layers: ["bun", "cli"] }).rules as Record<string, unknown>;
    expect(bunCli["node/no-path-concat"]).toBe("error");
    expect(bunCli["coding-kit/drizzle-write-needs-where"]).toBe("error");
    expect(bunCli["coding-kit/structured-logs"]).toEqual(["error", { allowConsole: true }]);
  });

  it("exports cli preset without breaking composition and allows console in structured-logs", () => {
    const config = defineCodingKitConfig({ layers: [node, cli] });
    const rules = config.rules as Record<string, unknown>;
    expect(rules["eslint/no-console"]).toBeUndefined();
    expect(rules["node/no-path-concat"]).toBe("error");
    expect(rules["coding-kit/structured-logs"]).toEqual(["error", { allowConsole: true }]);
  });

  it("generates @effect/language-service plugin config from effect diagnostics", () => {
    const defaultEffect = effectPluginConfig();
    expect(defaultEffect.name).toBe("@effect/language-service");
    expect(defaultEffect.ignoreEffectErrorsInTscExitCode).toBe(false);
    expect(defaultEffect.diagnosticSeverity["floatingEffect"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["missingEffectContext"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["globalFetchInEffect"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["unstableApiUsage"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["unnecessaryArrowBlock"]).toBe("off");
    expect(defaultEffect.diagnosticSeverity["preferSchemaOverJson"]).toBeUndefined();
    expect(defaultEffect.allowedUnstableApis).toEqual(["effect/http", "effect/observability"]);

    const customEffect = effectPluginConfig(["effect"], { allowedUnstableApis: ["effect/http"] });
    expect(customEffect.allowedUnstableApis).toEqual(["effect/http"]);

    const libEffect = effectPluginConfig(["effect", "library"]);
    expect(libEffect.diagnosticSeverity["apiStabilityLeak"]).toBe("error");
    expect(defaultEffect.diagnosticSeverity["apiStabilityLeak"]).toBe("off");
  });

  it("scopes shutdown-handles-sigterm strictly to service + node or bun (not cli or workers)", () => {
    const nodeService = defineCodingKitConfig({ layers: ["node", "service"] });
    const bunService = defineCodingKitConfig({ layers: ["bun", "service"] });
    const bunCli = defineCodingKitConfig({ layers: ["bun", "cli"] });
    const nodeCli = defineCodingKitConfig({ layers: ["node", "cli"] });
    const workerService = defineCodingKitConfig({ layers: ["workers", "service"] });

    expect(nodeService.rules?.["coding-kit/shutdown-handles-sigterm"]).toBe("error");
    expect(nodeCli.rules?.["coding-kit/shutdown-handles-sigterm"]).toBeUndefined();
    expect(bunService.rules?.["coding-kit/shutdown-handles-sigterm"]).toBe("error");
    expect(bunCli.rules?.["coding-kit/shutdown-handles-sigterm"]).toBeUndefined();
    expect(workerService.rules?.["coding-kit/shutdown-handles-sigterm"]).toBeUndefined();
    expect(nodeService.rules?.["coding-kit/safe-telemetry-keys"]).toBe("error");
    expect(workerService.rules?.["coding-kit/safe-telemetry-keys"]).toBe("error");
  });

  it("turns on no-blocking-kdf for service + node or bun, and lifts it in test files", () => {
    const rule = "coding-kit/no-blocking-kdf";
    const nodeService = defineCodingKitConfig({ layers: ["node", "service"] });
    const bunService = defineCodingKitConfig({ layers: ["bun", "service"] });
    expect(nodeService.rules?.[rule]).toBe("error");
    expect(bunService.rules?.[rule]).toBe("error");
    expect(defineCodingKitConfig({ layers: ["node", "cli"] }).rules?.[rule]).toBeUndefined();
    expect(defineCodingKitConfig({ layers: ["workers", "service"] }).rules?.[rule]).toBeUndefined();
    const testOv = nodeService.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
    expect(testOv?.rules?.[rule]).toBe("off");
  });

  it("builds native Oxlint overrides from domainPurity() and boundaries()", () => {
    const purity = domainPurity({
      files: ["src/domain/**/*.ts"],
      extraBannedImports: ["^drizzle-orm"],
    });
    expect(purity.files).toEqual(["src/domain/**/*.ts"]);
    expect(purity.rules?.["eslint/no-restricted-imports"]).toBeDefined();
    expect(purity.rules?.["eslint/no-restricted-globals"]).toBeDefined();
    expect(purity.rules?.["eslint/no-restricted-properties"]).toBeDefined();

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
    expect(config.rules?.["value-keyword-layout-mappings"]).toBe("flow-relative");
    expect(config.rules?.["at-rule-no-unknown"]).toEqual([
      true,
      {
        ignoreAtRules: ["theme", "source", "utility", "variant", "custom-variant", "reference", "plugin"],
      },
    ]);
    expect(config.rules?.["at-rule-prelude-no-invalid"]).toEqual([true, { ignoreAtRules: ["media", "apply"] }]);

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
      rules: { duplicates: "off" },
    });

    expect(config.treatConfigHintsAsErrors).toBe(true);
    expect(config.treatTagHintsAsErrors).toBe(true);
    expect(config.entry).toEqual(["src/index.ts"]);
    expect(config.ignoreFiles).toEqual([
      "**/*.gen.ts",
      "**/routeTree.gen.ts",
      "worker-configuration.d.ts",
      "custom/generated.ts",
    ]);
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
    "workers.json",
    "browser.json",
    "react.json",
    "tanstack-start.json",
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
      if (file === "base.json") {
        expect(parsed.files).toBeUndefined();
        expect(parsed.compilerOptions?.["allowImportingTsExtensions"]).toBe(true);
      }
    }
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
          extends: [path.join(tsconfigDir, "base.json"), path.join(tsconfigDir, "workers.json")],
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
            path.join(tsconfigDir, "workers.json"),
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
