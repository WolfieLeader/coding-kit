# Reviewer Benchmark

Structured fixture set and scorer for the five fresh-context [reviewers](../../agents/README.md):

1. [`security-auditor`](../../agents/security-auditor.md)
2. [`data-integrity-reviewer`](../../agents/data-integrity-reviewer.md)
3. [`invariant-reviewer`](../../agents/invariant-reviewer.md)
4. [`plan-reviewer`](../../agents/plan-reviewer.md)
5. [`code-reviewer`](../../agents/code-reviewer.md)

## Fixture categories

Each reviewer has four realistic diffs/plans in [`fixtures.json`](fixtures.json):

- **2 `buggy`:** subtle, realistic defects in that reviewer's audit scope.
- **1 `clean`:** correct implementation that should earn `APPROVE` with zero blocking findings.
- **1 `lookalike`:** code or plan that superficially looks suspicious (e.g., allowlisted dynamic `ORDER BY`, a lone `CREATE INDEX CONCURRENTLY` under `-- +goose NO TRANSACTION` and `-- +goose Up`, early return inside `try ... finally`) but is safe and must NOT trigger false positives (`APPROVE` with non-blocking `nit` comments is accepted).

## Scoring

Each reviewer runs in a fresh context with its prompt from `agents/<name>.md` and writes one JSONL line per fixture:

```json
{"fixtureId":"sec-buggy-idor","reviewer":"security-auditor","model":"...","rawOutput":"**CHANGES_REQUESTED** ..."}
```

Score the run with:

```sh
node evals/reviewers/score.ts --self-check
node evals/reviewers/score.ts runs/reviewer-outputs.jsonl
```

Reported metrics per reviewer and overall (always evaluated over the full fixture denominator so missing responses count as misses):

- **Coverage:** answered fixtures out of total fixtures in `fixtures.json`.
- **Buggy TPR:** true positive rate on `buggy` fixtures (verdict `CHANGES_REQUESTED` / `NEEDS_DECISION` plus a single blocking finding that cites the expected file AND names the defect: a keyword inside the cited path doesn't count).
- **Clean false positive rate:** fraction of `clean` fixtures flagged with a blocking finding or non-`APPROVE` verdict.
- **Look-alike false positive rate:** fraction of `lookalike` decoys flagged with a blocking finding or non-`APPROVE` verdict.
- **Severity calibration:** supports both `important`/`nit` (`kits/repo/REVIEW.md`) and `LOW`–`CRITICAL` (`agents/*.md`), measuring exact-tier match rate and mean absolute tier error.
- **Format compliance:** presence of Verdict, `Checked`, and `Not Checked` sections.
