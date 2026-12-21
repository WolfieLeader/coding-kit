---
name: formal-verify
description: Guides selective formal verification using property-based tests and TLA+ model checking for state machines, concurrency, idempotency, and parsers while skipping plain CRUD or UI code. Use when subtle interleavings or edge-case inputs could break core invariants.
license: MIT
---

# Selective Formal Verification

Formal methods pay huge dividends on small, high-risk protocols and waste time on routine code. Apply them selectively and tie every model back to executable code.

## 1. Decide whether formal verification fits

**Use it for:**

- Multi-step state machines with retries, timeouts, cancellation, or expiration (billing, leases, job queues, workflows).
- Concurrency, locks, consensus, deduplication, or idempotent webhooks where interleavings, crash-recovery, or duplicate messages can corrupt state.
- Parsers, serializers, query builders, permission evaluators, and financial/quota arithmetic where edge-case inputs break invariants.

**Explicitly skip for:**

- Plain CRUD handlers, form validation, static config wiring, straightforward UI layout, and thin glue code. Standard unit and integration tests give better signal faster there.

## 2. Climb the verification ladder

Start with the lightest technique that can find the class of bugs you fear:

### Level 1: Property-based tests (default first choice)

Use `fast-check` (TypeScript) or `testing/rapid` (Go) when the risk is input diversity or state-sequence combinations:

- **Round-trip:** `decode(encode(x)) == x`
- **Idempotency:** `apply(apply(s, ev), ev) == apply(s, ev)`
- **Conservation / monotonicity:** total balances never drift; sequence numbers never decrease; quotas never go negative.
- **Model / oracle equivalence:** compare an optimized or concurrent implementation against a dead-simple reference model across random operation sequences.

Discipline:

- Pin or log the seed on failure so CI reproductions are deterministic.
- Whenever shrinking finds a counterexample, commit it as a permanent unit regression test alongside the property test.

### Level 2: Deterministic MBT (`@anomaly/tear`) & Zero-JVM TLA+ (`tla-ts` / TLC)

Reach for stateful model-based testing or TLA+ when failures come from **interleavings, reordering, partial crashes, or retry storms** across multiple actors or storage layers:

- **Stateful MBT (`@anomaly/tear/mbt`):** drive real application handlers with generated action sequences against a simple reference oracle, proving every check with `--plant-bug` (must fail) and `--fixed` (must pass) plus portable replay tokens (`templates/testing/tear-model.ts`).
- **Zero-JVM TLA+ (`tla-ts`, `*.tla.ts`):** for fast CI-native state-space exploration in TypeScript without installing Java/TLC, write typed TLA+ models with `tla-ts` and pair them with mutant-kill tests (`templates/formal/idempotent-queue.tla.ts`, `templates/formal/verify-tla.test.ts`). Use full TLC (`*.tla` / `*.cfg`) when you need temporal liveness (`<>`, `~>`) or multi-million-state sweeps.

1. **Minimize the state space:** Model the smallest core that captures the hazard (for example, 2 workers, 2 keys, bounded retry count of 2). Keep data payloads abstract.
2. **State invariants first:** Write concrete safety invariants (`NoDoubleSpend`, `SingleLeaseOwner`, `NoLostAck`) and optional liveness properties (`EventuallyCompleted` under weak fairness) before fleshing out actions.
3. **Prove every guard can fail:** Deliberately remove one guard at a time (such as a fencing-token check, lease-expiry check, or idempotency key), run `tla-ts` / TLC, and confirm it emits a counterexample trace. Keep these mutant-kill tests in CI so tautological invariants cannot slip through.
4. **Anchor the spec to code:** Document in comments which implementation function (`file:line`) enforces each precondition and atomic step. When the model checker uncovers a subtle interleaving, translate that exact trace into a deterministic integration or concurrency test in the codebase.

## 3. Avoid specification drift

A spec that diverges from production code gives false confidence:

- Keep the TLA+ file or property test right next to the module it verifies (e.g., `spec/` beside the subsystem).
- Update the spec in the same PR whenever state transitions, locks, or retry semantics change.
- Run fast property tests in the default verify suite and run heavier TLC sweeps in CI or whenever the modeled directory changes.

## 4. Verification Hygiene & Trust Boundaries

Adapted from formal-verification threat modeling (including end-to-end verified compiler systems such as Rattle):

1. **Keep specifications independent of implementations:** acceptance specs, TLA+ models, Zod edge schemas, and security matrix tests must never import internal implementation helpers to "prove" themselves — reviewers must be able to trust the spec by reading the contract alone.
2. **Treat every unverified boundary as an explicit axiom:** every `override()`, `allowPaths`, FFI/external API assumption, and mocked dependency is an axiom; one false axiom voids downstream invariants. Surface them mechanically (`checkEffectiveConfig()` prints every declared exception) and review every boundary change strictly.
3. **Never trust vacuous proofs without mutant kills AND live execution:** safety models alone can pass trivially (e.g. a crashing process or a tautological invariant never violates a safety predicate). Always pair formal models with **mutant-kill tests** (`verify-tla.test.ts` / `--plant-bug`) AND real runtime/E2E progress tests.
4. **Never trust stale caches for security or release verdicts:** run uncached full verification (`pnpm verify --full`, `go test -count=1`) in CI and before releases; treat code generators (human or automated) as untrusted and rely on a small, independent mechanical TCB (`tsrs`, `oxlint` + `checkEffectiveConfig`, the Go analyzers, `tla-ts`, `@anomaly/tear`).
