---
name: writing-tests
description: Gate whether a unit, integration, property, or E2E test earns its keep, enforce planted-bug verification, and audit or prune low-value test bloat. Use whenever adding, reviewing, or auditing tests.
license: MIT
---

# Writing Tests Worth Keeping

Every test is code the repository has to maintain, run in CI, and update on refactors. Write the smallest test at the owning boundary that catches a realistic regression, prove it fails without the fix, and delete tests that guard nothing.

## 1. Pre-write gate

Answer all four questions before writing a new test, adding a case, or keeping an existing one during an audit. If any answer fails, skip it, fold it into an existing test, or delete it:

1. **Reachable regression:** What concrete failure mode and triggering state can a real user, caller, network peer, or OS hit? "Increases coverage", "defensive check", and synthetic inputs no real caller can produce do not qualify.
2. **Not already guaranteed:** Why is this not already prevented by strict TypeScript (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), `coding-kit` Oxlint rules, dead-code checks, or wire schemas?
3. **Nearest owner, not a new file:** Can this be a row or assertion inside an existing test at the owning module instead of a new test file or harness? Add a new file only when no existing suite owns the contract or setup differs materially.
4. **Real boundary and proof it fails:** Does it exercise the real public boundary without test-only exports, assert literal expected outcomes (not recomputed production formulas), and **fail when the guarded bug is planted or before the fix**?

## 2. Choose the right testing layer

- **Unit test (Vitest / `go test`):** Sequential logic, validation, authz matrices, error mapping, and single-example regressions.
- **Property-based test (`fast-check` / `@anomaly/tear/pbt`):** Pure invariants for parsers, encoders, data structures, and normalizers (no shadow models).
- **Stateful / deterministic simulation (`@anomaly/tear` MBT):** Multi-step workflows, concurrency races, retries, and protocol state machines driven against the real app with planted-bug verification (`--plant-bug` / `--fixed`).
- **E2E (`@playwright/test` across Chromium + WebKit, or `e2e` with `--strict-cache`):** Real browser and mobile flows. `--strict-cache` caches `agent.act` only — never use `agent.assert` in zero-LLM CI gates; pair every `agent.act` step with deterministic locator assertions.

## 3. Low-value test catalog (skip or prune)

- **Impossible or synthetic inputs:** Passing `null` or wrong primitives to internal TypeScript functions that cannot receive `unknown` at runtime. Keep runtime validation tests strictly at external boundaries (HTTP, CLI, env, config, wire JSON).
- **Static guarantees and pass-throughs:** Re-exports, constant maps, trivial constructors, or thin wrappers that never branch.
- **Library and language behavior:** Testing that Zod, Drizzle, Vitest, or JS stdlib methods work as documented.
- **Internal mock call order:** Asserting exact internal helper call lists or private state that breaks under behavior-preserving refactors while missing real bugs.
- **Existence-only probes and tautologies:** `toBeDefined()`, `not.toThrow()` without checking outcomes, or asserting a mock returned what the test stubbed.
- **Same-branch proliferation:** Five separate `it()` blocks exercising the same guard with slightly different inputs; collapse into one cohesive test or tight `it.each` where each row hits a distinct branch.

## 4. Retention bar (never delete)

Never prune or weaken tests that uniquely protect:

- **Fail-closed security invariants:** Authz deny-by-default matrices, secret redaction (assert expected redacted output exists before asserting the secret is absent), `Cache-Control: no-store`, redirect/SSRF guards, path-traversal blocks, and bundle-leak checks (`check-dist`).
- **Public and wire contracts:** Published `dist/*.d.ts`, OpenAPI / JSON schemas, CLI flags and exit codes, error codes, and config precedence.
- **Recurring bug classes:** Deadlines/timeouts, idempotency/retry keys, transaction atomicity (outer `db` vs `tx`), resource/process cleanup, and cross-platform/WebKit quirks.
- **Unique reachable branches:** Keep at least one clear guard per distinct reachable branch.

## 5. Auditing and pruning existing tests

1. Read the production implementation and test file side by side; never judge by test name alone.
2. Classify each test as **Delete** (matches Section 3 and fails Section 1), **Collapse** (merge duplicate same-branch cases into one test or `it.each`), or **Keep** (meets Section 4 or guards a unique reachable regression).
3. Remove unused test helpers and imports so lint and dead-code checks stay clean; never change production behavior during a test-only pruning pass.
4. Run the owning test suite and report `tests before -> after` and `lines before -> after`.
