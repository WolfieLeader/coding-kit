import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export type PackageManifest = {
  readonly name?: string;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
};

export type ParsedSemver = {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly hasMinor: boolean;
  readonly hasPatch: boolean;
  readonly prerelease?: string;
};

export type SemverTuple = readonly [number, number, number];

const ANCHORED_SEMVER_RE =
  /^v?(\d+)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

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

export function parseBaseSemver(raw: string): SemverTuple | undefined {
  const stripped = raw.trim().replace(/^[~^=]/, "").trim();
  const parsed = parseSemver(stripped);
  if (parsed === undefined) return undefined;
  return [parsed.major, parsed.minor, parsed.patch];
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
  if (Array.isArray(input)) {
    return { major: input[0], minor: input[1], patch: input[2], hasMinor: true, hasPatch: true };
  }
  return input as ParsedSemver;
}

function extractComparatorTarget(comp: string): ParsedSemver | undefined {
  const trimmed = comp.trim();
  if (trimmed === "*" || trimmed === "x" || trimmed === "X" || trimmed === "") {
    return undefined;
  }
  const stripped = trimmed.replace(/^(?:>=|<=|>|<|\^|~|=)/, "");
  return parseSemver(stripped);
}

/**
 * Evaluate whether a concrete version satisfies a single npm comparator
 * (`>=`, `>`, `<=`, `<`, `^`, `~`, `=`, x-range, or exact).
 */
function satisfiesComparator(version: ParsedSemver, comp: string): boolean {
  const trimmed = comp.trim();
  if (trimmed === "*" || trimmed === "x" || trimmed === "X" || trimmed === "") {
    return true;
  }
  if (trimmed.startsWith(">=")) {
    const target = parseSemver(trimmed.slice(2));
    return target !== undefined && compareParsedSemver(version, target) >= 0;
  }
  if (trimmed.startsWith("<=")) {
    const target = parseSemver(trimmed.slice(2));
    if (target === undefined) return false;
    if (!target.hasMinor) return version.major <= target.major;
    if (!target.hasPatch) {
      return version.major < target.major || (version.major === target.major && version.minor <= target.minor);
    }
    return compareParsedSemver(version, target) <= 0;
  }
  if (trimmed.startsWith(">")) {
    const target = parseSemver(trimmed.slice(1));
    if (target === undefined) return false;
    // Per npm node-semver: `>1` means `>=2.0.0`, and `>1.2` means `>=1.3.0`.
    if (!target.hasMinor) {
      return version.major >= target.major + 1;
    }
    if (!target.hasPatch) {
      return version.major > target.major || (version.major === target.major && version.minor >= target.minor + 1);
    }
    return compareParsedSemver(version, target) > 0;
  }
  if (trimmed.startsWith("<")) {
    const target = parseSemver(trimmed.slice(1));
    return target !== undefined && compareParsedSemver(version, target) < 0;
  }
  if (trimmed.startsWith("^")) {
    const target = parseSemver(trimmed.slice(1));
    if (target === undefined || compareParsedSemver(version, target) < 0) return false;
    if (target.major > 0 || !target.hasMinor) return version.major === target.major;
    if (target.minor > 0 || !target.hasPatch) {
      return version.major === 0 && version.minor === target.minor;
    }
    return version.major === 0 && version.minor === 0 && version.patch === target.patch;
  }
  if (trimmed.startsWith("~")) {
    const target = parseSemver(trimmed.slice(1));
    if (target === undefined || compareParsedSemver(version, target) < 0) return false;
    if (!target.hasMinor) return version.major === target.major;
    return version.major === target.major && version.minor === target.minor;
  }
  const target = parseSemver(trimmed.startsWith("=") ? trimmed.slice(1) : trimmed);
  if (target === undefined) return false;
  if (!target.hasMinor) return version.major === target.major;
  if (!target.hasPatch) return version.major === target.major && version.minor === target.minor;
  return compareParsedSemver(version, target) === 0;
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
        prereleaseAllowedBySet(parsedVersion, comps) &&
        comps.every((comp) => satisfiesComparator(parsedVersion, comp))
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
export function parsePnpmLockResolvedVersions(
  lockfileContent: string,
  importerKey: string,
): Record<string, string> {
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

/**
 * Ensure every `peerDependencies` range is satisfied by the package's resolved (locked) or
 * declared `devDependencies` / `dependencies` version so published peer ranges never drift
 * from what tests actually run.
 */
export function checkPeerRanges(
  manifest: PackageManifest,
  resolvedVersions: Readonly<Record<string, string>> = {},
): readonly string[] {
  const violations: string[] = [];
  const peers = manifest.peerDependencies ?? {};
  const installed = {
    ...(manifest.dependencies ?? {}),
    ...(manifest.devDependencies ?? {}),
  };

  for (const [pkg, peerRange] of Object.entries(peers)) {
    const devSpec = installed[pkg];
    if (devSpec === undefined) {
      violations.push(
        `peerDependency "${pkg}": "${peerRange}" has no matching devDependency/dependency to test against`,
      );
      continue;
    }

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
    const cleanedDev = devSpec.trim().replace(/^[~^=]/, "").trim();
    const version = parseSemver(cleanedDev);
    if (version === undefined) {
      violations.push(
        `peerDependency "${pkg}" cannot be verified against non-semver devDependency "${devSpec}"`,
      );
      continue;
    }
    if (!satisfiesRange(cleanedDev, peerRange)) {
      violations.push(
        `peerDependency "${pkg}": "${peerRange}" does not match installed devDependency "${devSpec}"`,
      );
    }
  }

  return violations;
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

function main(): void {
  const target = process.argv[2] ?? "package.json";
  const manifest = JSON.parse(readFileSync(target, "utf8")) as PackageManifest;
  const lockInfo = findLockfile(path.dirname(path.resolve(target)));
  const resolved =
    lockInfo !== undefined
      ? parsePnpmLockResolvedVersions(readFileSync(lockInfo.lockPath, "utf8"), lockInfo.importerKey)
      : {};
  const violations = checkPeerRanges(manifest, resolved);
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`peer-ranges: ${v}`);
    }
    process.exit(1);
  }
  console.log(`peer-ranges ok (${target})`);
}

const invoked = process.argv[1];
if (invoked !== undefined && path.resolve(invoked) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
