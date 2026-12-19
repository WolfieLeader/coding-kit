import { mkdirSync, writeFileSync } from "node:fs";

import { defineConfig } from "tsdown";

import { effectPluginConfig } from "./src/oxlint/effect-diagnostics.ts";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "plugin/index": "src/plugin/index.ts",
  },
  format: ["esm"],
  dts: true,
  clean: true,
  fixedExtension: true,
  outDir: "dist",
  copy: [{ from: "src/tsconfig", to: "dist" }],
  onSuccess() {
    mkdirSync("dist/tsconfig", { recursive: true });
    const effectTsconfig = {
      $schema: "https://json.schemastore.org/tsconfig",
      compilerOptions: {
        plugins: [effectPluginConfig(["effect", "service"])],
      },
    };
    writeFileSync("dist/tsconfig/effect.json", `${JSON.stringify(effectTsconfig, null, 2)}\n`, "utf8");
  },
  deps: {
    neverBundle: [
      "oxlint",
      "oxfmt",
      "stylelint",
      "stylelint-plugin-use-baseline",
      "html-validate",
      "eslint-plugin-regexp",
      "knip",
      "tsrs",
    ],
  },
});
