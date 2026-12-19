---
name: add-check
description: Turn a recurring bug, review finding, or invariant into the strongest mechanical check (type, lint rule, or automated test) instead of prose. Use whenever the same mistake happens twice or a high-severity invariant lacks enforcement.
license: MIT
---

# Add a Mechanical Check

Every recurring mistake should make the next mistake harder to make, easier to detect, and cheaper to fix.

## 1. Confirm recurrence and root cause

1. Reproduce the failure on a minimal fixture or commit.
2. Search `git log` for earlier fixes to the same class of mistake so you encode the general invariant, not a one-off symptom.
3. Check whether an upstream compiler option, Oxlint/`@effect/tsgo`/`golangci-lint` rule, or existing test already covers it before writing anything new.

## 2. Choose the strongest layer that holds it

Pick the highest layer that enforces the invariant with near-zero false positives:

1. **Types & module boundaries** — branded/validated types, discriminated unions, `domainPurity()` / `boundaries()`, or Go `routes.Mux` wrappers so invalid states do not compile.
2. **Existing linter / config** — extend an existing `no-restricted-*` ban, `picks.ts`, `workflows.unit.test.ts`, or custom rule instead of inventing a new script.
3. **New custom AST rule / analyzer** — only when upstream lacks coverage AND the rule is provable with the information available (remember Oxlint JS plugins have AST + lexical scope only, no TS type info).
4. **Automated / property / MBT / formal test** — when the invariant depends on runtime behavior, concurrency, or stateful transitions.
5. **Prose (`AGENTS.md` / skill)** — last resort only when no mechanical check can hold the rule reliably.

## 3. Prove the check works (red -> green)

Every new check must be seen to fail before shipping:

1. Add a **planted-bad** fixture (the exact bug you reproduced), a **valid** fixture, and a **near-miss decoy** (legitimate code that looks superficially similar) so false positives stay at zero.
2. Run the check against the planted-bad fixture and confirm it fails with an actionable diagnostic naming the fix.
3. Restore the fix and confirm the full suite (`pnpm verify --full` or `make verify`) passes cleanly.
4. Wire the check into the repository's default verifier (`scripts/verify.ts` or CI) so it runs automatically on every change.
