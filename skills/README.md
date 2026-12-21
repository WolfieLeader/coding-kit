# Curated Skills

Lean, focused, [`agentskills.io`](https://agentskills.io/specification)-compliant skills for engineering workflows and judgment calls that static linters cannot enforce.

Every skill in this directory is validated by `node scripts/check-skills.ts` for frontmatter compliance and security hygiene (no load-time shell execution, no unrestricted shell `allowed-tools`, no floating `latest` pins, no pipe-to-shell commands, no runtime remote prompt fetches, and no frontmatter hooks).

## Catalog

| Skill | Purpose | When to trigger |
| --- | --- | --- |
| [`adopt-coding-kit`](adopt-coding-kit/SKILL.md) | Onboard a TypeScript/HTML/CSS or Go repo onto `coding-kit`, its Go analyzers, `verify.ts`, and `.githooks/` | Setting up a new repo or migrating an existing one onto `coding-kit` |
| [`add-check`](add-check/SKILL.md) | Turn a bug fix or recurring review finding into the strongest mechanical check on the inverted pyramid | After fixing a repeatable bug or seeing the same review comment twice |
| [`codebase-design`](codebase-design/SKILL.md) | Deep modules, design-it-twice comparisons, forward-only layers, eliminating junk drawers | Designing new modules, APIs, or structural refactors |
| [`grilling`](grilling/SKILL.md) | Pre-implementation design interview settling scope, invariants, failure modes, and proof of done | Before large, multi-file, security-sensitive, or ambiguous changes |
| [`first-principles`](first-principles/SKILL.md) | Strip inherited assumptions to hard constraints, measured bottlenecks, and KISS/YAGNI core | When a proposal feels over-engineered or adds new infrastructure |
| [`formal-verify`](formal-verify/SKILL.md) | Selective property-based testing, `@anomaly/tear` MBT, and zero-JVM `tla-ts` / TLC modeling (skipping plain CRUD/UI) | State machines, concurrency, idempotency, retries, or parsers |
| [`writing-tests`](writing-tests/SKILL.md) | Pre-write 4-question test value gate, planted-bug verification, and test-bloat pruning | Before writing, reviewing, or auditing unit, property, or E2E tests |
| [`effect-v4`](effect-v4/SKILL.md) | Progressive-disclosure Effect 4 architecture & branch chooser paired with React 19, TanStack Start, Zod 4, Drizzle, and Hono | Writing Effect 4 services, tagged errors, Hono bridges, retries, or deterministic Effect tests |
| [`postgresql-production`](postgresql-production/SKILL.md) | PostgreSQL 18/19 lock-safe DDL, multi-column indexes, Cloudflare D1 Sessions API, SQLite/Turso, Drizzle 1.0 `withRLS`/`defineRelations`, and UTC posture | Designing schemas, writing migrations, or tuning queries |
| [`hono-v5`](hono-v5/SKILL.md) | Hono v5 ESM/adapters, chained RPC types (`hc<AppType>`), `HTTPException`, Zod 4.6 `.validate()`/`z.compile()`, and Effect bridging | Writing Hono v5 routes, middleware, or RPC clients |
| [`tanstack-start`](tanstack-start/SKILL.md) | TanStack Start v1 `.validator()`, route option ordering, `throw redirect`/`notFound`, and SSR `QueryClient` isolation | Writing TanStack Start server functions, loaders, or Query v5 hooks |
| [`frontend-ui-engineering`](frontend-ui-engineering/SKILL.md) | Core Web Vitals (CLS/LCP/INP), React 19 + Compiler, Base UI primitives, and Tailwind CSS 4 semantic tokens | Building or auditing web UI components and pages |
| [`concurrency-and-consistency`](concurrency-and-consistency/SKILL.md) | Idempotency keys, fencing tokens, transactional outbox, append-only ledgers, S3/R2 conditional writes, `tla-ts`, and `@anomaly/tear` | Designing payments, queues, leases, object storage, webhooks, or distributed workflows |
| [`go-service-engineering`](go-service-engineering/SKILL.md) | Go 1.27 stdlib-first architecture, `slog` redaction, graceful shutdown, the Go analyzers, and package boundary tests | Writing or reviewing Go services and libraries |
| [`kit-feedback`](kit-feedback/SKILL.md) | Anonymized upstream feedback loop for consumer repos reporting false positives or rule/template gaps back to `coding-kit` | Encountering a `coding-kit` false positive or missed bug in a consumer repo |
| [`upgrade-deps`](upgrade-deps/SKILL.md) | Safe dependency, toolchain, and CI pin upgrades honoring cooldowns and cross-file parity | Bumping npm/Go deps, linters, CLI tools, or GitHub Actions |

## Multi-harness discovery

This repository exposes `.agents/skills` (symlinked to `skills/`) so workspace-level discovery works identically across **Claude Code, Codex, Antigravity, OpenCode, Pi, and OMP** with zero duplicated files.

## Installing in a repository

Install skills into `.agents/skills/` (or symlink `.agents/skills -> ../skills`) so every harness finds them automatically. Pin a release tag or a full 40-character commit SHA.

### Using `npx skills` (`vercel-labs/skills`)

```sh
npx skills add WolfieLeader/coding-kit@v0.3.0 --skill adopt-coding-kit
```

Pass `--skill '*'` for every skill. Commit the generated `skills-lock.json` so every skill is locked to a commit and content hash. The installer sends an anonymous install count (skill name, files and time) to [skills.sh](https://www.skills.sh/docs/cli), which ranks skills by it; `DISABLE_TELEMETRY=1` turns that off. `coding-kit` itself sends nothing.

### Using `gh skill install`

```sh
gh skill install WolfieLeader/coding-kit adopt-coding-kit@v0.3.0
```

### Validating locally

Run the validator after adding or editing any skill or reviewer agent:

```sh
node scripts/check-skills.ts
```

For curated third-party skills and the external vetting checklist, see [SKILLS.md](../SKILLS.md).
