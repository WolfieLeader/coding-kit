import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Copy-and-adapt dependency hygiene guard (cargo-deny equivalent for pnpm workspaces):
 * 1. Bans exotic direct dependency specs (git+, github:, http://, https://, file:) and wildcards (*, latest).
 * 2. Detects duplicate resolved versions of singleton packages (react, react-dom, effect, drizzle-orm)
 *    in pnpm-lock.yaml before runtime context or hook bugs appear.
 */

const EXOTIC_SPEC_RE = /^(?:git\+|github:|gitlab:|bitbucket:|https?:\/\/|file:|link:|\*|latest$)/i;

export const DEFAULT_SINGLETON_PACKAGES: readonly string[] = [
  "react",
  "react-dom",
  "effect",
  "drizzle-orm",
];

export interface DepViolation {
  readonly kind: "exotic-spec" | "duplicate-singleton";
  readonly pkg: string;
  readonly detail: string;
}

interface PackageJsonShape {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

export function checkPackageJsonDeps(pkgJson: PackageJsonShape): readonly DepViolation[] {
  const violations: DepViolation[] = [];
  const sections: readonly (readonly [string, Readonly<Record<string, string>> | undefined])[] = [
    ["dependencies", pkgJson.dependencies],
    ["devDependencies", pkgJson.devDependencies],
    ["optionalDependencies", pkgJson.optionalDependencies],
  ];

  for (const [sectionName, deps] of sections) {
    if (deps === undefined) continue;
    for (const [pkg, spec] of Object.entries(deps)) {
      if (EXOTIC_SPEC_RE.test(spec.trim())) {
        violations.push({
          kind: "exotic-spec",
          pkg,
          detail: `${sectionName}.${pkg} uses disallowed spec "${spec}". Pin an exact registry version or workspace:* instead.`,
        });
      }
    }
  }

  return violations;
}

export function checkLockfileSingletons(
  lockfileYaml: string,
  singletons: readonly string[] = DEFAULT_SINGLETON_PACKAGES,
): readonly DepViolation[] {
  const singletonSet = new Set(singletons);
  const versionsByPkg = new Map<string, Set<string>>();

  // Parse the top-level `packages:` keys in pnpm-lock.yaml v9 (`  pkg@1.2.3:` or `  '@scope/pkg@1.2.3':`).
  const lines = lockfileYaml.split(/\r?\n/);
  let inPackages = false;
  for (const line of lines) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true;
      continue;
    }
    if (inPackages && line.length > 0 && !/^\s/.test(line)) {
      inPackages = false;
      continue;
    }
    if (!inPackages) continue;

    const match = /^  ['"]?(@?[^@'"]+)@([^:'"(]+)/.exec(line);
    if (match?.[1] === undefined || match[2] === undefined) continue;
    const pkg = match[1];
    const ver = match[2];
    if (!singletonSet.has(pkg)) continue;

    let set = versionsByPkg.get(pkg);
    if (set === undefined) {
      set = new Set<string>();
      versionsByPkg.set(pkg, set);
    }
    set.add(ver);
  }

  const violations: DepViolation[] = [];
  for (const [pkg, versions] of versionsByPkg) {
    if (versions.size > 1) {
      const sorted = [...versions].sort();
      violations.push({
        kind: "duplicate-singleton",
        pkg,
        detail: `multiple resolved versions in pnpm-lock.yaml: ${sorted.join(", ")}. Deduplicate or align ranges.`,
      });
    }
  }
  return violations;
}

function runCli(): void {
  const pkgPath = resolve(process.argv[2] ?? "package.json");
  const lockPath = resolve(process.argv[3] ?? "pnpm-lock.yaml");
  const pkgJson = JSON.parse(readFileSync(pkgPath, "utf8")) as PackageJsonShape;
  const lockYaml = readFileSync(lockPath, "utf8");

  const violations = [...checkPackageJsonDeps(pkgJson), ...checkLockfileSingletons(lockYaml)];
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`${v.kind}: ${v.pkg} — ${v.detail}`);
    }
    process.exit(1);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
