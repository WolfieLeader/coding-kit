import { defineCodingKitConfig, override } from "./src/index.ts";

export default defineCodingKitConfig({
  runtime: ["node"],
  style: "plain",
  kind: "library",
  packages: {
    "src/effect": { runtime: ["node"], style: "effect", kind: "library" },
  },
  pluginSpecifier: "./src/plugin/index.ts",
  overrides: [
    override({
      files: ["src/tsconfig/local-time.d.ts"],
      rules: {
        "typescript/method-signature-style": "off",
      },
      reason: "Declaration merging into lib.es5 Date/DateConstructor requires method signature syntax.",
    }),
    override({
      files: ["src/bin/coding-kit.ts"],
      rules: {
        "coding-kit/env-only-in-config": "off",
      },
      reason:
        "The command is where the environment comes in: ratchet-diff takes its base from it, and hands it on to Git and the linter.",
    }),
    override({
      files: ["src/zod/prebuild.ts"],
      rules: {
        "coding-kit/no-module-state": "off",
      },
      reason:
        "Build-time generator: zod's compileFn reads the global Function, so prebuild swaps it synchronously around that one call to record the parser source, and restores it in finally.",
    }),
    override({
      files: ["src/oxlint/index.ts"],
      rules: {
        "eslint/complexity": "off",
      },
      reason: "buildConfigForLayers and defineCodingKitConfig assemble all config sections in one linear pass.",
    }),
    override({
      files: ["src/plugin/rules/structured-logs.ts", "src/plugin/rules/no-plain-secret-compare.ts"],
      rules: {
        "eslint/no-template-curly-in-string": "off",
      },
      reason: "Rule message templates intentionally document literal `${...}` placeholder syntax in diagnostics.",
    }),
    override({
      files: ["src/plugin/ast.ts"],
      rules: {
        "coding-kit/no-type-predicates": "off",
      },
      reason: "Central AST boundary helper owns the single runtime isAstNode narrowing predicate.",
    }),
    override({
      files: ["src/oxlint/decisions.ts", "src/oxlint/effect-diagnostics.ts", "src/stylelint/decisions.ts"],
      rules: {
        "eslint/no-template-curly-in-string": "off",
      },
      reason: "Decision rationale strings describe literal template-string syntax examples.",
    }),
  ],
});
