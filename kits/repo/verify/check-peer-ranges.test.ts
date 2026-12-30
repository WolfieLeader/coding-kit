import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { checkPeerRanges, parsePnpmLockResolvedVersions, satisfiesRange } from "./check-peer-ranges.ts";

describe("checkPeerRanges", () => {
  it("passes when devDependencies satisfy every peerDependencies range", () => {
    const violations = checkPeerRanges({
      name: "demo-lib",
      peerDependencies: {
        oxlint: ">=1.90.0 <2.0.0",
        react: "^19.0.0",
        typescript: ">=5.8.0 || >=7.0.0",
      },
      devDependencies: {
        oxlint: "1.98.0",
        react: "^19.2.4",
        typescript: "7.1.0",
      },
    });
    expect(violations).toStrictEqual([]);
  });

  it("flags drifted peer ranges and missing devDependencies", () => {
    const violations = checkPeerRanges({
      name: "demo-lib",
      peerDependencies: {
        oxlint: "^1.50.0",
        vitest: ">=5.0.0",
      },
      devDependencies: {
        oxlint: "2.0.0",
      },
    });
    expect(violations).toHaveLength(2);
    expect(violations[0]).toContain("oxlint");
    expect(violations[1]).toContain("vitest");
  });

  it("handles 0.x caret ranges, partial bounds, hyphen/x-ranges, whitespace, prereleases, and non-semver rejection", () => {
    expect(satisfiesRange([0, 4, 2], "^0.4.0")).toBe(true);
    expect(satisfiesRange([0, 5, 0], "^0.4.0")).toBe(false);
    expect(satisfiesRange([1, 98, 0], ">=1.98.0 <2")).toBe(true);
    expect(satisfiesRange([2, 0, 0], ">=1.98.0 <2")).toBe(false);
    expect(satisfiesRange([7, 1, 0], ">=7.1.0-rc.4 <8")).toBe(true);
    expect(satisfiesRange("19.0.0-rc.1", ">=19.0.0")).toBe(false);
    expect(satisfiesRange([18, 3, 1], "18.0.0 - 19.0.0")).toBe(true);
    expect(satisfiesRange([18, 3, 1], "18.x")).toBe(true);
    expect(satisfiesRange([18, 3, 1], ">= 18.0.0")).toBe(true);
    expect(satisfiesRange([18, 3, 1], "~18")).toBe(true);
    expect(
      checkPeerRanges({
        peerDependencies: { local: "^3.0.0" },
        devDependencies: { local: "file:../pkg-v3" },
      }),
    ).toHaveLength(1);

    // Partial `>` bounds: `>1` means `>=2.0.0` and `>1.2` means `>=1.3.0`.
    expect(satisfiesRange("1.5.0", ">1")).toBe(false);
    expect(satisfiesRange("2.0.0", ">1")).toBe(true);
    expect(satisfiesRange("1.2.5", ">1.2")).toBe(false);
    expect(satisfiesRange("1.3.0", ">1.2")).toBe(true);

    // npm prerelease opt-in: prerelease versions only match a range explicitly opting in on the same tuple.
    expect(satisfiesRange("2.0.0-alpha.1", ">=1.0.0")).toBe(false);
    expect(satisfiesRange("2.0.0-alpha.1", ">=2.0.0-alpha.0")).toBe(true);
  });

  // npm's semver 7.8 reads `<2` as `<2.0.0-0`, and `<2.0.0` as it stands.
  it.each([
    [">=2.0.0-alpha.0 <2", false],
    [">=2.0.0-alpha.0 <2.0", false],
    [">=2.0.0-alpha.0 <2.x", false],
    [">=2.0.0-alpha.0 <2.0.0", true],
    [">=2.0.0-alpha.0 <3", true],
  ])("reads %s for 2.0.0-alpha.1 as npm does", (range, isIn) => {
    expect(satisfiesRange("2.0.0-alpha.1", range)).toBe(isIn);
  });

  it("accepts a peer that an optional dependency tests", () => {
    const manifest = { peerDependencies: { a: "^1.0.0" }, optionalDependencies: { a: "1.2.3" } };
    expect(checkPeerRanges(manifest)).toStrictEqual([]);
    expect(checkPeerRanges({ ...manifest, optionalDependencies: { a: "2.0.0" } })).toHaveLength(1);
  });

  it("reads the range of a peer from a catalog, or from the workspace", () => {
    const catalogs = { default: { react: "^19.0.0" }, old: { react: "^18.0.0" } };
    const peer = (range: string): readonly string[] =>
      checkPeerRanges(
        { peerDependencies: { react: range }, devDependencies: { react: "catalog:" } },
        { react: "19.2.0" },
        catalogs,
      );
    expect(
      ["catalog:", "catalog:default", "workspace:^", "workspace:*", "workspace:^19.1.0"].flatMap(peer),
    ).toStrictEqual([]);
    const core = { peerDependencies: { core: "workspace:^" }, devDependencies: { core: "workspace:*" } };
    expect(checkPeerRanges(core, { core: "2.0.0-rc.1" })).toStrictEqual([]);
    expect(peer("catalog:old")).toHaveLength(1);
    expect(peer("workspace:^18.0.0")).toHaveLength(1);
    expect(peer("catalog:none")[0]).toContain("no catalog");
  });

  it("holds the range to the version of a package of the workspace", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "peers-"));
    const write = (file: string, value: unknown): void => {
      mkdirSync(path.join(dir, file, ".."), { recursive: true });
      writeFileSync(path.join(dir, file), typeof value === "string" ? value : JSON.stringify(value));
    };
    const run = () =>
      spawnSync(
        process.execPath,
        [path.join(import.meta.dirname, "check-peer-ranges.ts"), "packages/ui/package.json"],
        {
          cwd: dir,
          encoding: "utf8",
        },
      );
    try {
      const lock = [
        "catalogs:",
        "  default:",
        "    react:",
        "      specifier: ^18.0.0",
        "      version: 18.3.1",
        "importers:",
        "  packages/ui:",
        "    devDependencies:",
        "      '@acme/core':",
        "        specifier: workspace:*",
        "        version: link:../core",
        "      react:",
        "        specifier: 'catalog:'",
        "        version: 18.3.1",
      ];
      write("pnpm-lock.yaml", lock.join("\n"));
      write("packages/ui/package.json", {
        peerDependencies: { "@acme/core": "^1.0.0", react: "catalog:" },
        devDependencies: { "@acme/core": "workspace:*", react: "catalog:" },
      });
      write("packages/core/package.json", { version: "1.4.0" });
      expect(run()).toMatchObject({ status: 0, stderr: "" });
      write("packages/core/package.json", { version: "2.0.0" });
      expect(run().stderr).toContain('"^1.0.0" does not match locked installed version "2.0.0"');
      // A private package can have no version, and then there is none to hold it to.
      write("packages/core/package.json", {});
      expect(run().status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("verifies catalog: and caret specs against locked versions from pnpm-lock.yaml", () => {
    const lock = [
      "lockfileVersion: '9.0'",
      "importers:",
      "  kits/typescript/coding-kit:",
      "    devDependencies:",
      "      oxlint:",
      "        specifier: catalog:",
      "        version: 1.98.0",
      "      tsrs:",
      "        specifier: ^7.0.0",
      "        version: 7.1.0(typescript@5.9.0)",
      "packages:",
    ].join("\n");

    const resolved = parsePnpmLockResolvedVersions(lock, "kits/typescript/coding-kit");
    expect(resolved).toStrictEqual({ oxlint: "1.98.0", tsrs: "7.1.0" });

    expect(
      checkPeerRanges(
        {
          peerDependencies: { oxlint: ">=1.98.0 <2", tsrs: ">=7.1.0 <8" },
          devDependencies: { oxlint: "catalog:", tsrs: "^7.0.0" },
        },
        resolved,
      ),
    ).toStrictEqual([]);

    expect(
      checkPeerRanges(
        {
          peerDependencies: { oxlint: ">=2.0.0" },
          devDependencies: { oxlint: "catalog:" },
        },
        resolved,
      ),
    ).toHaveLength(1);
  });

  it("parses pnpm v12 multi-document lockfiles (packageManager doc followed by workspace doc) and reads all repo coding-kit deps", () => {
    const multiDoc = [
      "---",
      "lockfileVersion: '9.0'",
      "importers:",
      "  .:",
      "    packageManagerDependencies:",
      "      pnpm:",
      "        specifier: 12.29.0",
      "        version: 12.29.0",
      "packages:",
      "  '@pnpm/exe@12.29.0': {}",
      "---",
      "lockfileVersion: '9.0'",
      "importers:",
      "  kits/typescript/coding-kit:",
      "    devDependencies:",
      "      tsrs:",
      "        specifier: catalog:",
      "        version: 7.1.0",
      "packages:",
    ].join("\n");

    const parsed = parsePnpmLockResolvedVersions(multiDoc, "kits/typescript/coding-kit");
    expect(parsed).toStrictEqual({ tsrs: "7.1.0" });
    expect(
      checkPeerRanges({ peerDependencies: { tsrs: ">=7.1.0 <8" }, devDependencies: { tsrs: "catalog:" } }, parsed),
    ).toStrictEqual([]);
    expect(
      checkPeerRanges({ peerDependencies: { tsrs: ">=7.2.0 <8" }, devDependencies: { tsrs: "catalog:" } }, parsed),
    ).toHaveLength(1);
  });

  const realLock = path.resolve(import.meta.dirname, "../../../pnpm-lock.yaml");
  it.skipIf(!existsSync(realLock))("reads the lockfile of the repository around it", () => {
    const resolved = parsePnpmLockResolvedVersions(readFileSync(realLock, "utf8"), "kits/typescript/coding-kit");
    expect(Object.keys(resolved).length).toBeGreaterThanOrEqual(10);
    expect(resolved["tsrs"]).toMatch(/^\d+\.\d+\.\d+/);
  });
});
