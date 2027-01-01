# Atlases

An atlas is a research catalog on one topic: what public projects and companies do about it, with sources.

An atlas holds facts only. It makes no recommendation and records no decision.

| Atlas | Topic | Snapshot |
| --- | --- | --- |
| [go-lint](go-lint/README.md) | Linting, static analysis and code-quality practice in Go | 2026-11-03 (toolchain & skills refreshed 2026-12-10) |
| [github-actions](github-actions/README.md) | Hardening, linting and governance of GitHub Actions CI | 2026-12-13 |
| [terraform](terraform/README.md) | Linting, testing, security scanning and module practice in Terraform and OpenTofu | 2026-12-13 |
| [docker](docker/README.md) | Image builds, Dockerfile linting, image scanning, signing and Compose practice | 2026-12-13 |
| [kubernetes](kubernetes/README.md) | Manifest and Helm chart linting, validation, policy and security practice in Kubernetes | 2026-12-13 |
| [typescript](typescript/README.md) | Type checking, linting, formatting and agent practice in TypeScript, and the facts behind the first slice's open picks | 2026-12-13 (React Compiler, Vite+ and Rolldown 2026-12-24; Expo and React Native 2026-12-30) |
| [html-css](html-css/README.md) | Linting, validation, formatting, accessibility and browser-compatibility checks for HTML (with htmx and templates) and CSS (with Tailwind CSS v4) | 2026-12-13 |
| [picks](picks/README.md) | One library, service or tool per job: data and infra clients, service providers, application libraries | 2026-12-14 (Cloudflare limits 2026-12-24) |
| [sql](sql/README.md) | Linting, checking and testing SQL migrations and queries, PostgreSQL first, and the decisions the SQL kit needs | 2026-12-15 (policies, JIT, partial indexes and pipelines measured 2026-12-28) |
| [agent-sdlc](agent-sdlc/README.md) | Agentic software engineering, harness engineering, software factories, empirical build field reports and recurring practices | 2026-12-18 (lab guidance 2026-12-25) |
| [skills](skills/README.md) | Agent Skills specification, distribution tooling, public skill repositories, security scanners and evaluation evidence | 2026-12-18 |
| [ui-ux](ui-ux/README.md) | Mobile platform guidelines (Apple HIG, One UI, Material 3), interface writing, RTL mechanics, mobile browser quirks, and UI/motion libraries | 2026-12-18 |
| [cli-tools](cli-tools/README.md) | Developer CLIs, agent harnesses and TUI tools, and empirical CLI-vs-MCP evidence | 2026-12-18 |
| [craft-orgs](craft-orgs/README.md) | Anomaly (`anomalyco`), Blood, Kit Langton (`kitlangton`), `e2e-inc`, `EverythingOpenSource`, `openai/codex`, `xai-org`, `biomejs/biome` and `kenn-io`: rewrites, ports between languages, harnesses, static rules, deterministic testing, release security, and agent workflows | 2026-12-18 (Kenn and ports 2026-12-22; Blood rewrites 2026-12-30; Blood 0.0.30 2027-01-01) |
| [bun](bun/README.md) | Bun 1.5's built-in type checker, linter, formatter, test runner, package manager and AOT compiler: the upstream each follows, documented differences, the practices Bun states, measurements against this repository's toolchain, and how common service dependencies run under it | 2026-12-20 |
| [runtimes](runtimes/README.md) | Node 26, Bun 1.5 and Cloudflare Workers side by side: built-ins, permission models, Workers' limits, Node against Bun for startup, memory, CPU work and HTTP throughput, and how common service dependencies behave on each | 2026-12-20 |
| [rpc](rpc/README.md) | Protobuf schema changes (`buf`), and deadlines, message sizes, plaintext transport and request validation in Connect and gRPC for Go and TypeScript | 2026-12-20 |
| [laravel](laravel/README.md) | What a batteries-included web framework ships: Laravel PHP 13.x's first-party components, and how its official Go and Rust ports (v0.4.0) do validation, request binding, models, migrations, the CLI, testing, and their own lint, CI and release setup | 2026-12-20 |
| [repo-layouts](repo-layouts/README.md) | How 17 public repositories that ship rules, linter configs, templates or agent skills arrange their top-level folders | 2026-12-21 |
| [security-tools](security-tools/README.md) | Open-source supply-chain, static-analysis, secret-scanning, CI/CD hardening, release-signing and dynamic-testing tools: releases, licenses, network needs, and measured or published false positives | 2026-12-21 |
| [application-security](application-security/README.md) | Nine public attack lists (OWASP, CWE, PortSwigger and others), a sample of each attack in TypeScript, Go, Blood, Python and Rust with the check that reports it, the OWASP line and platform API against it, and security skills | 2026-12-23 (Python and Rust samples 2026-12-30) |
| [python](python/README.md) | The Python 3.15 toolchain (uv, Ruff, ty and the other type checkers), the libraries for each common job, and what open-source checkers report and miss | 2026-12-28 |
| [rust](rust/README.md) | Rust 1.101.0, Edition 2024, `rustc` and Clippy 0.1.101 lint inventories, `rustfmt`, Cargo supply-chain controls, service/library/CLI crate picks, and static security tooling | 2026-12-28 |
| [swift](swift/README.md) | The Swift 6.4 toolchain, SwiftPM, SwiftLint and SwiftSyntax, server libraries, iOS and macOS platform security, the Swift side of Expo, Nitro and Turbo Modules, and what a Linux runner can check | 2026-12-30 |
| [kotlin](kotlin/README.md) | The Kotlin 2.5 toolchain, Gradle's lock and verification files, detekt, ktlint and Android Lint, server libraries, Android and Compose platform security, and the Kotlin side of Expo, Nitro and Turbo Modules | 2026-12-30 |
| [csharp](csharp/README.md) | .NET 11 and C# 15, NuGet's supply-chain controls, the Roslyn analyzers and what each one reports on the same mistakes, and the libraries for each common job of a service | 2026-12-30 |
| [testing](testing/README.md) | Deterministic simulation, virtual clocks, property-based testing, fuzzing and mutation testing in eight languages | 2026-12-30 |
| [observability](observability/README.md) | Structured logging, types that hide a secret, log injection, OpenTelemetry's conventions and SDKs, metrics with too many label values, and profiling, in eight languages | 2026-12-30 |
| [rewrites](rewrites/README.md) | Rewrites from one language to another in 2026, how each was compared with its original, and what went wrong | 2026-12-30 |
| [evals](evals/README.md) | Public benchmarks for coding agents, studies of context files and of linters in the loop, how evaluations fail, and the statistics of paired tasks | 2026-12-30 |

## Conventions

- One folder per atlas. Its `README.md` gives the scope, the snapshot date, the method, the files and the coverage limits.
- Every fact names its source, or sits in a file whose introduction names the source for all of it.
- Quotes are verbatim. A count says what was counted and how.
- A snapshot is dated: its facts are true as of that date. A fact read later carries its own date.
