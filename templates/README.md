# Templates

Copy-and-adapt Agentic SDLC scaffolding designed for strict TypeScript (Node 26 + `tsrs`), POSIX shell hooks, deterministic runtime verification, formal modeling, and hardened GitHub Actions workflows.

Every template is self-contained and dependency-free at runtime, except the two `testing/effect-*.test.ts` files, which test an `effect` app (`effect-ui-ssr.test.ts` also needs `happy-dom`). Templates marked **CI-tested** below execute directly in this repository's `pnpm verify --full`; templates marked **Scaffold** are typechecked/linted in CI and run once copied into a target app with its runtime services or browser/mobile stack.

## Contents

| Template | Verification | Purpose | Copy To |
| --- | --- | --- | --- |
| [`AGENTS.md`](AGENTS.md) | Lint/docs | Lean repository map, craft bar, and inverted pyramid of constraints | `AGENTS.md` |
| [`CLAUDE.md`](CLAUDE.md) | Lint/docs | Single-line `@AGENTS.md` pointer keeping one canonical instruction file | `CLAUDE.md` |
| [`claude/settings.json`](claude/settings.json) | CI-tested (`settings.test.ts`) | Claude Code settings: deny reads of secret files, `--no-verify` and `gh pr merge --admin`; ask before `reset --hard`, force pushes, merges and `terraform`/`kubectl`/`helm` changes; empty commit and PR attribution | `.claude/settings.json` |
| [`verify/verify.ts`](verify/verify.ts) | CI-tested (`verify.test.ts`) | Zero-dependency Node 26 diff-aware verifier (`--full`, `--fast`, `--part`, `--quiet`, `NODE_COMPILE_CACHE`, `TURBO_SCM_BASE`, locked-disable scan, `buf format`, `buf lint` and `buf breaking` when `buf.yaml` exists) | `scripts/verify.ts` |
| [`proto/buf.yaml`](proto/buf.yaml) | CI-tested (`verify.test.ts`, live `buf`) | `buf` v2 config (`STANDARD` lint with `PROTOVALIDATE`, `FILE` breaking); with it at the root, `verify.ts` runs `buf format`, `buf lint` and `buf breaking` against the merge base, so a removed or renumbered field fails | `buf.yaml` |
| [`verify/suite-lock.ts`](verify/suite-lock.ts) | Typechecked | Atomic `O_CREAT \| O_EXCL` lockfile with PID staleness recovery for heavy test suites | `scripts/suite-lock.ts` |
| [`verify/code-shape.ts`](verify/code-shape.ts) | CI-tested (`code-shape.test.ts`) | Ratcheting non-test file-size ceiling guard (`warn > 800`, `fail > 1,500`; ceilings only drop) | `scripts/code-shape.ts` |
| [`verify/check-dist.ts`](verify/check-dist.ts) | CI-tested (`check-dist.test.ts`) | Production bundle leak guard failing builds if dev-only or secret markers reach `dist/` | `scripts/check-dist.ts` |
| [`verify/check-unicode.ts`](verify/check-unicode.ts) | CI-tested (`check-unicode.test.ts` + repo scan) | Trojan Source BiDi, zero-width, and Unicode Tag block scanner across tracked files | `scripts/check-unicode.ts` |
| [`verify/check-deps.ts`](verify/check-deps.ts) | CI-tested (`check-deps.test.ts`) | Exotic/wildcard direct-dep ban and singleton lockfile duplicate check (`cargo-deny` equivalent) | `scripts/check-deps.ts` |
| [`verify/profile-typecheck.ts`](verify/profile-typecheck.ts) | CI-tested (`profile-typecheck.test.ts`) | `tsrs`/`tsc --extendedDiagnostics` time, memory, and instantiation budget gate | `scripts/profile-typecheck.ts` |
| [`verify/check-peer-ranges.ts`](verify/check-peer-ranges.ts) | CI-tested (`check-peer-ranges.test.ts`) | Ensures `peerDependencies` ranges stay satisfied by tested `devDependencies` | `scripts/check-peer-ranges.ts` |
| [`verify/check-diff-integrity.ts`](verify/check-diff-integrity.ts) | CI-tested (`check-diff-integrity.test.ts`) | Anti-reward-hacking diff guard catching deleted tests, added `.skip`/`.only`, and weakened configs | `scripts/check-diff-integrity.ts` |
| [`dev/local.ts`](dev/local.ts) | CI-tested (`local.test.ts`) | Deterministic worktree port allocator (skips Fetch-blocked `10080`), Compose project hash, dry-run GC, PID ownership check | `scripts/local.ts` |
| [`evals/decoy-harness.ts`](evals/decoy-harness.ts) | CI-tested (`decoy-harness.test.ts`) | 3-variant (`buggy` / `clean` / `decoy`) verification harness measuring recall and decoy false-positive rate | `scripts/decoy-harness.ts` |
| [`pnpm-workspace.yaml`](pnpm-workspace.yaml) | Scaffold | Hardened pnpm v11+ workspace defaults (`minimumReleaseAge`, `blockExoticSubdeps`, `allowBuilds: {}`, `no-downgrade`) | `pnpm-workspace.yaml` |
| [`githooks/commit-msg`](githooks/commit-msg) | `shellcheck` + `shfmt` | POSIX `sh` hook enforcing feature branches, Conventional Commits, and no AI trailers | `.githooks/commit-msg` |
| [`githooks/pre-push`](githooks/pre-push) | `shellcheck` + `shfmt` | POSIX `sh` hook blocking direct `main` pushes, messages `commit-msg` refuses (`git commit -n` skips it), local-path/private-term leaks, and failing checks | `.githooks/pre-push` |
| [`verification/feature-map.ts`](verification/feature-map.ts) | Typechecked | Typed feature-to-probe catalog for HTTP, CLI, and headless browser self-verification | `scripts/feature-map.ts` |
| [`verification/verify-cli.ts`](verification/verify-cli.ts) | CI-tested (`verify-cli.test.ts`) | Zero-dependency probe runner writing deterministic proof artifacts and `summary.json` | `scripts/verify-cli.ts` |
| [`formal/StateMachine.tla`](formal/StateMachine.tla) | CI-tested (`tla-ts`) | TLA+ spec modeling a bounded idempotent request/claim lifecycle | `specs/StateMachine.tla` |
| [`formal/StateMachine.cfg`](formal/StateMachine.cfg) | CI-tested (`tla-ts`) | TLC configuration checking safety invariants, monotonicity, and sticky terminal states | `specs/StateMachine.cfg` |
| [`formal/lease-lock.tla.ts`](formal/lease-lock.tla.ts) | CI-tested (`tla-ts`) | TypeScript-native `tla-ts` spec modeling lease TTL expiry, competing workers, and monotonic fencing tokens | `specs/lease-lock.tla.ts` |
| [`formal/idempotent-queue.tla.ts`](formal/idempotent-queue.tla.ts) | CI-tested (`tla-ts`) | TypeScript-native `tla-ts` spec verifying `queues.ts` durable fenced completion under crashes and lease expiry | `specs/idempotent-queue.tla.ts` |
| [`formal/verify-tla.ts`](formal/verify-tla.ts) | CI-tested (`verify-tla.test.ts` + live `tla-ts`) | Node 26 `tla-ts` (`*.tla.ts`/`*.tla`, fails on skipped functions) & Java TLC runner | `scripts/verify-tla.ts` |
| [`formal/property.test.ts`](formal/property.test.ts) | CI-tested | Seeded PRNG Vitest property-test starter (round-trip, idempotency, state-machine safety) | `tests/property.test.ts` |
| [`ts/`](ts/tsconfig.json) | CI-tested (`ts/tests/`) | 11 strict TS runtime helpers (including agent-safe CLI, retry HTTP client, `ProcessScope`, and `effect-logger.ts`) + unit tests | `src/runtime/` |
| [`testing/`](testing/vitest.config.ts) | Mixed (unit guards + CLS evaluator unit-tested; Playwright/`e2e`/`tear` scaffolds) | Vitest 5 (`shuffle: true`), W3C max-session-window CLS evaluator (`<= 0.001`), workflow/ARM64/shared-DB guards, no-network setup, architecture & authz tests, Playwright, `e2e`, `@anomaly/tear` MBT | `vitest.config.ts`, `playwright.config.ts`, `e2e.config.ts`, `tests/` |
| [`testing/effect-body-limit.test.ts`](testing/effect-body-limit.test.ts) | CI-tested | `effect/http` body limit wired with `Layer.provideMerge` (`Layer.provide` is silently ignored): `limit + 1` bytes → `413`, `limit` bytes → `200` | `tests/body-limit.test.ts` |
| [`testing/effect-ui-ssr.test.ts`](testing/effect-ui-ssr.test.ts) | CI-tested (`happy-dom`) | `effect/ui` page through `ssr()`, failing with `SsrError` on hydration mismatches that are silent in production | `tests/ssr.test.ts` |
| [`setups/`](setups/README.md) | Typechecked (`queues.ts` & `auth.ts` CI-tested; DB/Valkey/Hono/TanStack scaffolds) | Recommended stack starters: PG 18 + Valkey 9 compose, Drizzle TLS pool, Hono + Effect bridge, TanStack Start + Query, Valkey cache, fenced queues, auth/JWT, `op://` `env.tpl` | repo root / `src/` |
| [`workflows/verify.yml`](workflows/verify.yml) | `actionlint` + `zizmor` + `workflows.unit.test.ts` | Hardened ARM64 PR/push CI workflow (SHA-pinned, draft-PR skip, clean-worktree gate) | `.github/workflows/verify.yml` |
| [`workflows/publish-npm.yml`](workflows/publish-npm.yml) | `actionlint` + `zizmor` | Two-stage secretless ARM64 npm release workflow (OIDC `--provenance`, Node 26) | `.github/workflows/publish-npm.yml` |
| [`workflows/image.yml`](workflows/image.yml) | `actionlint` + `zizmor` + `workflows.unit.test.ts` | ARM64 PR/push workflow that builds the Dockerfile and starts the image read-only, non-root and with no capabilities until its health route answers | `.github/workflows/image.yml` |
| [`workflows/security.yml`](workflows/security.yml) | `actionlint` + `zizmor` | Weekly + PR `gitleaks`, `osv-scanner`, `zizmor`, and `knip` dead-code workflow | `.github/workflows/security.yml` |
| [`workflows/promote-prod.yml`](workflows/promote-prod.yml) | `actionlint` + `zizmor` | Fast-forward green-SHA production readiness gate with `PROD_DEPLOY_ENABLED` freeze switch (append your deploy step) | `.github/workflows/promote-prod.yml` |

## Runtime Helpers (`ts/`)

| File | Responsibility | Test |
| --- | --- | --- |
| [`ts/env.ts`](ts/env.ts) | Fail-fast startup env parser (`requireString`, `optionalString`, `requireInt`, `requireUrl`) | [`ts/tests/env.test.ts`](ts/tests/env.test.ts) |
| [`ts/errors.ts`](ts/errors.ts) | `Result<T, E>` helpers and `AppError` with HTTP status mapping and safe public payloads | [`ts/tests/errors.test.ts`](ts/tests/errors.test.ts) |
| [`ts/logger.ts`](ts/logger.ts) | Structured JSON logger with recursive redaction of secrets, tokens, cookies, and API keys | [`ts/tests/logger.test.ts`](ts/tests/logger.test.ts) |
| [`ts/lifecycle.ts`](ts/lifecycle.ts) | Graceful `SIGINT`/`SIGTERM` coordinator with LIFO hooks and bounded drain timeout | [`ts/tests/lifecycle.test.ts`](ts/tests/lifecycle.test.ts) |
| [`ts/ids.ts`](ts/ids.ts) | Prefixed opaque external ID generator and validator backed by `crypto.getRandomValues` | [`ts/tests/ids.test.ts`](ts/tests/ids.test.ts) |
| [`ts/client-ip.ts`](ts/client-ip.ts) | Right-to-left trusted-proxy `X-Forwarded-For` parser using `node:net` `isIP` | [`ts/tests/client-ip.test.ts`](ts/tests/client-ip.test.ts) |
| [`ts/respond.ts`](ts/respond.ts) | JSON HTTP response helper setting `Cache-Control: no-store` on sensitive payloads and errors | [`ts/tests/respond.test.ts`](ts/tests/respond.test.ts) |
| [`ts/effect-logger.ts`](ts/effect-logger.ts) | Plain-object secret-key redaction wrapper for `Effect.log` / `Logger.consoleJson` | [`ts/tests/effect-logger.test.ts`](ts/tests/effect-logger.test.ts) |
| [`ts/cli.ts`](ts/cli.ts) | Agent-safe CLI parser (`--json`, `--dry-run`/`--apply`, exit codes, bounded lines, JSONL undo journal) | [`ts/tests/cli.test.ts`](ts/tests/cli.test.ts) |
| [`ts/http-client.ts`](ts/http-client.ts) | Retrying `fetch` client (`x-client-request-id`, reads + `429` only, `redirect: "manual"`, header redaction) | [`ts/tests/http-client.test.ts`](ts/tests/http-client.test.ts) |
| [`ts/subprocess.ts`](ts/subprocess.ts) | `ProcessScope` enrolled subprocess manager with automatic `SIGINT`/`SIGTERM` cleanup and `shell: false` | [`ts/tests/subprocess.test.ts`](ts/tests/subprocess.test.ts) |

## Quick Adoption

1. Copy the files you want from the table above into your repository and make the git hooks executable:

   ```sh
   chmod +x .githooks/commit-msg .githooks/pre-push
   git config core.hooksPath .githooks
   ```

2. Wire `package.json` scripts to the verifier:

   ```json
   {
     "scripts": {
       "prepare": "git config core.hooksPath .githooks || true",
       "verify": "node scripts/verify.ts",
       "verify:full": "node scripts/verify.ts --full"
     }
   }
   ```

3. Update `AGENTS.md`, `scripts/feature-map.ts`, and `ts/tsconfig.json` (removing the workspace-relative `typeRoots`/`paths` fallback once your repo installs `@types/node` and `vitest` locally).
4. In GitHub repository settings, configure the `npm` environment and npm Trusted Publisher binding before enabling `publish-npm.yml`.
