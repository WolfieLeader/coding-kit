---
name: codebase-design
description: Guides module boundaries, deep modules, design-it-twice comparisons, forward-only dependency layers, and removal of shallow wrappers or junk-drawer folders. Use when designing new modules, refactoring entangled code, or reviewing structural changes.
license: MIT
---

# Codebase Design

Agents and engineers copy whatever structure already exists in the repository. Good boundaries make the right change obvious and the wrong change hard to express.

## 1. Build deep modules, kill shallow wrappers

A **deep module** exposes a small, stable interface that hides real complexity (state transitions, retries, parsing, invariants, I/O details). A **shallow module** exposes almost as much complexity in its signature as in its implementation.

- **Merge pass-through layers:** If a controller, manager, or service function only unpacks arguments and forwards them to one repository call with no domain rule, collapse the layer.
- **Hide mechanics, expose intent:** Prefer `sessions.revoke(sessionId)` over forcing callers to fetch a row, mutate two timestamp fields, invalidate a cache key, and commit.
- **Keep option bags narrow:** When every caller passes the same 4 of 6 flags, hard-code the invariant inside the module and split out a separate function only for the genuinely distinct behavior.

## 2. Design it twice for non-trivial changes

Before writing code for a new subsystem, public API, or cross-cutting refactor:

1. Draft **two genuinely different designs** (not cosmetic renamings)—for example, different ownership boundaries, state representations, or push vs. pull data flow.
2. Sketch the caller-facing signatures and data types for each (5–15 lines each).
3. Compare them on:
   - Which design makes invalid states unrepresentable in types?
   - Which design requires fewer files edited for the next likely change?
   - Which design is simpler to test without mocks or shared mutable state?
4. Pick the winner (or combine the best boundary from each) and discard the rest before implementing.

## 3. Enforce forward-only dependency layers

Dependencies must form a strict DAG. Circular imports and upward calls destroy local reasoning.

- **Layered direction:** Keep dependencies flowing one way—for example `types -> config -> repo -> service -> runtime -> ui`—or split into vertical domain slices (`billing/`, `auth/`, `orders/`) that depend only on narrow shared core primitives, never on each other's internals.
- **Functional core, imperative shell:** Push network calls, clock reads, randomness, env lookups, and DB handles to the edges. Pass plain data and explicit dependencies into pure domain functions so logic tests run in milliseconds with zero I/O.
- **Lock the boundary mechanically:** Once a layer rule matters, enforce it with an architecture test (such as `go/templates/architecture/`) or linter import restriction rather than comments.

## 4. Eliminate junk-drawer folders

Folders named `utils/`, `helpers/`, `common/`, `shared/`, or `misc/` accumulate unrelated dependencies and turn into implicit global coupling.

- Move domain logic next to the domain that owns it (`billing/proration.ts`, `auth/tokens.go`).
- If a tiny pure helper truly serves multiple domains (for example, constant-time comparison or UTC date formatting), name the package after the exact capability (`crypto/`, `timefmt/`), never after its lack of ownership.
- Keep one concept per file when modules grow; split by cohesive capability, not by technical stereotype alone when slices stay small.

## 5. Clean the neighborhood as you go

Coding agents imitate surrounding files. If you touch a module that contains stale workarounds, dead feature flags, or broad lint suppressions, fix or delete the bad local pattern (or open a focused follow-up) so it does not spread into newly generated code.
