# Agent and guardrail evaluations atlas

Public coding-agent benchmarks, empirical studies on repository context files and linter-in-the-loop guardrails, documented evaluation failure modes, and statistical experimental design for paired multi-arm evaluations and multi-reviewer panels. Provides factual grounding for [ROADMAP.md](../../ROADMAP.md#how-06-measures).

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-30, for arXiv paper metadata and HTML texts, live GitHub REST API repository metadata (stars, SPDX licenses, default branches, `HEAD` commit SHAs and commit dates), Crossref bibliographic DOIs, and directly fetched engineering reports.
- Cross-referenced observations carried from [agent-sdlc](../agent-sdlc/README.md) and [skills](../skills/README.md) keep their original read dates beside each citation.

## Numbers

| Count | What was counted |
| ---: | --- |
| 17 | Public coding-agent, security, guardrail, and reward-hacking benchmark repositories inventoried with live GitHub REST API metadata and `HEAD` SHAs on 2026-12-30 ([benchmarks.md](benchmarks.md#public-repository-inventory)). |
| 22 | Benchmark suites cataloged with task counts, grading oracles, and published results: 14 coding-agent and review entries, 4 security coding benchmarks, and 4 reward-hacking benchmarks ([benchmarks.md](benchmarks.md)). |
| 9 | Empirical studies and telemetry reports cataloged on context files (`AGENTS.md` / `CLAUDE.md`, 6 entries) and linter-in-the-loop or review feedback (3 entries) ([benchmarks.md](benchmarks.md#empirical-studies-on-context-files-and-linter-in-the-loop-guardrails)). |
| 122–207 | Paired tasks required by an exact two-sided McNemar's test to detect a 10-percentage-point difference at 80% power ($\alpha = 0.05$) across discordant proportions $p_D \in [0.15, 0.25]$ (Connor 1987 asymptotic formula: 116–194; unpaired two-proportion z-test at $p_0 = 0.50 \to 0.60$: 388 per arm / 776 total; [statistics-and-design.md](statistics-and-design.md#paired-binary-inference-mcnemars-test-and-power-calculations)). |
| 4 | Evaluation-design dimensions cataloged alongside statistical inference: multi-run variance (`pass@k` vs `pass^k`), compute/time parity controls, hidden-test isolation and planted-bug harness checks, and multi-reviewer panel metrics ([statistics-and-design.md](statistics-and-design.md)). |

## Files

| File | Contents |
| --- | --- |
| [benchmarks.md](benchmarks.md) | Public repository inventory (`2026-12-30`); SWE-bench Verified/Multilingual/Pro/rebench, Terminal-Bench 2.0/2.1, LiveBench v1/2.0, FeatureBench/FeatureArc/SWE-EVO, and `c-CRAB`; security evals (CyberSecEval 1–4, SeCodePLT, CWEval, BaxBench); empirical `AGENTS.md`/`CLAUDE.md` and linter-in-the-loop studies; documented failure modes (reward hacking, contamination, test/feature deletion, prose bloat). |
| [statistics-and-design.md](statistics-and-design.md) | Paired McNemar power and sample-size tables; Wilson and Newcombe Method 10 confidence intervals; 4-arm 2×2 factorial multiplicity, interaction inflation, and Kish clustered design effects for chained tasks; `pass@k` vs `pass^k`, variance decomposition, and inference nondeterminism; cost/token/wall-time parity controls; hidden-test isolation and planted-bug sanity checks; multi-reviewer panel metrics (TPR, FPR, severity calibration, inter-reviewer overlap, $k$-of-$m$ aggregation). |

## Method

- arXiv paper abstracts, version dates, author lists, and full HTML texts were fetched directly from `https://export.arxiv.org/api/query` and `https://arxiv.org/html/<id>` on 2026-12-30.
- GitHub repository star counts, SPDX license identifiers, default branches, `HEAD` commit SHAs, READMEs, release gates (`v2/GATE.md`), and task directory counts were queried through the GitHub REST API (`gh api`) on 2026-12-30.
- Engineering posts from Anthropic (`anthropic.com`), METR (`metr.org`), and Thinking Machines Lab (`thinkingmachines.ai`) were fetched directly on 2026-12-30.
- Bibliographic DOIs for statistical reference papers were verified through the Crossref REST API (`api.crossref.org`) on 2026-12-30.
- All sample-size, exact binomial McNemar power, Wilson interval, Newcombe Method 10 interval, Kish design-effect, `pass@k`/`pass^k`, and $k$-of-$m$ ensemble probability tables in [statistics-and-design.md](statistics-and-design.md) were computed numerically in Python and verified directly against the cited closed-form equations.

## Coverage limits

- Private and held-out benchmark splits (SWE-bench Pro's 276 commercial tasks and 858 held-out tasks, LiveBench 2.0's private scored suites, and internal lab evaluations at OpenAI, Anthropic, and Warp) are documented solely from their authors' published papers, repositories, and posts.
- OpenAI's February 23, 2026 and July 8, 2026 audit blog URLs returned HTTP 404 to automated non-browser HTTP requests on 2026-12-30; their canonical URLs, publication dates, and reported defect percentages are cross-checked against indexed summaries and primary citations in SWE-Bench Pro V2 ([arXiv:2610.24206](https://arxiv.org/abs/2610.24206)) and SWE-Bench Pro Verified ([arXiv:2609.08149](https://arxiv.org/abs/2609.08149)).
- Published leaderboard resolution rates and GitHub star counts reflect the 2026-12-30 snapshot and shift as models, harnesses, and task splits update.
- Decisions on how `coding-kit` implements its `0.6` evaluation harness belong outside `atlases/`.
