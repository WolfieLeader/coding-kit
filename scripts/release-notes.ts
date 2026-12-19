import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// Release notes come from the `## <version>` section of the changelog. The publish workflow runs this
// before it builds a tag and again to write the GitHub Release, so a tag without notes never ships.

const PACKAGE_JSON = "packages/coding-kit/package.json";
const CHANGELOG = "packages/coding-kit/CHANGELOG.md";

export function releaseNotes(input: {
  readonly tag: string;
  readonly version: string;
  readonly changelog: string;
}): string {
  if (input.tag !== `v${input.version}`) {
    throw new Error(`Tag ${input.tag} does not match ${PACKAGE_JSON} version ${input.version}.`);
  }
  const lines = input.changelog.split("\n").map((line) => line.trimEnd());
  const start = lines.indexOf(`## ${input.version}`);
  if (start === -1) {
    throw new Error(`${CHANGELOG} has no "## ${input.version}" section.`);
  }
  const next = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  const section = lines.slice(start + 1, next === -1 ? lines.length : next);
  if (!section.some((line) => line.length > 0 && !line.startsWith("#"))) {
    throw new Error(`${CHANGELOG} section "## ${input.version}" has no entries.`);
  }
  const first = section.findIndex((line) => line.length > 0);
  const last = section.findLastIndex((line) => line.length > 0);
  return `${section.slice(first, last + 1).join("\n")}\n`;
}

function runCli(): void {
  const tag = process.argv[2];
  if (tag === undefined) {
    console.error("usage: node scripts/release-notes.ts <tag>  (for example v0.2.2)");
    process.exit(2);
  }
  try {
    const pkg: unknown = JSON.parse(readFileSync(PACKAGE_JSON, "utf8"));
    const version = typeof pkg === "object" && pkg !== null && "version" in pkg ? pkg.version : undefined;
    if (typeof version !== "string") {
      throw new Error(`${PACKAGE_JSON} has no string version.`);
    }
    process.stdout.write(releaseNotes({ tag, version, changelog: readFileSync(CHANGELOG, "utf8") }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
