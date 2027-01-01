import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { releaseNotes } from "./release-notes.ts";

const root = resolve(import.meta.dirname, "..", "..");
const changelog = readFileSync(resolve(root, "kits/typescript/coding-kit/CHANGELOG.md"), "utf8");
const pkg: { readonly version: string } = JSON.parse(
  readFileSync(resolve(root, "kits/typescript/coding-kit/package.json"), "utf8"),
);

const SWIFT = "Sources/CodingKitSwift/CLI.swift";
const CSPROJ = "src/CodingKit.Analyzers/CodingKit.Analyzers.csproj";

const fixture = [
  "# Changelog",
  "",
  "## 1.1.0",
  "",
  "### Fixed",
  "",
  "### Added",
  "",
  "## 1.0.0",
  "",
  "### Added",
  "- First entry.",
  "",
  "- Second entry.  ",
  "",
].join("\n");

describe(".github/scripts/release-notes.ts", () => {
  it("returns the 0.2.1 section without its heading", () => {
    const notes = releaseNotes({ tag: "v0.2.1", version: "0.2.1", changelog });
    expect(notes.startsWith("### Added\n- **Bundled package skills (`skills/`):**")).toBe(true);
    expect(notes).toContain("### Fixed\n- **`no-raw-sql-sinks`:**");
    expect(notes).not.toContain("## 0.2.0");
  });

  it("returns the section for the current package version", () => {
    const notes = releaseNotes({ tag: `v${pkg.version}`, version: pkg.version, changelog });
    expect(notes).toMatch(/^### \w+\n- /);
    expect(notes.endsWith("\n")).toBe(true);
  });

  it("trims blank edges and trailing spaces of the last section", () => {
    expect(releaseNotes({ tag: "v1.0.0", version: "1.0.0", changelog: fixture })).toBe(
      "### Added\n- First entry.\n\n- Second entry.\n",
    );
  });

  it("refuses a version with no section", () => {
    expect(() => releaseNotes({ tag: "v1.2.0", version: "1.2.0", changelog: fixture })).toThrow(
      'has no "## 1.2.0" section',
    );
  });

  it("refuses a section with only headings and blank lines", () => {
    expect(() => releaseNotes({ tag: "v1.1.0", version: "1.1.0", changelog: fixture })).toThrow(
      'section "## 1.1.0" has no entries',
    );
  });

  it("refuses a tag that does not match the package version", () => {
    expect(() => releaseNotes({ tag: "v1.1.0", version: "1.0.0", changelog: fixture })).toThrow(
      "Tag v1.1.0 does not match kits/typescript/coding-kit/package.json version 1.0.0.",
    );
    expect(() => releaseNotes({ tag: "1.0.0", version: "1.0.0", changelog: fixture })).toThrow("does not match");
  });

  // The workflows put the version in a tag, a Git pattern and $GITHUB_OUTPUT.
  it.each(["1.2", "v1.0.0", "01.0.0", "1.0.0-", "1.0.0-01", "*", "", "1.0.0 ", "1.0.0\nmodule=x", "Unreleased"])(
    "refuses %j, which is no semantic version, also when it has notes",
    (version) => {
      const notes = `## ${version}\n\n- Entry.\n`;
      expect(() => releaseNotes({ tag: `v${version}`, version, changelog: notes })).toThrow(
        "is not a semantic version",
      );
    },
  );

  it.each(["1.0.0-rc.1", "1.0.0+build-5", "10.20.30-0a.b-c+1"])("takes %s", (version) => {
    expect(releaseNotes({ tag: `v${version}`, version, changelog: `## ${version}\n\n- Entry.\n` })).toBe("- Entry.\n");
  });

  it("prints the notes from the CLI and fails on a mismatched tag", () => {
    const run = (tag: string) =>
      spawnSync("node", [".github/scripts/release-notes.ts", tag], { cwd: root, encoding: "utf8" });
    const ok = run(`v${pkg.version}`);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toBe(releaseNotes({ tag: `v${pkg.version}`, version: pkg.version, changelog }));
    const bad = run("v0.0.0");
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("does not match");
  });

  it("reads a Go module tag's notes from the module's changelog", () => {
    const run = (tag: string) =>
      spawnSync("node", [".github/scripts/release-notes.ts", tag], { cwd: root, encoding: "utf8" });
    const goChangelog = readFileSync(resolve(root, "kits/go/analyzers/CHANGELOG.md"), "utf8");
    const ok = run("kits/go/analyzers/v0.2.0");
    expect(ok.status).toBe(0);
    expect(ok.stdout).toBe(releaseNotes({ tag: "v0.2.0", version: "0.2.0", changelog: goChangelog }));
    const missing = run("kits/go/analyzers/v9.9.9");
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('kits/go/analyzers/CHANGELOG.md has no "## 9.9.9" section');
    const otherModule = run("kits/go/validate/v9.9.9");
    expect(otherModule.status).toBe(1);
    expect(otherModule.stderr).toContain('kits/go/validate/CHANGELOG.md has no "## 9.9.9" section');
    const notModule = run("kits/typescript/coding-kit/v1.0.0");
    expect(notModule.status).toBe(1);
    expect(notModule.stderr).toContain("kits/typescript/coding-kit/go.mod");
  });

  it("reads a Blood kit tag's notes from the kit's changelog", () => {
    const read = (path: string) => readFileSync(resolve(root, path), "utf8");
    const version = /^ {4}version: "(.+)"$/m.exec(read("kits/blood/package.blood"))?.[1] ?? "";
    const ok = spawnSync("node", [".github/scripts/release-notes.ts", `kits/blood/v${version}`], {
      cwd: root,
      encoding: "utf8",
    });
    expect(ok.stderr).toBe("");
    expect(ok.stdout).toBe(releaseNotes({ tag: `v${version}`, version, changelog: read("kits/blood/CHANGELOG.md") }));
  });

  const manifest = 'Package {\n    name: "kit"\n    version: "0.4.0"\n    toolchain: "0.0.22"\n}\n';
  const changes = "# Changelog\n\n## 0.4.1\n\n- Next.\n\n## 0.4.0\n\n- First.\n";
  it.each<[string, string, Record<string, string>, string, string]>([
    [
      "prints the section of the manifest's version",
      "kits/blood/v0.4.0",
      { "package.blood": manifest, "CHANGELOG.md": changes },
      "- First.\n",
      "",
    ],
    [
      "refuses a tag of another version, also when it has notes",
      "kits/blood/v0.4.1",
      { "package.blood": manifest, "CHANGELOG.md": changes },
      "",
      "Tag v0.4.1 does not match kits/blood/package.blood version 0.4.0.\n",
    ],
    [
      "refuses a tag without the v",
      "kits/blood/0.4.0",
      { "package.blood": manifest, "CHANGELOG.md": changes },
      "",
      "Tag 0.4.0 does not match kits/blood/package.blood version 0.4.0.\n",
    ],
    [
      "refuses a version with no section",
      "kits/blood/v0.4.0",
      { "package.blood": manifest, "CHANGELOG.md": "# Changelog\n\n## 0.3.0\n\n- Old.\n" },
      "",
      'kits/blood/CHANGELOG.md has no "## 0.4.0" section.\n',
    ],
    [
      "refuses a manifest with no version",
      "kits/blood/v0.4.0",
      {
        "package.blood": 'Package {\n    toolchain: "0.0.22"\n}\n',
        "CHANGELOG.md": changes,
      },
      "",
      "kits/blood/package.blood has no version.\n",
    ],
    [
      "refuses a folder with no manifest",
      "kits/blood/v0.4.0",
      { "CHANGELOG.md": changes },
      "",
      "Tag kits/blood/v0.4.0 is not <dir>/v<version> with a kits/blood/go.mod or one of package.blood, pyproject.toml, Cargo.toml, Sources/CodingKitSwift/CLI.swift, build.gradle.kts, src/CodingKit.Analyzers/CodingKit.Analyzers.csproj there.\n",
    ],
    [
      "prints the section of the version in pyproject.toml, and not of a tool's",
      "kits/python/analyzers/v0.4.0",
      {
        "pyproject.toml":
          '[tool.first]\nversion = "0.4.1"\n\n[project] # the package\nname = "kit"\ndependencies = [\n  "a",\n]\nversion = "0.4.0"\n\n[tool.last]\nversion = "0.4.1"\n',
        "CHANGELOG.md": changes,
      },
      "- First.\n",
      "",
    ],
    [
      "refuses a tag of another version than pyproject.toml",
      "kits/python/analyzers/v0.4.1",
      { "pyproject.toml": '[project]\nname = "kit"\nversion = "0.4.0"\n', "CHANGELOG.md": changes },
      "",
      "Tag v0.4.1 does not match kits/python/analyzers/pyproject.toml version 0.4.0.\n",
    ],
    [
      "refuses a pyproject.toml where only a tool has a version",
      "kits/python/analyzers/v0.4.0",
      {
        "pyproject.toml": '[project]\nname = "kit"\ndynamic = ["version"]\n\n[tool.kit]\nversion = "0.4.0"\n',
        "CHANGELOG.md": changes,
      },
      "",
      "kits/python/analyzers/pyproject.toml has no version.\n",
    ],
    [
      "refuses a Python version with no section",
      "kits/python/analyzers/v0.4.0",
      {
        "pyproject.toml": '[project]\nversion = "0.4.0"\n',
        "CHANGELOG.md": "## Unreleased\n\n- New.\n",
      },
      "",
      'kits/python/analyzers/CHANGELOG.md has no "## 0.4.0" section.\n',
    ],
    [
      "prints the section of the version in Cargo.toml, and not of a dependency's",
      "kits/rust/analyzers/v0.4.0",
      {
        "Cargo.toml":
          '[package]\nname = "kit"\nrust-version = "0.4.1"\nversion = "0.4.0"\n\n[dependencies.syn]\nversion = "0.4.1"\n',
        "CHANGELOG.md": changes,
      },
      "- First.\n",
      "",
    ],
    [
      "refuses a tag of another version than Cargo.toml",
      "kits/rust/analyzers/v0.4.1",
      { "Cargo.toml": '[package]\nname = "kit"\nversion = "0.4.0"\n', "CHANGELOG.md": changes },
      "",
      "Tag v0.4.1 does not match kits/rust/analyzers/Cargo.toml version 0.4.0.\n",
    ],
    [
      "refuses a Cargo.toml that takes its version from a workspace",
      "kits/rust/analyzers/v0.4.0",
      {
        "Cargo.toml": '[package]\nversion.workspace = true\n\n[dependencies.syn]\nversion = "0.4.0"\n',
        "CHANGELOG.md": changes,
      },
      "",
      "kits/rust/analyzers/Cargo.toml has no version.\n",
    ],
    // TOML lets a table's name stand after spaces, and a text stand in single quotes.
    [
      "refuses a Cargo.toml whose only version is in a table after spaces",
      "kits/rust/analyzers/v0.4.0",
      {
        "Cargo.toml": '[package]\nversion.workspace = true\n\n  [dependencies.syn]\nversion = "0.4.0"\n',
        "CHANGELOG.md": changes,
      },
      "",
      "kits/rust/analyzers/Cargo.toml has no version.\n",
    ],
    [
      "refuses a version in single quotes, and takes no dependency's for it",
      "kits/rust/analyzers/v0.4.0",
      {
        "Cargo.toml": `[package]\nversion = '0.4.1'\n# version = "0.4.0"\n\n[dependencies]\nsyn = { version = "0.4.0" }\n`,
        "CHANGELOG.md": changes,
      },
      "",
      "kits/rust/analyzers/Cargo.toml has no version.\n",
    ],
    [
      "refuses a Rust version with no section",
      "kits/rust/analyzers/v0.4.0",
      {
        "Cargo.toml": '[package]\nversion = "0.4.0"\n',
        "CHANGELOG.md": "## Unreleased\n\n- New.\n",
      },
      "",
      'kits/rust/analyzers/CHANGELOG.md has no "## 0.4.0" section.\n',
    ],
    [
      "prints the section of the version in CLI.swift, and not of another constant",
      "kits/swift/analyzers/v0.4.0",
      {
        [SWIFT]: `let version = "0.4.1"\n\npublic enum CLI {\n  // public static let version = "0.4.1"\n  public static let version = "0.4.0"\n}\n`,
        "CHANGELOG.md": changes,
      },
      "- First.\n",
      "",
    ],
    [
      "refuses a tag of another version than CLI.swift",
      "kits/swift/analyzers/v0.4.1",
      { [SWIFT]: 'public enum CLI {\n  public static let version = "0.4.0"\n}\n', "CHANGELOG.md": changes },
      "",
      `Tag v0.4.1 does not match kits/swift/analyzers/${SWIFT} version 0.4.0.\n`,
    ],
    [
      "refuses a CLI.swift with no version",
      "kits/swift/analyzers/v0.4.0",
      { [SWIFT]: "public enum CLI {\n  public static let version = readVersion()\n}\n", "CHANGELOG.md": changes },
      "",
      `kits/swift/analyzers/${SWIFT} has no version.\n`,
    ],
    [
      "refuses a Swift version with no section",
      "kits/swift/analyzers/v0.4.0",
      {
        [SWIFT]: 'public enum CLI {\n  public static let version = "0.4.0"\n}\n',
        "CHANGELOG.md": "## Unreleased\n\n- New.\n",
      },
      "",
      'kits/swift/analyzers/CHANGELOG.md has no "## 0.4.0" section.\n',
    ],
    [
      "prints the section of the version in build.gradle.kts, and not of a plugin's",
      "kits/kotlin/analyzers/v0.4.0",
      {
        "build.gradle.kts":
          'plugins {\n    kotlin("jvm") version "0.4.1"\n}\n\nversion = "0.4.0"\n\njacoco {\n    toolVersion = "0.4.1"\n}\n',
        "CHANGELOG.md": changes,
      },
      "- First.\n",
      "",
    ],
    [
      "refuses a tag of another version than build.gradle.kts",
      "kits/kotlin/analyzers/v0.4.1",
      { "build.gradle.kts": 'version = "0.4.0"\n', "CHANGELOG.md": changes },
      "",
      "Tag v0.4.1 does not match kits/kotlin/analyzers/build.gradle.kts version 0.4.0.\n",
    ],
    [
      "refuses a build.gradle.kts where only a block has a version",
      "kits/kotlin/analyzers/v0.4.0",
      { "build.gradle.kts": 'publishing {\n    version = "0.4.0"\n}\n', "CHANGELOG.md": changes },
      "",
      "kits/kotlin/analyzers/build.gradle.kts has no version.\n",
    ],
    [
      "refuses a Kotlin version with no section",
      "kits/kotlin/analyzers/v0.4.0",
      { "build.gradle.kts": 'version = "0.4.0"\n', "CHANGELOG.md": "## Unreleased\n\n- New.\n" },
      "",
      'kits/kotlin/analyzers/CHANGELOG.md has no "## 0.4.0" section.\n',
    ],
    [
      "prints the section of the version in the .csproj, and not of a package's",
      "kits/csharp/analyzers/v0.4.0",
      {
        [CSPROJ]:
          '<Project>\n  <PropertyGroup>\n    <LangVersion>0.4.1</LangVersion>\n    <Version>0.4.0</Version>\n  </PropertyGroup>\n  <ItemGroup>\n    <PackageReference Include="Kit" Version="0.4.1" />\n  </ItemGroup>\n</Project>\n',
        "CHANGELOG.md": changes,
      },
      "- First.\n",
      "",
    ],
    [
      "refuses a tag of another version than the .csproj",
      "kits/csharp/analyzers/v0.4.1",
      { [CSPROJ]: "<Version>0.4.0</Version>\n", "CHANGELOG.md": changes },
      "",
      `Tag v0.4.1 does not match kits/csharp/analyzers/${CSPROJ} version 0.4.0.\n`,
    ],
    [
      "refuses a .csproj where only a package has a version",
      "kits/csharp/analyzers/v0.4.0",
      { [CSPROJ]: '<PackageReference Include="Kit" Version="0.4.0" />\n', "CHANGELOG.md": changes },
      "",
      `kits/csharp/analyzers/${CSPROJ} has no version.\n`,
    ],
    [
      "refuses a C# version with no section",
      "kits/csharp/analyzers/v0.4.0",
      { [CSPROJ]: "<Version>0.4.0</Version>\n", "CHANGELOG.md": "## Unreleased\n\n- New.\n" },
      "",
      'kits/csharp/analyzers/CHANGELOG.md has no "## 0.4.0" section.\n',
    ],
  ])("package tag: %s", (_name, tag, files, stdout, stderr) => {
    const temp = mkdtempSync(join(tmpdir(), "release-notes-"));
    try {
      for (const [file, content] of Object.entries(files)) {
        const path = join(temp, dirname(tag), file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
      }
      const run = spawnSync("node", [resolve(root, ".github/scripts/release-notes.ts"), tag], {
        cwd: temp,
        encoding: "utf8",
      });
      expect({ stdout: run.stdout, stderr: run.stderr }).toEqual({ stdout, stderr });
      expect(run.status).toBe(stderr === "" ? 0 : 1);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("names the newest release in every install line, so nobody installs a bug that is fixed", () => {
    const read = (path: string) => readFileSync(resolve(root, path), "utf8");
    const newest = (dir: string) => /^## (\d+\.\d+\.\d+)$/m.exec(read(`${dir}/CHANGELOG.md`))?.[1];
    const files = spawnSync("git", ["ls-files", "*.md", ":!atlases", ":!*CHANGELOG.md"], {
      cwd: root,
      encoding: "utf8",
    });
    const docs = files.stdout.trim().split("\n").map(read).join("\n");
    const installs: readonly (readonly [RegExp, string | undefined])[] = [
      [/WolfieLeader\/coding-kit(?: coding-kit@v|@v|\.git --(?:tag v|branch ))([\w.-]+)/g, pkg.version],
      [/WolfieLeader\/coding-kit\.git --tag kits\/blood\/v([\w.-]+)/g, newest("kits/blood")],
      [/kits\/go\/analyzers\/cmd\/coding-kit@v([\w.-]+)/g, newest("kits/go/analyzers")],
      [/kits\/go\/validate@v([\w.-]+)/g, newest("kits/go/validate")],
      [/gh release download kits\/swift\/analyzers\/v([\w.-]+)/g, newest("kits/swift/analyzers")],
      [/gh release download kits\/kotlin\/analyzers\/v([\w.-]+)/g, newest("kits/kotlin/analyzers")],
      [/tools\/coding-kit-kotlin-(\d[\w.-]*)\.jar/g, newest("kits/kotlin/analyzers")],
      [/Include="coding-kit" Version="([\w.-]+)"/g, newest("kits/csharp/analyzers")],
    ];
    for (const [line, version] of installs) {
      expect(new Set(Array.from(docs.matchAll(line), (match) => match[1]))).toEqual(new Set([version]));
    }
    expect(read("kits/blood/package.blood")).toContain(`version: "${String(newest("kits/blood"))}"`);
  });

  // What the tool prints, and what a copied file asks for, are no part of the manifest that the release reads.
  it.each([
    ["kits/kotlin", "analyzers/src/main/kotlin/dev/codingkit/kotlin/Registry.kt", 'const val VERSION: String = "@"\n'],
    ["kits/kotlin", "templates/Makefile", "tools/coding-kit-kotlin-@.jar\n"],
    ["kits/csharp", "templates/Directory.Packages.props", '<PackageVersion Include="coding-kit" Version="@" />'],
    ["kits/csharp", "decisions.yaml", 'coding-kit-analyzers: "@"\n'],
  ])("%s/%s names the version of the newest release", (kit, file, line) => {
    const read = (path: string) => readFileSync(resolve(root, kit, path), "utf8");
    const version = /^## (\d+\.\d+\.\d+)$/m.exec(read("analyzers/CHANGELOG.md"))?.[1] ?? "";
    expect(version).not.toBe("");
    expect(read(file)).toContain(line.replace("@", version));
  });

  it.each(["swift", "kotlin", "csharp"])("prints the notes of the %s analyzers' own version", (kit) => {
    const dir = `kits/${kit}/analyzers`;
    const notes = readFileSync(resolve(root, dir, "CHANGELOG.md"), "utf8");
    const version = /^## (\d+\.\d+\.\d+)$/m.exec(notes)?.[1] ?? "";
    const run = spawnSync("node", [".github/scripts/release-notes.ts", `${dir}/v${version}`], {
      cwd: root,
      encoding: "utf8",
    });
    expect(run.stderr).toBe("");
    expect(run.stdout).toBe(releaseNotes({ tag: `v${version}`, version, changelog: notes }));
  });
});
