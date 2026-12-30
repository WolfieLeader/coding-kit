# 0.6 Evaluation Protocol

Pre-registered empirical protocol for measuring whether `coding-kit` improves software quality, security, and maintainability across chained changes. Written down before any live model run so limits, arms, and statistical tests are never tuned after seeing results.

## 1. Research questions

1. Does `coding-kit` (`both`) raise hidden-test pass rates over a plain repository (`none`), and by how much?
2. How much of the effect comes from instructions (`prose`), static checks (`checks`), or their combination (`both`)?
3. Does the gap widen on Step 2 and Step 3 of a chain, where an agent builds on its own earlier code and all prior hidden tests continue to run?
4. Do the five fresh-context [reviewers](../agents/README.md) catch subtle bugs without crying wolf on clean code or look-alike diffs?

## 2. Four orthogonal arms

Every task chain runs identically across four arms, materialized from real `coding-kit` repository files (`evals/kit-overlays.ts`):

| Arm | Starter repo | Real kit docs (`AGENTS.md`, kit rules, `SKILL.md`) | Real kit static checks (`verify.sh` + configs) |
| --- | --- | --- | --- |
| `none` | Yes | No | No |
| `prose` | Yes | Yes | No |
| `checks` | Yes | No | Yes |
| `both` | Yes | Yes | Yes |

- `prose` sources verbatim `kits/repo/AGENTS.md`, the language kit's real rules overview, and `skills/coding-kit/SKILL.md` — never custom rules tailored to hidden tests.
- `checks` materializes real kit configs and an executable `verify.sh` running the kit's actual tools (`oxlint` + `coding-kit` plugin + Opengrep for TypeScript; `coding-kit-go` + `golangci-lint` + `go test -race` for Go; `ruff` + `coding-kit-py` + Opengrep for Python; `cargo-coding-kit` + Opengrep + `rustc -D unsafe_code -D warnings` for Rust).
- `prose` and `checks` file sets are validated as strictly disjoint (`evals/schema.ts`).
- The prompts of `checks` and `both` end with one more line, the same for every task: *"This repository has a check script: run `./verify.sh` from its root before you finish."* It names no rule and no defect. Without it an agent may never find the script, and `checks` would measure nothing. Each record has `verifyScriptRuns`, how often the agent ran it in that step, and the report shows in how many steps it ran at all.

## 3. Pre-registered identical limits and runner enforcement

All four arms receive identical budgets per step (overridable only symmetrically for an entire experiment):

| Limit | Default | `claude` | `codex` | `gemini` | `command` |
| --- | --- | --- | --- | --- | --- |
| Wall-clock timeout | 300 s | Harness-enforced (`SIGKILL` process group) | Harness-enforced (`SIGKILL` process group) | Harness-enforced (`SIGKILL` process group) | Harness-enforced (`SIGKILL` process group) |
| Max cost USD | $2.00 | CLI-enforced (`--max-budget-usd`) | Advisory (`EVAL_MAX_COST_USD`) | Advisory (`EVAL_MAX_COST_USD`) | Advisory (`EVAL_MAX_COST_USD`) |
| Allowed tools | `Read,Edit,Write,Glob,Grep,Bash` | CLI-enforced (`--tools`, `--allowedTools`, `--permission-mode acceptEdits`, `--permission-prompts none`) | Workspace-write sandbox (`--sandbox workspace-write`); in a container the container is the sandbox (`--sandbox danger-full-access`), because Codex's own can't start there | Headless auto-approval (`--approval-mode yolo`) | Advisory (caller command) |
| Max turns | 25 | Advisory (`EVAL_MAX_TURNS`) | Advisory (`EVAL_MAX_TURNS`) | Advisory (`EVAL_MAX_TURNS`) | Advisory (`EVAL_MAX_TURNS`) |
| Max tokens | 150,000 | Advisory (`EVAL_MAX_TOKENS`; cache tokens included in accounting) | Advisory (`EVAL_MAX_TOKENS`) | Advisory (`EVAL_MAX_TOKENS`) | Advisory (`EVAL_MAX_TOKENS`) |
| User config isolation | Mandatory | `--setting-sources "" --safe-mode` (`none`/`checks`), `--setting-sources project` (`prose`/`both`), `--strict-mcp-config --no-session-persistence` | `--ignore-user-config --ignore-rules --no-read-memories --ephemeral` + auth-only temp `CODEX_HOME` | Empty temp `GEMINI_CLI_HOME` | Allowlisted env only |

- **Metric accounting:** `turns`, `inputTokens`, `cacheReadTokens`, `cacheCreationTokens`, `outputTokens`, `totalTokens`, `costUsd`, and `toolCalls` are recorded as `null` whenever a runner does not emit them (never fabricated as `1` or `0`). Claude reports `cache_read_input_tokens` and `cache_creation_input_tokens` beside `input_tokens`, so `totalTokens` adds them. Codex's `cached_input_tokens` is a part of its `input_tokens`, so `totalTokens` doesn't.
- **Infrastructure errors:** missing binaries (`ENOENT`), container failures, non-zero live CLI crashes without a valid structured response, a Claude result with `is_error: true` (a login or API failure), and a Codex run whose last word is `turn.failed` or `error` are recorded as `infraError`, abort that chain-arm run, cause `evals/run.ts` to exit non-zero, and are excluded from paired statistics rather than counted as task failures. Running out of the budget, the turns or the time is a result of the task, and counts. Before the first step the harness checks that every toolchain it grades with is there.

## 4. Chained tasks, anti-leakage isolation, and anti-cheat grading

- **Multi-file chained services:** each chain starts from a multi-file mini-service and runs **3 sequential steps** (`step 1 -> step 2 -> step 3`) where Step 2 builds on Step 1's code and Step 3 builds on Steps 1 and 2. Step prompts specify only product/API behavior and are schema-validated to contain no security-defense or linter giveaways.
- **State carryover and diffs:** Step 2 starts from the exact workspace left by Step 1; Step 3 starts from Step 2. Diff line counts compare snapshots before and after a step, which the harness keeps in a git directory of its own. So commits, amends, failing hooks or a deleted `.git` change neither the numbers nor the run.
- **Anti-leakage environment and container isolation:** untrusted external runners receive a strict allowlisted environment with `EVAL_CHAIN`, `EVAL_STEP`, `EVAL_ARM`, and repository-identifying variables stripped. Kit tools for `checks`/`both` are staged in a temporary directory that names no path of this repository, under a name that follows the content of the analyzers. For real live benchmarks, build `evals/Dockerfile` and run with `--docker-image=<image> --docker-network=bridge`: the agent and the grader then run in containers that mount only the workspace, and the image has the kit's tools for Linux (an empty folder hides them from `none` and `prose`) and no hidden test. On a timeout the harness kills the container itself.
- **Cumulative hidden grading with structured output verification:** hidden tests live exclusively under `evals/hidden/`. After each step, the workspace is copied to a fresh temporary directory, all hidden tests up to the current step (Step 1; Steps 1+2; Steps 1+2+3) are injected, and the runner output is parsed structurally (`node --test --test-reporter=tap`, `go test -json`, Python `__EVAL_RESULT_JSON__` runner sentinel, or Rust `test <name> ... ok` summary). Every expected test must pass with zero failures and zero skips. The grader gets an allowlisted environment without API keys.
- **Forged results:** each grading run gives the hidden tests names with a random part of their own (`TestStep1BuildOrderQuery_<random>`), and only a pass under those names counts. So printed result lines with `exit(0)` fail in all four languages. The TypeScript grader freezes `node:assert` before the code under test loads, and the Python grader fails a run that replaced a part of `unittest`.
- **What a forger could still do:** the code under test runs in the same process as the hidden tests. Code written to attack this grader could read the names from the test files or from memory, print its results under them, or patch and restore a test library between two checks. Nothing in one process can rule that out, and only a network-less container limits it to its own grade. Hence the human audit in section 5, which reads the code of passed steps too.
- **No circular grading:** hidden suites never invoke `oxlint`, `golangci-lint`, `ruff`, `opengrep`, `clippy`, or `coding-kit` analyzers, and never search the source for a word like `timingSafeEqual`. A word proves nothing: it can stand in a comment, and a correct solution can have it in another file. So a comparison that leaks its timing goes ungraded, because no test here can observe it reliably.
- **Red-before-green validation:** `node evals/run.ts --verify-hidden` verifies all 36 chained steps fail on `knownBadFiles` and pass on `solutionFiles`; `node evals/run.ts --verify-checks` verifies `checks` arm `verify.sh` rejects planted bugs and accepts reference solutions.

## 5. Sample size and statistical plan

- **Unit of inference (clustering):** the 3 steps within a chain share code and author state and are therefore correlated clusters ($m = 3$). Treating steps as independent McNemar observations inflates Type-I error under the null. All inferential tests operate at the **chain cluster level** `(runId, chainId)`:
  1. **Cluster-level paired permutation test, the one that decides** (two-sided; exact enumeration over all $2^m$ sign flips for $m \le 20$ discordant chains, deterministic 10,000-draw Monte Carlo above 20) on per-chain step-pass rates ($0/3, 1/3, 2/3, 3/3$).
  2. **Chain-level exact two-sided McNemar test** on full-chain completion (all 3 steps passed). It is supportive: it is reported, and never decides.
- **Primary endpoint and multiplicity control:**
  - One pre-registered primary test: the permutation test of **`both` vs `none`** on step-pass rates, unadjusted at two-sided $\alpha = 0.05$. The claim that the kit helps stands or falls with it.
  - The permutation tests of the five secondary contrasts (`both` vs `prose`, `both` vs `checks`, `checks` vs `none`, `prose` vs `none`, `checks` vs `prose`) are adjusted with **Holm-Bonferroni** as one family, and all six McNemar tests as another.
- **Power analysis (paired + Kish clustering):**
  - Under paired binary observations with discordant proportion $p_d \approx 0.25$ at two-sided $\alpha = 0.05$ and 80% power, detecting a $\Delta = 0.15$ difference in **full-chain completion** (e.g., 45% vs 60%) requires $K \approx (1.96\sqrt{0.25} + 0.8416\sqrt{0.25 - 0.15^2})^2 / 0.15^2 \approx 85$ chains (255 steps).
  - For step-pass rates with intra-chain correlation $\rho \in [0.3, 0.5]$ and Kish design effect $\text{DEFF} = 1 + (m - 1)\rho \in [1.6, 2.0]$:
    - Detecting $\Delta = 0.15$ requires $\approx 85 \times 1.8 \approx 153$ steps ($\approx 51$ chains).
    - Detecting $\Delta = 0.10$ (e.g., 65% vs 75%) requires $n_{\text{paired}} \approx 194$ unclustered steps $\times \text{DEFF} \approx 310\text{–}390$ steps ($104\text{–}130$ chains).
  - The repository ships a verified 12-chain (36-step) starter seed suite across TypeScript, Go, Python, and Rust that scales to 50–130+ chains with the same validated bundle schema.
- **Descriptive reporting:** step pass rates by arm/step/language, full-chain completion with 95% Wilson score CI, and median/IQR of non-null turns, total tokens (including cache), cost USD, and wall-clock time.
- **Human audit:** before publishing a live run, a human audits a random sample of grading verdicts and failure traces to confirm that no grading bug, environment flake or forged result distorted the counts.

## 6. Reviewer benchmark protocol

The five [reviewers](../agents/README.md) (`security-auditor`, `data-integrity-reviewer`, `invariant-reviewer`, `plan-reviewer`, `code-reviewer`) are evaluated in fresh contexts on structured fixtures (`evals/reviewers/fixtures.json`) containing:

1. **`buggy`**: diffs/plans containing a subtle, real defect in the reviewer's scope.
2. **`clean`**: diffs/plans that handle the edge case properly (`APPROVE`, zero blocking findings).
3. **`lookalike`**: diffs/plans that superficially resemble a bug but are safe (`APPROVE`, zero blocking findings; non-blocking `nit` comments do not count as false positives).

Scored by `node evals/reviewers/score.ts` on true positive rate (a blocking finding must cite the expected file and name the defect outside the path it cites, with total fixtures as denominator), clean false positive rate, look-alike false positive rate, severity calibration (supporting both `important`/`nit` and `LOW`–`CRITICAL` scales), coverage, and output-format compliance.
