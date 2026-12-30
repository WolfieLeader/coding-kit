# Attack Sample Proof Suite

Executable regression suite for all 71 attacks in [`atlases/application-security/samples.md`](../../atlases/application-security/samples.md) (TypeScript, Go, Blood) and [`samples-python-rust.md`](samples-python-rust.md) (Python, Rust).

## Why

The application security atlas is a dated snapshot. This suite keeps its proof live on every commit:

1. **No silent regressions:** if a rule stops reporting an attack marked `caught` in [`manifest.json`](manifest.json), `node invariants/attacks/check.ts` fails.
2. **No stale gap claims:** if a security rule starts reporting an attack marked `missed` or `runtime-only`, `check.ts` fails until `manifest.json` and the generated OWASP tables are updated.
3. **No documentation drift:** `node invariants/attacks/coverage.ts --check` fails if [`COVERAGE.md`](COVERAGE.md) or any kit README's generated OWASP Top 10:2025 table drifts from `manifest.json`.

## Commands

```sh
node invariants/attacks/check.ts                 # run all installed kits against all 71 attacks
node invariants/attacks/check.ts TypeScript Go   # run selected languages
node invariants/attacks/check.ts --attack=ssrf   # run selected attack(s)
node invariants/attacks/coverage.ts --write      # regenerate COVERAGE.md and kit README tables
node invariants/attacks/coverage.ts --check      # verify generated tables match manifest.json
```

## Files

| File | Purpose |
| --- | --- |
| [`manifest.json`](manifest.json) | Expected status (`caught`, `runtime-only`, or `missed`) and rules/templates per attack and language |
| [`samples-python-rust.md`](samples-python-rust.md) | Companion Python and Rust attack samples keyed by the atlas's attack IDs |
| [`samples.ts`](samples.ts) | Parses atlas and companion Markdown samples and wraps them for each toolchain |
| [`evaluate.ts`](evaluate.ts) | Pure manifest validator and detection regression evaluator |
| [`check.ts`](check.ts) | Runs Oxlint, Opengrep, `golangci-lint`, `go tool coding-kit`, Ruff, ty, `coding-kit`, Clippy, `cargo coding-kit`, Blood, and Betterleaks |
| [`coverage.ts`](coverage.ts) | Generates [`COVERAGE.md`](COVERAGE.md) and each kit README's OWASP Top 10:2025 coverage table |
| [`COVERAGE.md`](COVERAGE.md) | Generated cross-kit OWASP Top 10:2025 coverage matrix |
| [`attacks.test.ts`](attacks.test.ts) | Fast offline unit and red-before-green tests for parsing, evaluation, and drift detection |
