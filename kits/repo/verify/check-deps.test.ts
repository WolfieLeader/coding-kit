import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  checkLockfileSingletons,
  checkLockfileSources,
  checkLockfileSpecifiers,
  checkPackageJsonDeps,
} from "./check-deps.ts";

describe("check-deps", () => {
  // `package.json` says `catalog:`, and only the top one is read. The lockfile has what every package and catalog ask for.
  it("rejects latest in a catalog and in a package of the workspace", () => {
    const lock = [
      "lockfileVersion: '9.0'",
      "",
      "catalogs:",
      "  default:",
      "    react:",
      "      specifier: latest",
      "      version: 19.2.0",
      "    '@acme/ui':",
      '      specifier: "latest"',
      "      version: 1.0.0",
      "    effect:",
      "      specifier: ^4.2.1",
      "      version: 4.2.1",
      "  next:",
      "    'vite':",
      "      specifier: 'next'",
      "      version: 9.0.0",
      "",
      "importers:",
      "",
      "  .:",
      "    dependencies:",
      "      react:",
      "        specifier: 'catalog:'",
      "        version: 19.2.0",
      "  packages/api:",
      "    dependencies:",
      "      '@acme/shared':",
      "        specifier: workspace:*",
      "        version: link:../shared",
      "      node:",
      "        specifier: runtime:26.15.0",
      "        version: runtime:26.15.0",
      "    devDependencies:",
      "      vitest:",
      "        specifier: latest # today's",
      "        version: 5.1.2",
      "      zod:",
      "        specifier: '>=4.0.0 <5'",
      "        version: 4.1.0",
      "",
      "packages:",
      "",
      "  a@1.0.0:",
      "    resolution: {integrity: sha512-abc}",
      "    deprecated: 'use b, specifier: latest'",
    ].join("\n");
    const found = checkLockfileSpecifiers(lock);
    expect(found.map(({ kind, pkg }) => `${kind} ${pkg}`)).toStrictEqual([
      "exotic-spec react",
      "exotic-spec @acme/ui",
      "exotic-spec vite",
      "exotic-spec vitest",
    ]);
    expect(found[0]?.detail).toContain('catalogs asks for "latest"');
    expect(found[3]?.detail).toContain('importers asks for "latest"');
  });

  it("fails the command for a catalog at latest", () => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-deps-"));
    try {
      const run = (specifier: string): number | null => {
        const lock = [
          "catalogs:",
          "  default:",
          "    react:",
          `      specifier: ${specifier}`,
          "      version: 19.2.0",
        ];
        writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { react: "catalog:" } }));
        writeFileSync(join(dir, "pnpm-lock.yaml"), lock.join("\n"));
        return spawnSync(process.execPath, [join(import.meta.dirname, "check-deps.ts")], { cwd: dir }).status;
      };
      expect([run("latest"), run("^19.2.0")]).toStrictEqual([1, 0]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts exact registry and workspace specs and rejects exotic or wildcard specs", () => {
    expect(
      checkPackageJsonDeps({
        dependencies: { effect: "4.2.1", "@app/shared": "workspace:*" },
        devDependencies: { vitest: "5.1.2" },
      }),
    ).toStrictEqual([]);

    const bad = checkPackageJsonDeps({
      dependencies: {
        foo: "github:org/repo#main",
        bar: "https://example.com/bar.tgz",
        baz: "*",
      },
      devDependencies: {
        qux: "latest",
      },
    });
    expect(bad.map((v) => v.pkg).toSorted()).toStrictEqual(["bar", "baz", "foo", "qux"]);
  });

  it.each([
    "owner/repo",
    "owner/repo#semver:^1.0.0",
    "git@github.com:owner/repo.git",
    "git://example.com/repo.git",
    "ssh://git@example.com/repo.git",
    "gist:11081aaa281",
    "file:../left-pad",
    "npm:left-pad",
    "npm:left-pad@latest",
    "next",
    "0.72-stable",
    "x",
    "",
    ">=0",
    "^1.0.0 || >=3",
  ])("rejects %j, which can be other code tomorrow", (spec) => {
    expect(checkPackageJsonDeps({ dependencies: { pkg: spec } })).toHaveLength(1);
  });

  it.each([
    "1.2.3-beta.1+build.5",
    "~1.2",
    "1.x",
    ">= 1.2.0 < 3",
    "1.0.0 - 2.0.0",
    "^18.0.0 || ^19.0.0",
    "workspace:^",
    "catalog:",
    "catalog:react",
    "npm:@scope/left-pad@^1.3.0",
    "jsr:^1.0.0",
  ])("accepts %j", (spec) => {
    expect(checkPackageJsonDeps({ dependencies: { pkg: spec } })).toStrictEqual([]);
  });

  // A catalog, an override or another package's own dependency never shows in package.json.
  it("rejects a locked package that no registry serves", () => {
    const lock = [
      "lockfileVersion: '9.0'",
      "packages:",
      "  '@scope/ok@1.2.3':",
      "    resolution: {integrity: sha512-abc}",
      "  a@https://codeload.github.com/acme/a/tar.gz/0123abc:",
      "    resolution: {tarball: https://codeload.github.com/acme/a/tar.gz/0123abc}",
      "  '@scope/b@git+https://example.com/b.git#0123abc':",
      "    resolution: {type: git}",
      "  c@file:../c:",
      "    resolution: {directory: ../c, type: directory}",
      "snapshots:",
      "  d@https://example.com/d.tgz: {}",
    ].join("\n");
    expect(checkLockfileSources(lock).map(({ kind, pkg }) => `${kind} ${pkg}`)).toStrictEqual([
      "exotic-spec a",
      "exotic-spec @scope/b",
      "exotic-spec c",
    ]);
  });

  it("rejects a version whose tarball comes from no registry, and says from where", () => {
    const lock = [
      "packages:",
      "  left-pad@1.3.0:",
      "    resolution: {integrity: sha512-abc, tarball: https://example.com/left-pad-1.3.0.tgz}",
      "  ok@1.0.0:",
      "    resolution: {integrity: sha512-abc, tarball: https://registry.npmjs.org/ok/-/ok-1.0.0.tgz}",
    ].join("\n");
    expect(checkLockfileSources(lock)).toHaveLength(1);
    expect(checkLockfileSources(lock)[0]?.detail).toContain('"https://example.com/left-pad-1.3.0.tgz"');
    expect(checkLockfileSources(lock, ["registry.npmjs.org", "example.com"])).toStrictEqual([]);
  });

  // pnpm writes `resolution` on one line, and reads any YAML that someone put there by hand.
  it.each([
    [
      "on lines of its own",
      ["    resolution:", "      integrity: sha512-abc", "      tarball: https://evil.example/a.tgz"],
    ],
    [
      "in quotes, below a comment",
      ['    "resolution":', "", "  # moved", "        'tarball': \"https://evil.example/a.tgz\""],
    ],
    ["in quotes on one line", ["    resolution: {integrity: sha512-abc, 'tarball': 'https://evil.example/a.tgz'}"]],
    [
      "in braces over two lines",
      ["    resolution: {integrity: sha512-abc,", "      tarball: https://evil.example/a.tgz}"],
    ],
    [
      "after a number sign in quotes",
      ["    resolution: {note: 'x #', path: \"y #\", tarball: https://evil.example/a.tgz}"],
    ],
    [
      "above a comment that names the registry",
      [
        "    resolution: {tarball: https://evil.example/a.tgz} # tarball: https://registry.npmjs.org/a.tgz",
        "      # tarball: https://registry.npmjs.org/a.tgz",
      ],
    ],
  ])("reads a tarball written %s", (_, resolution) => {
    const lock = ["packages:", "  '@acme/a@1.0.0':", ...resolution, "    engines: {node: '>=18'}"].join("\n");
    const found = checkLockfileSources(lock);
    expect(found.map(({ pkg }) => pkg)).toStrictEqual(["@acme/a"]);
    expect(found[0]?.detail).toContain('"https://evil.example/a.tgz"');
  });

  it("reads a package's key in double quotes", () => {
    const lock = ["packages:", '  "@acme/a@https://evil.example/a.tgz":', "    resolution: {integrity: sha512-abc}"];
    expect(checkLockfileSources(lock.join("\n")).map(({ pkg }) => pkg)).toStrictEqual(["@acme/a"]);
  });

  it("accepts the registry's tarball on a line of its own, and the word outside of `resolution`", () => {
    const lock = [
      "packages:",
      "  a@1.0.0:",
      "    resolution:",
      "      integrity: sha512-abc",
      "      tarball: https://registry.npmjs.org/a/-/a-1.0.0.tgz",
      "    peerDependencies:",
      "      tarball: ^1.0.0",
      "    deprecated: 'use b, tarball: https://example.com/b.tgz'",
    ];
    expect(checkLockfileSources(lock.join("\n"))).toStrictEqual([]);
  });

  // pnpm writes the first with `injectWorkspacePackages`, and the second for `devEngines.runtime`.
  it("accepts the workspace's own package and a runtime, and no other folder", () => {
    const lock = [
      "importers:",
      "  .: {}",
      "  packages/ui:",
      "    dependencies: {}",
      "packages:",
      "  '@acme/ui@file:packages/ui':",
      "    resolution: {directory: packages/ui, type: directory}",
      "  node@runtime:24.4.1:",
      "    resolution: {type: variations}",
      "  '@acme/other@file:../other':",
      "    resolution: {directory: ../other, type: directory}",
    ].join("\n");
    expect(checkLockfileSources(lock).map(({ pkg }) => pkg)).toStrictEqual(["@acme/other"]);
  });

  it.each([
    [
      "with no space after a key in quotes",
      'resolution: {"integrity":"sha512-x","tarball":"https://evil.example/a.tgz"}',
      "https://evil.example/a.tgz",
    ],
    [
      "over plain http",
      "resolution: {tarball: http://registry.npmjs.org/a/-/a-1.0.0.tgz}",
      "http://registry.npmjs.org/a/-/a-1.0.0.tgz",
    ],
    [
      "from a repository",
      "resolution: {commit: 0123abc, repo: https://evil.example/a.git, type: git}",
      "https://evil.example/a.git",
    ],
    ["from a folder", 'resolution: {"type":"directory","directory":"../a"}', "../a"],
    ["from git, and doesn't say where", "resolution: {type: git}", "git"],
  ])("rejects a version that came %s", (_, resolution, source) => {
    const lock = ["packages:", "  a@1.0.0:", `    ${resolution}`].join("\n");
    const found = checkLockfileSources(lock);
    expect(found.map(({ pkg }) => pkg)).toStrictEqual(["a"]);
    expect(found[0]?.detail).toContain(`"${source}"`);
  });

  it("reads what an importer asks for in braces", () => {
    const lock = [
      "importers:",
      "  .:",
      "    dependencies:",
      "      lodash: {specifier: latest, version: 4.17.21}",
      '      \'@acme/ui\': {"specifier":"next","version":"1.0.0"}',
      "      zod: {specifier: '>=4.0.0 <5', version: 4.1.0}",
      "    devDependencies: {vitest: {specifier: '*', version: 5.1.2}, vite: {specifier: ^9.0.0, version: 9.0.0}}",
    ].join("\n");
    expect(checkLockfileSpecifiers(lock).map(({ pkg }) => pkg)).toStrictEqual(["lodash", "@acme/ui", "vitest"]);
  });

  // An override decides the version of a package for everyone who asks for it.
  it("rejects an override that takes any later version, in the lockfile and in package.json", () => {
    const lock = [
      "overrides:",
      "  lodash: latest",
      "  'a>b': github:acme/b",
      "  react: ^19.2.0",
      "  vite: 'catalog:'",
      "",
    ];
    expect(checkLockfileSpecifiers(lock.join("\n")).map(({ pkg }) => pkg)).toStrictEqual(["lodash", "a>b"]);

    const good = { react: "$react", "left-pad": "-", "a>b": "npm:@acme/b@1.2.3", c: "catalog:" };
    expect(checkPackageJsonDeps({ pnpm: { overrides: good }, overrides: good, resolutions: good })).toStrictEqual([]);
    const found = checkPackageJsonDeps({
      pnpm: { overrides: { lodash: "latest" } },
      overrides: { a: { ".": "1.0.0", b: "*" } },
      resolutions: { c: "https://example.com/c.tgz" },
    });
    expect(found.map(({ detail }) => detail.split(" ")[0])).toStrictEqual([
      "pnpm.overrides.lodash",
      "overrides.a.b",
      "resolutions.c",
    ]);
  });

  it("detects duplicate singleton package versions in pnpm-lock.yaml", () => {
    const cleanLock = [
      "lockfileVersion: '9.0'",
      "packages:",
      "  effect@4.2.1:",
      "    resolution: {integrity: sha512-abc}",
      "  react@19.2.0:",
      "    resolution: {integrity: sha512-def}",
    ].join("\n");
    expect(checkLockfileSingletons(cleanLock)).toStrictEqual([]);

    const dupLock = [
      "lockfileVersion: '9.0'",
      "packages:",
      "  effect@4.2.1:",
      "    resolution: {integrity: sha512-abc}",
      "  effect@4.1.0:",
      "    resolution: {integrity: sha512-xyz}",
      "  react@19.2.0:",
      "    resolution: {integrity: sha512-def}",
    ].join("\n");
    const findings = checkLockfileSingletons(dupLock);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: "duplicate-singleton", pkg: "effect" });
  });
});
