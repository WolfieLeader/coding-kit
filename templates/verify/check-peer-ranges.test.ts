import { describe, expect, it } from "vitest";
import { checkPeerRanges, satisfiesRange } from "./check-peer-ranges.ts";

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
  });
});
