import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// Release notes come from the `## <version>` section of the changelog. The publish workflows run this
// before they build a tag and again to write the GitHub Release, so a tag without notes never ships.
// A `v<version>` tag releases the npm package; a `<dir>/v<version>` tag releases the Go module in
// `<dir>` (https://go.dev/ref/mod#vcs-version), whose notes live in `<dir>/CHANGELOG.md`.

const PACKAGE_JSON = "kits/typescript/coding-kit/package.json";
const CHANGELOG = "kits/typescript/coding-kit/CHANGELOG.md";

export function releaseNotes(input: {
  readonly tag: string;
  readonly version: string;
  readonly changelog: string;
  readonly changelogPath?: string;
}): string {
  const file = input.changelogPath ?? CHANGELOG;
  if (input.tag !== `v${input.version}`) {
    throw new Error(`Tag ${input.tag} does not match ${PACKAGE_JSON} version ${input.version}.`);
  }
  const lines = input.changelog.split("\n").map((line) => line.trimEnd());
  const start = lines.indexOf(`## ${input.version}`);
  if (start === -1) {
    throw new Error(`${file} has no "## ${input.version}" section.`);
  }
  const next = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  const section = lines.slice(start + 1, next === -1 ? lines.length : next);
  if (!section.some((line) => line.length > 0 && !line.startsWith("#"))) {
    throw new Error(`${file} section "## ${input.version}" has no entries.`);
  }
  const first = section.findIndex((line) => line.length > 0);
  const last = section.findLastIndex((line) => line.length > 0);
  return `${section.slice(first, last + 1).join("\n")}\n`;
}

function notesForTag(tag: string): string {
  const slash = tag.lastIndexOf("/");
  if (slash !== -1) {
    const dir = tag.slice(0, slash);
    const version = tag.slice(slash + 2);
    if (tag[slash + 1] !== "v" || !existsSync(`${dir}/go.mod`)) {
      throw new Error(`Tag ${tag} is not <Go module dir>/v<version>: ${dir}/go.mod is missing.`);
    }
    const changelogPath = `${dir}/CHANGELOG.md`;
    return releaseNotes({ tag: `v${version}`, version, changelog: readFileSync(changelogPath, "utf8"), changelogPath });
  }
  const pkg: unknown = JSON.parse(readFileSync(PACKAGE_JSON, "utf8"));
  const version = typeof pkg === "object" && pkg !== null && "version" in pkg ? pkg.version : undefined;
  if (typeof version !== "string") {
    throw new Error(`${PACKAGE_JSON} has no string version.`);
  }
  return releaseNotes({ tag, version, changelog: readFileSync(CHANGELOG, "utf8") });
}

function runCli(): void {
  const tag = process.argv[2];
  if (tag === undefined) {
    console.error(
      "usage: node .github/scripts/release-notes.ts <tag>  (for example v0.2.2 or kits/go/analyzers/v0.3.0)",
    );
    process.exit(2);
  }
  try {
    process.stdout.write(notesForTag(tag));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
