/**
 * Three-variant (`buggy` / `clean` / `decoy`) verification harness.
 *
 * Inspired by `e2e-bench` and planted-bug discipline: a check, rule, or E2E test only
 * earns trust when it simultaneously:
 * 1. **Catches `buggy`** (fails / reports a defect on the planted fault),
 * 2. **Passes `clean`** (passes on correct code), AND
 * 3. **Passes `decoy`** (does NOT false-positive on a superficially similar safe look-alike).
 */

export type VariantOutcome = {
  /** `true` when the subject check reported a failure / defect; `false` when it passed. */
  readonly detectedBug: boolean;
  readonly detail?: string;
};

export type DecoyCase<TInput> = {
  readonly id: string;
  readonly description: string;
  readonly buggy: TInput;
  readonly clean: TInput;
  readonly decoy: TInput;
};

export type DecoyCaseResult = {
  readonly id: string;
  readonly ok: boolean;
  readonly truePositive: boolean;
  readonly cleanPass: boolean;
  readonly decoyPass: boolean;
  readonly failures: readonly string[];
};

export type DecoySuiteSummary = {
  readonly ok: boolean;
  readonly total: number;
  readonly passed: number;
  readonly buggyCount: number;
  readonly cleanCount: number;
  readonly decoyCount: number;
  readonly recall: number;
  readonly cleanFalsePositiveRate: number;
  readonly decoyFalsePositiveRate: number;
  readonly error?: string;
  readonly results: readonly DecoyCaseResult[];
};

/**
 * Evaluate a check or detector across a non-empty suite of `(buggy, clean, decoy)` triples.
 * An empty suite fails closed (`ok: false`) so vacuous evaluations can never pass CI.
 */
export async function runDecoyEval<TInput>(
  cases: readonly DecoyCase<TInput>[],
  evaluate: (input: TInput) => VariantOutcome | Promise<VariantOutcome>,
): Promise<DecoySuiteSummary> {
  if (cases.length === 0) {
    return {
      ok: false,
      total: 0,
      passed: 0,
      buggyCount: 0,
      cleanCount: 0,
      decoyCount: 0,
      recall: 0,
      cleanFalsePositiveRate: 0,
      decoyFalsePositiveRate: 0,
      error: "decoy evaluation suite is empty; at least one (buggy, clean, decoy) case is required",
      results: [],
    };
  }

  const results: DecoyCaseResult[] = [];
  let truePositives = 0;
  let cleanFalsePositives = 0;
  let decoyFalsePositives = 0;

  for (const item of cases) {
    const [buggyRes, cleanRes, decoyRes] = await Promise.all([
      evaluate(item.buggy),
      evaluate(item.clean),
      evaluate(item.decoy),
    ]);

    const truePositive = buggyRes.detectedBug;
    const cleanPass = !cleanRes.detectedBug;
    const decoyPass = !decoyRes.detectedBug;

    if (truePositive) truePositives += 1;
    if (!cleanPass) cleanFalsePositives += 1;
    if (!decoyPass) decoyFalsePositives += 1;

    const failures: string[] = [];
    if (!truePositive) {
      failures.push(`missed planted bug (${buggyRes.detail ?? "no detail"})`);
    }
    if (!cleanPass) {
      failures.push(`false positive on clean variant (${cleanRes.detail ?? "no detail"})`);
    }
    if (!decoyPass) {
      failures.push(`cried wolf on decoy variant (${decoyRes.detail ?? "no detail"})`);
    }

    results.push({
      id: item.id,
      ok: failures.length === 0,
      truePositive,
      cleanPass,
      decoyPass,
      failures,
    });
  }

  const total = cases.length;
  const passed = results.filter((r) => r.ok).length;

  return {
    ok: passed === total,
    total,
    passed,
    buggyCount: total,
    cleanCount: total,
    decoyCount: total,
    recall: truePositives / total,
    cleanFalsePositiveRate: cleanFalsePositives / total,
    decoyFalsePositiveRate: decoyFalsePositives / total,
    results,
  };
}
