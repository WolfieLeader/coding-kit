# Formal TypeScript checking (`tla-ts`) and cross-language rule sources

Dated facts about `aidenybai/tla-ts` (native TypeScript TLA+ transpiler and model checker) and upstream Rust/Clippy, Blood, Go (`staticcheck`, `gosec`, `kit-vet`), and Biome linter mechanisms that inform cross-language enforcement.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-19.
- Primary sources fetched on 2026-12-18 and 2026-12-19:
  - `tla-ts` documentation (`https://www.tla-ts.com/llms.txt`, `https://www.tla-ts.com/docs/limits.md`, `https://www.tla-ts.com/docs/benchmarks.md`).
  - Rattle repository (`https://github.com/anthropics/rattle`, pushed `2026-12-17`: `README.md`, `AGENTS.md`, `rattle/docs/THREAT_MODEL.md`).
  - Clippy lint catalog and testing docs (`https://doc.rust-lang.org/clippy/lints.html`, `https://doc.rust-lang.org/clippy/development/writing_tests.html`).
  - Rust diagnostics reference (`https://doc.rust-lang.org/reference/attributes/diagnostics.html`).
  - `openai/codex` Clippy config (`https://github.com/openai/codex/blob/main/codex-rs/clippy.toml`).
  - `biomejs/biome` rule reference (`https://biomejs.dev/linter/rules/`).

## `aidenybai/tla-ts` (`npm` package `tla`)

- **CLI interface:** `npx tla [file].ts` transpiles TypeScript state-machine modules (`*.tla.ts`) to TLA+ and model-checks them; `npx tla Spec.tla` checks standard `.tla` + `.cfg` files directly without a JVM.
- **Published benchmarks (`tla-ts.com/docs/benchmarks.md`):**
  - Evaluated across 7 standard TLA+ benchmarks and 542 TLC conformance models with identical distinct-state counts to Java TLC.
  - Reported speedups of **1.1x to 2.4x** over Java TLC across the benchmark suite, with zero JVM startup overhead.
- **Published limits (`tla-ts.com/docs/limits.md`):**
  - Unbounded `number` parameters default to the finite domain `-3..3`; models must declare explicit literal union types (for example `0 | 5 | 100`) to cover boundary values.
  - Exported functions that are `async`, accept `any`, or exceed 1,000,000 argument combinations are skipped with a message of the form `tla-ts calls no ...`.
  - Exit status remains `0` when at least one exported function was checked even if other exported functions were skipped.
  - State space grows exponentially with unbounded parameter combinations (documented example: `7^5 = 19,608` states in ~17s).

## Rattle (`github.com/anthropics/rattle`, research preview)

- **Scope & status:** Apache-2.0 unmaintained research preview (Rust-like dependently-typed systems language targeting x86-64 Linux, pushed `2026-12-17`); explicitly unaudited and not for production deployment.
- **Architecture (`README.md`, `rattle/docs/THREAT_MODEL.md`):**
  - Functions declare `requires` and `ensures` contracts in **AnTT** (Cartesian cubical dependent type theory & proof assistant); proof obligations are lifted over MIR and preserved down to x86-64 machine bytes via a verified self-hosted O3 backend and formal x86/Linux models (`x86-model/`).
  - **Untrusted generator, independent verifier:** neither the borrow checker nor the proof generator is part of the trusted computing base (TCB), because AnTT independently checks their output.
  - **Specification/proof isolation:** proofs cannot contain holes or add axioms, and `specs/` cannot depend on `proofs/`, so reviewers inspect contracts/specs rather than proof bodies.
  - **Explicit foreign-boundary axioms (`NAME.verdict.axioms`):** every foreign (FFI) contract becomes an axiom printed and written to `NAME.verdict.axioms`, because a single false axiom voids all downstream guarantees.
  - **Documented verification hazards (`THREAT_MODEL.md`):**
    1. *Crash-triviality:* a program that aborts via stack/heap overflow vacuously satisfies safety contracts, so live runtime execution is still required to prove progress.
    2. *Misleading contracts:* subtle pattern-binding mistakes can make a contract weaker than intended without warning.
    3. *Stale caches:* stale incremental proof caches previously allowed false statements to pass; `THREAT_MODEL.md` forbids sharing caches with untrusted jobs and requires clean rebuilds after structural changes.
- **Repository agent ergonomics (`AGENTS.md`):** 10-line progressive-disclosure routing table pointing directly to `skills/rattle/SKILL.md` and `skills/antt/SKILL.md`.

## How linters and repositories test their own rules

Read on 2026-12-22, at the linked commits.

- **Oxlint:** a rule that says it can fix, with no test of the fix, fails its own tests: "reports that it can auto-fix violations, but no fix cases were provided" ([`tester.rs`](https://github.com/oxc-project/oxc/blob/a631387253a72b1a964faec003a1e039c4d24423/crates/oxc_linter/src/tester.rs#L592-L600)).
- **Biome:** its evals of agent skills are graded on two known answers before any agent runs. "The answer key must pass every criterion. The untouched fixture must fail each criterion listed under `baselineFails`" ([`.agents/evals/README.md`](https://github.com/biomejs/biome/blob/5aa48594520558a2d96cbf10a1795e0131bc2d88/.agents/evals/README.md)).
- **OpenCode:** bundles each public entry point and checks which packages the bundle holds ([`import-boundaries.test.ts`](https://github.com/anomalyco/opencode/blob/c6c3d3cb87aa3553e709baa54fd17058766c4d3b/packages/client/test/import-boundaries.test.ts)). It also carries a copy of the `anti-slop` Oxlint rules with the source commit and each change written down, at `warn` "while existing findings are fixed package by package" ([`UPSTREAM.md`](https://github.com/anomalyco/opencode/blob/c6c3d3cb87aa3553e709baa54fd17058766c4d3b/script/oxlint/anti-slop/UPSTREAM.md)).
- **OpenAI Codex:** CI fails when the terminal UI depends on or imports the core package directly ([`verify_tui_core_boundary.py`](https://github.com/openai/codex/blob/157d33b49848f1155997c27723e67b6671f7bbb8/.github/scripts/verify_tui_core_boundary.py)).

## Cross-language lint and analyzer catalog

| Source ecosystem | Upstream rule / mechanism | What it checks | Type info required? |
| --- | --- | --- | --- |
| **Rust / `rustc`** | `#[expect(lint, reason = "...")]` / `allow_attributes_without_reason` | Requires an explanation on lint suppressions and warns when an expected lint stops firing | Compiler lint pass |
| **Rust / Clippy** | `collection_is_never_read` | Local `Vec`/`HashSet`/`HashMap` mutated via push/insert/remove but never read, returned, or passed | Scope/reference analysis |
| **Rust / Clippy** | `absurd_extreme_comparisons` | Comparisons that are always true or always false against domain bounds (e.g. unsigned `< 0`) | AST / domain bounds |
| **Rust / Clippy** | `case_sensitive_file_extension_comparisons` | Comparing lowercased/uppercased strings against opposite-case literals | AST |
| **Rust / Clippy** | `octal_escapes` / Unix mode lints | Decimal integer literals passed where octal permissions (`0o755`) are expected | AST + module imports |
| **Rust / Clippy** | `await_holding_lock` | Holding a synchronization guard across an `.await` point | Type / borrow checker |
| **Rust / Clippy** | `unused_io_amount` | Ignoring the byte count returned by `Read::read` / `Write::write` | Type checker |
| **Rust / Clippy** | `disallowed_methods` / `disallowed_types` | Configurable banned APIs with replacement messages (`clippy.toml`) | Type checker |
| **Rust / Clippy** | UI `.stderr` / `.fixed` diagnostic tests | Compares exact diagnostic spans, messages, and idempotent machine-applicable fixes | Test harness |
| **Go / `staticcheck`** | `SA1015` | `time.Tick` / interval timers whose handle cannot be stopped and leaks | AST / SSA |
| **Go / `nolintlint`** | `require-explanation` | Requires a reason on every `//nolint` directive | Comment pass |
| **Go / `gosec`** | `G110` | Unbounded decompression bomb (`io.Copy` from `gzip.Reader` without limit) | AST + imports |
| **Go / `gosec`** | `G204` | Subprocess invocation through a shell with dynamic arguments | AST + imports |
| **Go / `gosec`** | `G402` | TLS `InsecureSkipVerify: true` | AST |
| **Go / `kit-vet`** | `boundedio`, `shutdown`, `slogsafe`, `telemetrykeys`, `pgxrowsaffected`, `httpclienttimeout` | Bounded HTTP/stream reads, `SIGTERM` shutdown handling, safe structured logging, low-cardinality telemetry keys, checked DB rows affected, bounded HTTP timeouts | Go `go/analysis` |
| **Blood** | Explicit effect/capability rows & deterministic handlers | Domain functions declare exact capabilities (`Clock`, `Rng`, `IO`) and cannot access ambient globals implicitly | Type & effect system |
| **Biome** | Rule maturity (`nursery` -> stable) & TanStack Query rules | Experimental rules collect false-positive evidence before promotion; catches void query functions and unstable keys | Biome analyzer |
| **Rust / `cargo-deny`** | Source & duplicate checks | Bans git/URL/wildcard dependencies and flags duplicate resolved versions of singleton crates | Manifest + lockfile |

## Coverage limits

- Oxlint JavaScript plugins (`oxlint@1.98.0`) freeze `parserServices` to `{}` (no TypeScript type checker information inside JS plugin visitors), while exposing `sourceCode` text, comments, and lexical scope analysis. Rules requiring semantic type information (such as `await_holding_lock` or `unused_io_amount`) belong in native Rust Oxlint rules, `@effect/tsgo`, or `tsrs` compiler diagnostics rather than JS AST heuristics.
- Published `tla-ts` benchmark timings come from `tla-ts.com/docs/benchmarks.md` and were not independently re-benchmarked in this atlas.
