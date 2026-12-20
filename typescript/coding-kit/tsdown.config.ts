import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { defineConfig } from "tsdown";

import { effectPluginConfig } from "./src/oxlint/effect-diagnostics.ts";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "plugin/index": "src/plugin/index.ts",
    "bin/coding-kit": "src/bin/coding-kit.ts",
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
        plugins: [effectPluginConfig({ runtime: ["universal"], style: "effect" })],
      },
    };
    writeFileSync("dist/tsconfig/effect.json", `${JSON.stringify(effectTsconfig, null, 2)}\n`, "utf8");

    rmSync("skills", { recursive: true, force: true });
    for (const skill of ["adopt-coding-kit", "kit-feedback"] as const) {
      const targetDir = join("skills", skill);
      mkdirSync(targetDir, { recursive: true });
      copyFileSync(join("..", "..", "skills", skill, "SKILL.md"), join(targetDir, "SKILL.md"));
    }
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
      "zod",
      "effect",
    ],
  },
});
