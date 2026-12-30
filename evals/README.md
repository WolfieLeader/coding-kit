# 0.6 Empirical Evaluation Harness

Self-contained, provider-agnostic evaluation harness for the `coding-kit` 0.6 milestone:

- **4-arm chained-task benchmark** (`none`, `prose`, `checks`, `both`) materialized from real repository kit docs and real kit analyzers, with cumulative anti-cheat hidden grading suites and chain-clustered statistical reporting.
- **5-reviewer benchmark** (`evals/reviewers/`) testing true positive rate, clean false positive rate, look-alike false positive rate, coverage, and severity calibration across all five fresh-context [reviewers](../agents/README.md).

Read [`PROTOCOL.md`](PROTOCOL.md) for the pre-registered experimental protocol, runner limit enforcement matrix, container isolation rules, and clustered statistical plan.

## Quick start

Grading and the checks arm need Node 26, Go, Python 3.15, Rust, `golangci-lint`, `ruff` and `opengrep` on `PATH`, at the releases the kits pin. The image has them all.

```sh
# 1. Verify every hidden test suite red-before-green across cumulative steps (all 36 steps)
node evals/run.ts --verify-hidden

# 2. Verify the real `checks` arm rejects planted bugs and accepts reference solutions
node evals/run.ts --verify-checks

# 3. Dry-run all 4 arms offline and generate a chain-clustered statistical report
node evals/run.ts --runner=mock-arm-sim --out=/tmp/eval-dry.jsonl
node evals/report.ts /tmp/eval-dry.jsonl

# 4. Build the image for real benchmarks, and check that it can grade and run the kit's tools
docker build -f evals/Dockerfile -t coding-kit-eval .
node evals/run.ts --verify-hidden --docker-image=coding-kit-eval
node evals/run.ts --verify-checks --docker-image=coding-kit-eval

# 5. Run live models, in that image or, for a trial, on this machine
node evals/run.ts --runner=claude --model=claude-sonnet-4-6 --docker-image=coding-kit-eval --docker-network=bridge --arms=none,prose,checks,both --out=runs/claude.jsonl
node evals/run.ts --runner=codex --model=o4-mini --arms=none,prose,checks,both --out=runs/codex.jsonl
node evals/run.ts --runner=gemini --model=gemini-2.5-pro --arms=none,prose,checks,both --out=runs/gemini.jsonl
node evals/run.ts --runner=command --cmd='my-agent --prompt-file "$EVAL_PROMPT_FILE"' --out=runs/custom.jsonl

# 6. Score fresh-context reviewer benchmark outputs
node evals/reviewers/score.ts --self-check
node evals/reviewers/score.ts runs/reviewer-outputs.jsonl
```

## Layout

| Path | Purpose |
| --- | --- |
| [`PROTOCOL.md`](PROTOCOL.md) | Pre-registered 4-arm protocol, runner enforcement matrix, isolation rules, and cluster power math |
| [`schema.ts`](schema.ts) | Strict schema, prompt-leakage guard, and validator for chains, hidden suites, references, and JSONL logs |
| [`kit-overlays.ts`](kit-overlays.ts) | Real kit prose loader (`AGENTS.md`, kit rules, `SKILL.md`) and isolated kit static-check tool stager |
| [`arms.ts`](arms.ts) | 4-arm workspace materializer, step diffs, and the cumulative hidden grader |
| [`process.ts`](process.ts) | Runs a process with a hard timeout, on the host or in a container |
| [`Dockerfile`](Dockerfile) | Image with the toolchains, the kit's tools for Linux, and pinned agent CLIs |
| [`adapters.ts`](adapters.ts) | Pluggable agent CLI adapters (`claude`, `codex`, `gemini`, `command`, Docker isolation, and offline mocks) |
| [`run.ts`](run.ts) | Chained-task runner, `--verify-hidden`, and `--verify-checks` verifiers |
| [`report.ts`](report.ts) | Chain-clustered statistical reporter (cluster permutation, full-chain McNemar, Holm-Bonferroni, Wilson CI) |
| `chains/` | 12 multi-file 3-step starter chains (36 steps) across TypeScript, Go, Python, and Rust |
| `hidden/` | Cumulative hidden grading suites (functional, security attacks, resource limits — never kit linters) |
| `references/` | Known-bad (planted defect) and reference solution snapshots for `--verify-hidden` and `--verify-checks` |
| [`reviewers/`](reviewers/README.md) | 20 structured fixtures (`buggy`, `clean`, `lookalike`) for all 5 reviewers + scorer and unit tests |
| [`evals.test.ts`](evals.test.ts) | Tests that need only Node: schema, isolation, forged results, adapters, and stats |
| [`evals.integration.test.ts`](evals.integration.test.ts) | Tests that need Go, Python 3.15 and Rust: all hidden suites, the real `checks` arm, and the staged tools |

## Scaling from 36 steps to 50–130+ chains

Add three matching files using the same kebab-case `<chain-id>`:

1. `evals/chains/<chain-id>.json` — multi-file starter service (`>= 3` files), `kitProfile: "service"`, and 3 product-only chained step prompts (no defense giveaways).
2. `evals/hidden/<chain-id>.json` — isolated cumulative behavioral/security/perf test files, `resultFormat`, and exact `expectedTests`.
3. `evals/references/<chain-id>.json` — planted-bug (`knownBadFiles`) and reference (`solutionFiles`) snapshots per step.

Run `node evals/run.ts --verify-hidden --chains=<chain-id>` and `node evals/run.ts --verify-checks --chains=<chain-id>` to prove red-before-green behavior and real static-check enforcement.
