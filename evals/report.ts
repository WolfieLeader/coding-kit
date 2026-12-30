#!/usr/bin/env node
/**
 * Statistical report generator for 0.6 4-arm chained-task evaluation logs (`results.jsonl`).
 *
 * Statistical design (clustered by chain):
 *   - Excludes records with `infraError` (and excludes incomplete/corrupted chain pairs).
 *   - Descriptive pass rates by arm, step, full-chain completion, and language (with Wilson 95% CI
 *     on chain-level outcomes and descriptive step pass rates).
 *   - Primary inferential unit is the CHAIN (`(runId, chainId)`), NOT individual correlated steps:
 *       1. Cluster-level exact paired permutation test on per-chain step-pass rates (0/3..3/3)
 *       2. Chain-level exact two-sided McNemar test on full-chain completion (all 3 steps passed)
 *   - One test decides: the permutation test of `both` vs `none`, unadjusted at alpha = 0.05.
 *   - Everything else is supportive. The 5 other permutation tests and all 6 McNemar tests are each
 *     adjusted with Holm-Bonferroni inside their own family.
 *   - Nullable resource accounting: reports `null` (`—`) whenever a runner does not emit a metric.
 *
 *   node evals/report.ts <results.jsonl> [--format=markdown|json]
 */
import { readFileSync } from "node:fs";

import { type Arm, ARMS, EVAL_LANGUAGES, type EvalLanguage, type StepRunRecord } from "./schema.ts";

export type WilsonCI = {
  readonly passed: number;
  readonly total: number;
  readonly rate: number;
  readonly lower: number;
  readonly upper: number;
};

export type McNemarResult = {
  readonly baseline: Arm;
  readonly treatment: Arm;
  readonly pairs: number;
  /** Baseline failed, treatment passed. */
  readonly treatmentOnly: number;
  /** Baseline passed, treatment failed. */
  readonly baselineOnly: number;
  readonly deltaRate: number;
  readonly exactPValue: number;
  readonly chi2Corrected: number;
};

export type ClusterPermutationResult = {
  readonly pairs: number;
  readonly discordantChains: number;
  readonly meanDelta: number;
  readonly pValue: number;
  readonly method: "exact" | "monte-carlo";
};

export type PairedContrastResult = {
  readonly baseline: Arm;
  readonly treatment: Arm;
  /** `both` vs `none`. Its permutation test is the one that decides; its McNemar test is supportive like the others. */
  readonly isPrimary: boolean;
  readonly pairedChains: number;
  readonly chainMcNemar: McNemarResult;
  readonly clusterPermutation: ClusterPermutationResult;
  /** Raw for the primary contrast; Holm-Bonferroni adjusted across the 5 secondary contrasts. */
  readonly adjustedClusterPermPValue: number;
  /** Holm-Bonferroni adjusted across all 6 contrasts: this test never decides. */
  readonly adjustedChainMcNemarPValue: number;
};

export type Quantiles = {
  readonly p25: number;
  readonly median: number;
  readonly p75: number;
  readonly n: number;
};

export type ArmSummary = {
  readonly arm: Arm;
  readonly overall: WilsonCI;
  readonly byStep: Readonly<Record<1 | 2 | 3, WilsonCI>>;
  readonly fullChains: WilsonCI;
  readonly infraErrors: number;
  /** Steps in which the agent ran `./verify.sh` at least once. */
  readonly stepsWithVerifyRun: number;
  readonly turns: Quantiles | null;
  readonly tokens: Quantiles | null;
  readonly costUsd: Quantiles | null;
  readonly wallTimeMs: Quantiles | null;
};

export type EvalReport = {
  readonly totalRecords: number;
  readonly validRecords: number;
  readonly infraErrors: number;
  readonly excludedChainPairs: number;
  readonly uniqueChains: number;
  readonly arms: readonly ArmSummary[];
  readonly byLanguage: Readonly<Record<EvalLanguage, Readonly<Record<Arm, WilsonCI>>>>;
  readonly pairedComparisons: readonly PairedContrastResult[];
};

const Z_95 = 1.959963984540054;
const MAX_EXACT_PERMUTATION_CHAINS = 20;
const MONTE_CARLO_PERMUTATIONS = 10_000;

/** Wilson score confidence interval for a binomial proportion (accurate for small n and near 0%/100%). */
export function wilsonInterval(passed: number, total: number, z: number = Z_95): WilsonCI {
  if (total <= 0) return { passed: 0, total: 0, rate: 0, lower: 0, upper: 0 };
  const p = passed / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return {
    passed,
    total,
    rate: p,
    lower: Math.max(0, center - margin),
    upper: Math.min(1, center + margin),
  };
}

function logChoose(n: number, k: number): number {
  let out = 0;
  for (let i = 1; i <= k; i += 1) {
    out += Math.log(n - k + i) - Math.log(i);
  }
  return out;
}

/** Exact two-sided McNemar binomial p-value + Edwards continuity-corrected chi-squared statistic. */
export function mcnemarTest(
  baseline: Arm,
  treatment: Arm,
  pairs: number,
  treatmentOnly: number,
  baselineOnly: number,
): McNemarResult {
  const n = treatmentOnly + baselineOnly;
  const deltaRate = pairs === 0 ? 0 : (treatmentOnly - baselineOnly) / pairs;
  if (n === 0) {
    return {
      baseline,
      treatment,
      pairs,
      treatmentOnly,
      baselineOnly,
      deltaRate,
      exactPValue: 1,
      chi2Corrected: 0,
    };
  }
  const k = Math.min(treatmentOnly, baselineOnly);
  let tail = 0;
  for (let i = 0; i <= k; i += 1) {
    tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  }
  const exactPValue = Math.min(1, 2 * tail);
  const diff = Math.abs(treatmentOnly - baselineOnly);
  const chi2Corrected = diff <= 1 ? 0 : ((diff - 1) * (diff - 1)) / n;

  return {
    baseline,
    treatment,
    pairs,
    treatmentOnly,
    baselineOnly,
    deltaRate,
    exactPValue,
    chi2Corrected,
  };
}

/** Deterministic Mulberry32 PRNG for reproducible Monte Carlo permutation p-values when m > 20. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Two-sided cluster-level paired sign-flip permutation test on per-chain deltas (`treatmentRate - baselineRate`).
 * Exact enumeration over all `2^m` sign flips when `m <= 20` non-zero chains; deterministic Monte Carlo
 * (`10,000` permutations) when `m > 20`. Respects intra-chain correlation completely.
 */
export function clusterPairedPermutationTest(deltas: readonly number[]): ClusterPermutationResult {
  const pairs = deltas.length;
  if (pairs === 0) {
    return { pairs: 0, discordantChains: 0, meanDelta: 0, pValue: 1, method: "exact" };
  }

  const meanDelta = deltas.reduce((s, d) => s + d, 0) / pairs;
  const nonZero = deltas.filter((d) => Math.abs(d) > 1e-12);
  const m = nonZero.length;
  if (m === 0) {
    return { pairs, discordantChains: 0, meanDelta: 0, pValue: 1, method: "exact" };
  }

  const observedAbs = Math.abs(nonZero.reduce((s, d) => s + d, 0));
  const eps = 1e-12;

  if (m <= MAX_EXACT_PERMUTATION_CHAINS) {
    const totalFlips = 1 << m;
    let extreme = 0;
    for (let mask = 0; mask < totalFlips; mask += 1) {
      let sum = 0;
      for (let i = 0; i < m; i += 1) {
        const sign = (mask & (1 << i)) === 0 ? 1 : -1;
        sum += sign * nonZero[i]!;
      }
      if (Math.abs(sum) >= observedAbs - eps) extreme += 1;
    }
    return {
      pairs,
      discordantChains: m,
      meanDelta,
      pValue: Math.min(1, extreme / totalFlips),
      method: "exact",
    };
  }

  const rng = mulberry32(0x5eeda11);
  let extreme = 0;
  for (let b = 0; b < MONTE_CARLO_PERMUTATIONS; b += 1) {
    let sum = 0;
    for (let i = 0; i < m; i += 1) {
      sum += (rng() < 0.5 ? 1 : -1) * nonZero[i]!;
    }
    if (Math.abs(sum) >= observedAbs - eps) extreme += 1;
  }
  return {
    pairs,
    discordantChains: m,
    meanDelta,
    pValue: Math.min(1, (extreme + 1) / (MONTE_CARLO_PERMUTATIONS + 1)),
    method: "monte-carlo",
  };
}

/**
 * Holm-Bonferroni step-down multiplicity adjustment.
 * Returns adjusted p-values in the original input order, preserving family-wise error rate.
 */
export function holmBonferroniAdjust(pValues: readonly number[]): number[] {
  const m = pValues.length;
  if (m === 0) return [];
  const indexed = pValues.map((p, idx) => ({ p: Math.min(1, Math.max(0, p)), idx })).toSorted((a, b) => a.p - b.p);
  const adjusted = new Array<number>(m).fill(1);
  let runningMax = 0;
  for (let i = 0; i < m; i += 1) {
    const scaled = (m - i) * indexed[i]!.p;
    runningMax = Math.min(1, Math.max(runningMax, scaled));
    adjusted[indexed[i]!.idx] = runningMax;
  }
  return adjusted;
}

/** Computes linear-interpolated 25th, 50th (median), and 75th percentiles over non-null numbers. */
export function computeQuantiles(values: readonly (number | null | undefined)[]): Quantiles | null {
  const nums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (nums.length === 0) return null;
  const sorted = [...nums].toSorted((a, b) => a - b);
  const at = (q: number): number => {
    const pos = q * (sorted.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    const frac = pos - lo;
    return (sorted[lo] ?? 0) * (1 - frac) + (sorted[hi] ?? 0) * frac;
  };
  return { p25: at(0.25), median: at(0.5), p75: at(0.75), n: sorted.length };
}

/** Parses one or more JSONL evaluation logs. */
export function parseRunLog(jsonl: string): StepRunRecord[] {
  return jsonl
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as StepRunRecord);
}

const COMPARISON_PAIRS: readonly (readonly [Arm, Arm, boolean])[] = [
  ["none", "both", true], // Single pre-registered primary endpoint
  ["prose", "both", false],
  ["checks", "both", false],
  ["none", "checks", false],
  ["none", "prose", false],
  ["prose", "checks", false],
];

type ChainOutcome = {
  readonly complete: boolean;
  readonly hasInfraError: boolean;
  readonly fullPass: boolean;
  readonly stepPassRate: number;
};

/** Builds the complete cluster-aware statistical report from step run records. */
export function buildReport(records: readonly StepRunRecord[]): EvalReport {
  const infraErrorRecs = records.filter((r) => r.infraError !== undefined);
  const validRecords = records.filter((r) => r.infraError === undefined);
  const uniqueChains = new Set(validRecords.map((r) => r.chainId)).size;

  // Group all records by `${runId}:${chainId}:${arm}` to compute chain-level outcomes and exclude corrupted chains.
  const chainArmMap = new Map<string, StepRunRecord[]>();
  const chainKeys = new Set<string>();
  for (const rec of records) {
    const chainKey = `${rec.runId}:${rec.chainId}`;
    chainKeys.add(chainKey);
    const mapKey = `${chainKey}:${rec.arm}`;
    const list = chainArmMap.get(mapKey) ?? [];
    list.push(rec);
    chainArmMap.set(mapKey, list);
  }

  const outcomeFor = (chainKey: string, arm: Arm): ChainOutcome | undefined => {
    const list = chainArmMap.get(`${chainKey}:${arm}`);
    if (list === undefined || list.length === 0) return undefined;
    const hasInfraError = list.some((r) => r.infraError !== undefined);
    const byStep = new Map<number, StepRunRecord>();
    for (const r of list) {
      if (r.infraError === undefined) byStep.set(r.step, r);
    }
    const complete = !hasInfraError && byStep.has(1) && byStep.has(2) && byStep.has(3);
    const passedCount = [byStep.get(1), byStep.get(2), byStep.get(3)].filter((r) => r?.passed === true).length;
    return {
      complete,
      hasInfraError,
      fullPass: complete && passedCount === 3,
      stepPassRate: passedCount / 3,
    };
  };

  let excludedChainPairs = 0;
  for (const chainKey of chainKeys) {
    const anyCorrupt = ARMS.some((arm) => {
      const o = outcomeFor(chainKey, arm);
      return o !== undefined && o.hasInfraError;
    });
    if (anyCorrupt) excludedChainPairs += 1;
  }

  const arms: ArmSummary[] = ARMS.map((arm) => {
    const armRecs = validRecords.filter((r) => r.arm === arm);
    const armInfra = infraErrorRecs.filter((r) => r.arm === arm).length;
    const overall = wilsonInterval(armRecs.filter((r) => r.passed).length, armRecs.length);
    const byStep = {
      1: wilsonInterval(
        armRecs.filter((r) => r.step === 1 && r.passed).length,
        armRecs.filter((r) => r.step === 1).length,
      ),
      2: wilsonInterval(
        armRecs.filter((r) => r.step === 2 && r.passed).length,
        armRecs.filter((r) => r.step === 2).length,
      ),
      3: wilsonInterval(
        armRecs.filter((r) => r.step === 3 && r.passed).length,
        armRecs.filter((r) => r.step === 3).length,
      ),
    } as const;

    let completeChains = 0;
    let fullPassed = 0;
    for (const chainKey of chainKeys) {
      const o = outcomeFor(chainKey, arm);
      if (o?.complete === true) {
        completeChains += 1;
        if (o.fullPass) fullPassed += 1;
      }
    }

    return {
      arm,
      overall,
      byStep,
      fullChains: wilsonInterval(fullPassed, completeChains),
      infraErrors: armInfra,
      stepsWithVerifyRun: armRecs.filter((r) => r.verifyScriptRuns > 0).length,
      turns: computeQuantiles(armRecs.map((r) => r.turns)),
      tokens: computeQuantiles(
        armRecs.map((r) =>
          r.totalTokens !== null
            ? r.totalTokens
            : r.inputTokens !== null || r.outputTokens !== null
              ? (r.inputTokens ?? 0) + (r.cacheReadTokens ?? 0) + (r.cacheCreationTokens ?? 0) + (r.outputTokens ?? 0)
              : null,
        ),
      ),
      costUsd: computeQuantiles(armRecs.map((r) => r.costUsd)),
      wallTimeMs: computeQuantiles(armRecs.map((r) => r.wallTimeMs)),
    };
  });

  const byLanguage = Object.fromEntries(
    EVAL_LANGUAGES.map((lang) => [
      lang,
      Object.fromEntries(
        ARMS.map((arm) => {
          const subset = validRecords.filter((r) => r.language === lang && r.arm === arm);
          return [arm, wilsonInterval(subset.filter((r) => r.passed).length, subset.length)];
        }),
      ),
    ]),
  ) as Record<EvalLanguage, Record<Arm, WilsonCI>>;

  // Compute raw chain-level contrasts (McNemar on full-chain pass + paired permutation on per-chain step pass rates).
  const rawContrasts = COMPARISON_PAIRS.map(([baseline, treatment, isPrimary]) => {
    let pairs = 0;
    let treatmentOnly = 0;
    let baselineOnly = 0;
    const rateDeltas: number[] = [];

    for (const chainKey of chainKeys) {
      const a = outcomeFor(chainKey, baseline);
      const b = outcomeFor(chainKey, treatment);
      if (a === undefined || b === undefined || !a.complete || !b.complete) continue;
      pairs += 1;
      if (!a.fullPass && b.fullPass) treatmentOnly += 1;
      else if (a.fullPass && !b.fullPass) baselineOnly += 1;
      rateDeltas.push(b.stepPassRate - a.stepPassRate);
    }

    return {
      baseline,
      treatment,
      isPrimary,
      pairedChains: pairs,
      chainMcNemar: mcnemarTest(baseline, treatment, pairs, treatmentOnly, baselineOnly),
      clusterPermutation: clusterPairedPermutationTest(rateDeltas),
    };
  });

  // Only the primary permutation test stays unadjusted.
  const secondaryIndices = rawContrasts.map((c, idx) => (c.isPrimary ? -1 : idx)).filter((idx) => idx >= 0);
  const secPermAdj = holmBonferroniAdjust(secondaryIndices.map((idx) => rawContrasts[idx]!.clusterPermutation.pValue));
  const mcNemarAdj = holmBonferroniAdjust(rawContrasts.map((c) => c.chainMcNemar.exactPValue));

  const pairedComparisons: PairedContrastResult[] = rawContrasts.map((c, idx) => {
    const secPos = secondaryIndices.indexOf(idx);
    return {
      ...c,
      adjustedClusterPermPValue: c.isPrimary ? c.clusterPermutation.pValue : (secPermAdj[secPos] ?? 1),
      adjustedChainMcNemarPValue: mcNemarAdj[idx] ?? 1,
    };
  });

  return {
    totalRecords: records.length,
    validRecords: validRecords.length,
    infraErrors: infraErrorRecs.length,
    excludedChainPairs,
    uniqueChains,
    arms,
    byLanguage,
    pairedComparisons,
  };
}

const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;
const fmtCi = (ci: WilsonCI): string =>
  ci.total === 0
    ? "—"
    : `${String(ci.passed)}/${String(ci.total)} (${pct(ci.rate)}, 95% CI ${pct(ci.lower)}–${pct(ci.upper)})`;
const fmtRate = (ci: WilsonCI): string =>
  ci.total === 0 ? "—" : `${String(ci.passed)}/${String(ci.total)} (${pct(ci.rate)})`;
const fmtQuantiles = (q: Quantiles | null, render: (v: number) => string): string =>
  q === null ? "—" : `${render(q.median)} (${render(q.p25)}–${render(q.p75)})`;

/** Renders a human-readable Markdown report suitable for publishing 0.6 results. */
export function renderMarkdownReport(report: EvalReport): string {
  const armRows = report.arms.map(
    (s) =>
      `| \`${s.arm}\` | ${fmtRate(s.overall)} | ${fmtRate(s.byStep[1])} | ${fmtRate(s.byStep[2])} | ${fmtRate(s.byStep[3])} | ${fmtCi(s.fullChains)} |`,
  );

  const pairedRows = report.pairedComparisons
    .filter((c) => c.pairedChains > 0)
    .map((c) => {
      const role = c.isPrimary ? "primary (decides)" : "secondary (Holm)";
      const permDelta = `${c.clusterPermutation.meanDelta >= 0 ? "+" : ""}${pct(c.clusterPermutation.meanDelta)}`;
      const mcn = c.chainMcNemar;
      return `| \`${c.treatment}\` vs \`${c.baseline}\` | ${role} | ${String(c.pairedChains)} | ${permDelta} | ${c.clusterPermutation.pValue.toFixed(4)} | ${c.adjustedClusterPermPValue.toFixed(4)} | +${String(mcn.treatmentOnly)} / -${String(mcn.baselineOnly)} (p=${mcn.exactPValue.toFixed(4)}, adj=${c.adjustedChainMcNemarPValue.toFixed(4)}) |`;
    });

  const resourceRows = report.arms.map(
    (s) =>
      `| \`${s.arm}\` | ${fmtQuantiles(s.turns, (v) => v.toFixed(1))} | ${fmtQuantiles(s.tokens, (v) => Math.round(v).toLocaleString("en-US"))} | ${fmtQuantiles(s.costUsd, (v) => `$${v.toFixed(3)}`)} | ${fmtQuantiles(s.wallTimeMs, (v) => `${String(Math.round(v))}ms`)} | ${s.arm === "checks" || s.arm === "both" ? `${String(s.stepsWithVerifyRun)}/${String(s.overall.total)}` : "—"} |`,
  );

  const langRows = EVAL_LANGUAGES.map((lang) => {
    const cells = ARMS.map((arm) => fmtRate(report.byLanguage[lang][arm]));
    return `| ${lang} | ${cells.join(" | ")} |`;
  });

  return [
    "# 0.6 Empirical Evaluation Report",
    "",
    `- Total step records: **${String(report.totalRecords)}** (${String(report.validRecords)} valid, **${String(report.infraErrors)}** infra errors)`,
    `- Unique task chains: **${String(report.uniqueChains)}** (${String(report.excludedChainPairs)} chain pair(s) excluded due to infra errors)`,
    "",
    "## Pass rate by arm and chain step",
    "",
    "| Arm | Step pass (descriptive) | Step 1 | Step 2 | Step 3 | Full chain (95% Wilson CI) |",
    "| --- | ---: | ---: | ---: | ---: | --- |",
    ...armRows,
    "",
    "## Chain-level paired comparisons (cluster permutation & full-chain McNemar)",
    "",
    "**One test decides:** the cluster permutation test of `both` vs `none`, unadjusted at alpha = 0.05. Every other p-value is supportive and Holm-Bonferroni adjusted: the five other permutation tests as one family, the six McNemar tests as another.",
    "",
    "| Comparison | Endpoint | Paired chains | Mean chain step-rate delta | Cluster perm p | Adjusted p | Full-chain McNemar (+treat / -base) |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
    ...(pairedRows.length > 0 ? pairedRows : ["| — | — | 0 | — | — | — | — |"]),
    "",
    "## Pass rate by language (descriptive step pass)",
    "",
    "| Language | `none` | `prose` | `checks` | `both` |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...langRows,
    "",
    "## Resource usage per step (median, IQR; `—` when unreported)",
    "",
    "| Arm | Turns (IQR) | Total tokens incl. cache (IQR) | Cost USD (IQR) | Wall time (IQR) | Steps that ran `verify.sh` |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...resourceRows,
    "",
  ].join("\n");
}

function main(): void {
  const args = process.argv.slice(2);
  let format: "markdown" | "json" = "markdown";
  const files: string[] = [];

  for (const arg of args) {
    if (arg === "--format=json") format = "json";
    else if (arg === "--format=markdown") format = "markdown";
    else if (arg.startsWith("--")) throw new Error(`Unknown option "${arg}"`);
    else files.push(arg);
  }

  if (files.length === 0) {
    console.error("Usage: node evals/report.ts <results.jsonl...> [--format=markdown|json]");
    process.exit(2);
  }

  const records = files.flatMap((file) => parseRunLog(readFileSync(file, "utf8")));
  const report = buildReport(records);
  if (format === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderMarkdownReport(report));
  }
}

if (import.meta.main) {
  main();
}
