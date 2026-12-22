#!/usr/bin/env node
/**
 * Copy-and-adapt npm library tarball smoke & Node.js floor check.
 *
 * Packs the workspace package with `pnpm pack`, extracts the exact tarball into a clean temporary
 * directory outside the workspace (for packages with runtime `dependencies`, replace `tar -xzf`
 * with `npm install --offline <tgz>` or a registry install), imports every public ESM export, and
 * verifies the running Node.js version satisfies the declared `engines.node` floor.
 *
 * Usage: node kits/typescript/templates/library/smoke-and-floor.ts <package-dir> <export-name> [...]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** The text at a path of keys in a parsed `package.json`, or "" where there is none. */
function textAt(manifest: unknown, ...keys: readonly string[]): string {
  let value = manifest;
  for (const key of keys) {
    value = typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
  }
  return typeof value === "string" ? value.trim() : "";
}

function parseSemverTuple(raw: string): readonly [number, number, number] | undefined {
  const match = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(raw);
  if (match === null) return undefined;
  return [Number(match[1]), Number(match[2] ?? "0"), Number(match[3] ?? "0")];
}

function assertNodeFloor(pkgName: string, enginesNode: string): void {
  const floor = parseSemverTuple(enginesNode);
  const current = parseSemverTuple(process.versions.node);
  if (floor === undefined || current === undefined) {
    throw new Error(`${pkgName}: unable to parse engines.node "${enginesNode}" against Node ${process.versions.node}.`);
  }
  const [fMaj, fMin, fPat] = floor;
  const [cMaj, cMin, cPat] = current;
  const below = cMaj < fMaj || (cMaj === fMaj && (cMin < fMin || (cMin === fMin && cPat < fPat)));
  if (below) {
    throw new Error(
      `${pkgName}: running Node ${process.versions.node} is below declared engines.node floor "${enginesNode}".`,
    );
  }
}

function main(): void {
  const [pkgDirArg, ...requiredExports] = process.argv.slice(2);
  if (pkgDirArg === undefined) {
    console.error("Usage: node smoke-and-floor.ts <package-dir> [exportName...]");
    process.exit(2);
  }

  const pkgDir = resolve(pkgDirArg);
  const manifest: unknown = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const name = textAt(manifest, "name");
  if (textAt(manifest, "type") !== "module") {
    throw new Error(`${name}: package.json must declare "type": "module" (ESM-only).`);
  }
  const floor = textAt(manifest, "engines", "node");
  if (floor === "") {
    throw new Error(`${name}: package.json must declare an explicit "engines.node" floor.`);
  }
  assertNodeFloor(name, floor);

  const sandbox = mkdtempSync(join(tmpdir(), "pkg-tarball-smoke-"));
  try {
    const packDir = join(sandbox, "pack");
    mkdirSync(packDir, { recursive: true });

    const packedLine = execFileSync("pnpm", ["pack", "--pack-destination", packDir], {
      cwd: pkgDir,
      encoding: "utf8",
    })
      .trim()
      .split("\n")
      .pop();

    if (packedLine === undefined || packedLine.length === 0) {
      throw new Error("pnpm pack did not output a tarball path.");
    }

    const tgzPath = packedLine.startsWith("/") ? packedLine : join(packDir, packedLine);
    const installedDir = join(sandbox, "node_modules", name);
    mkdirSync(installedDir, { recursive: true });
    execFileSync("tar", ["-xzf", tgzPath, "--strip-components=1", "-C", installedDir]);

    writeFileSync(
      join(sandbox, "package.json"),
      JSON.stringify({ name: "smoke-consumer", private: true, type: "module" }, null, 2),
    );

    const checkScript = [
      `const mod = await import(${JSON.stringify(name)});`,
      `const required = ${JSON.stringify(requiredExports)};`,
      `const missing = required.filter((name) => !(name in mod));`,
      `if (missing.length > 0) { console.error("Missing exports:", missing); process.exit(1); }`,
      `console.log("PASS tarball smoke:", ${JSON.stringify(name)}, "exports:", Object.keys(mod).length);`,
    ].join("\n");

    execFileSync(process.execPath, ["--input-type=module", "-e", checkScript], {
      cwd: sandbox,
      stdio: "inherit",
    });
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}

main();
