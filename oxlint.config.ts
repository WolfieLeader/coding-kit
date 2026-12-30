import { defineCodingKitConfig, override } from "./kits/typescript/coding-kit/src/index.ts";

/** Lints the TypeScript that people copy out of this repository. The packages have their own configs. */
export default defineCodingKitConfig({
  runtime: ["node"],
  style: "plain",
  pluginSpecifier: "./kits/typescript/coding-kit/src/plugin/index.ts",
  packages: {
    "kits/typescript/templates/testing/effect": { runtime: ["node"], style: "effect" },
  },
  paths: {
    config: ["kits/typescript/templates/ts/env.ts"],
    scripts: [
      "kits/*/scripts/**",
      "kits/repo/**",
      "kits/typescript/templates/{dev,evals,formal,library,native-modules,verification}/**",
    ],
  },
  ignorePatterns: [{ files: ["kits/typescript/coding-kit/**"], reason: "the package has its own lint config" }],
  overrides: [
    override({
      files: ["kits/typescript/templates/testing/load.k6.js"],
      rules: {
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-call": "off",
        "typescript/no-unsafe-member-access": "off",
      },
      reason: "k6 brings its own modules and globals, whose types are not installed here",
    }),
  ],
});
