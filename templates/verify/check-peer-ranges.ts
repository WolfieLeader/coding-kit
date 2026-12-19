import { readFileSync } from "node:fs";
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
    return target !== undefined && compareParsedSemver(version, target) > 0;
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
 * Check whether `version` satisfies an npm semver range (supporting `||`, hyphen ranges
 * `a - b`, operator whitespace `>= 1.0.0`, x-ranges `18.x`, and prerelease comparisons).
 */
export function satisfiesRange(version: SemverTuple | string, range: string): boolean {
  const parsedVersion = typeof version === "string" ? parseSemver(version) : toParsed(version);
  if (parsedVersion === undefined) {
    return false;
  }
  const alternatives = range.split("||").map((part) => part.trim()).filter(Boolean);
  if (alternatives.length === 0) {
    return false;
  }
  return alternatives.some((alt) => {
    // Expand npm hyphen ranges: `1.2.3 - 2.3.4` => `>=1.2.3 <=2.3.4`.
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(alt);
    if (hyphen?.[1] !== undefined && hyphen[2] !== undefined) {
      return (
        satisfiesComparator(parsedVersion, `>=${hyphen[1]}`) &&
        satisfiesComparator(parsedVersion, `<=${hyphen[2]}`)
      );
    }
    // Collapse operator whitespace (`>= 18.0.0` => `>=18.0.0`) before splitting on spaces.
    const normalized = alt.replace(/([<>]=?|[~^=])\s+/g, "$1");
    const comparators = normalized.split(/\s+/).filter(Boolean);
    return comparators.every((comp) => satisfiesComparator(parsedVersion, comp));
  });
}

/**
 * Ensure every `peerDependencies` range is satisfied by the package's own `devDependencies`
 * (or `dependencies`) version so published peer ranges never drift from what tests actually run.
 */
export function checkPeerRanges(manifest: PackageManifest): readonly string[] {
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
    if (devSpec.startsWith("workspace:") || devSpec.startsWith("catalog:")) {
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

function main(): void {
  const target = process.argv[2] ?? "package.json";
  const manifest = JSON.parse(readFileSync(target, "utf8")) as PackageManifest;
  const violations = checkPeerRanges(manifest);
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
