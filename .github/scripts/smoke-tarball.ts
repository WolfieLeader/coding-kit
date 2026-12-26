import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

// Loads an unpacked `coding-kit` tarball the way a consumer does. The publish workflow runs it on the
// exact release tarball, and the consumer end-to-end test runs it on a fresh pack, so an API change
// that breaks this call fails a pull request instead of a release.

/** What a consumer imports, runs, extends or reads by its path. */
const SHIPPED = [
  "dist/architecture/index.mjs",
  "dist/vite-plus/index.mjs",
  "dist/bin/coding-kit.mjs",
  "dist/tsconfig/effect.json",
  "docs/opengrep.md",
  "docs/rules/README.md",
  // The README and the verify and security templates point Opengrep at this folder.
  "opengrep/request-input.yaml",
  "skills/coding-kit/SKILL.md",
  // The skill sends the reader to the files beside it.
  "skills/coding-kit/references/typescript.md",
] as const;

/** Optional peers that `coding-kit/architecture` imports. Whoever uses it installs them beside the package. */
const PEERS = ["oxc-parser", "oxc-resolver"] as const;

/** Puts this workspace's own copies of the peers beside the package, in its `node_modules`. */
function linkPeers(packageDir: string): void {
  const installed = join(import.meta.dirname, "../../kits/typescript/coding-kit/node_modules");
  for (const peer of PEERS) {
    const link = join(dirname(packageDir), peer);
    if (!existsSync(link)) symlinkSync(join(installed, peer), link, "dir");
  }
}

/** Takes the package's folder in a `node_modules`, and returns how many rules its plugin has. */
export async function smokeTarball(packageDir: string): Promise<number> {
  for (const file of SHIPPED) {
    if (!existsSync(join(packageDir, file))) {
      throw new Error(`Smoke check failed on packed tarball: ${file} is missing`);
    }
  }
  const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
  // What `import "coding-kit/plugin"` finds: the file that `exports` names for `./plugin`.
  const load = (entry: string) => {
    const file: unknown = manifest.exports?.[entry]?.import;
    if (typeof file !== "string") {
      throw new TypeError(`Smoke check failed on packed tarball: package.json exports no ${entry}`);
    }
    return import(pathToFileURL(join(packageDir, file)).href);
  };
  const root = await load(".");
  const plugin = await load("./plugin");
  const config = root.defineCodingKitConfig({ runtime: ["node"], style: "effect", server: "effect-server" });
  const ruleCount = Object.keys(plugin.codingKitPlugin.rules).length;
  if (config.settings?.["coding-kit"]?.managed !== true || ruleCount < 100) {
    throw new Error(`Smoke check failed on packed tarball: rules=${ruleCount}`);
  }
  linkPeers(packageDir);
  const architecture = await load("./architecture");
  if (typeof architecture.checkArchitecture !== "function") {
    throw new TypeError("Smoke check failed on packed tarball: coding-kit/architecture gives no checkArchitecture()");
  }
  const vitePlus = await load("./vite-plus");
  const { lint, fmt } = vitePlus.defineVitePlusCodingKit({ lint: { runtime: ["node"], style: "plain" } });
  if (lint?.settings?.["coding-kit"]?.managed !== true || fmt?.printWidth === undefined) {
    throw new Error("Smoke check failed on packed tarball: defineVitePlusCodingKit() gives no managed lint and fmt");
  }
  return ruleCount;
}

if (import.meta.main) {
  const [packageDir] = process.argv.slice(2);
  if (!packageDir) {
    throw new Error("Usage: node .github/scripts/smoke-tarball.ts <node_modules/coding-kit, unpacked>");
  }
  const ruleCount = await smokeTarball(resolve(packageDir));
  console.log(`ok: packed release tarball verified (${ruleCount} plugin rules)`);
}
