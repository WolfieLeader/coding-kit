# Cross-language rewrites atlas

Dated facts about 2026 language rewrites and ports across Blood and mainstream systems languages (Rust, C++20, Zig, Go, Python, C++), the parity harnesses used to compare new implementations against their originals, and the failure modes recorded in those projects.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-30.
- GitHub repository metadata, default-branch commit SHAs, release tags, issue states, READMEs, conformance docs, and harness source files were queried live via `gh api` on 2026-12-30.
- Engineering posts from Anthropic (`2026-11-25`), Google (`2026-08-24`), Bun (`2026-07-08`), Ladybird (`2026-02-23`), and Kenn Software (`2026-12-18`) were read or cross-checked on 2026-12-30.
- Earlier Blood and TypeScript port snapshots from [`../craft-orgs/blood-ports.md`](../craft-orgs/blood-ports.md) (`2026-12-23`) and [`../craft-orgs/kenn-and-ports.md`](../craft-orgs/kenn-and-ports.md) (`2026-12-22`) were re-verified against each repository's live HEAD on `2026-12-30`, noting changes in commit SHA, test counts, and issue state.
- All counts, pass rates, token spends, and benchmark numbers are reported by their respective authors and projects. None of the target repositories was built or benchmarked locally.

## Numbers

| Count | What was counted |
| ---: | --- |
| 20 | Primary rewrite case studies documented in [case-studies.md](case-studies.md): 6 late-2026 Blood rewrites, 7 earlier Blood ports re-checked at their 2026-12-30 commits, and 7 mainstream cross-language rewrites (Python, C, Zig, C++, and Go to Rust or C++20). |
| 9 | More Blood programs read after Blood `0.0.28`, in a shorter section of [case-studies.md](case-studies.md): 5 ports and 4 new programs. |
| 21 | Public GitHub repositories queried live via `gh api` on 2026-12-30: 16 rewrite repositories (6 late-2026 Blood rewrites, 7 earlier Blood ports including `anomalyco/blood` holding `bsqlite`/`bconform`/`tls-limbo`, and 3 TypeScript ports), 3 `blood-anything` parity-harness repositories, and 2 paired-benchmarking repositories (`anomalyco/strobe`, `anomalyco/bpack`). |
| 5 | Primary external engineering posts cited for non-Blood rewrites (Anthropic Messages API, Google `giflib-rs`, Bun, Ladybird LibJS, and Kenn Software `tspp`). |
| 10 | Verification harness categories and documented failure modes cataloged in [verification-patterns.md](verification-patterns.md). |
| 3 | Standalone `blood-anything` parity-verification tools inspected at their 2026-12-30 commits (`vincentkoc/blood-anything`, `0xCydral/blood-anything`, `cmdr-chara/blood-anything`). |

## Files

| File | Contents |
| --- | --- |
| [case-studies.md](case-studies.md) | Live-verified facts on 6 late-2026 Blood rewrites (`anomalyco/hex` Blood Hex, `R44VC0RP/bleed`, `s-kris/transfuse`, `context-dot-dev/blood-browser`, `Heman10x-NGU/llama.blood`, `MarrowMC/marrow`), 9 Blood programs read after `0.0.28` (5 ports, 4 new), 7 earlier Blood ports (`bsqlite`, `bsed`, `bloody-tsc`, `bgpu`, `thermite`, `rebound`, `temporal-blood`), and 7 mainstream cross-language rewrites (Anthropic Messages API, Google `giflib-rs`, Bun, Ladybird LibJS, `tsrs`, `ts-rust`, `tspp`). |
| [verification-patterns.md](verification-patterns.md) | Factual taxonomy of 10 parity-harness categories and recorded failure modes: CLI batch compare, HTTP shadow-replay, stateful session and event-order compare, differential fuzzing, normalization and over-normalization hazards, `passing.txt` and stale-`differs` ratchets, golden freezes before removing the original, planted-cheat self-verification, weakened-assertion audits, and interleaved ABBA / `strobe` / published-numbers drift checks. |

## Method

- For every public GitHub repository, `gh api` fetched repository metadata, default-branch (and `blood`-branch for `anomalyco/hex`) HEAD commit SHAs, file trees, release tags, issue states, and raw contents of verification scripts, parity matrices, test suites, and benchmark tables.
- Primary web posts at `anthropic.com`, `bun.com`, `ladybird.org`, and `kenn.io` were fetched directly on `2026-12-30` to confirm exact publication dates, figures, and verbatim quotes.
- Exact commit SHAs, release versions, file paths, and line numbers are linked inline for each claim; where a figure changed between the earlier `2026-12-22`/`2026-12-23` snapshots and `2026-12-30`, both states are dated explicitly.

## Coverage limits

- Private repositories and internal codebases referenced in public posts (such as Anthropic's Messages API repository, Google's internal `giflib-rs` repository, `context-dot-dev/blood-browser` pre-public development commits, and `tsrs` private monorepo runs) were not inspected.
- Direct HTTP fetch of `https://bughunters.google.com/blog/scaling-memory-safety` returned a JavaScript-rendered shell with only the page title; its figures (`~3,000` C lines, `>30 million` real GIFs, `>200 million` differential fuzzing iterations over 6 days, `CVE-2026-26740`, publication date `2026-08-24`, authors Bastian Kersting and Max Hils) were corroborated across multiple indexed summaries on `2026-12-30` and are attributed to that post.
- CI workflow logs were not executed or inspected unless explicitly linked from a repository's own conformance documentation; descriptions of CI gates state what the checked-in workflows and scripts declare.
- Repository star counts, commit SHAs, test totals, and binary sizes reflect the `2026-12-30` snapshot and change continuously.
