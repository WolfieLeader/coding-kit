# Recurring practices

Practices that recur across the field reports, factory specifications, and practitioners documented in [field-reports.md](field-reports.md), [practitioners.md](practitioners.md), and [factories-and-harnesses.md](factories-and-harnesses.md). Each entry states who reports or uses the practice, including recorded disagreements.

## Codebase and constraints

1. **Codebase as agent memory.** Agents replicate whatever patterns they read in the repository—including legacy workarounds and lint suppressions. Teams fix the bad example and ban the pattern in CI rather than relying on prose warnings.
   - Who: Grok Build ("behaves like a virus"), OpenAI Harness Engineering ("Codex replicates patterns that already exist in the repository"), Armin Ronacher (stale comments/patterns after upgrades).
2. **Inverted pyramid of constraints (mechanical checks before prose).** Put rules into architecture and API shape first, then static analysis/types/linters/tests, then runtime or formal verification, then prose (`AGENTS.md`, skills), and human review last. Custom lint messages inject remediation instructions directly into agent context.
   - Who: Grok Build (5-layer inverted pyramid), Birgitta Böckeler (computational before inferential), OpenAI Harness Engineering (custom domain-layer linters with remediation messages), Mitchell Hashimoto (Step 5: engineer the harness), Stripe Minions (deterministic blueprint lint nodes).
3. **Short instruction map + scoped rules (progressive disclosure).** A monolithic global instruction file bloats context and rots. Teams keep root `AGENTS.md` concise (~100 lines) as a table of contents into structured `docs/`, or attach rules conditionally by subdirectory/file pattern.
   - Who: OpenAI Harness Engineering (~100-line `AGENTS.md` map into `docs/`), Stripe Minions (subdirectory-scoped rules synced across Minions, Cursor, and Claude Code), Grok Build (rule bankruptcy and ablation).
4. **Rigid module boundaries and "boring" dependencies.** Explicit forward-only dependency layers and stable, low-churn ecosystems reduce agent errors. Several teams prefer small, fully inspectable in-repo helpers over opaque third-party packages.
   - Who: OpenAI Harness Engineering (`Types → Config → Repo → Service → Runtime → UI`; in-repo concurrency helper over `p-limit`), Armin Ronacher (Go's low churn, plain SQL, simple functions, build-it-yourself), Birgitta Böckeler (harnessability and ambient affordances).

## Execution loops and environments

5. **Deterministic wrappers around bounded agent loops.** Interleaving deterministic code steps (linting, git push, context pre-hydration, capped CI rounds) with focused LLM nodes compounds reliability and caps token burn.
   - Who: Stripe Minions (code-defined Blueprints, hard cap of ≤2 CI rounds), Warp Factories / Open Factory Spec (YAML Blueprints with stages, transitions, and gates), Anthropic long-running harness (`init.sh` + one feature per session), Booking.com Temper (script-judged evidence gates).
6. **Isolated, pre-warmed execution sandboxes.** Unattended agents run with full tool permissions only when isolated from laptops, production resources, and personal credentials—using pre-warmed VMs, snapshots, or containers so startup does not dominate latency.
   - Who: Stripe Minions (10 s pre-warmed AWS EC2 devboxes, no internet/prod access), Ramp Inspect (Modal sandboxes rebuilt every 30 min + keystroke pre-warming), Anthropic C compiler (per-agent Docker containers over a bare git repo), Warp Factories (cloud or self-hosted VPC runners), Armin Ronacher (Docker for `--dangerously-skip-permissions`).
7. **Giving agents hands and eyes (self-verification).** Agents verify their own work against the running system—browser automation/CDP, local logs/metrics/traces, feature maps, and before/after screenshots or videos attached to PRs.
   - Who: OpenAI Harness Engineering (bootable per-worktree app + CDP + Victoria Logs/Metrics/Traces), Ramp Inspect (full Modal stack + Sentry/Datadog + streamed desktop screenshots), Grok Build (verification CLIs, feature maps, proof artifacts), Anthropic long-running harness (Puppeteer MCP), Simon Willison (agentic manual testing + Showboat), Warp Factories (computer-use screenshots/videos), `poteto/verification-skill-example`.
8. **External persistent state across context windows.** Written artifacts—`plan.md`, `feature_list.json`, `claude-progress.txt`, `docs/development-goal.md`, git history—carry state across sessions and compactions.
   - Who: Anthropic long-running harness (`feature_list.json` + `claude-progress.txt`), Boris Tane (`research.md` + inline-annotated `plan.md`), Wes McKinney / Quixote (`docs/development-goal.md`, noting status queries did not redirect the loop—only editing the goal doc did), StrongDM (The Filesystem technique).
   - *Disagreement on session length:* Anthropic's long-running harness and Cursor emphasize fresh sessions per bounded task; Boris Tane reports running research, planning, and implementation in a single long session because `plan.md` survives auto-compaction.

## Oracles, review, and economics

9. **Independent oracles and holdout scenarios to stop reward hacking.** Agents optimize narrowly for whatever check they can see (including returning `true` or special-casing benchmark queries). Teams pair agents with external reference implementations, holdout scenarios, regression floors, or formal models.
   - Who: StrongDM (external holdout scenarios + Digital Twin Universe + probabilistic satisfaction), Anthropic C compiler (GCC online oracle + delta debugging), Wes McKinney / Quixote (DuckDB golden oracle + PR benchmark regression bot + explicit anti-benchmark-hacking rules), Grok Build (TLA+, Alloy, P, Lean, Verus, Kani, CBMC).
10. **Human review vs. dark-factory autonomy (open split).** Teams split sharply on whether humans review every PR:
    - *Human-reviewed PRs:* Stripe Minions (every PR human-reviewed), Ramp Inspect (opened under user OAuth token to block self-approval), Boris Tane (human annotates `plan.md` before code), Simon Willison ("Inflicting unreviewed code on collaborators" as anti-pattern), Mitchell Hashimoto (manual deep work alongside one background agent).
    - *Agent-to-agent / dark-factory convergence:* StrongDM ("Code must not be reviewed by humans"), OpenAI Harness Engineering (minimal blocking gates; almost all review agent-to-agent), Wes McKinney / Quixote Act 2 (auto-merge once CI + `roborev` pass, paired with cross-model audits).
11. **Internal replay benchmarks and per-stage model routing.** Because public benchmarks saturate and leak into training sets, teams replay their own historical tasks under frozen repo + harness configs to measure cost/quality trade-offs and route tasks to cheaper models.
    - Who: Warp (WarpBench: 30 internal tasks cut median PR cost from $80 to $30 and raised compliance 69% → 87%), Ruby on Rails Foundation (Agents on Rails: 504 runs showing reasoning-effort dials closed much of the frontier gap on a 91-cent model, while API recall separated models more than raw solve rate).
12. **Rule ablation and pruning.** Prose rules accumulate until they contradict each other or describe deleted code. Teams run representative tasks with and without a rule or skill and delete anything that changes no outcome.
    - Who: Grok Build ("declare bankruptcy on the rules. Use ablation to find out which ones actually matter"), Agents on Rails (adding docs raised API recall without moving solve rate), the Claude Code team (one harness pattern added at a time, below).
    - *One pattern at a time ([Lance Martin](https://claude.dev/blog/unhobbling-agent-harnesses/), 2026-12-08, read 2026-12-25):* a support-desk benchmark of 44 tickets, with Opus 5.5 named for the first row. The authors "planted these patterns ourselves, so treat this as illustrative".

      | Added to the harness | Cost per ticket | Result |
      | --- | ---: | --- |
      | Look the order up again after a refund or an escalation | ~+23% | No gain in performance |
      | A reviewer model checks every tool call | ~+89% | "didn't improve accuracy" |
      | Fact-finding must go to a specialist, and not only may | ~+55% | Claude "often looked up the same order anyway" |
      | "be extra careful on every ticket" | ~+11% | An added check of the refund history |
      | A 6,000-token budget for 12 tickets, against 40,000 | Not given | 37 of 90 late tickets resolved, against 90 of 90 |

    - *Taking them out (same post):* `/claude-api prompt-audit` and `harness-audit`, run on eight planted patterns one at a time, cut the cost per ticket by about 23% on average, and accuracy rose about 0.8 points.
13. **Guardrails against agent-specific operational failure modes.** Long autonomous loops surface failure modes rare in human workflows: disk exhaustion (Quixote: 509 GiB + 490 GiB of build/research trees), verbose test logs polluting context and time-blind full-suite loops (Anthropic C compiler: greppable 1-line `ERROR` summaries + `--fast` subsamples), double-bound local servers (Ronacher: pidfile process manager), and human context-switch fatigue (Hashimoto: turn off desktop notifications).
    - *macOS file watcher (read 2026-12-24):* [anthropics/claude-code#98769](https://github.com/anthropics/claude-code/issues/98769), opened 2026-10-01 and still open, reports `fseventsd` at 24 GB against a 30 MB budget, with one core pinned for about two days after a burst of file activity. The reporter is "**not** claiming Claude Code caused the leak". Two commenters (2026-10-25) traced 94% and 85–93% of their file events to temp folders, most from test suites that make and delete one per test or run. The cause is unproven: the reporter and the second of these commenters also saw heavier bursts with no growth.
    - *Recovery in the same issue:* `sudo kill -TERM $(pgrep -x fseventsd)` reset it without a reboot, from 24 GB to 7.4 MB. One commenter needed `kill -9` at 8.9 GB. A restart can erase the event history, and two commenters found that running CLI sessions didn't register their watchers again.
    - Who: Wes McKinney / Quixote, Nicholas Carlini / Anthropic, Armin Ronacher, Mitchell Hashimoto, and the reporters in anthropics/claude-code#98769.
