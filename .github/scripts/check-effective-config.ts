#!/usr/bin/env node
/**
 * Runs `oxlint --print-config` on a workspace Oxlint config and verifies the effective
 * merged configuration via `checkEffectiveConfig()` from `coding-kit`.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import { checkEffectiveConfig } from "../../kits/typescript/coding-kit/src/oxlint/effective-config.ts";

const configArg = process.argv[2] ?? "kits/typescript/coding-kit/oxlint.config.ts";
const configPath = resolve(configArg);
const oxlintBin = resolve("kits/typescript/coding-kit/node_modules/.bin/oxlint");
const expectedPlugin = process.argv[3] ?? "./src/plugin/index.ts";

const res = spawnSync(oxlintBin, ["--print-config", "-c", configPath], {
  cwd: resolve("kits/typescript/coding-kit"),
  encoding: "utf8",
});

if (res.status !== 0) {
  console.error(`FAIL  effective-config (${configArg})`);
  console.error(res.stderr || res.stdout || "oxlint --print-config failed");
  process.exit(1);
}

let printed: unknown;
try {
  printed = JSON.parse(res.stdout);
} catch (error) {
  console.error(`FAIL  effective-config (${configArg}): invalid JSON from oxlint --print-config`);
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const result = checkEffectiveConfig(printed, { expectedPluginSpecifier: expectedPlugin });
if (!result.ok) {
  console.error(`FAIL  effective-config (${configArg})`);
  for (const violation of result.violations) {
    console.error(`  - ${violation}`);
  }
  process.exit(1);
}

console.log(`PASS  effective-config (${configArg}, ${String(result.exceptionCount)} declared exceptions)`);
