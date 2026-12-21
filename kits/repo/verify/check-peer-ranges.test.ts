import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
    expect(violations).toEqual([]);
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
    expect(resolved).toEqual({ oxlint: "1.98.0", tsrs: "7.1.0" });

    expect(
      checkPeerRanges(
        {
          peerDependencies: { oxlint: ">=1.98.0 <2", tsrs: ">=7.1.0 <8" },
          devDependencies: { oxlint: "catalog:", tsrs: "^7.0.0" },
        },
        resolved,
      ),
    ).toEqual([]);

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
    expect(parsed).toEqual({ tsrs: "7.1.0" });
    expect(
      checkPeerRanges({ peerDependencies: { tsrs: ">=7.1.0 <8" }, devDependencies: { tsrs: "catalog:" } }, parsed),
    ).toEqual([]);
    expect(
      checkPeerRanges({ peerDependencies: { tsrs: ">=7.2.0 <8" }, devDependencies: { tsrs: "catalog:" } }, parsed),
    ).toHaveLength(1);

    // Also verify against the real workspace pnpm-lock.yaml when present so multi-doc drift never regresses.
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
    const realLockPath = path.join(repoRoot, "pnpm-lock.yaml");
    if (existsSync(realLockPath)) {
      const realLock = readFileSync(realLockPath, "utf8");
      const realResolved = parsePnpmLockResolvedVersions(realLock, "kits/typescript/coding-kit");
      expect(Object.keys(realResolved).length).toBeGreaterThanOrEqual(10);
      expect(realResolved["tsrs"]).toMatch(/^\d+\.\d+\.\d+/);
    }
  });
});
