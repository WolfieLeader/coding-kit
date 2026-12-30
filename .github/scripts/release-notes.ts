import { existsSync, readFileSync } from "node:fs";
import process from "node:process";

// Release notes come from the `## <version>` section of the changelog. The publish workflows run this
// before they build a version and again to write the GitHub Release, so a version without notes never ships.
// A `v<version>` tag releases the npm package; a `<dir>/v<version>` tag releases the Go module
// (https://go.dev/ref/mod#vcs-version) or the Blood, Python, Rust, Swift, Kotlin or C# package in `<dir>`, whose notes
// live in `<dir>/CHANGELOG.md`. A Go module has its version only in the tag. The others also write it in their
// manifest, which has to say the same.

const PACKAGE_JSON = "kits/typescript/coding-kit/package.json";
const CHANGELOG = "kits/typescript/coding-kit/CHANGELOG.md";
// Each manifest that a package in a folder can have, and where its version stands. In TOML only the package's own table
// counts: a tool or a dependency can have a `version` too, and the `[` of a table can stand after spaces. Package.swift
// has no field for a version, so Swift's stands in the constant that `--version` prints.
const MANIFESTS: readonly (readonly [string, RegExp])[] = [
  ["package.blood", /^\s*version:\s*"([^"]+)"/m],
  ["pyproject.toml", /^\[project\].*\n(?:(?![\t ]*\[).*\n)*?version\s*=\s*"([^"]+)"/m],
  ["Cargo.toml", /^\[package\].*\n(?:(?![\t ]*\[).*\n)*?version\s*=\s*"([^"]+)"/m],
  ["Sources/CodingKitSwift/CLI.swift", /^\s*public static let version = "([^"]+)"$/m],
  ["build.gradle.kts", /^version = "([^"]+)"$/m],
  ["src/CodingKit.Analyzers/CodingKit.Analyzers.csproj", /^\s*<Version>([^<]+)<\/Version>$/m],
];
// The expression that https://semver.org suggests, without its groups.
const SEMVER =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

export function releaseNotes(input: {
  readonly tag: string;
  readonly version: string;
  readonly changelog: string;
  readonly changelogPath?: string;
  readonly manifestPath?: string;
}): string {
  const file = input.changelogPath ?? CHANGELOG;
  if (input.tag !== `v${input.version}`) {
    throw new Error(`Tag ${input.tag} does not match ${input.manifestPath ?? PACKAGE_JSON} version ${input.version}.`);
  }
  if (!SEMVER.test(input.version)) {
    throw new Error(`${JSON.stringify(input.version)} is not a semantic version, such as 1.2.3 or 1.2.3-rc.1.`);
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
    const versionTag = tag.slice(slash + 1);
    const changelogPath = `${dir}/CHANGELOG.md`;
    const manifest = MANIFESTS.find(([file]) => existsSync(`${dir}/${file}`));
    if (manifest !== undefined) {
      const manifestPath = `${dir}/${manifest[0]}`;
      const version = manifest[1].exec(readFileSync(manifestPath, "utf8"))?.[1];
      if (version === undefined) {
        throw new Error(`${manifestPath} has no version.`);
      }
      const changelog = readFileSync(changelogPath, "utf8");
      return releaseNotes({ tag: versionTag, version, changelog, changelogPath, manifestPath });
    }
    if (!versionTag.startsWith("v") || !existsSync(`${dir}/go.mod`)) {
      const files = MANIFESTS.map(([file]) => file).join(", ");
      throw new Error(`Tag ${tag} is not <dir>/v<version> with a ${dir}/go.mod or one of ${files} there.`);
    }
    const version = versionTag.slice(1);
    return releaseNotes({
      tag: versionTag,
      version,
      changelog: readFileSync(changelogPath, "utf8"),
      changelogPath,
    });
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
      "usage: node .github/scripts/release-notes.ts <tag>  (for example v0.2.2, kits/go/analyzers/v0.3.0 or kits/blood/v0.4.0)",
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

if (import.meta.main) {
  runCli();
}
