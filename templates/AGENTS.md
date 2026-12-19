# AGENTS.md

Lean repository map for humans and coding agents.
**The one rule:** enforce every invariant on the strongest layer that holds it — types and module boundaries first, then linters and custom rules, then automated tests and formal checks, and prose last.

## Map

| Path | Owns | Verification |
| --- | --- | --- |
| `src/` | Application modules and domain logic | `pnpm typecheck`, `pnpm lint`, `pnpm test` |
| `src/runtime/` | Env parsing, typed errors, structured logging, lifecycle, IDs, client IP, JSON responses | Unit tests in `src/runtime/tests/` |
| `scripts/verify.ts` | Diff-aware local verifier (`--full`, `--quiet`) and atomic `suite-lock.ts` | `pnpm verify` |
| `scripts/verify-cli.ts` | Feature-map HTTP, CLI, and headless browser self-verification probes | `node scripts/verify-cli.ts` |
| `specs/` | TLA+ models (`*.tla.ts`, `*.tla`, `*.cfg`) for concurrency and state machines | `node scripts/verify-tla.ts` |
| `.githooks/` | Conventional Commits, branch protection, private-term scan, pre-push verify | `shellcheck --norc`, `shfmt -d` |
| `.github/workflows/` | Hardened SHA-pinned CI and OIDC release workflows | `actionlint`, `zizmor` |

## Commands

- `pnpm verify` — fast diff-aware check on changed files; run after every edit.
- `pnpm verify --full` — full offline suite with atomic suite locking; matches CI.
- `pnpm typecheck` — strict TypeScript 7 (`tsrs`) check with zero emit.
- `pnpm lint` — type-aware `oxlint` and formatting check.
- `pnpm test` — Vitest unit and property-based test suites.
- `node scripts/verify-cli.ts --feature=<id>` — run deterministic runtime probes and capture proof artifacts.
- `node scripts/verify-tla.ts` — run zero-JVM `tla-ts` (or TLC) model checking over `specs/*.tla.ts`.

## Invariants

- **Single env boundary:** only `src/runtime/env.ts` reads `process.env`; startup fails fast on missing or invalid values.
- **Typed failure boundary:** domain failures return `Result<T, AppError>`; internal errors never leak details, SQL, or stack traces to callers.
- **Redacted structured logs:** all logs emit JSON through `src/runtime/logger.ts` with recursive redaction of secrets, tokens, cookies, and credentials.
- **Trusted-proxy client IP:** extract client IP right-to-left via `src/runtime/client-ip.ts` with `node:net` validation; never trust client-supplied `X-Forwarded-For` prefixes.
- **Opaque external IDs:** generate public IDs via `src/runtime/ids.ts` using `crypto.getRandomValues`, never `Math.random()`.
- **Non-cacheable sensitive JSON:** serialize responses through `src/runtime/respond.ts`, setting `Cache-Control: no-store` on sensitive payloads and all errors.
- **Bounded graceful shutdown:** register cleanup hooks with `src/runtime/lifecycle.ts` so `SIGINT`/`SIGTERM` drains in LIFO order within a fixed timeout.
- **Explicit state & capability boundaries:** model lifecycle phases as discriminated unions (never loose boolean flags + nullable fields), pass explicit `Clock`/`Rng`/service capabilities at domain boundaries so tests run deterministically without sleeps, and prefer `using` / `await using` for scoped resource cleanup.
- **Agent-safe CLIs:** every CLI exposes `--json` on stdout (progress on stderr) and uniform exit codes (`0` ok, `1` op failed, `2` usage); non-TTY stdout never spawns a persistent server; mutating commands dry-run by default (`--apply` to mutate); non-idempotent writes are never retried automatically; debug modes redact auth headers and omit secret bodies.
- **Single heavy suite per host:** guard integration/E2E runs with `scripts/suite-lock.ts` to prevent port, database, or simulator collisions.

## Paved Paths

| Job | Pick | Do Not Use |
| --- | --- | --- |
| Env parsing | `src/runtime/env.ts` | Direct `process.env` reads across modules |
| Errors & results | `src/runtime/errors.ts` (`Result`, `AppError`) | Untyped `throw` strings or raw internal error messages |
| Logging | `src/runtime/logger.ts` | Raw `console.log` with request headers or secrets |
| HTTP JSON | `src/runtime/respond.ts` | Hand-rolled `new Response(JSON.stringify(...))` |
| External IDs | `src/runtime/ids.ts` | `Math.random()`, sequential DB integers in URLs |
| Client IP | `src/runtime/client-ip.ts` | Reading `x-forwarded-for.split(",")[0]` |
| Shutdown | `src/runtime/lifecycle.ts` | Unbounded shutdown hooks or ad-hoc `process.on` |
| Verification | `pnpm verify` + `scripts/verify-cli.ts` | Unverified edits or manual-only smoke checks |

## Verification

1. Run `pnpm verify` after each edit and fix root causes rather than silencing rules.
2. For user-visible flows or endpoints, run `node scripts/verify-cli.ts` and inspect generated proof artifacts in `.verify-artifacts/`.
3. For bugs, reproduce first with a failing test (or planted-bug model test) before writing the fix; every new test must clear the 4-question gate in `skills/writing-tests/SKILL.md` (smallest check at the nearest owner, zero mock-plumbing slop).
4. For state-machine or concurrency changes, update the TLA+ model (`*.tla.ts` via `tla-ts`) or deterministic MBT suite (`@anomaly/tear`) and run `node scripts/verify-tla.ts`.
5. When a reviewer corrects the same mistake twice, encode it in types/structure, lint/tests, or a skill (in that order) using `skills/add-check/SKILL.md`.
6. When you hit a false positive or a universal rule/template gap in `coding-kit`, follow `skills/kit-feedback/SKILL.md` to file an anonymized issue or red-first PR upstream on `WolfieLeader/coding-kit` so every consumer repo improves together.
7. Cap automated CI fix loops at **2 rounds**: if the same check fails twice in a row, stop churning and present the evidence, hypotheses, and options.
8. Run `pnpm verify --full` before opening or updating a pull request.

## Multi-Agent & Safety Posture

- Every instruction, verify script, linter rule, and git hook in this repo is agent-agnostic and works identically across all coding agents and humans.
- Rely on universal boundaries first: OS/container sandboxes, GitHub branch rulesets, `.githooks/`, least-privilege tokens, and `gitleaks`. Optional host-shell hook guards are an extra seatbelt, never the sole defense.

## Never

- Never edit lint/typecheck configs, weaken rule severity, delete/skip tests, or add lint-disable / `as any` comments to make a failing check pass.
- Never commit or push directly to `main` or `master`.
- Never include AI/tool attribution trailers in commits, PRs, or code comments.
- Never store or log secrets, tokens, passwords, cookies, or long-lived `NPM_TOKEN` credentials.
- Never weaken workflow permissions, drop action SHA pins, disable `persist-credentials: false`, run repo code inside a job holding publish/OIDC credentials, or use workflow-level `paths:` filters on required status checks (use job-level path filters instead).
- Never open desktop browser windows during automated verification; run headless via CLI.
