<div align="center">
<img src="./.github/assets/coding-kit-banner.svg" align="center" alt="coding-kit banner" />

<br/><br/>

<h3>Guardrails for coding agents.</h3>

<p>Your agent writes the code. These checks catch its bugs, and it fixes them before you review.<br/>
They run inside the tools you already use: no wrapper, no service, no telemetry.</p>

<p align="center">
  <a href="https://opensource.org/licenses/MIT" rel="nofollow"><img src="https://img.shields.io/github/license/WolfieLeader/coding-kit?color=DC343B" alt="License"></a>
  <a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/v/coding-kit?label=npm%20coding-kit&color=0078D4" alt="npm version"></a>
  <a href="https://github.com/WolfieLeader/coding-kit/releases?q=coding-kit-go" rel="nofollow"><img src="https://img.shields.io/github/v/release/WolfieLeader/coding-kit?filter=coding-kit-go%40*&display_name=release&label=go%20module&color=00ADD8" alt="Go module version"></a>
  <a href="https://github.com/WolfieLeader/coding-kit/releases?q=coding-kit-blood" rel="nofollow"><img src="https://img.shields.io/github/v/release/WolfieLeader/coding-kit?filter=coding-kit-blood%40*&display_name=release&label=blood%20kit&color=8A0303" alt="Blood kit version"></a>
  <a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/dt/coding-kit.svg?color=03C03C" alt="npm downloads"></a>
  <a href="https://github.com/WolfieLeader/coding-kit" rel="nofollow"><img src="https://img.shields.io/github/stars/WolfieLeader/coding-kit" alt="stars"></a>
</p>

<p align="center">
  <a href="#quick-start-"><b>Quick start</b></a> ·
  <a href="#what-your-agent-sees-"><b>What your agent sees</b></a> ·
  <a href="#products-"><b>Products</b></a> ·
  <a href="#why-trust-it-"><b>Why trust it</b></a> ·
  <a href="#for-coding-agents-"><b>For coding agents</b></a>
</p>

</div>

## How It Works 🔁

1. Your agent writes code and runs the checks you already use: Oxlint, `go vet`, squawk, zizmor, hadolint, TFLint.
2. A failing check names the bug and the fix, so the agent fixes it without asking you.
3. You review code that already passed.

Each kit decides every rule of its tools, on or off, with a one-sentence reason.

## Quick Start 🚀

> [!TIP]
> Let your agent do it. Install the skill, then tell your agent: **"Adopt coding-kit in this repo."**

```bash
npx skills add WolfieLeader/coding-kit@v0.6.1 --skill coding-kit
```

The [`coding-kit`](./skills/coding-kit/SKILL.md) skill finds your stack, sets up each product that fits it, and plants a bug to prove the checks catch it before it calls the job done. The command installs into Claude Code, Codex, Cursor, Copilot and [other agents](https://www.skills.sh/agent); commit the `skills-lock.json` it writes. [Other ways to install](./SKILLS.md#install-the-coding-kit-skill).

For the libraries and tools your project uses, [SKILLS.md](./SKILLS.md) recommends maintained skills, each pinned to a commit, and lists more worth reading.

<details>
<summary><b>By hand: TypeScript, HTML & CSS</b></summary>

```bash
pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp @types/node
pnpm add effect && pnpm add -D @effect/tsgo # only with `style: "effect"`
```

```typescript
// oxlint.config.ts
import { defineCodingKitConfig } from "coding-kit";

export default defineCodingKitConfig({
  runtime: ["cloudflare-workers"],
  style: "effect",
  server: "hono",
  paths: {
    config: ["src/config.ts"],
  },
});
```

```json
// tsconfig.json
{
  "extends": [
    "coding-kit/tsconfig/base.json",
    "coding-kit/tsconfig/node.json",
    "coding-kit/tsconfig/effect.json"
  ],
  "include": ["src/**/*.ts", "src/**/*.tsx"]
}
```

Then run `pnpm exec effect-tsgo tsrs --noEmit`, which adds Effect's own diagnostics to the type check, and `pnpm exec oxlint --type-aware`. Without Effect, set `style: "plain"`, leave out `effect.json`, and run `pnpm exec tsrs --noEmit`. [Package docs](./kits/typescript/coding-kit/README.md) · [Recommended stack](./kits/typescript/coding-kit/STACK.md)

</details>

<details>
<summary><b>By hand: Go</b></summary>

```bash
cp kits/go/profiles/service.golangci.yml .golangci.yml
go get -tool github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/coding-kit@v0.6.0
go tool coding-kit ./...
```

[Kit docs](./kits/go/README.md) · [Recommended stack](./kits/go/STACK.md)

</details>

<details>
<summary><b>By hand: Python, SQL, GitHub Actions, Docker, Kubernetes & Terraform</b></summary>

Copy the kit's files from a tagged commit into your repository and run its tools directly:

| Kit | First check | All steps |
| --- | --- | --- |
| Python | `ruff check .`, and `uvx coding-kit .` for the [Python analyzers](./kits/python/analyzers/README.md) | [Quick start](./kits/python/README.md#quick-start) |
| SQL | `sh scripts/check-migrations.sh migrations` | [Quick start](./kits/sql/README.md#quick-start) |
| GitHub Actions | `actionlint` | [Quick start](./kits/github-actions/README.md#quick-start) |
| Docker | `hadolint --config .hadolint.yaml Dockerfile` | [Quick start](./kits/docker/README.md#quick-start) |
| Kubernetes | `helm lint --strict deploy/chart` | [Quick start](./kits/kubernetes/README.md#quick-start) |
| Terraform | `tofu fmt -check -recursive -diff` | [Quick start](./kits/terraform/README.md#quick-start) |

</details>

<details>
<summary><b>By hand: Rust</b></summary>

```bash
sh kits/rust/scripts/install-rust.sh
cp kits/rust/profiles/service/{rust-toolchain.toml,rustfmt.toml,clippy.toml,deny.toml} .
cat kits/rust/profiles/service/Cargo.lints.toml >> Cargo.toml # the root one
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo install --locked coding-kit
cargo coding-kit .
```

Before you run Clippy, add this to the `Cargo.toml` of every crate, or none of the lints apply to it. `--locked` needs a `Cargo.lock`, which `cargo generate-lockfile` writes.

```toml
[lints]
workspace = true
```

[Kit docs](./kits/rust/README.md) · [Rules](./kits/rust/RULES.md) · [Rust analyzers](./kits/rust/analyzers/README.md)

</details>

<details>
<summary><b>By hand: Blood</b></summary>

```bash
blood pkg add https://github.com/WolfieLeader/coding-kit.git --tag kits/blood/v0.6.0 \
  --path kits/blood --name coding_kit --test --caps Clock,Env,Fs,Process,Random,Stdio
```

One test then runs the checks in `blood test`. [Quick start](./kits/blood/README.md#quick-start)

</details>

<details>
<summary><b>By hand: Swift, Kotlin & C#</b></summary>

Copy the kit's files from a tagged commit, and get its analyzers once. Those for Swift and Kotlin are files of a [GitHub Release](https://github.com/WolfieLeader/coding-kit/releases).

| Kit | Get the analyzers | All steps |
| --- | --- | --- |
| Swift | `gh release download kits/swift/analyzers/v0.6.0 --repo WolfieLeader/coding-kit` | [Quick start](./kits/swift/README.md#quick-start) |
| Kotlin | `gh release download kits/kotlin/analyzers/v0.6.0 --repo WolfieLeader/coding-kit` | [Quick start](./kits/kotlin/README.md#quick-start) |
| C# | `dotnet add package coding-kit` | [Quick start](./kits/csharp/README.md#quick-start) |

</details>

<details>
<summary><b>By hand: agent settings & CLI tools</b></summary>

```bash
mkdir -p .claude && cp kits/repo/claude/settings.json .claude/settings.json
sh kits/repo/tools/macos.sh   # or: sh kits/repo/tools/ubuntu.sh
```

</details>

## What Your Agent Sees 👀

An agent writes a call to a payment API:

```typescript
const res = await fetch(`https://api.example.com/charges/${id}`, {
  headers: { "x-api-key": apiKey },
});
```

It runs Oxlint, and `coding-kit` stops it twice. Each message names the bug and the fix:

```console
$ pnpm exec oxlint src
src/billing.ts:2:21: error coding-kit(require-fetch-deadline): Outbound fetch() call has no abort signal and can hang indefinitely; pass { signal: AbortSignal.timeout(ms) } or forward a caller AbortSignal.

$ pnpm exec oxlint src
src/billing.ts:2:21: error coding-kit(require-fetch-deadline): Server fetch() must set `redirect: "error"`, or `redirect: "manual"` and check each 3xx: a followed redirect keeps headers such as `x-api-key` on another host, and can reach internal addresses.
```

It fixes both, and the run passes:

```diff
 const res = await fetch(`https://api.example.com/charges/${id}`, {
   headers: { "x-api-key": apiKey },
+  signal: AbortSignal.timeout(5_000),
+  redirect: "error",
 });
```

Without the check, this call can hang a request forever, or follow a redirect and send the API key to another host. You never see either bug in review.

### What it catches, by stack

One example each, from the 103 custom TypeScript rules, the 43 custom Go analyzers, the 31 Python, 34 Rust, 35 Swift, 34 Kotlin and 35 C# rules, and the other kits' own checks. Each link leads to bad and good code for every one of them, and the tests run all of it:

| Stack | A bug it stops |
| --- | --- |
| [Hono](./kits/typescript/coding-kit/docs/rules/README.md#hono) | `cors({ origin: (o) => o, credentials: true })` lets any site read a signed-in user's answers |
| [Effect and Effect UI](./kits/typescript/coding-kit/docs/rules/README.md#effect) | `Effect.ignore(save)` drops the error with no log |
| [React](./kits/typescript/coding-kit/docs/rules/README.md#react) | a timer or listener that `useEffect` starts and never stops |
| [TanStack](./kits/typescript/coding-kit/docs/rules/README.md#tanstack) | a `redirect()` that is built and never thrown, so nobody is redirected |
| [Next.js and Astro](./kits/typescript/coding-kit/docs/rules/README.md#nextjs) | middleware that protects pages by matching their path, which other spellings of the path get around |
| [Nuxt and SvelteKit](./kits/typescript/coding-kit/docs/rules/README.md#vue--nuxt) | a cached route that gives the first visitor's answer to everyone, and a login check that the page's own data goes around |
| [React Native and Expo](./kits/typescript/coding-kit/docs/rules/README.md#react-native) | a sign-in token in `AsyncStorage`, which keeps it as plain text on the phone |
| [Drizzle](./kits/typescript/coding-kit/docs/rules/README.md#drizzle) | `db.delete(users).where(and(undefined))` deletes every row |
| [Security](./kits/typescript/coding-kit/docs/rules/README.md#security) | `token === expected` leaks the token through timing |
| [Tests](./kits/typescript/coding-kit/docs/rules/README.md#tests) | a test with no assertion, which can never fail |
| [Go](./kits/go/analyzers/README.md) | goose migrations that two deploys run at once, because neither takes a lock |
| [Python](./kits/python/RULES.md) | `db.execute(f"… WHERE name = '{name}'")`, where the name `' OR true --` matches every row |
| [SQL](./kits/sql/RULES.md) | an `UPDATE` with no `WHERE`, which turns off every user |
| [GitHub Actions](./kits/github-actions/RULES.md) | tests on Node 26 and a release built with Node 24 |
| [Docker](./kits/docker/RULES.md) | a container that gets the Docker socket, and so controls the host |
| [Kubernetes](./kits/kubernetes/RULES.md) | a Service that sends traffic before the app is ready |
| [Terraform](./kits/terraform/RULES.md) | state with no lock, so two runs can overwrite each other |
| [Blood](./kits/blood/RULES.md) | a missing filter that drops the `WHERE`, so a `DELETE` takes every row |
| [Rust](./kits/rust/RULES.md) | `reqwest::Client::builder().build()` with no timeout, which hangs a task forever on a stalled peer |
| [Swift](./kits/swift/analyzers/docs/README.md) | a session token in `UserDefaults`, which is a plain file on the phone |
| [Kotlin](./kits/kotlin/RULES.md) | an `OkHttpClient()` with no `callTimeout`, so a peer that answers slowly holds a call forever |
| [C#](./kits/csharp/RULES.md) | an endpoint that redirects to `returnUrl` as it came, so a link to your site ends on another one |
| [Repo](./kits/repo/RULES.md) | a sign-in bypass for tests that reaches the browser bundle |

## Products 📦

| | Product | What you get | Get it |
| --- | --- | --- | --- |
| 🤖 | **Agent setup** | Lean [`AGENTS.md`](./kits/repo/AGENTS.md), Claude Code [`settings.json`](./kits/repo/claude/settings.json) (secret reads, release tags and force pushes denied; merges and deploys ask first), [git hooks](./kits/repo/githooks), a diff-aware [`verify.ts`](./kits/repo/verify), the [`coding-kit` skill](./skills/coding-kit/SKILL.md), [recommended skills](./SKILLS.md#recommended) and [5 read-only reviewers](./agents/README.md) | Copy |
| 🟦 | [**TypeScript, HTML & CSS**](./kits/typescript/coding-kit/README.md) | 889 decided Oxlint rules, 103 custom Oxlint rules, 3 Opengrep taint rules, `tsconfig` bases, Stylelint, `html-validate` and Knip configs | `pnpm add -D coding-kit` |
| 🐹 | [**Go analyzers**](./kits/go/analyzers/README.md) | 44 `go/analysis` passes (43 custom Go analyzers, 1 upstream), run as `go tool coding-kit`, plus `golangci-lint` profiles for services, libraries and CLIs | `go get -tool` |
| 🐹 | [**Go input validation**](./kits/go/validate/README.md) | Untrusted JSON, XML, YAML, TOML or TOON into a typed value, checked by your go-playground/validator: unknown or repeated keys, missing fields and oversized bodies are errors, and errors are safe to log | `go get` (`validate`) |
| 🐍 | [**Python analyzers**](./kits/python/analyzers/README.md) | 31 rules for mistakes that Ruff and ty accept, run as `coding-kit`, on PyPI | `uv add --dev coding-kit` |
| 🦀 | [**Rust analyzers**](./kits/rust/analyzers/README.md) | 34 rules for mistakes that `rustc` and Clippy accept, run as `cargo coding-kit`, on crates.io | `cargo install --locked coding-kit` |
| 🧰 | [**Kits**](#kits-) | SQL, GitHub Actions, Docker, Kubernetes, Terraform, Python, Rust, Blood, Swift, Kotlin and C#: every rule decided, copyable configs and checks | Copy |
| 🔧 | [**CLI tools**](./kits/repo/tools/README.md) | Pinned, SHA-256-verified installers for the tools the kits run, on macOS and Ubuntu | `sh kits/repo/tools/macos.sh` |

## Kits 🧰

A kit holds the decisions for one language or platform: every rule of its tools on or off with a reason, one pick per job, and fixtures that prove both. It plugs into the tools you already run and wraps none of them. [How a kit decides](./kits/README.md#how-a-kit-decides).

| Kit | Stack | What it ships | Get it |
| --- | --- | --- | --- |
| [**TypeScript, HTML & CSS**](./kits/typescript/README.md) | TypeScript 7 (`tsrs`), Oxlint, oxfmt, Stylelint, `html-validate` | 889 decided Oxlint rules, 103 custom Oxlint rules, 3 Opengrep taint rules, `tsconfig` bases, Stylelint, `html-validate` and Knip configs | npm package `coding-kit` |
| [**Go**](./kits/go/README.md) | Go 1.27, `golangci-lint` 2.16 | `service`, `library` and `cli` profiles; [Go analyzers](./kits/go/analyzers/README.md) (`go tool coding-kit`) with 44 `go/analysis` passes (43 custom Go analyzers, 1 upstream); [`validate`](./kits/go/validate/README.md) for typed, checked JSON, XML, YAML, TOML and TOON; route and architecture test templates | Go modules `kits/go/analyzers` and `validate`, plus a copied profile |
| [**Python**](./kits/python/README.md) *(experimental)* | Python 3.15, uv 0.14, Ruff 0.17, ty 1.5, Opengrep | Every Ruff and ty rule decided, `service`, `library` and `cli` profiles for `pyproject.toml`, 8 Opengrep rules, [Python analyzers](./kits/python/analyzers/README.md) (`coding-kit`) with 31 rules, a module-boundary test, and a FastAPI starter | PyPI package `coding-kit`, plus a copied profile |
| [**Repo**](./kits/repo/README.md) | Any stack | `AGENTS.md`, `CLAUDE.md`, Claude Code `settings.json`, diff-aware `verify.ts` and its guards, git hooks, pinned CLI installers | Copy |
| [**SQL**](./kits/sql/README.md) | PostgreSQL 18 / 19, `squawk`, `sqlc`, `goose`, Drizzle | Every `squawk` rule decided, migration immutability check, database invariant templates (`utc`, `roles`, `indexes`, `query-plans`) | Copy |
| [**GitHub Actions**](./kits/github-actions/README.md) | `actionlint`, `zizmor` | Every audit decided, `zizmor.yml`, `check-workflows.ts` for pin parity, job timeouts, secrets of a whole job and unchecked downloads | Copy |
| [**Docker**](./kits/docker/README.md) *(experimental)* | `hadolint`, ShellCheck, BuildKit, Compose | Decided rules, copyable `.hadolint.yaml`, `check-docker.ts` for pins, users, UTC, `.dockerignore` and Compose security, distroless Dockerfile templates | Copy |
| [**Kubernetes**](./kits/kubernetes/README.md) *(experimental)* | Kubernetes 1.38, Helm 4, `kubeconform`, `kube-linter` | Pod Security restricted checks, Helm values and graceful-drain test templates | Copy |
| [**Terraform**](./kits/terraform/README.md) *(experimental)* | OpenTofu 1.13 / Terraform 1.17, TFLint 0.66 (`aws`, `google`, `azurerm`) | Decided rules, copyable `tflint/*.hcl`, `check-terraform.ts` for lock files, pins, state locking and secrets | Copy |
| [**Blood**](./kits/blood/README.md) *(experimental)* | Blood 0.0.28 | A Blood package with 36 checks for what the compiler and linter accept: SQL (a `DELETE` with no `WHERE`, `SELECT *`, a misspelled column), attacks (a redirect to any site, a reset link from the `Host` header, a WebSocket upgrade with no `Origin` check), silent `{ CONST }` pattern bindings and secrets, a comparison for rewrites, every `blood lint` rule decided, pinned installer | `blood pkg add` |
| [**Rust**](./kits/rust/README.md) | Rust 1.101.0 (Edition 2024), Clippy 0.1.101, `cargo-deny`, `cargo-nextest`, `cargo-llvm-cov`, `cargo-machete`, Opengrep | 258 `rustc` and 841 Clippy lints decided, `service`/`library`/`cli` profiles (`Cargo.lints.toml`, `clippy.toml`, `deny.toml`, `rustfmt.toml`, `rust-toolchain.toml`, `.cargo/config.toml`), 6 Opengrep security/reliability checks, [Rust analyzers](./kits/rust/analyzers/README.md) (`cargo coding-kit`) with 34 rules, Axum starter, pinned installer | crate `coding-kit`, plus a copied profile |
| [**Swift**](./kits/swift/README.md) *(experimental)* | Swift 6.4 (`swift-syntax` 604), `swift format`, SwiftLint 0.65, Opengrep | All 256 SwiftLint rules decided, `service`, `mobile`, `native-module`, `library` and `cli` profiles, 6 Opengrep checks, [Swift analyzers](./kits/swift/analyzers/README.md) (`coding-kit-swift`) with 35 rules, a check for `Info.plist` and privacy manifests, pinned installer | Programs in a GitHub Release, plus a copied profile |
| [**Kotlin**](./kits/kotlin/README.md) *(experimental)* | Kotlin 2.5, JDK 25, Gradle 9.9, detekt 2, ktlint 2, Android Lint, Opengrep | All 238 detekt rules decided, `service`, `mobile`, `native-module`, `library` and `cli` profiles, 6 Opengrep checks, [Kotlin analyzers](./kits/kotlin/analyzers/README.md) (`coding-kit-kotlin`) with 34 rules, pinned installer | JAR in a GitHub Release, plus a copied profile |
| [**C# and .NET**](./kits/csharp/README.md) *(experimental)* | .NET 11 and C# 15, NetAnalyzers, Meziantou, BannedApiAnalyzers | All 324 `CA*` and 245 `MA*` rules decided, `service`, `library` and `cli` profiles, [Roslyn analyzers](./kits/csharp/analyzers/README.md) (`coding-kit`) with 35 rules that run in `dotnet build`, a service starter, pinned installer | NuGet package `coding-kit`, plus a copied profile |

## What It Is, and What It Isn't 🧭

| ✅ It is | ❌ It isn't |
| --- | --- |
| Decisions and checks for tools you already run: Oxlint, `tsrs`, `golangci-lint`, `go vet`, `squawk`, `zizmor`, `hadolint`, `kube-linter`, TFLint, SwiftLint, detekt, Roslyn | A wrapper CLI: each tool runs as itself, with a config you can read |
| Files your agent follows: `AGENTS.md`, settings, git hooks, skills, reviewers | An agent, an account or a hosted service. It sends no telemetry |
| A dev dependency and files you copy and own | An SDK or framework: the few pieces that run in your app (`validate`, prebuilt parsers) are opt-in |

## Why Trust It 🔒

| | |
| --- | --- |
| 🔏 **Signed releases** | npm Trusted Publishing with provenance ([`publish.yml`](./.github/workflows/publish.yml)); a release runs by hand on `main`, needs changelog notes, and its tag can't move afterwards |
| 📦 **Zero runtime dependencies** | The npm package declares peers only. Nothing extra lands in your tree |
| ⚖️ **Every rule decided** | 889 upstream Oxlint rules, and every rule of every kit's tools, each on or off with a reason. A test fails when a tool release adds a rule with no decision |
| 🧪 **Proved on code** | Every custom rule has its own tests on code it must flag and code it must pass, and a test fails when one has none. Each kit runs its decided configs over bad and good fixtures |
| 📌 **Pinned tools** | CLI installers verify SHA-256 checksums, and CI pins every action to a commit |
| 📚 **Sourced** | [Dated, facts-only research atlases](./atlases/README.md) behind each decision |
| 🎯 **Measured** | [Every report the TypeScript, Go, Python and Rust rules make on 31 public repositories](./corpus/README.md), labeled, with a [score for each rule](./corpus/SCORES.md) |
| 🏆 **Used on real code** | [Fixes sent to other public projects](./TROPHIES.md) while building these kits |
| 🤝 **One line for every language** | [Each of the 39 rules that kits share](./invariants/README.md), from SQL injection to a missing `WHERE`, is written once, with the cases that up to five languages (TypeScript, Go, Python, Rust and Blood) must agree on |
| 🧾 **MIT** | Fork it, vendor it, change it |

## For Coding Agents 🤖

If you are a coding agent working with `coding-kit`:

1. **To adopt it,** follow [`skills/coding-kit/SKILL.md`](./skills/coding-kit/SKILL.md). In a TypeScript repo, the same file ships in the npm package at `node_modules/coding-kit/skills/coding-kit/SKILL.md`.
2. **When a check fails, fix the cause.** The message names the fix. A lint disable needs `-- <reason>`, and the locked security rules refuse one.
3. **Before you hand work back, run the repo's verify** (`pnpm verify`, or `make verify` in Go, Python and Rust) and report what failed.
4. **On a false positive or a missed bug,** draft an anonymized report with the [feedback steps](./skills/coding-kit/SKILL.md#8-report-what-the-kit-gets-wrong) of the same skill, and ask a maintainer before you post it.

To make this a standing rule, add this line to your repository's `AGENTS.md` (optional, zero telemetry):

```markdown
- When `coding-kit` reports a false positive or misses a universal bug or check, remove every private name, path and secret, and draft an anonymized issue or red-first PR for `WolfieLeader/coding-kit` (ask a maintainer before posting).
```

## Releases 🏷️

A merge to `main` releases nothing. Each artifact releases only when a maintainer runs its workflow by hand on `main`. The workflow refuses a version that is already released or whose changelog has no `## X.Y.Z` section, and tests the commit. Then it creates the tag with a GitHub Release: `coding-kit@X.Y.Z`, `coding-kit-go@vX.Y.Z`, `coding-kit-validate-go@vX.Y.Z`, `coding-kit-blood@vX.Y.Z`, `coding-kit-python@vX.Y.Z`, `coding-kit-rust@vX.Y.Z`, `coding-kit-swift@vX.Y.Z`, `coding-kit-kotlin@vX.Y.Z` or `coding-kit-csharp@vX.Y.Z`.

| Artifact | Tag | Published to | Changelog |
| --- | --- | --- | --- |
| `coding-kit` (npm) | `vX.Y.Z` | npm, with provenance ([`publish.yml`](./.github/workflows/publish.yml)) | [CHANGELOG.md](./kits/typescript/coding-kit/CHANGELOG.md) |
| Go analyzers (`kits/go/analyzers` module) | `kits/go/analyzers/vX.Y.Z` | proxy.golang.org ([`release-go.yml`](./.github/workflows/release-go.yml)) | [CHANGELOG.md](./kits/go/analyzers/CHANGELOG.md) |
| `validate` (Go module) | `kits/go/validate/vX.Y.Z` | proxy.golang.org ([`release-go.yml`](./.github/workflows/release-go.yml)) | [CHANGELOG.md](./kits/go/validate/CHANGELOG.md) |
| Blood kit (`coding_kit` package) | `kits/blood/vX.Y.Z` | the tag itself, which `blood pkg add` reads ([`release-blood.yml`](./.github/workflows/release-blood.yml)) | [CHANGELOG.md](./kits/blood/CHANGELOG.md) |
| Python analyzers (`coding-kit`) | `kits/python/analyzers/vX.Y.Z` | PyPI, with attestations ([`release-python.yml`](./.github/workflows/release-python.yml)) | [CHANGELOG.md](./kits/python/analyzers/CHANGELOG.md) |
| Rust analyzers (`coding-kit`) | `kits/rust/analyzers/vX.Y.Z` | crates.io ([`release-rust.yml`](./.github/workflows/release-rust.yml)) | [CHANGELOG.md](./kits/rust/analyzers/CHANGELOG.md) |
| Swift analyzers (`coding-kit-swift`) | `kits/swift/analyzers/vX.Y.Z` | the GitHub Release: programs for macOS and Linux, with checksums ([`release-swift.yml`](./.github/workflows/release-swift.yml)) | [CHANGELOG.md](./kits/swift/analyzers/CHANGELOG.md) |
| Kotlin analyzers (`coding-kit-kotlin`) | `kits/kotlin/analyzers/vX.Y.Z` | the GitHub Release: one JAR, with its checksum ([`release-kotlin.yml`](./.github/workflows/release-kotlin.yml)) | [CHANGELOG.md](./kits/kotlin/analyzers/CHANGELOG.md) |
| C# analyzers (`coding-kit`) | `kits/csharp/analyzers/vX.Y.Z` | NuGet ([`release-csharp.yml`](./.github/workflows/release-csharp.yml)) | [CHANGELOG.md](./kits/csharp/analyzers/CHANGELOG.md) |

The npm, PyPI, crates.io and NuGet workflows publish with OIDC Trusted Publishing, so no registry token is stored.

The Swift, Kotlin and C# analyzers have their first release with `0.6.0`.

The copy-and-adapt kits, templates and skills ship no package: copy them from a commit or release tag.

## Philosophy ✨

`coding-kit` enforces every invariant on the **strongest layer that holds it**:

1. **Types & architecture** — strict TypeScript 7 (`tsrs`), Go 1.27 packages, deep modules, single config/error boundaries
2. **Linters & custom AST rules** — 889 upstream Oxlint rules explicitly decided across 15 plugins and completeness-tested, plus 103 custom Oxlint rules, 3 Opengrep taint rules (request input to SSRF, path traversal and SQL injection, across files), 43 custom Go analyzers, and 31 rules for Python, 34 for Rust, 35 for Swift, 34 for Kotlin and 35 for C#
3. **Automated tests & formal checks** — unit, fixture, consumer E2E, property-based (a seeded starter without a dependency), and TLA+ models (`tla-ts`)
4. **Prose last** — lean `AGENTS.md`, focused size-checked skills, and read-only fresh-context reviewers only for judgment calls tools cannot check

Every ecosystem uses its **native tools directly** — no monolithic wrapper CLI, no hidden codegen, and no lock-in.

## Contributing 🤝

- Open an [issue](https://github.com/WolfieLeader/coding-kit/issues) or feature request
- Submit a PR to improve a kit, rule, template, or atlas
- Star the repo if you find it useful

Run the diff-aware offline verifier after edits, or `--full` for the complete CI suite:

```bash
pnpm verify         # fast diff-aware checks on changed files
pnpm verify --full  # full offline suite across docs, shell, workflows, packages, and Go modules
```

See [ROADMAP.md](./ROADMAP.md) for the locked v1 scope and toolchain picks, [SKILLS.md](./SKILLS.md) for vetted external skills, and [AGENTS.md](./AGENTS.md) for repo rules.

<div align="center">
<br/>

**⚒️ Crafted carefully by [WolfieLeader](https://github.com/WolfieLeader)**

*This project is licensed under the [MIT License](https://opensource.org/licenses/MIT).*

***Thank you!***

</div>
