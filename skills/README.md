# Curated Skills

Lean, ablated, [`agentskills.io`](https://agentskills.io/specification)-compliant skills for engineering workflows and judgment calls that static linters cannot enforce.

Every skill in this directory is validated by `node scripts/check-skills.ts` for frontmatter compliance and security hygiene (no load-time shell execution, no unrestricted shell `allowed-tools`, no floating `latest` pins, no pipe-to-shell commands, no runtime remote prompt fetches, and no frontmatter hooks).

## Catalog

| Skill | Purpose | When to trigger |
| --- | --- | --- |
| [`adopt-coding-kit`](adopt-coding-kit/SKILL.md) | Onboard a TypeScript/HTML/CSS or Go repo onto `coding-kit`, `kit-vet`, `verify.ts`, and `.githooks/` | Setting up a new repo or migrating an existing one onto `coding-kit` |
| [`add-check`](add-check/SKILL.md) | Turn a bug fix or recurring review finding into the strongest mechanical check on the inverted pyramid | After fixing a repeatable bug or seeing the same review comment twice |
| [`codebase-design`](codebase-design/SKILL.md) | Deep modules, design-it-twice comparisons, forward-only layers, eliminating junk drawers | Designing new modules, APIs, or structural refactors |
| [`grilling`](grilling/SKILL.md) | Pre-implementation design interview settling scope, invariants, failure modes, and proof of done | Before large, multi-file, security-sensitive, or ambiguous changes |
| [`first-principles`](first-principles/SKILL.md) | Strip inherited assumptions to hard constraints, measured bottlenecks, and KISS/YAGNI core | When a proposal feels over-engineered or adds new infrastructure |
| [`formal-verify`](formal-verify/SKILL.md) | Selective property-based testing and TLA+ modeling (skipping plain CRUD/UI) | State machines, concurrency, idempotency, retries, or parsers |
| [`writing-tests`](writing-tests/SKILL.md) | Pre-write 4-question test value gate, planted-bug verification, and test-bloat pruning | Before writing, reviewing, or auditing unit, property, or E2E tests |
| [`effect-v4`](effect-v4/SKILL.md) | Progressive-disclosure Effect 4 architecture & branch chooser paired with React 19, TanStack Start, Zod 4, Drizzle, and Hono | Writing Effect 4 services, tagged errors, Hono bridges, retries, or deterministic Effect tests |
| [`upgrade-deps`](upgrade-deps/SKILL.md) | Safe dependency, toolchain, and CI pin upgrades honoring cooldowns and cross-file parity | Bumping npm/Go deps, linters, CLI tools, or GitHub Actions |

## Installing in a repository

Pin skills to a full 40-character commit SHA and disable installer telemetry:

### Using `npx skills` (`vercel-labs/skills`)

```sh
DISABLE_TELEMETRY=1 npx skills add WolfieLeader/coding-kit
```

Commit the generated `skills-lock.json` so every skill is locked to a commit and content hash.

### Using `gh skill install`

```sh
gh skill install WolfieLeader/coding-kit --pin <40-char-commit-sha>
```

### Validating locally

Run the validator after adding or editing any skill or reviewer agent:

```sh
node scripts/check-skills.ts
```

For curated third-party skills and the external vetting checklist, see [SKILLS.md](../SKILLS.md).
