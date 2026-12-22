import { describe, expect, it } from "vitest";

import { checkLockfileSingletons, checkPackageJsonDeps } from "./check-deps.ts";

describe("check-deps", () => {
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
