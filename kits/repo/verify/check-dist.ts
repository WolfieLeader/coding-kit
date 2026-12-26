// Copy-and-adapt production bundle leak guard (`node scripts/check-dist.ts [dist]`).
//
// Run as the final step of `pnpm build` so dev-only authoring modules, internal endpoints,
// or secret env variable names never silently ship in a production bundle.
//
// A marker is part of a string or a property name, as in `const bypass = "DEV_ADMIN_BYPASS:letmein"`: a
// minifier renames a variable, and the marker with it.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";

export const DEFAULT_FORBIDDEN_MARKERS = ["__dev_only", "__authoring", "DEV_ADMIN_BYPASS"] as const;

export interface BundleLeakFinding {
  readonly file: string;
  readonly marker: string;
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

export function findForbiddenMarkers(
  distDir: string,
  markers: readonly string[] = DEFAULT_FORBIDDEN_MARKERS,
): BundleLeakFinding[] {
  const findings: BundleLeakFinding[] = [];
  for (const file of walkFiles(distDir)) {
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
  const count = walkFiles(targetDir).length;
  if (count === 0) {
    console.error(`FAIL  check-dist: no files in ${targetDir}`);
    process.exit(1);
  }
  const findings = findForbiddenMarkers(targetDir);
  if (findings.length > 0) {
    for (const finding of findings) {
      console.error(`FAIL  forbidden marker "${finding.marker}" leaked into ${finding.file}`);
    }
    process.exit(1);
  }
  console.log(`ok    check-dist (${targetDir}, ${String(count)} file(s))`);
}
