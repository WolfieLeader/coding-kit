import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

export type PackageManifest = {
  readonly name?: string;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
};

/** What each catalog asks for, by the catalog's name and then the package's. */
export type Catalogs = Readonly<Record<string, Readonly<Record<string, string>>>>;

export type ParsedSemver = {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly hasMinor: boolean;
  readonly hasPatch: boolean;
  readonly prerelease?: string;
};

export type SemverTuple = readonly [number, number, number];

const ANCHORED_SEMVER_RE = /^v?(\d+)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseSemver(raw: string): ParsedSemver | undefined {
  const match = ANCHORED_SEMVER_RE.exec(raw.trim());
  if (match?.[1] === undefined) {
    return undefined;
  }
  const minorRaw = match[2];
  const patchRaw = match[3];
  const minorIsWildcard = minorRaw === undefined || /^[xX*]$/.test(minorRaw);
  const patchIsWildcard = patchRaw === undefined || /^[xX*]$/.test(patchRaw);

  return {
    major: Number(match[1]),
    minor: minorIsWildcard ? 0 : Number(minorRaw),
    patch: patchIsWildcard ? 0 : Number(patchRaw),
    hasMinor: !minorIsWildcard,
    hasPatch: !patchIsWildcard,
    ...(match[4] !== undefined ? { prerelease: match[4] } : {}),
  };
}

function comparePrerelease(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0;
  // A release version is always greater than a prerelease of the same core tuple.
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  const pa = a.split(".");
  const pb = b.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const sa = pa[i];
    const sb = pb[i];
    if (sa === undefined) return -1;
    if (sb === undefined) return 1;
    const na = /^\d+$/.test(sa) ? Number(sa) : undefined;
    const nb = /^\d+$/.test(sb) ? Number(sb) : undefined;
    if (na !== undefined && nb !== undefined) {
      if (na !== nb) return na - nb;
    } else if (na !== undefined) {
      return -1;
    } else if (nb !== undefined) {
      return 1;
    } else if (sa !== sb) {
      return sa < sb ? -1 : 1;
    }
  }
  return 0;
}

function compareParsedSemver(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  return comparePrerelease(a.prerelease, b.prerelease);
}

function toParsed(input: SemverTuple | ParsedSemver): ParsedSemver {
  if ("length" in input) {
    return { major: input[0], minor: input[1], patch: input[2], hasMinor: true, hasPatch: true };
  }
  return input;
}

function extractComparatorTarget(comp: string): ParsedSemver | undefined {
  const trimmed = comp.trim();
  if (trimmed === "*" || trimmed === "x" || trimmed === "X" || trimmed === "") {
    return undefined;
  }
  const stripped = trimmed.replace(/^(?:>=|<=|>|<|\^|~|=)/, "");
  return parseSemver(stripped);
}

/** The first version after everything that `1`, `1.x` or `1.2` stands for; none after an exact version. */
function endOfXRange({ major, minor, hasMinor, hasPatch }: ParsedSemver): SemverTuple | undefined {
  if (!hasMinor) return [major + 1, 0, 0];
  return hasPatch ? undefined : [major, minor + 1, 0];
}

/** The first version that `^` leaves out: the next one that may break. */
function endOfCaret({ major, minor, patch, hasMinor, hasPatch }: ParsedSemver): SemverTuple {
  if (major > 0 || !hasMinor) return [major + 1, 0, 0];
  return minor > 0 || !hasPatch ? [0, minor + 1, 0] : [0, 0, patch + 1];
}

/**
 * Evaluate whether a concrete version satisfies a single npm comparator
 * (`>=`, `>`, `<=`, `<`, `^`, `~`, `=`, x-range, or exact).
 */
export function satisfiesComparator(version: ParsedSemver, comp: string): boolean {
  const [, operator = "", rest = ""] = /^(>=|<=|[<>^~=])?(.*)$/.exec(comp.trim()) ?? [];
  if (operator === "" && ["", "*", "x", "X"].includes(rest)) return true;
  const target = parseSemver(rest);
  if (target === undefined) return false;

  const order = compareParsedSemver(version, target);
  const isBelow = (end: SemverTuple): boolean =>
    compareParsedSemver(toParsed([version.major, version.minor, version.patch]), toParsed(end)) < 0;
  const end = endOfXRange(target);
  switch (operator) {
    case ">=":
      return order >= 0;
    case "<":
      // `<2` leaves out 2.0.0-alpha.1 too, and `<2.0.0` doesn't: https://github.com/npm/node-semver#x-ranges-12x-1x-12-
      return end === undefined ? order < 0 : isBelow([target.major, target.minor, 0]);
    case ">":
      return end === undefined ? order > 0 : !isBelow(end);
    case "<=":
      return end === undefined ? order <= 0 : isBelow(end);
    case "^":
      return order >= 0 && isBelow(endOfCaret(target));
    case "~":
      return order >= 0 && isBelow(target.hasMinor ? [target.major, target.minor + 1, 0] : [target.major + 1, 0, 0]);
    default:
      return end === undefined ? order === 0 : !isBelow([target.major, target.minor, 0]) && isBelow(end);
  }
}

/**
 * Per npm `node-semver` semantics, a prerelease version ONLY matches a comparator set if at
 * least one comparator in that set specifies a prerelease on the exact same `[major, minor, patch]`.
 */
function prereleaseAllowedBySet(version: ParsedSemver, comparators: readonly string[]): boolean {
  if (version.prerelease === undefined) {
    return true;
  }
  return comparators.some((comp) => {
    const target = extractComparatorTarget(comp);
    return (
      target !== undefined &&
      target.prerelease !== undefined &&
      target.major === version.major &&
      target.minor === version.minor &&
      target.patch === version.patch
    );
  });
}

/**
 * Check whether `version` satisfies an npm semver range (supporting `||`, hyphen ranges
 * `a - b`, operator whitespace `>= 1.0.0`, x-ranges `18.x`, partial `>` bounds, and
 * strict npm prerelease opt-in rules).
 */
export function satisfiesRange(version: SemverTuple | string, range: string): boolean {
  const parsedVersion = typeof version === "string" ? parseSemver(version) : toParsed(version);
  if (parsedVersion === undefined) {
    return false;
  }
  const alternatives = range
    .split("||")
    .map((part) => part.trim())
    .filter(Boolean);
  if (alternatives.length === 0) {
    return false;
  }
  return alternatives.some((alt) => {
    // Expand npm hyphen ranges: `1.2.3 - 2.3.4` => `>=1.2.3 <=2.3.4`.
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(alt);
    if (hyphen?.[1] !== undefined && hyphen[2] !== undefined) {
      const comps = [`>=${hyphen[1]}`, `<=${hyphen[2]}`];
      return (
        prereleaseAllowedBySet(parsedVersion, comps) && comps.every((comp) => satisfiesComparator(parsedVersion, comp))
      );
    }
    // Collapse operator whitespace (`>= 18.0.0` => `>=18.0.0`) before splitting on spaces.
    const normalized = alt.replace(/([<>]=?|[~^=])\s+/g, "$1");
    const comparators = normalized.split(/\s+/).filter(Boolean);
    return (
      prereleaseAllowedBySet(parsedVersion, comparators) &&
      comparators.every((comp) => satisfiesComparator(parsedVersion, comp))
    );
  });
}

/**
 * Extract resolved concrete package versions for a workspace importer from `pnpm-lock.yaml`
 * (e.g. `kits/typescript/coding-kit` or `.`) so `catalog:` and caret ranges are checked against the
 * actual locked version installed in `node_modules`.
 */
export function parsePnpmLockResolvedVersions(lockfileContent: string, importerKey: string): Record<string, string> {
  const resolved: Record<string, string> = {};
  const lines = lockfileContent.split("\n");
  let inImporters = false;
  let inTargetImporter = false;
  let inDepSection = false;
  let currentPkg: string | undefined;

  for (const line of lines) {
    // pnpm v12+ lockfiles can contain multiple YAML documents (`---`): document 1 locks
    // `packageManagerDependencies` and document 2 holds the workspace `importers:`.
    // Reset state on any top-level key or document separator rather than breaking early.
    if (/^importers:\s*$/.test(line)) {
      inImporters = true;
      inTargetImporter = false;
      inDepSection = false;
      currentPkg = undefined;
      continue;
    }
    if (inImporters && /^\S/.test(line)) {
      inImporters = false;
      inTargetImporter = false;
      inDepSection = false;
      currentPkg = undefined;
      continue;
    }
    if (!inImporters) continue;

    const importerMatch = /^  (['"]?)([^\s:'"]+)\1:\s*$/.exec(line);
    if (importerMatch?.[2] !== undefined) {
      inTargetImporter = importerMatch[2] === importerKey;
      inDepSection = false;
      currentPkg = undefined;
      continue;
    }
    if (!inTargetImporter) continue;

    const sectionMatch = /^    (dependencies|devDependencies|optionalDependencies):\s*$/.exec(line);
    if (sectionMatch !== null) {
      inDepSection = true;
      currentPkg = undefined;
      continue;
    }
    if (/^    \S/.test(line)) {
      inDepSection = false;
      currentPkg = undefined;
      continue;
    }
    if (!inDepSection) continue;

    const pkgMatch = /^      (['"]?)([^\s:'"]+)\1:\s*$/.exec(line);
    if (pkgMatch?.[2] !== undefined) {
      currentPkg = pkgMatch[2];
      continue;
    }
    const verMatch = /^        version:\s*['"]?([^'"\s(]+)/.exec(line);
    if (currentPkg !== undefined && verMatch?.[1] !== undefined) {
      resolved[currentPkg] = verMatch[1];
    }
  }
  return resolved;
}

/** What each catalog in `pnpm-lock.yaml` asks for. */
export function parsePnpmLockCatalogs(lockfileContent: string): Catalogs {
  const catalogs: Record<string, Record<string, string>> = {};
  let isInside = false;
  let catalog = "";
  let pkg = "";
  for (const line of lockfileContent.split("\n")) {
    if (/^\S/.test(line)) isInside = line.startsWith("catalogs:");
    if (!isInside) continue;
    catalog = /^  (['"]?)([^\s'"]+)\1:\s*$/.exec(line)?.[2] ?? catalog;
    pkg = /^    (['"]?)([^\s'"]+)\1:\s*$/.exec(line)?.[2] ?? pkg;
    const [, spec] = line.split(/^ {6}specifier:/);
    if (spec !== undefined) (catalogs[catalog] ??= {})[pkg] = spec.trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  return catalogs;
}

/** The range that npm gets: pnpm puts the version in for `workspace:^`, and what the catalog says for `catalog:`. */
function publishedRange(pkg: string, range: string, catalogs: Catalogs): string | undefined {
  if (range.startsWith("catalog:")) return catalogs[range.slice("catalog:".length) || "default"]?.[pkg];
  return range.replace(/^workspace:/, "");
}

/**
 * Ensure every `peerDependencies` range is satisfied by the package's resolved (locked) or
 * declared `devDependencies` / `dependencies` version so published peer ranges never drift
 * from what tests actually run.
 */
export function checkPeerRanges(
  manifest: PackageManifest,
  resolvedVersions: Readonly<Record<string, string>> = {},
  catalogs: Catalogs = {},
): readonly string[] {
  const violations: string[] = [];
  const peers = manifest.peerDependencies ?? {};
  const installed = {
    ...manifest.optionalDependencies,
    ...manifest.dependencies,
    ...manifest.devDependencies,
  };

  for (const [pkg, declared] of Object.entries(peers)) {
    const peerRange = publishedRange(pkg, declared, catalogs);
    if (peerRange === undefined) {
      violations.push(`peerDependency "${pkg}": no catalog in pnpm-lock.yaml has it for "${declared}"`);
      continue;
    }
    const devSpec = installed[pkg];
    if (devSpec === undefined) {
      violations.push(
        `peerDependency "${pkg}": "${peerRange}" has no matching devDependency/dependency to test against`,
      );
      continue;
    }

    // `workspace:^` becomes the version that is there, whichever it is.
    if (/^workspace:[\^~*]?$/.test(declared)) continue;
    const lockedVersion = resolvedVersions[pkg];
    if (lockedVersion !== undefined) {
      if (lockedVersion.startsWith("link:")) {
        continue;
      }
      if (!satisfiesRange(lockedVersion, peerRange)) {
        violations.push(
          `peerDependency "${pkg}": "${peerRange}" does not match locked installed version "${lockedVersion}" (declared "${devSpec}")`,
        );
      }
      continue;
    }

    if (devSpec.startsWith("workspace:") || devSpec.startsWith("catalog:")) {
      violations.push(
        `peerDependency "${pkg}": "${peerRange}" uses "${devSpec}" without a resolved version from pnpm-lock.yaml`,
      );
      continue;
    }
    const cleanedDev = devSpec
      .trim()
      .replace(/^[~^=]/, "")
      .trim();
    const version = parseSemver(cleanedDev);
    if (version === undefined) {
      violations.push(`peerDependency "${pkg}" cannot be verified against non-semver devDependency "${devSpec}"`);
      continue;
    }
    if (!satisfiesRange(cleanedDev, peerRange)) {
      violations.push(`peerDependency "${pkg}": "${peerRange}" does not match installed devDependency "${devSpec}"`);
    }
  }

  return violations;
}

/** The version of a package of the workspace, for the `link:../core` that the lockfile has in its place. */
function linkedVersion(version: string, importerDir: string): string {
  if (!version.startsWith("link:")) return version;
  const file = path.resolve(importerDir, version.slice("link:".length), "package.json");
  const manifest: unknown = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const own: unknown = typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, "version") : undefined;
  return typeof own === "string" ? own : version;
}

function findLockfile(startDir: string): { readonly lockPath: string; readonly importerKey: string } | undefined {
  let dir = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = path.join(dir, "pnpm-lock.yaml");
    if (existsSync(candidate)) {
      const rel = path.relative(dir, path.resolve(startDir)).split(path.sep).join("/");
      return { lockPath: candidate, importerKey: rel.length === 0 ? "." : rel };
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** The entries of one section of a `package.json` whose value is text. */
function readSection(manifest: unknown, name: string): Record<string, string> {
  const section: unknown = typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, name) : undefined;
  if (typeof section !== "object" || section === null) return {};
  return Object.fromEntries(
    Object.entries<unknown>({ ...section }).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

function parseManifest(text: string): PackageManifest {
  const manifest: unknown = JSON.parse(text);
  return {
    dependencies: readSection(manifest, "dependencies"),
    devDependencies: readSection(manifest, "devDependencies"),
    peerDependencies: readSection(manifest, "peerDependencies"),
    optionalDependencies: readSection(manifest, "optionalDependencies"),
  };
}

function main(): void {
  const target = process.argv[2] ?? "package.json";
  const manifest = parseManifest(readFileSync(target, "utf8"));
  const dir = path.dirname(path.resolve(target));
  const lockInfo = findLockfile(dir);
  const lock = lockInfo === undefined ? "" : readFileSync(lockInfo.lockPath, "utf8");
  const resolved = Object.fromEntries(
    Object.entries(parsePnpmLockResolvedVersions(lock, lockInfo?.importerKey ?? ".")).map(([pkg, version]) => [
      pkg,
      linkedVersion(version, dir),
    ]),
  );
  const violations = checkPeerRanges(manifest, resolved, parsePnpmLockCatalogs(lock));
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`peer-ranges: ${v}`);
    }
    process.exit(1);
  }
  console.log(`peer-ranges ok (${target})`);
}

if (import.meta.main) {
  main();
}
