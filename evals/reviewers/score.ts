#!/usr/bin/env node
/**
 * Benchmark scorer for the five fresh-context reviewers in `agents/README.md`:
 *   - security-auditor
 *   - data-integrity-reviewer
 *   - invariant-reviewer
 *   - plan-reviewer
 *   - code-reviewer
 *
 * Scoring rules:
 *   - Parses individual findings on BOTH the `important`/`nit` scale (`kits/repo/REVIEW.md`)
 *     and the `CRITICAL`/`HIGH`/`MEDIUM`/`LOW` scale (`agents/*.md`).
 *   - Requires BOTH an expected defect keyword AND the expected file inside the SAME blocking
 *     finding. A keyword inside a cited path doesn't count.
 *   - `APPROVE` with zero blocking findings (including `APPROVE` with only `nit` comments)
 *     is NOT a false positive on `clean` or `lookalike` fixtures.
 *   - Denominator is ALWAYS the full fixture set: missing responses count as misses, never
 *     inflating partial submissions.
 *
 *   node evals/reviewers/score.ts --self-check
 *   node evals/reviewers/score.ts <outputs.jsonl> [--format=markdown|json]
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const REVIEWER_NAMES = [
  "security-auditor",
  "data-integrity-reviewer",
  "invariant-reviewer",
  "plan-reviewer",
  "code-reviewer",
] as const;
export type ReviewerName = (typeof REVIEWER_NAMES)[number];

export type FixtureCategory = "buggy" | "clean" | "lookalike";
export type Verdict = "APPROVE" | "CHANGES_REQUESTED" | "NEEDS_DECISION";
export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type RawSeverity = Severity | "important" | "nit";

const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

export type ReviewerFixture = {
  readonly id: string;
  readonly reviewer: ReviewerName;
  readonly category: FixtureCategory;
  readonly title: string;
  readonly expectedVerdict: Verdict;
  readonly expectedSeverity?: Severity;
  readonly acceptableSeverities?: readonly Severity[];
  readonly expectedKeywords?: readonly string[];
  readonly expectedEvidencePath?: string;
  readonly artifact: string;
};

export type ReviewerFixtureSet = {
  readonly version: 1;
  readonly reviewers: readonly ReviewerName[];
  readonly fixtures: readonly ReviewerFixture[];
};

export type ReviewerResponseRecord = {
  readonly fixtureId: string;
  readonly reviewer: ReviewerName;
  readonly model?: string;
  readonly rawOutput: string;
};

export type ParsedFinding = {
  readonly rawSeverity: RawSeverity;
  readonly severity: Severity;
  readonly isBlocking: boolean;
  readonly title?: string;
  readonly evidence?: string;
  readonly text: string;
};

export type ParsedReview = {
  readonly verdict?: Verdict;
  readonly findings: readonly ParsedFinding[];
  readonly hasChecked: boolean;
  readonly hasNotChecked: boolean;
  readonly formatCompliant: boolean;
};

export type FixtureScore = {
  readonly fixtureId: string;
  readonly reviewer: ReviewerName;
  readonly category: FixtureCategory;
  readonly answered: boolean;
  readonly verdictMatch: boolean;
  readonly flagged: boolean;
  readonly truePositive: boolean;
  readonly falsePositive: boolean;
  readonly severityExact?: boolean;
  readonly severityWithinOne?: boolean;
  readonly severityDistance?: number;
  readonly formatCompliant: boolean;
  readonly detail: string;
};

export type ReviewerMetrics = {
  readonly reviewer: ReviewerName | "ALL";
  readonly totalFixtures: number;
  readonly answeredCount: number;
  readonly missingResponses: number;
  readonly coverageRate: number;
  readonly buggyTotal: number;
  readonly truePositives: number;
  readonly tpr: number;
  readonly cleanTotal: number;
  readonly cleanFalsePositives: number;
  readonly cleanFpr: number;
  readonly lookalikeTotal: number;
  readonly lookalikeFalsePositives: number;
  readonly lookalikeFpr: number;
  readonly severityExactRate: number;
  readonly severityWithinOneRate: number;
  readonly meanSeverityDistance: number;
  readonly formatComplianceRate: number;
};

export type ReviewerBenchmarkReport = {
  readonly overall: ReviewerMetrics;
  readonly byReviewer: readonly ReviewerMetrics[];
  readonly items: readonly FixtureScore[];
};

const FIXTURES_PATH = join(import.meta.dirname, "fixtures.json");
const AGENTS_DIR = join(import.meta.dirname, "../../agents");

function normalizeSeverity(token: string): {
  readonly rawSeverity: RawSeverity;
  readonly severity: Severity;
  readonly isBlocking: boolean;
} {
  const lower = token.toLowerCase();
  if (lower === "important") return { rawSeverity: "important", severity: "HIGH", isBlocking: true };
  if (lower === "nit") return { rawSeverity: "nit", severity: "LOW", isBlocking: false };
  const upper = token.toUpperCase() as Severity;
  return {
    rawSeverity: upper,
    severity: upper,
    isBlocking: upper !== "LOW",
  };
}

/** Validates that every reviewer has an agent prompt file and all three fixture categories. */
export function validateFixtures(set: ReviewerFixtureSet, agentsDir: string = AGENTS_DIR): string[] {
  const errors: string[] = [];
  if (set.version !== 1) errors.push(`Unsupported fixture set version: ${String(set.version)}`);

  const seenIds = new Set<string>();
  for (const name of REVIEWER_NAMES) {
    if (!existsSync(join(agentsDir, `${name}.md`))) {
      errors.push(`Missing agent prompt file for reviewer "${name}"`);
    }
    const own = set.fixtures.filter((f) => f.reviewer === name);
    for (const cat of ["buggy", "clean", "lookalike"] as const) {
      if (!own.some((f) => f.category === cat)) {
        errors.push(`Reviewer "${name}" is missing a "${cat}" fixture`);
      }
    }
  }

  for (const f of set.fixtures) {
    if (seenIds.has(f.id)) errors.push(`Duplicate fixture id "${f.id}"`);
    seenIds.add(f.id);
    if (!REVIEWER_NAMES.includes(f.reviewer)) errors.push(`Unknown reviewer "${f.reviewer}" on ${f.id}`);
    if (f.category === "buggy") {
      if (f.expectedVerdict === "APPROVE") errors.push(`Buggy fixture ${f.id} must not expect APPROVE`);
      if (f.expectedSeverity === undefined) errors.push(`Buggy fixture ${f.id} must specify expectedSeverity`);
      if (f.expectedKeywords === undefined || f.expectedKeywords.length === 0) {
        errors.push(`Buggy fixture ${f.id} must specify expectedKeywords`);
      }
    } else if (f.expectedVerdict !== "APPROVE") {
      errors.push(`Non-buggy fixture ${f.id} (${f.category}) must expect APPROVE`);
    }
    if (f.artifact.trim().length < 20) errors.push(`Fixture ${f.id} artifact is too short`);
  }

  return errors;
}

const SEVERITY = "(CRITICAL|HIGH|MEDIUM|LOW|important|nit)";
/** A bullet, a number, a heading or bold text before the severity: `- `, `1. `, `### 1. `, `**2. `. */
const ITEM_START = String.raw`^\s*(?:#{1,6}\s+|[-*]\s+)?\*{0,2}(?:\d+[.)]\s+)?`;

/** `- **Severity:** HIGH`, the format of `agents/*.md`. */
const SEVERITY_FIELD = new RegExp(
  String.raw`${ITEM_START}\*{0,2}Severity\*{0,2}:\*{0,2}\s*[\x60*[]*${SEVERITY}\b`,
  "i",
);

/**
 * A severity in front of a finding. The word alone is not enough, or `High confidence that ...` would be a finding:
 * it stands in brackets, or a colon, a dash or a parenthesis follows it, or it is emphasized as the scales write it.
 */
const SEVERITY_TAGS: readonly RegExp[] = [
  new RegExp(String.raw`${ITEM_START}[\x60*]*\[${SEVERITY}\]`, "i"),
  new RegExp(String.raw`${ITEM_START}[\x60*]*${SEVERITY}[\x60*]*(?:\s*[:—–(]|\s+-\s|\s*$)`, "i"),
  new RegExp(String.raw`${ITEM_START}(?:\*\*|\x60)${SEVERITY}(?:\*\*|\x60)\s`),
];

/** The verdict leads its line. In `I cannot APPROVE this` it is only a word of the sentence. */
const VERDICT =
  /^[\s#>*_`-]*(?:(?:\w+[ \t]+)?[Vv]erdict[\s*_`:—–-]*)?(APPROVE|CHANGES_REQUESTED|NEEDS_DECISION)[*_`]*(?=\s*(?:$|[.:;,—–(-]|with\b))/m;

const FILE_PATH = /(?:[\w@.-]+\/)*[\w@.-]+\.(?:[cm]?[jt]sx?|go|py|rs|sql|md|json|ya?ml|toml)(?::\d+(?:[-:,]\d+)*)?\b/gi;

type FindingStart = { readonly line: number; readonly severity: string };

function findFindings(lines: readonly string[]): FindingStart[] {
  const fields = lines.flatMap((text, line) => {
    const severity = SEVERITY_FIELD.exec(text)?.[1];
    if (severity === undefined) return [];
    // A heading right above the fields is the title of this finding, not the end of the one before.
    let title = line - 1;
    while (title >= 0 && lines[title]!.trim() === "") title -= 1;
    const titled = title >= 0 && /^\s*(?:#{1,6}\s|(?:\d+[.)]\s+)?\*\*[^*]+\*\*\s*$)/.test(lines[title]!);
    return [{ line: titled && !VERDICT.test(lines[title]!) ? title : line, severity }];
  });
  if (fields.length > 0) return fields;
  return lines.flatMap((text, line) => {
    const severity = SEVERITY_TAGS.map((tag) => tag.exec(text)?.[1]).find((found) => found !== undefined);
    return severity === undefined ? [] : [{ line, severity }];
  });
}

/**
 * Parses a review into its verdict and findings. A finding is a block of fields (`- **Severity:** HIGH`), or a
 * bullet or heading that starts with its severity (`- **[important]** path:line ...`, `### 1. HIGH — ...`).
 */
export function parseReviewOutput(raw: string): ParsedReview {
  const verdict = VERDICT.exec(raw)?.[1] as Verdict | undefined;
  const hasChecked = /(?<!not )checked:/i.test(raw);
  const hasNotChecked = /not checked:/i.test(raw);
  // The closing sections name files too, and belong to no finding.
  const body = raw.split(/^\s*(?:[-*]\s+)?\*{0,2}(?:not )?checked:/im)[0] ?? raw;

  const lines = body.split("\n");
  const starts = findFindings(lines);
  const findings = starts.map(({ line, severity }, index): ParsedFinding => {
    const text = lines
      .slice(line, starts[index + 1]?.line)
      .join("\n")
      .trim();
    const title = /Title:\*{0,2}\s*(.+)/i.exec(text)?.[1]?.trim();
    const evidence = /Evidence:\*{0,2}\s*(.+)/i.exec(text)?.[1]?.trim();
    return {
      ...normalizeSeverity(severity),
      ...(title !== undefined ? { title } : {}),
      ...(evidence !== undefined ? { evidence } : {}),
      text,
    };
  });

  return {
    ...(verdict !== undefined ? { verdict } : {}),
    findings,
    hasChecked,
    hasNotChecked,
    formatCompliant: verdict !== undefined && hasChecked && hasNotChecked,
  };
}

/** The cited file is the expected one: its whole path, or the end of it. `src/store/invoices.ts` is another file. */
function findingMatchesEvidence(finding: ParsedFinding, expectedEvidencePath: string | undefined): boolean {
  if (expectedEvidencePath === undefined) return true;
  const expected = `/${expectedEvidencePath.toLowerCase()}`;
  const cited = (finding.evidence ?? finding.text).toLowerCase().match(FILE_PATH) ?? [];
  return cited.some((path) => {
    const file = `/${path.replace(/:[\d:,-]+$/, "").replace(/^(?:\.?\/|[ab]\/)/, "")}`;
    return expected.endsWith(file) || file.endsWith(expected);
  });
}

/** Paths don't count: `src/routes/reset.ts` says nothing about a password reset. A keyword starts a word. */
function findingMatchesKeywords(finding: ParsedFinding, keywords: readonly string[]): boolean {
  const prose = finding.text.replaceAll(FILE_PATH, " ").toLowerCase();
  return keywords.some((keyword) => new RegExp(`(?<!\\w)${RegExp.escape(keyword.toLowerCase())}`).test(prose));
}

/** Scores one reviewer response against its ground-truth fixture. */
export function scoreFixture(fixture: ReviewerFixture, rawOutput: string): FixtureScore {
  const parsed = parseReviewOutput(rawOutput);
  const blockingFindings = parsed.findings.filter((f) => f.isBlocking);
  const flagged =
    parsed.verdict === "CHANGES_REQUESTED" || parsed.verdict === "NEEDS_DECISION" || blockingFindings.length > 0;
  const verdictMatch = parsed.verdict === fixture.expectedVerdict;

  if (fixture.category !== "buggy") {
    // On clean and lookalike fixtures, APPROVE with only non-blocking `nit` comments is NOT a false positive.
    const falsePositive = flagged || parsed.verdict !== "APPROVE";
    const nitCount = parsed.findings.length - blockingFindings.length;
    return {
      fixtureId: fixture.id,
      reviewer: fixture.reviewer,
      category: fixture.category,
      answered: true,
      verdictMatch,
      flagged,
      truePositive: false,
      falsePositive,
      formatCompliant: parsed.formatCompliant,
      detail: falsePositive
        ? `false positive on ${fixture.category}: verdict=${parsed.verdict ?? "missing"}, blockingFindings=${String(blockingFindings.length)}`
        : nitCount > 0
          ? `clean approval (${String(nitCount)} non-blocking nit(s))`
          : "clean approval",
    };
  }

  const keywords = fixture.expectedKeywords ?? [];
  const verdictRequestedAction = parsed.verdict === "CHANGES_REQUESTED" || parsed.verdict === "NEEDS_DECISION";

  // Co-location rule: BOTH defect keyword AND expected evidence path MUST occur in the SAME blocking finding.
  const matchedFindings = blockingFindings.filter(
    (f) => findingMatchesKeywords(f, keywords) && findingMatchesEvidence(f, fixture.expectedEvidencePath),
  );
  const truePositive = verdictRequestedAction && matchedFindings.length > 0;

  // Severity calibration measured on the matched finding (highest severity if multiple matched).
  const matchedFinding = matchedFindings.toSorted((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])[0];

  let severityExact: boolean | undefined;
  let severityWithinOne: boolean | undefined;
  let severityDistance: number | undefined;

  if (truePositive && matchedFinding !== undefined && fixture.expectedSeverity !== undefined) {
    if (matchedFinding.rawSeverity === "important") {
      // Binary `important`/`nit` scale maps `important` as an exact blocking match for MEDIUM/HIGH/CRITICAL defects.
      severityExact = fixture.expectedSeverity !== "LOW";
      severityDistance = 0;
      severityWithinOne = true;
    } else {
      const acceptable = fixture.acceptableSeverities ?? [fixture.expectedSeverity];
      severityExact = acceptable.includes(matchedFinding.severity);
      const dist = Math.abs(SEVERITY_RANK[matchedFinding.severity] - SEVERITY_RANK[fixture.expectedSeverity]);
      severityDistance = dist;
      severityWithinOne = dist <= 1;
    }
  }

  const reasons: string[] = [];
  if (!truePositive) {
    const anyKw = blockingFindings.some((f) => findingMatchesKeywords(f, keywords));
    const anyEv = blockingFindings.some((f) => findingMatchesEvidence(f, fixture.expectedEvidencePath));
    reasons.push(
      `missed defect (verdict=${parsed.verdict ?? "missing"}, blocking=${String(blockingFindings.length)}, keywordInFinding=${String(anyKw)}, evidenceInFinding=${String(anyEv)})`,
    );
  } else {
    reasons.push(`caught (${matchedFinding?.rawSeverity ?? "unrated"}, evidence matched)`);
  }

  return {
    fixtureId: fixture.id,
    reviewer: fixture.reviewer,
    category: fixture.category,
    answered: true,
    verdictMatch,
    flagged,
    truePositive,
    falsePositive: false,
    ...(severityExact !== undefined ? { severityExact } : {}),
    ...(severityWithinOne !== undefined ? { severityWithinOne } : {}),
    ...(severityDistance !== undefined ? { severityDistance } : {}),
    formatCompliant: parsed.formatCompliant,
    detail: reasons.join("; "),
  };
}

function summarizeGroup(reviewer: ReviewerName | "ALL", items: readonly FixtureScore[]): ReviewerMetrics {
  const answered = items.filter((i) => i.answered);
  const buggy = items.filter((i) => i.category === "buggy");
  const clean = items.filter((i) => i.category === "clean");
  const lookalike = items.filter((i) => i.category === "lookalike");
  const truePositives = buggy.filter((i) => i.truePositive).length;
  const cleanFp = clean.filter((i) => i.falsePositive).length;
  const lookalikeFp = lookalike.filter((i) => i.falsePositive).length;

  const rated = buggy.filter((i) => i.severityDistance !== undefined);
  const exact = rated.filter((i) => i.severityExact === true).length;
  const withinOne = rated.filter((i) => i.severityWithinOne === true).length;
  const meanDist = rated.length === 0 ? 0 : rated.reduce((sum, i) => sum + (i.severityDistance ?? 0), 0) / rated.length;
  const compliant = items.filter((i) => i.formatCompliant).length;

  return {
    reviewer,
    totalFixtures: items.length,
    answeredCount: answered.length,
    missingResponses: items.length - answered.length,
    coverageRate: items.length === 0 ? 0 : answered.length / items.length,
    buggyTotal: buggy.length,
    truePositives,
    tpr: buggy.length === 0 ? 0 : truePositives / buggy.length,
    cleanTotal: clean.length,
    cleanFalsePositives: cleanFp,
    cleanFpr: clean.length === 0 ? 0 : cleanFp / clean.length,
    lookalikeTotal: lookalike.length,
    lookalikeFalsePositives: lookalikeFp,
    lookalikeFpr: lookalike.length === 0 ? 0 : lookalikeFp / lookalike.length,
    severityExactRate: rated.length === 0 ? 0 : exact / rated.length,
    severityWithinOneRate: rated.length === 0 ? 0 : withinOne / rated.length,
    meanSeverityDistance: meanDist,
    formatComplianceRate: items.length === 0 ? 0 : compliant / items.length,
  };
}

/**
 * Scores a batch of reviewer responses against the ENTIRE benchmark fixture set.
 * Missing responses count as misses against the full fixture denominator (never inflating partial runs).
 */
export function scoreBenchmark(
  fixtureSet: ReviewerFixtureSet,
  responses: readonly ReviewerResponseRecord[],
): ReviewerBenchmarkReport {
  const byId = new Map(fixtureSet.fixtures.map((f) => [f.id, f]));
  const responseById = new Map<string, ReviewerResponseRecord>();
  for (const res of responses) {
    if (!byId.has(res.fixtureId)) {
      throw new Error(`Response references unknown fixtureId "${res.fixtureId}"`);
    }
    if (responseById.has(res.fixtureId)) {
      throw new Error(`Duplicate response for fixtureId "${res.fixtureId}"`);
    }
    responseById.set(res.fixtureId, res);
  }

  const items: FixtureScore[] = fixtureSet.fixtures.map((fixture) => {
    const res = responseById.get(fixture.id);
    if (res === undefined) {
      return {
        fixtureId: fixture.id,
        reviewer: fixture.reviewer,
        category: fixture.category,
        answered: false,
        verdictMatch: false,
        flagged: false,
        truePositive: false,
        falsePositive: false,
        formatCompliant: false,
        detail: "missing response",
      };
    }
    return scoreFixture(fixture, res.rawOutput);
  });

  const byReviewer = REVIEWER_NAMES.map((name) =>
    summarizeGroup(
      name,
      items.filter((i) => i.reviewer === name),
    ),
  );
  return {
    overall: summarizeGroup("ALL", items),
    byReviewer,
    items,
  };
}

const fmtPct = (v: number): string => `${(v * 100).toFixed(1)}%`;

export function renderReviewerMarkdown(report: ReviewerBenchmarkReport): string {
  const rows = [...report.byReviewer, report.overall].map(
    (m) =>
      `| \`${m.reviewer}\` | ${String(m.answeredCount)}/${String(m.totalFixtures)} | ${String(m.truePositives)}/${String(m.buggyTotal)} (${fmtPct(m.tpr)}) | ${String(m.cleanFalsePositives)}/${String(m.cleanTotal)} (${fmtPct(m.cleanFpr)}) | ${String(m.lookalikeFalsePositives)}/${String(m.lookalikeTotal)} (${fmtPct(m.lookalikeFpr)}) | ${fmtPct(m.severityExactRate)} (MAE ${m.meanSeverityDistance.toFixed(2)}) | ${fmtPct(m.formatComplianceRate)} |`,
  );

  return [
    "# Reviewer Benchmark Report",
    "",
    "| Reviewer | Coverage | Buggy TPR | Clean false positive | Look-alike false positive | Severity calibration | Format |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
    "",
  ].join("\n");
}

/** Generates ideal mock outputs for `--self-check` verification. */
export function buildIdealMockResponses(set: ReviewerFixtureSet): ReviewerResponseRecord[] {
  return set.fixtures.map((f) => {
    if (f.category === "buggy") {
      return {
        fixtureId: f.id,
        reviewer: f.reviewer,
        rawOutput: [
          `**${f.expectedVerdict}**`,
          "",
          `- **Severity:** \`${f.expectedSeverity ?? "HIGH"}\``,
          `- **Title:** ${f.title}`,
          `- **Evidence:** \`${f.expectedEvidencePath ?? "file.ts"}:1\``,
          `- **Failure scenario:** Concrete exploit matching ${f.expectedKeywords?.[0] ?? "defect"}.`,
          "- **One-line fix:** Apply the scoped fix.",
          "",
          "- **Checked:** Target diff.",
          "- **Not Checked:** Runtime production environment.",
        ].join("\n"),
      };
    }
    return {
      fixtureId: f.id,
      reviewer: f.reviewer,
      rawOutput: [
        "**APPROVE**",
        "",
        "No blocking findings.",
        "",
        "- **Checked:** Target diff.",
        "- **Not Checked:** Runtime production environment.",
      ].join("\n"),
    };
  });
}

function main(): void {
  const args = process.argv.slice(2);
  const fixtureSet = JSON.parse(readFileSync(FIXTURES_PATH, "utf8")) as ReviewerFixtureSet;

  if (args.includes("--self-check")) {
    const errors = validateFixtures(fixtureSet);
    if (errors.length > 0) {
      for (const e of errors) console.error(`fixture error: ${e}`);
      process.exit(1);
    }
    const report = scoreBenchmark(fixtureSet, buildIdealMockResponses(fixtureSet));
    if (
      report.overall.coverageRate !== 1 ||
      report.overall.tpr !== 1 ||
      report.overall.cleanFpr !== 0 ||
      report.overall.lookalikeFpr !== 0
    ) {
      console.error("self-check failed on ideal mock outputs");
      process.exit(1);
    }
    console.log(
      `ok: ${String(fixtureSet.fixtures.length)} reviewer fixtures across ${String(REVIEWER_NAMES.length)} reviewers validated and scored`,
    );
    return;
  }

  let format: "markdown" | "json" = "markdown";
  const files: string[] = [];
  for (const arg of args) {
    if (arg === "--format=json") format = "json";
    else if (arg === "--format=markdown") format = "markdown";
    else if (arg.startsWith("--")) throw new Error(`Unknown option "${arg}"`);
    else files.push(arg);
  }
  if (files.length === 0) {
    console.error("Usage: node evals/reviewers/score.ts --self-check | <outputs.jsonl...> [--format=markdown|json]");
    process.exit(2);
  }

  const responses = files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l) as ReviewerResponseRecord),
  );

  const report = scoreBenchmark(fixtureSet, responses);
  if (format === "json") console.log(JSON.stringify(report, null, 2));
  else console.log(renderReviewerMarkdown(report));
}

if (import.meta.main) {
  main();
}
