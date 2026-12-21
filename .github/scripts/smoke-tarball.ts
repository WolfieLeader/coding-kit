import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

// Loads an unpacked `coding-kit` tarball the way a consumer does. The publish workflow runs it on the
// exact release tarball, and the consumer end-to-end test runs it on a fresh pack, so an API change
// that breaks this call fails a pull request instead of a release.

export async function smokeTarball(packageDir: string): Promise<number> {
  const load = (file: string) => import(pathToFileURL(join(packageDir, "dist", file)).href);
  const root = await load("index.mjs");
  const plugin = await load("plugin/index.mjs");
  const config = root.defineCodingKitConfig({ runtime: ["node"], style: "effect", server: "effect-server" });
  const ruleCount = Object.keys(plugin.codingKitPlugin.rules).length;
  if (config.settings?.["coding-kit"]?.managed !== true || ruleCount < 70) {
    throw new Error(`Smoke check failed on packed tarball: rules=${ruleCount}`);
  }
  // The README and the verify and security templates point Opengrep at this folder.
  if (!existsSync(join(packageDir, "opengrep", "request-input.yaml"))) {
    throw new Error("Smoke check failed on packed tarball: opengrep/request-input.yaml is missing");
  }
  return ruleCount;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [packageDir] = process.argv.slice(2);
  if (!packageDir) {
    throw new Error("Usage: node .github/scripts/smoke-tarball.ts <unpacked coding-kit directory>");
  }
  const ruleCount = await smokeTarball(resolve(packageDir));
  console.log(`ok: packed release tarball verified (${ruleCount} plugin rules)`);
}
