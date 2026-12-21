---
name: kit-feedback
description: Report a coding-kit false positive, missed bug/security check, or template gap upstream to WolfieLeader/coding-kit with strict anonymization and a red-first repro fixture.
license: MIT
---

# Upstream Kit Feedback (`coding-kit`)

Use this skill whenever you work in a consumer repository and hit:
1. A **false positive** in a `coding-kit` lint rule, tsconfig, or template.
2. A **missed check** — a real bug, security issue, or recurring agent mistake that `coding-kit` should have caught mechanically.
3. A **template or skill drift** — a newer upstream API or broken workflow/script pattern.

This closes the reinforcement-learning loop so every fix discovered in one repository strengthens every repository using `coding-kit`.

## Mandatory Privacy & Anonymization Gate

`WolfieLeader/coding-kit` is a **public** repository. Before writing any issue body, PR body, fixture, or test case:

1. Replace all real company, product, domain, table, route, and variable names with generic placeholders (`orders`, `users`, `example.com`, `itemId`).
2. Strip all internal ticket IDs, private repository URLs, workstation paths, author names, and email addresses.
3. Strip all tokens, keys, cookies, and real log payloads.
4. Run a local scan on the drafted text/diff to verify zero private terms or secrets remain.

## Workflow

1. **Minimize the reproduction (red first).**
   - Distill the false positive or missed bug into a **3–15 line self-contained TypeScript/Go snippet** with zero private imports.
   - Verify the exact `coding-kit` version (`node -p "require('./node_modules/coding-kit/package.json').version"`).
2. **Choose the right upstream contribution (ask a maintainer before posting to GitHub unless already requested):**
   - **Small, obvious bug fix or false positive with clear AST proof:** open a focused PR on `WolfieLeader/coding-kit` (new branch, red-first `RuleTester` case, `pnpm --filter coding-kit check && pnpm --filter coding-kit test`, no AI/tool attribution).
   - **Rule proposal, larger design trade-off, or when working without push access:** file a structured issue on `WolfieLeader/coding-kit` using the `false-positive.yml` or `rule-gap.yml` template via `gh issue create -R WolfieLeader/coding-kit`.
3. **Never silence locally and walk away.**
   - If you add a temporary local `override({ files, rules, reason })` in the consumer repo while waiting for an upstream release, include the upstream issue/PR number in the reason so it can be removed on the next `coding-kit` bump.
