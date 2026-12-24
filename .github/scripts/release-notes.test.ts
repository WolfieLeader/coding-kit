import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { releaseNotes } from "./release-notes.ts";

const root = resolve(import.meta.dirname, "..", "..");
const changelog = readFileSync(resolve(root, "kits/typescript/coding-kit/CHANGELOG.md"), "utf8");
const pkg: { readonly version: string } = JSON.parse(
  readFileSync(resolve(root, "kits/typescript/coding-kit/package.json"), "utf8"),
);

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
      [/kits\/go\/analyzers\/cmd\/coding-kit@v([\w.-]+)/g, newest("kits/go/analyzers")],
      [/kits\/go\/validate@v([\w.-]+)/g, newest("kits/go/validate")],
    ];
    for (const [line, version] of installs) {
      expect(new Set(Array.from(docs.matchAll(line), (match) => match[1]))).toEqual(new Set([version]));
    }
    // Blood installs its kit from the npm package's tag.
    expect(read("kits/blood/package.blood")).toContain(`version: "${pkg.version}"`);
  });
});
