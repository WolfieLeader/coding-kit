/**
 * Pure manifest validation and attack-sample detection evaluator.
 *
 * Enforces the `bench.md` discipline:
 * 1. If a previously-caught attack stops being reported by its expected rule(s), evaluation FAILS.
 * 2. If a previously-missed or runtime-only attack starts being reported by a security/kit rule,
 *    evaluation FAILS until `manifest.json` and the generated OWASP tables are updated.
 */
import type { Language } from "../cases.ts";

export const OWASP_CATEGORIES = ["A01", "A02", "A03", "A04", "A05", "A06", "A07", "A08", "A09", "A10"] as const;
export type OwaspCategory = (typeof OWASP_CATEGORIES)[number];

export const OWASP_TITLES: Readonly<Record<OwaspCategory, string>> = {
  A01: "A01 Broken Access Control",
  A02: "A02 Security Misconfiguration",
  A03: "A03 Software Supply Chain Failures",
  A04: "A04 Cryptographic Failures",
  A05: "A05 Injection",
  A06: "A06 Insecure Design",
  A07: "A07 Authentication Failures",
  A08: "A08 Software or Data Integrity Failures",
  A09: "A09 Security Logging and Alerting Failures",
  A10: "A10 Mishandling of Exceptional Conditions",
};

export type DetectionStatus = "caught" | "missed" | "runtime-only";

export type LanguageExpectation = {
  readonly status: DetectionStatus;
  /** Rules that MUST report this sample when `status === "caught"`. Empty otherwise. */
  readonly rules: readonly string[];
  /** Copyable runtime test template path (relative to repo root) when `status === "runtime-only"`. */
  readonly template?: string;
  /** Rules that fire on an unrelated aspect of this snippet (not the attack itself); requires `note`. */
  readonly unrelatedRules?: readonly string[];
  readonly note?: string;
};

export type AttackEntry = {
  readonly id: string;
  readonly owasp: OwaspCategory;
  readonly title: string;
  readonly languages: Readonly<Partial<Record<Language, LanguageExpectation>>>;
};

export type SupplyChainEntry = {
  readonly checks: readonly string[];
  readonly note: string;
};

export type AttackManifest = {
  readonly version: 1;
  readonly supplyChain: Readonly<Record<Language, SupplyChainEntry>>;
  readonly attacks: readonly AttackEntry[];
};

/**
 * Non-security style/hygiene rules that may fire on minimal attack snippets (for example, unexported
 * helper functions or missing type annotations) without catching the attack itself.
 * NEVER list a security rule, kit analyzer, Opengrep rule, gosec rule, or Betterleaks rule here.
 */
export const NON_SECURITY_NOISE_RULES: Readonly<Record<Language, ReadonlySet<string>>> = {
  TypeScript: new Set([
    "no-unused-vars",
    "no-empty-function",
    "explicit-function-return-type",
    "explicit-module-boundary-types",
    "consistent-type-imports",
    "prefer-const",
    "no-undef",
  ]),
  Go: new Set([
    "unused",
    "errcheck",
    "wrapcheck",
    "varnamelen",
    "revive",
    "godoclint",
    "gocognit",
    "perfsprint",
    "modernize",
    "unparam",
    "depguard",
    "gofumpt",
    "goimports",
    "rowserrcheck",
  ]),
  Python: new Set([
    "F401",
    "F841",
    "ARG001",
    "ARG002",
    "ANN001",
    "ANN201",
    "B008",
    "D100",
    "D103",
    "INP001",
    "E501",
    "TID251",
    "TC001",
    "TC002",
    "TC003",
    "FAST001",
    "FAST002",
  ]),
  Rust: new Set([
    "dead_code",
    "unused_variables",
    "unused_imports",
    "clippy::missing_errors_doc",
    "clippy::missing_panics_doc",
    "clippy::must_use_candidate",
    "clippy::needless_pass_by_value",
    "clippy::redundant_else",
    "clippy::unused_async",
    "clippy::uninlined_format_args",
    "clippy::useless_format",
    "clippy::map_unwrap_or",
    "clippy::redundant_closure_for_method_calls",
  ]),
  Blood: new Set(["unused_variable", "unused_binding", "dead_code", "naming", "bool_param_flag"]),
};

export type EvaluationIssue = {
  readonly attackId: string;
  readonly language: Language;
  readonly kind: "dropped-detection" | "unexpected-detection" | "compile-error";
  readonly message: string;
};

/** Validates manifest structure, OWASP categories, uniqueness, and sample coverage parity. */
export function validateManifest(
  manifest: AttackManifest,
  availableSamples: ReadonlyMap<string, ReadonlyMap<Language, unknown>>,
): string[] {
  const errors: string[] = [];
  if (manifest.version !== 1) {
    errors.push(`Unsupported manifest version: ${String(manifest.version)}`);
  }

  const seen = new Set<string>();
  const validOwasp = new Set<string>(OWASP_CATEGORIES);
  for (const attack of manifest.attacks) {
    if (seen.has(attack.id)) {
      errors.push(`Duplicate attack id "${attack.id}" in manifest`);
    }
    seen.add(attack.id);
    if (!validOwasp.has(attack.owasp)) {
      errors.push(`Attack "${attack.id}" has invalid OWASP category "${attack.owasp}"`);
    }
    const sampleLangs = availableSamples.get(attack.id);
    if (sampleLangs === undefined) {
      errors.push(`Attack "${attack.id}" in manifest has no code samples`);
      continue;
    }
    for (const [lang, exp] of Object.entries(attack.languages) as [Language, LanguageExpectation][]) {
      if (!sampleLangs.has(lang)) {
        errors.push(`Attack "${attack.id}" declares expectation for ${lang}, but no ${lang} sample exists`);
      }
      if (exp.status === "caught" && exp.rules.length === 0) {
        errors.push(`Attack "${attack.id}" (${lang}) is "caught" but lists no expected rules`);
      }
      if (exp.status !== "caught" && exp.rules.length > 0) {
        errors.push(`Attack "${attack.id}" (${lang}) is "${exp.status}" and must not list expected rules`);
      }
      if (exp.status === "runtime-only" && (exp.template === undefined || exp.template.trim() === "")) {
        errors.push(`Attack "${attack.id}" (${lang}) is "runtime-only" and must name its runtime test template`);
      }
      if (
        exp.unrelatedRules !== undefined &&
        exp.unrelatedRules.length > 0 &&
        (exp.note === undefined || exp.note.trim() === "")
      ) {
        errors.push(`Attack "${attack.id}" (${lang}) lists unrelatedRules without a note explaining why`);
      }
    }
    for (const lang of sampleLangs.keys()) {
      if (attack.languages[lang] === undefined) {
        errors.push(`Attack "${attack.id}" has a ${lang} sample, but manifest.json omits ${lang}`);
      }
    }
  }

  for (const sampleId of availableSamples.keys()) {
    if (!seen.has(sampleId)) {
      errors.push(`Sample "${sampleId}" exists in samples markdown but is missing from manifest.json`);
    }
  }

  return errors;
}

/**
 * Evaluates actual tool reports against a single `(attack, language)` expectation.
 * Returns any regression (missing expected rule) or unrecorded improvement (unexpected security rule).
 */
export function evaluateSample(
  attackId: string,
  language: Language,
  expectation: LanguageExpectation,
  reportedRules: ReadonlySet<string>,
): EvaluationIssue[] {
  const issues: EvaluationIssue[] = [];

  // A Blood sample that wasn't expected to fail compilation must compile cleanly.
  if (language === "Blood" && reportedRules.has("blood check") && !expectation.rules.includes("blood check")) {
    issues.push({
      attackId,
      language,
      kind: "compile-error",
      message: `Blood sample "${attackId}" failed to compile (blood check)`,
    });
    return issues;
  }

  if (expectation.status === "caught") {
    const missing = expectation.rules.filter((rule) => !reportedRules.has(rule));
    if (missing.length > 0) {
      const actual = reportedRules.size === 0 ? "nothing" : [...reportedRules].toSorted().join(", ");
      issues.push({
        attackId,
        language,
        kind: "dropped-detection",
        message: `expected ${missing.map((r) => `\`${r}\``).join(", ")} to report "${attackId}" (${language}), but got: ${actual}`,
      });
    }
    return issues;
  }

  // `missed` or `runtime-only`: fail if a non-noise security/kit rule now catches this sample!
  const noise = NON_SECURITY_NOISE_RULES[language];
  const unrelated = new Set(expectation.unrelatedRules ?? []);
  const unexpected = [...reportedRules].filter((rule) => !noise.has(rule) && !unrelated.has(rule)).toSorted();
  if (unexpected.length > 0) {
    issues.push({
      attackId,
      language,
      kind: "unexpected-detection",
      message: `"${attackId}" (${language}) is marked "${expectation.status}", but is now reported by ${unexpected.map((r) => `\`${r}\``).join(", ")}; update manifest.json and regenerate OWASP tables`,
    });
  }
  return issues;
}

/** Evaluates all attacks for the selected languages against reported rules keyed by `${language}:${attackId}`. */
export function evaluateAll(
  manifest: AttackManifest,
  languages: readonly Language[],
  reportsByKey: ReadonlyMap<string, ReadonlySet<string>>,
  onlyAttacks?: ReadonlySet<string>,
): EvaluationIssue[] {
  const issues: EvaluationIssue[] = [];
  for (const attack of manifest.attacks) {
    if (onlyAttacks !== undefined && onlyAttacks.size > 0 && !onlyAttacks.has(attack.id)) continue;
    for (const language of languages) {
      const expectation = attack.languages[language];
      if (expectation === undefined) continue;
      const reported = reportsByKey.get(`${language}:${attack.id}`) ?? new Set<string>();
      issues.push(...evaluateSample(attack.id, language, expectation, reported));
    }
  }
  return issues;
}
