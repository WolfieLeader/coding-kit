import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Copy-and-adapt dependency hygiene guard (cargo-deny equivalent for pnpm workspaces):
 * 1. Refuses a `package.json` spec that is not a version from a registry, or that takes any later one, also in an override.
 * 2. Refuses a package in `pnpm-lock.yaml` that came from git, a web address or a folder outside the
 *    workspace, whoever asked for it: a catalog, an override, or another package.
 * 3. Refuses the same specs in `pnpm-lock.yaml`, which has what each catalog, each override and each package of the
 *    workspace asks for.
 * 4. Detects duplicate resolved versions of singleton packages (react, react-dom, effect, drizzle-orm)
 *    in pnpm-lock.yaml before runtime context or hook bugs appear.
 */

/** `1.2.3`, `^1.2`, `1.x`, `<3`, and the dash in `1.0.0 - 2.0.0`. A tag such as `0.72-stable` moves. */
const VERSION_RE = /^(?:(?:[<>]=?|[~^=])?v?(?:\d+(?:\.(?:\d+|[xX*])){0,2}|\d+\.\d+\.\d+[-+][\w.+-]+)|-)$/;

/** Whether the spec names versions from a registry, and says where they end. pnpm writes `runtime:` for a pinned Node. */
function isBounded(spec: string): boolean {
  if (/^(?:workspace|catalog):|^runtime:\d/.test(spec)) return true;
  const range = spec.replace(/^(?:npm|jsr):(?:(?:@[^/@]+\/)?[^/@]+@)?/, "");
  return range.split("||").every((part) => {
    const versions = part
      .trim()
      .replaceAll(/([<>=~^])\s+/g, "$1")
      .split(/\s+/);
    return (
      versions.every((version) => VERSION_RE.test(version)) && versions.some((version) => !version.startsWith(">"))
    );
  });
}

export const DEFAULT_SINGLETON_PACKAGES: readonly string[] = ["react", "react-dom", "effect", "drizzle-orm"];

export interface DepViolation {
  readonly kind: "exotic-spec" | "duplicate-singleton";
  readonly pkg: string;
  readonly detail: string;
}

/** Where the lockfile may take a tarball from. Add your private registry. */
export const DEFAULT_REGISTRY_HOSTS: readonly string[] = ["registry.npmjs.org"];

const SECTIONS: readonly string[] = ["dependencies", "devDependencies", "optionalDependencies"];

/** The versions that `overrides` names, by the path to each: npm nests them, and pnpm writes `a>b`. */
function overrideSpecs(value: unknown, path: string): readonly (readonly [path: string, spec: string])[] {
  if (typeof value === "string") return [[path, value]];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries<unknown>({ ...value }).flatMap(([name, inner]) => overrideSpecs(inner, `${path}.${name}`));
}

/** `$react` is the version that `dependencies` has, and `-` takes the package out. */
const isBoundedOverride = (spec: string): boolean => /^(?:\$.+|-)$/.test(spec) || isBounded(spec);

/** Reads a parsed `package.json`, whatever it holds. */
export function checkPackageJsonDeps(pkgJson: unknown): readonly DepViolation[] {
  if (typeof pkgJson !== "object" || pkgJson === null) return [];
  const violations: DepViolation[] = [];
  for (const [section, deps] of Object.entries<unknown>({ ...pkgJson })) {
    if (!SECTIONS.includes(section) || typeof deps !== "object" || deps === null) continue;
    for (const [pkg, spec] of Object.entries<unknown>({ ...deps })) {
      if (typeof spec === "string" && !isBounded(spec.trim())) {
        violations.push({
          kind: "exotic-spec",
          pkg,
          detail: `${section}.${pkg} uses disallowed spec "${spec}". Use a registry version, a range that ends, or workspace:* instead.`,
        });
      }
    }
  }
  const { pnpm, overrides, resolutions }: { pnpm?: unknown; overrides?: unknown; resolutions?: unknown } = pkgJson;
  const ofPnpm = typeof pnpm === "object" && pnpm !== null && "overrides" in pnpm ? pnpm.overrides : undefined;
  const named = [
    ...overrideSpecs(ofPnpm, "pnpm.overrides"),
    ...overrideSpecs(overrides, "overrides"),
    ...overrideSpecs(resolutions, "resolutions"),
  ];
  for (const [path, spec] of named.filter(([, spec]) => !isBoundedOverride(spec.trim()))) {
    violations.push({
      kind: "exotic-spec",
      pkg: path.slice(path.lastIndexOf(".") + 1),
      detail: `${path} uses disallowed spec "${spec}". Use a registry version or a range that ends.`,
    });
  }
  return violations;
}

type Locked = {
  readonly pkg: string;
  /** What follows the name: a version, or where the package came from. */
  readonly source: string;
  /** What its `resolution` says about where it came from: `tarball`, `repo`, `directory` and `type`. */
  readonly resolution: Map<string, string>;
};

/** A key and its value, on a line of their own or between braces. After a key in quotes, YAML needs no space. */
const RESOLUTION_RE =
  /(?:^\s+|[{,]\s*)(?:(tarball|repo|directory|type):\s+|(?:'(tarball|repo|directory|type)'|"(tarball|repo|directory|type)"):\s*)["']?([^\s,}"']+)/g;

const SECTION_RE = /^["']?(\w+)["']?:/;

/** The `packages:` of pnpm-lock.yaml v9, keyed `pkg@1.2.3:` or `'@scope/pkg@https://…':`, and the workspace's folders. */
function readLockfile(lockfileYaml: string): {
  readonly packages: readonly Locked[];
  readonly folders: ReadonlySet<string>;
} {
  const packages: Locked[] = [];
  const folders = new Set<string>();
  let section = "";
  let isResolution = false;
  for (const line of lockfileYaml.split(/\r?\n/)) {
    if (/^\s*(?:#|$)/.test(line)) continue;
    section = SECTION_RE.exec(line)?.[1] ?? section;
    const [, single, double, plain] = /^  (?:'([^']+)'|"([^"]+)"|(\S+)):(?:\s|$)/.exec(line) ?? [];
    const key = single ?? double ?? plain;
    if (section === "importers" && key !== undefined) folders.add(key);
    if (section !== "packages") continue;
    const at = key?.indexOf("@", 1) ?? -1;
    if (key !== undefined && at > 0)
      packages.push({ pkg: key.slice(0, at), source: key.slice(at + 1), resolution: new Map() });
    // What follows `resolution:` belongs to it until the next key of the package.
    if (/^ {0,4}\S/.test(line)) isResolution = /^ {4}(["']?)resolution\1:/.test(line);
    if (!isResolution) continue;
    // A comment after the value can name another address, and a `#` between quotes starts none.
    const code = line.replaceAll(/('[^']*'|"(?:\\.|[^"\\])*")|\s#.*$/g, "$1");
    for (const [, bare, one, two, value = ""] of code.matchAll(RESOLUTION_RE)) {
      packages.at(-1)?.resolution.set(bare ?? one ?? two ?? "", value);
    }
  }
  return { packages, folders };
}

/** The key of a line and its value: plain, or in quotes, and without a comment. */
const LOCK_LINE_RE = /^\s+(?:'([^']+)'|"([^"]+)"|([^\s'"][^\s]*)):(?:\s+(?:'([^']*)'|"([^"]*)"|([^\s#'"][^#]*)))?/;

/** `lodash: {specifier: latest, version: 4.17.21}`, which pnpm reads and never writes. */
const BRACES_RE =
  /(?:'([^']+)'|"([^"]+)"|([^\s'"{},:][^\s'"{},]*)):\s*\{[^{}]*?\bspecifier["']?:\s*(?:'([^']*)'|"([^"]*)"|([^,}]*))/g;

/**
 * What the catalogs, the overrides and the workspace's packages ask for. `package.json` only says `catalog:`, and pnpm copies the
 * `specifier` behind it here.
 */
export function checkLockfileSpecifiers(lockfileYaml: string): readonly DepViolation[] {
  const violations: DepViolation[] = [];
  const check = (section: string, pkg: string, spec: string): void => {
    if (section === "overrides" ? isBoundedOverride(spec) : isBounded(spec)) return;
    violations.push({
      kind: "exotic-spec",
      pkg,
      detail: `pnpm-lock.yaml: ${section} asks for "${spec}". Use a registry version or a range that ends.`,
    });
  };
  let section = "";
  let pkg = "";
  for (const line of lockfileYaml.split(/\r?\n/)) {
    section = SECTION_RE.exec(line)?.[1] ?? section;
    if (section !== "catalogs" && section !== "importers" && section !== "overrides") continue;
    const inBraces = [...line.matchAll(BRACES_RE)];
    for (const [, one, two, bare, ...specs] of inBraces) {
      check(section, one ?? two ?? bare ?? "", specs.join("").trim());
    }
    if (inBraces.length > 0) continue;
    const [, single, double, plain, ...values]: (string | undefined)[] = LOCK_LINE_RE.exec(line) ?? [];
    const key = single ?? double ?? plain;
    const spec = values.find((value) => value !== undefined)?.trim();
    if (section === "overrides") {
      if (key !== undefined && spec !== undefined) check(section, key, spec);
    } else if (key !== "specifier") {
      pkg = key === undefined || key === "version" ? pkg : key;
    } else if (spec !== undefined) {
      check(section, pkg, spec);
    }
  }
  return violations;
}

/** A registry package is locked by its version. Any other is locked by where it came from. */
export function checkLockfileSources(
  lockfileYaml: string,
  registryHosts: readonly string[] = DEFAULT_REGISTRY_HOSTS,
): readonly DepViolation[] {
  const { packages, folders } = readLockfile(lockfileYaml);
  return packages
    .map(({ pkg, source, resolution }) => {
      // The workspace's own package, which pnpm copies in with `injectWorkspacePackages`, or a Node release.
      if (folders.has(source.replace(/^file:/, "")) || source.startsWith("runtime:")) return { pkg, source: undefined };
      if (!/^\d/.test(source)) return { pkg, source };
      const type = resolution.get("type");
      const outside = resolution.get("repo") ?? resolution.get("directory");
      if (outside !== undefined || type === "git" || type === "directory") return { pkg, source: outside ?? type };
      const tarball = resolution.get("tarball");
      const { protocol, host = "" } = URL.parse(tarball ?? "") ?? {};
      const isForeign = tarball !== undefined && !(protocol === "https:" && registryHosts.includes(host));
      return { pkg, source: isForeign ? tarball : undefined };
    })
    .filter(({ source }) => source !== undefined)
    .map(({ pkg, source = "" }) => ({
      kind: "exotic-spec",
      pkg,
      detail: `pnpm-lock.yaml takes it from "${source}", which is no registry with https. \`pnpm why ${pkg}\` says who asked for it.`,
    }));
}

export function checkLockfileSingletons(
  lockfileYaml: string,
  singletons: readonly string[] = DEFAULT_SINGLETON_PACKAGES,
): readonly DepViolation[] {
  const versionsByPkg = new Map<string, Set<string>>();
  for (const { pkg, source } of readLockfile(lockfileYaml).packages) {
    if (singletons.includes(pkg)) versionsByPkg.set(pkg, (versionsByPkg.get(pkg) ?? new Set()).add(source));
  }

  const violations: DepViolation[] = [];
  for (const [pkg, versions] of versionsByPkg) {
    if (versions.size > 1) {
      const sorted = [...versions].toSorted();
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
  const pkgJson: unknown = JSON.parse(readFileSync(pkgPath, "utf8"));
  const lockYaml = readFileSync(lockPath, "utf8");

  const violations = [
    ...checkPackageJsonDeps(pkgJson),
    ...checkLockfileSpecifiers(lockYaml),
    ...checkLockfileSources(lockYaml),
    ...checkLockfileSingletons(lockYaml),
  ];
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`${v.kind}: ${v.pkg} — ${v.detail}`);
    }
    process.exit(1);
  }
}

if (import.meta.main) {
  runCli();
}
