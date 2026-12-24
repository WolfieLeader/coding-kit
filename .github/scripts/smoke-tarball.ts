import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

// Loads an unpacked `coding-kit` tarball the way a consumer does. The publish workflow runs it on the
// exact release tarball, and the consumer end-to-end test runs it on a fresh pack, so an API change
// that breaks this call fails a pull request instead of a release.

/** What a consumer runs, extends or reads by its path, and that no import below would miss. */
const SHIPPED = [
  "dist/bin/coding-kit.mjs",
  "dist/tsconfig/effect.json",
  "docs/opengrep.md",
  "docs/rules/README.md",
  // The README and the verify and security templates point Opengrep at this folder.
  "opengrep/request-input.yaml",
  "skills/coding-kit/SKILL.md",
] as const;

export async function smokeTarball(packageDir: string): Promise<number> {
  const load = (file: string) => import(pathToFileURL(join(packageDir, "dist", file)).href);
  const root = await load("index.mjs");
  const plugin = await load("plugin/index.mjs");
  const config = root.defineCodingKitConfig({ runtime: ["node"], style: "effect", server: "effect-server" });
  const ruleCount = Object.keys(plugin.codingKitPlugin.rules).length;
  if (config.settings?.["coding-kit"]?.managed !== true || ruleCount < 100) {
    throw new Error(`Smoke check failed on packed tarball: rules=${ruleCount}`);
  }
  for (const file of SHIPPED) {
    if (!existsSync(join(packageDir, file))) {
      throw new Error(`Smoke check failed on packed tarball: ${file} is missing`);
    }
  }
  return ruleCount;
}

if (import.meta.main) {
  const [packageDir] = process.argv.slice(2);
  if (!packageDir) {
    throw new Error("Usage: node .github/scripts/smoke-tarball.ts <unpacked coding-kit directory>");
  }
  const ruleCount = await smokeTarball(resolve(packageDir));
  console.log(`ok: packed release tarball verified (${ruleCount} plugin rules)`);
}
