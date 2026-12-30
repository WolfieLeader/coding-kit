# Kits

A kit turns an [atlas](../atlases/README.md) of researched facts into explicit, fixture-proved engineering decisions: every rule of every linter on or off with a one-sentence reason, one pick per job, and copyable configs, guards, and templates.

Every kit lives here, one folder per stack, with its decisions, its configs and templates, and every package it publishes. A new language gets its own folder here. All follow the same contract.

| Kit | Owns |
| --- | --- |
| [Repo](repo/README.md) | What every repository gets, whatever its stack: `AGENTS.md`, `CLAUDE.md`, Claude Code `settings.json`, the diff-aware `verify.ts` and its guards, git hooks, and the pinned, checksum-verified CLI installers (`tools/`) |
| [TypeScript, HTML & CSS](typescript/README.md) | The `coding-kit` npm package (Oxlint rules and configs, `tsconfig` bases, Stylelint, `html-validate`), and [TypeScript templates](typescript/templates/README.md): runtime helpers, tests, TLA+ models and stack starters |
| [Go](go/README.md) | `golangci-lint` profiles (`service`, `library`, `cli`), [Go analyzers](go/analyzers/README.md) (44 `go/analysis` passes), the [`validate`](go/validate/README.md) module, completeness/fixture tests, parallel `Makefile`, route, architecture and `buf` templates |
| [Python](python/README.md) | Every Ruff and ty rule decided, `pyproject.toml` profiles (`service`, `library`, `cli`), one pick per job, 8 Opengrep rules, [Python analyzers](python/analyzers/README.md) (30 rules, on PyPI as `coding-kit`), completeness/fixture tests, parallel `Makefile`, a module-boundary test, and a FastAPI starter |
| [SQL](sql/README.md) | PostgreSQL 18/19 `squawk` decisions, completeness/fixture tests, standalone migration-check script, and database invariant SQL templates (`utc.sql`, `roles.sql`, `indexes.sql`, `query-plans.sql`) |
| [GitHub Actions](github-actions/README.md) | Every `zizmor` audit and `actionlint` check decided, fixtures, copyable `zizmor.yml`, and the `check-workflows.ts` script for pin parity, job timeouts, secrets of a whole job and unchecked downloads |
| [Docker](docker/README.md) | `hadolint`, ShellCheck, BuildKit, and Compose decisions, fixtures, copyable `.hadolint.yaml`, the `check-docker.ts` script for pinning, users, UTC, `.dockerignore` and Compose security, and distroless Go, Rust, Node.js, Bun & Python Dockerfile templates |
| [Kubernetes](kubernetes/README.md) | `kubeconform`, `kube-linter`, and Pod Security Admission decisions, fixtures, and Helm drain-budget test template |
| [Terraform](terraform/README.md) | OpenTofu/Terraform and TFLint (4 rulesets) decisions, copyable `tflint/*.hcl`, the `check-terraform.ts` script, and fixtures |
| [Blood](blood/README.md) | The `coding_kit` Blood package: 36 checks for what Blood 0.0.28 itself accepts, for SQL, attacks, pattern bindings and secrets, and a comparison for programs being rewritten. Every `blood lint` rule decided, a pinned installer, and fixtures |
| [Rust](rust/README.md) | Rust 1.101.0 (Edition 2024) profiles (`service`, `library`, `cli`) with all 258 `rustc` and 841 Clippy lints decided, `cargo-deny` and `clippy.toml` picks, 6 Opengrep security/reliability checks, [Rust analyzers](rust/analyzers/README.md) (34 rules, on crates.io as `coding-kit`), Axum starter, pinned installer, and fixtures |
| [Swift](swift/README.md) | Swift 6.4 profiles (`service`, `mobile`, `native-module`, `library`, `cli`) with all 256 SwiftLint rules decided, 6 Opengrep security/reliability checks, [Swift analyzers](swift/analyzers/README.md) (35 rules, `coding-kit-swift`), `check-apple-config.ts`, pinned installer, and fixtures |
| [Kotlin](kotlin/README.md) | Kotlin 2.5 profiles (`service`, `mobile`, `native-module`, `library`, `cli`) with all 238 detekt rules and 31 Android Lint issues decided, 6 Opengrep security/reliability checks, [Kotlin analyzers](kotlin/analyzers/README.md) (34 rules, `coding-kit-kotlin`), pinned installer, and fixtures |
| [C# and .NET](csharp/README.md) | .NET 11 profiles (`service`, `library`, `cli`) with all 324 `CA*` and 245 `MA*` rules decided, [Roslyn analyzers](csharp/analyzers/README.md) (35 rules, on NuGet as `coding-kit`), a service starter, pinned installer, and fixtures |

## What every kit ships

A new kit is done when it has each of these. The root README's Kits table and this table link every folder in `kits/`, which `completeness.test.ts` checks along with each README's `## Quick start`.

| Part | What it holds |
| --- | --- |
| `README.md` | A `## Quick start` with the exact commands, what each check catches, and its known limits |
| Decisions | Every rule of every tool on or off with a one-sentence reason, in YAML beside the kit |
| Completeness test | Fails when a tool adds or removes a rule, until the rule is decided |
| Fixtures | Bad and good examples, run against the decided config by the kit's tests |
| Rule pages | For each check of the kit's own: its [severity](#severity), why it is there, bad code and good code, in `RULES.md` or a page each. A test runs every example, and fails when a check has none. Rules of other tools link to those tools' docs |
| Pins | Each tool's version in [`kits/repo/tools/tools.tsv`](repo/tools/tools.tsv) (checksum-verified), and the kit names the same version. A language's own toolchain is the exception. Blood's release is a 125 MB folder with no Intel Mac build, so [its kit](blood/scripts/install-blood.sh) installs it. Rust, Swift, the JDK with Kotlin and Gradle, and .NET come from an installer in their kit's `scripts/` too |
| Atlas | The dated facts its decisions cite, in [`atlases/`](../atlases/README.md) |
| Release, if it ships a package | Its own `CHANGELOG.md`, a `<dir>/vX.Y.Z` tag, a `workflow_dispatch`-on-`main` workflow (using OIDC Trusted Publishing for registries such as npm, PyPI, crates.io or NuGet) that refuses a version already released or without notes, and a row in the root README's Releases table |

## Severity

How bad one real mistake is. Each page of a kit's own check says it. [Scores](../corpus/SCORES.md) says something else: how often a report is right.

| Severity | What one mistake does |
| --- | --- |
| 🔴 Critical | It opens or destroys everything: a stranger runs code, reads or wipes a whole table, or gets a secret |
| 🟠 High | A stranger harms some users or stops the service, or saved data goes wrong |
| 🟡 Medium | A wrong result, a slow or broken page, a job that hangs, or an error that nobody sees |
| ⚪ Low | Nothing breaks today. The code is harder to read, test or change |

## How a kit decides

- **Newest stable release.** Target the newest stable release of each language and tool.
- **Every rule decided.** Nothing is left to an upstream default; completeness tests fail whenever a tool adds or removes a rule until it is decided with a reason.
- **High signal, actionable fixes.** A rule stays on only when its finding is nearly always right and its remediation message produces correct code when applied literally.
- **One owner per finding.** When two checks overlap completely, one stays on.
- **One pick per job.** Alternatives are banned with messages naming the pick; projects record narrow exceptions with written reasons.
- **Native tooling.** Every kit exports standard configs, scripts, or standalone analyzers (`coding-kit` for TypeScript, Go and Python, `cargo coding-kit` for Rust, `coding-kit-swift`, `coding-kit-kotlin`, and the NuGet package `coding-kit` in `dotnet build`) that plug into a repository's own fast verification loop rather than locking projects into a monolithic wrapper CLI.
