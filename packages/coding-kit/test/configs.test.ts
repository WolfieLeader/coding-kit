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
  cli,
  defineCodingKitConfig,
  domainPurity,
  effect,
  effectPluginConfig,
  library,
  node,
  override,
  codingKitPlugin,
  plain,
  react,
  regexp,
  service,
  tanstackStart,
  TEST_FILES,
  webApp,
  workers,
} from "../src/oxlint/index.ts";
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

  it("strips reason and returns a valid OxlintOverride", () => {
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
    });
    expect("reason" in result).toBe(false);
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
    expect(importsJson).toContain("Effect Schema");
    expect(importsJson).not.toContain('"name":"effect"');
  });

  it("composes workers + plain + library with generated ignores and plain bans", () => {
    const config = defineCodingKitConfig({ layers: [workers, plain, library] });
    const rules = config.rules as Record<string, unknown>;

    expect(config.ignorePatterns).toContain("worker-configuration.d.ts");
    expect(rules["eslint/no-console"]).toBe("error");
    expect(rules["node/no-process-env"]).toBeUndefined();
    expect(rules["coding-kit/env-only-in-config"]).toBe("error");

    const importsJson = JSON.stringify(rules["eslint/no-restricted-imports"]);
    expect(importsJson).toContain('"name":"effect"');
    expect(importsJson).toContain('"regex":"^effect/"');
    expect(importsJson).toContain('"name":"@cloudflare/vitest-pool-workers"');
    expect(importsJson).toContain('"name":"moment"');
    expect(importsJson).not.toContain('"name":"neverthrow"');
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

  it("exports cli preset without breaking composition and allows console in structured-logs", () => {
    const config = defineCodingKitConfig({ layers: [node, plain, cli] });
    const rules = config.rules as Record<string, unknown>;
    expect(rules["eslint/no-console"]).toBeUndefined();
    expect(rules["node/no-path-concat"]).toBe("error");
    expect(rules["coding-kit/structured-logs"]).toEqual(["error", { allowConsole: true }]);
  });

  it("rejects mutually exclusive plain and effect style layers", () => {
    expect(() => defineCodingKitConfig({ layers: ["node", "plain", "effect"] })).toThrow(
      /cannot enable both "plain" and "effect"/,
    );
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

  it("scopes shutdown-handles-sigterm strictly to service + node (not cli or workers)", () => {
    const nodeService = defineCodingKitConfig({ layers: ["node", "service"] });
    const nodeCli = defineCodingKitConfig({ layers: ["node", "cli"] });
    const workerService = defineCodingKitConfig({ layers: ["workers", "service"] });

    expect(nodeService.rules?.["coding-kit/shutdown-handles-sigterm"]).toBe("error");
    expect(nodeCli.rules?.["coding-kit/shutdown-handles-sigterm"]).toBeUndefined();
    expect(workerService.rules?.["coding-kit/shutdown-handles-sigterm"]).toBeUndefined();
    expect(nodeService.rules?.["coding-kit/safe-telemetry-keys"]).toBe("error");
    expect(workerService.rules?.["coding-kit/safe-telemetry-keys"]).toBe("error");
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
      ignorePatterns: ["**/*.md", "pnpm-lock.yaml"],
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
      ignorePatterns: ["**/*.md", "pnpm-lock.yaml", "dist/**", "src/routeTree.gen.ts"],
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
    "workers.json",
    "browser.json",
    "react.json",
    "tanstack-start.json",
    "library.json",
  ];

  it("ships valid JSON for every composable tsconfig preset and local-time.d.ts", () => {
    expect(fs.existsSync(path.join(tsconfigDir, "local-time.d.ts"))).toBe(true);

    for (const file of expectedFiles) {
      const parsed = JSON.parse(fs.readFileSync(path.join(tsconfigDir, file), "utf8")) as {
        compilerOptions?: Record<string, unknown>;
        files?: string[];
      };
      expect(parsed.compilerOptions, `${file} compilerOptions`).toBeDefined();
      if (file === "base.json") {
        expect(parsed.files).toEqual(["./local-time.d.ts"]);
      }
    }
  });

  it("resolves local-time.d.ts and composes layers cleanly under tsrs", () => {
    const tsrsBin = path.resolve(import.meta.dirname, "../node_modules/.bin/tsrs");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-tsconfig-test-"));
    try {
      fs.mkdirSync(path.join(tmp, "src"));
      fs.writeFileSync(path.join(tmp, "worker-configuration.d.ts"), "declare const BINDING: string;\n");
      fs.writeFileSync(
        path.join(tmp, "tsconfig.json"),
        JSON.stringify({
          extends: [path.join(tsconfigDir, "base.json"), path.join(tsconfigDir, "workers.json")],
          include: ["src/**/*.ts"],
        }),
      );
      fs.writeFileSync(path.join(tmp, "src/index.ts"), "export const value: string = BINDING;\n");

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
