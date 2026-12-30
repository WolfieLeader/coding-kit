// Copy-and-adapt production bundle leak guard (`node scripts/check-dist.ts [dist]`).
//
// Run as the final step of `pnpm build` so dev-only authoring modules, internal endpoints,
// or secret env variable names never silently ship in a production bundle.
//
// A marker is part of a string or a property name, as in `const bypass = "DEV_ADMIN_BYPASS:letmein"`: a
// minifier renames a variable, and the marker with it.
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import process from "node:process";

export const DEFAULT_FORBIDDEN_MARKERS = ["__dev_only", "__authoring", "DEV_ADMIN_BYPASS"] as const;

export interface BundleLeakFinding {
  readonly file: string;
  readonly marker: string;
}

/** A path that isn't there, and a link that leads to itself. */
const NO_FILE = new Set<unknown>(["ENOENT", "ELOOP"]);

/** Where a path leads, or undefined for one that leads nowhere. */
function realPath(file: string): string | undefined {
  try {
    return realpathSync(file);
  } catch (error) {
    if (error instanceof Error && "code" in error && NO_FILE.has(error.code)) return undefined;
    throw error;
  }
}

/** Every file below the folder, once: a link can lead back to a folder above it. */
function walkFiles(dir: string, seen: Set<string> = new Set()): string[] {
  const real = realPath(dir);
  if (real === undefined || seen.has(real)) return [];
  seen.add(real);
  if (!lstatSync(real).isDirectory()) return [dir];
  return readdirSync(dir)
    .toSorted()
    .flatMap((name) => walkFiles(path.join(dir, name), seen));
}

export function findForbiddenMarkers(
  distDir: string,
  markers: readonly string[] = DEFAULT_FORBIDDEN_MARKERS,
  files: readonly string[] = walkFiles(distDir),
): BundleLeakFinding[] {
  const findings: BundleLeakFinding[] = [];
  for (const file of files) {
    const content = readFileSync(file).toString("latin1");
    for (const marker of markers) {
      if (content.includes(marker)) {
        findings.push({ file: path.relative(distDir, file), marker });
      }
    }
  }
  return findings;
}

if (import.meta.main) {
  const targetDir = process.argv[2] ?? "dist";
  const files = walkFiles(targetDir);
  if (files.length === 0) {
    console.error(`FAIL  check-dist: no files in ${targetDir}`);
    process.exit(1);
  }
  const findings = findForbiddenMarkers(targetDir, DEFAULT_FORBIDDEN_MARKERS, files);
  if (findings.length > 0) {
    for (const finding of findings) {
      console.error(`FAIL  forbidden marker "${finding.marker}" leaked into ${finding.file}`);
    }
    process.exit(1);
  }
  console.log(`ok    check-dist (${targetDir}, ${String(files.length)} file(s))`);
}
