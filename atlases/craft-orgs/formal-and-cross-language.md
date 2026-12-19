# Formal TypeScript checking (`tla-ts`) and cross-language rule sources

Dated facts about `aidenybai/tla-ts` (native TypeScript TLA+ transpiler and model checker) and upstream Rust/Clippy, Blood, Go (`staticcheck`, `gosec`, `kit-vet`), and Biome linter mechanisms that inform cross-language enforcement.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-18.
- Primary sources fetched on 2026-12-18:
  - `tla-ts` documentation (`https://www.tla-ts.com/llms.txt`, `https://www.tla-ts.com/docs/limits.md`, `https://www.tla-ts.com/docs/benchmarks.md`).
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
