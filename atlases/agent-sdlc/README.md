# Agentic SDLC atlas

How software engineering teams, AI labs, and tool builders structure the software development lifecycle around coding agents: empirical build field reports, harness engineering, software factories, context management, verification loops, and recurring practices across public repositories and publications.

## Snapshot

- Date: 2026-12-18 (the Claude Code team's and OpenAI's December posts, Cursor's two and one paper: 2026-12-22; the `fseventsd` issue: 2026-12-24; the Opus 5.6 post, and more of two of the Claude Code team's: 2026-12-25), for web pages, benchmark reports, and GitHub repository metadata (stars, licenses, default branches, and latest push dates).
- All quotes in this atlas are verbatim from the primary pages and repositories cited beside them.

## Numbers

| Count | What was counted |
| ---: | --- |
| 8 | Empirical build field reports and production agent deployments documented with quantitative telemetry ([field-reports.md](field-reports.md)): Quixote, Anthropic C compiler, OpenAI Harness Engineering, Stripe Minions, Ramp Inspect, StrongDM Software Factory, Warp WarpBench, and Agents on Rails. |
| 16 | Labs, teams, practitioners and one paper whose methodology, harness, and workflow publications were surveyed ([practitioners.md](practitioners.md)). |
| 20 | Public software-factory specs, agent harnesses, orchestrators, and reference repositories inventoried with live GitHub API metadata ([factories-and-harnesses.md](factories-and-harnesses.md)). |
| 13 | Recurring practices documented across companies, field reports, and practitioners ([recurring-practices.md](recurring-practices.md)). |

## Files

| File | Contents |
| --- | --- |
| [field-reports.md](field-reports.md) | Empirical build reports and production deployments: prompt/token volumes, PR throughput, costs, verification oracles, architectures, and documented failure modes. |
| [practitioners.md](practitioners.md) | Methodology and harness essays from AI labs, platform teams, and individual engineers, with verbatim quotes and taxonomies. |
| [factories-and-harnesses.md](factories-and-harnesses.md) | Open software-factory specifications (Open Factory Spec, Factory Blueprints, Attractor), agent harnesses, and orchestrator repositories with stars, licenses, and architecture facts. |
| [recurring-practices.md](recurring-practices.md) | Practices that recur across the surveyed field reports, factories, and practitioners, naming who reports or uses each one. |

## Method

- Primary engineering posts, specifications, and documentation pages were fetched directly on 2026-12-18 and read in full.
- GitHub repository counts, licenses, default branches, descriptions, and latest push dates were queried through the GitHub REST API on 2026-12-18.
- Quantitative metrics (PR volume, token counts, costs, pass rates) are reported as published by their authors and attributed accordingly; this atlas did not independently reproduce the benchmarks or builds.

## Coverage limits

- Private internal codebases (Stripe, Ramp, OpenAI's internal beta, StrongDM's Digital Twin Universe, Warp's internal factory) are documented solely from their teams' published posts and specifications.
- Only written primary posts, documentation pages, and public repositories are cited here; video talks without a published written page or transcript are omitted.
- Repository star counts and push dates reflect the 2026-12-18 snapshot and change continuously.
