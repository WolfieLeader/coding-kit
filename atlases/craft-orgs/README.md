# Craft organizations and engineering ecosystems atlas

Facts about how selected high-velocity open-source organizations and practitioners structure repositories, language rewrites, verification harnesses, deterministic testing, release security, and coding-agent workflows: **Anomaly** (`anomalyco`, including **Blood**), **Kit Langton** (`kitlangton`), **e2e** (`e2e-inc`), **Everything Open Source** (`EverythingOpenSource`), **OpenAI Codex** (`openai/codex`), **xAI** (`xai-org`), **Biome** (`biomejs/biome`), and **Kenn Software** (`kenn-io`). It also records what proved six ports to another language and one engine used from three.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-18, for GitHub API repository metadata (stars, licenses, default branches, primary languages, push dates), `README.md`, `AGENTS.md`, `package.json`, `PRINCIPLES.md`, `DETERMINISM.md`, and primary websites (`anoma.ly`, `blood-lang.org`).
- The Blood compiler and the first wave of programs rewritten in it were read on 2026-12-23, at the commits that their pages link. Blood `0.0.24`–`0.0.28`, the later waves of Blood programs and Anomaly's launches of late December were read on 2026-12-30, and Blood `0.0.29` and `0.0.30` on 2027-01-01.
- Kenn, the ports and the linters' own tests were read on 2026-12-22, at the commits that each page links.
- All quotes in this atlas are verbatim from the primary pages and repositories cited beside them.

## Numbers

| Count | What was counted |
| ---: | --- |
| 7 | GitHub organizations and accounts surveyed (`anomalyco`: 110 public repos; `kitlangton`: 375 public repos; `e2e-inc`: 35 public repos; `EverythingOpenSource`: 13 public repos; `openai/codex`; `xai-org`: 12 public repos; `biomejs/biome`). |
| 14 | Primary `anomalyco` repositories inspected in detail ([anomaly.md](anomaly.md) and [blood.md](blood.md)): `opencode`, `rune`, `hex`, `opentui`, `darkline`, `nightmail`, `tear`, `textjs`, `psychoscript`, `strobe`, `blood`, `thorn`, `casket`, and `bpack`. |
| 8 | Blood-language artifacts documented ([blood.md](blood.md)): 5 CLI drop-ins (`bgrep`, `bfd`, `bdu`, `bjq`, `bawk`) plus 3 systems tools (`thorn`, `casket`, `bpack`). |
| 9 | `kitlangton` repositories inspected in detail ([kitlangton.md](kitlangton.md)): `scrawl`, `2password`, `skills`, `effect-solutions`, `effect-institute`, `stack`, `motel`, `ghui`, and `psychopomp`. |
| 5 | `e2e-inc` repositories inspected in detail ([e2e-and-oss.md](e2e-and-oss.md)): `e2e`, `e2e-software-factory`, `e2e-bench`, `scout`, and `unbox-ai`. |
| 5 | Additional reference repositories inspected ([codex-and-xai.md](codex-and-xai.md)): `openai/codex`, `xai-org/grok-build`, `xai-org/x-algorithm`, `xai-org/xai-sdk-ts`, and `biomejs/biome`. |
| 7 | Six ports between languages and one engine used from three, with what each was compared with ([kenn-and-ports.md](kenn-and-ports.md)). |
| 12 | Cross-cutting engineering mechanisms mapped across the surveyed repos ([cross-cutting-patterns.md](cross-cutting-patterns.md)). |

## Files

| File | Contents |
| --- | --- |
| [anomaly.md](anomaly.md) | Anomaly (`anoma.ly`, `anomalyco`): repository catalog, Rust/TypeScript/Zig architecture, `tear` deterministic simulation framework (`PRINCIPLES.md`, `DETERMINISM.md`), `psychoscript`, `strobe`, and per-repo `AGENTS.md` / CI / lint / release security practices. |
| [blood.md](blood.md) | Blood (`blood-lang.org`, `anomalyco/blood`): compiler releases `0.0.19` and `0.0.24`–`0.0.30`, the amount of public Blood code, the `bandage` linter, language properties, published benchmarks for `bgrep`/`bfd`/`bdu`/`bjq`/`bawk`, and systems infrastructure written in Blood (`thorn`, `casket`, `bpack`). |
| [blood-runtimes-and-ui.md](blood-runtimes-and-ui.md) | Blood's compile targets and first-party packages, `blood-scanner`, and 18 public Blood apps, UI libraries and runtimes, among them `switchblade`, `bloodshot`, `blood-web` and `crypt` (2026-12-30). |
| [blood-ports.md](blood-ports.md) | 37 programs rewritten in Blood or from it (17 on 2026-12-23, 20 on 2026-12-30): what each compares itself with, how differences are recorded, and what went wrong. |
| [kitlangton.md](kitlangton.md) | Kit Langton (`kitlangton`): Effect v4 skills and learning apps, agent-first CLIs (`scrawl`, `2password`, `stack`, `motel`, `ghui`, `psychopomp`), and documented safety/verification conventions. |
| [e2e-and-oss.md](e2e-and-oss.md) | `e2e-inc` (`e2e`, `e2e-software-factory`, `e2e-bench`, `scout`, `unbox-ai`, `.dev/skills/writing-tests/SKILL.md`) and `EverythingOpenSource` (`our-community`, `open-source-events`, `open-source-sprints`). |
| [codex-and-xai.md](codex-and-xai.md) | `openai/codex` (`clippy.toml`, `pnpm-workspace.yaml`), `xai-org` (`grok-build`, `x-algorithm`, `xai-sdk-ts`), and `biomejs/biome` (`@biomejs/biome@2.6.11` rule catalog). |
| [formal-and-cross-language.md](formal-and-cross-language.md) | `aidenybai/tla-ts` (native TypeScript TLA+ checker, published benchmarks and skip/domain limits) and Rust/Clippy, Blood, Go (`staticcheck`/`gosec`/`kit-vet`), Biome, and `cargo-deny` rule sources. |
| [kenn-and-ports.md](kenn-and-ports.md) | Kenn's shared lint configuration, analyzers and review panel, and what proved six ports between languages and one engine used from three. |
| [cross-cutting-patterns.md](cross-cutting-patterns.md) | Matrix of recurring verification, linting, testing, release-security, and agent-ergonomics mechanisms observed across the surveyed organizations. |

## Method

- Organization profiles and repository lists were queried via the GitHub REST API (`gh api` / `gh repo list`) on 2026-12-18.
- Primary `README.md`, `AGENTS.md`, `PRINCIPLES.md`, `DETERMINISM.md`, `package.json`, `SKILL.md`, and helper scripts (`scripts/code-shape.py`) were fetched directly from each repository's default branch on 2026-12-18.
- `https://anoma.ly/` and `https://blood-lang.org/` were fetched directly on 2026-12-18.
- Published benchmarks (`blood-lang.org`, `anomalyco/blood`, `anomalyco/bpack`, `anomalyco/strobe`) are reported as published by their authors and attributed accordingly; this atlas did not independently re-run them.

## Coverage limits

- Private repositories referenced in public docs (for example `anomalyco/secrets` or `anomalyco/blood-private`) were not inspected.
- The Blood facts from 2026-12-18 are older than the public compiler, and come from `blood-lang.org`, the `anomalyco/blood` README, `thorn`, `casket` and `bpack`. The first section of [blood.md](blood.md) is about the compiler itself.
- Star counts, package versions, and push dates reflect the 2026-12-18 snapshot and change continuously.
