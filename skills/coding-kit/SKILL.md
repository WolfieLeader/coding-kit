---
name: coding-kit
description: Use when adopting coding-kit in a repo, checking that its setup still catches planted bugs (lint, Go analyzers, kits, e2e, tear, tla-ts), or reporting a coding-kit false positive or missed check upstream, anonymized.
license: MIT
---

# `coding-kit`

`coding-kit` plugs into each ecosystem's own tools and wraps none of them. Set up the parts that match the repository, prove each one fails on a planted bug, and send what the kit gets wrong back upstream.

Copy every file from one tagged `coding-kit` commit, and record that commit (section 7).

## 1. TypeScript, HTML and CSS

### Path A: install the package and name your stack

1. Install the core peers at exact versions, within your `pnpm-workspace.yaml` release-age policy:

   ```sh
   pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
   ```

   Add optional peers only for tools you use:
   - HTML and CSS: `stylelint`, `stylelint-plugin-use-baseline`, `html-validate`
   - Dead code: `knip`
   - Effect: `effect`, `@effect/tsgo`

2. Create `oxlint.config.ts` with `defineCodingKitConfig()`. Name where the code runs (`runtime`, required) and how it is written (`style`: `"effect"`, recommended, or `"plain"`, required at the root), then what it uses: `server` (`"hono"` | `"effect-server"`), `frontend` (`"react"` | `"effect-ui"`), `framework` (`"tanstack-start"` | `"nextjs"` | `"astro"`), `schema` (`"zod"` | `"effect-schema"` | `"none"`), and `kind` (`"service"` | `"library"` | `"cli"`) when nothing else implies it:

   ```ts
   import { defineCodingKitConfig } from "coding-kit";

   export default defineCodingKitConfig({
     runtime: ["node"],
     style: "effect",
     server: "hono",
     paths: {
       config: ["src/config.ts"],
     },
   });
   ```

   In a monorepo, list each package by folder in one root config (`packages: { "apps/api": { runtime: ["node"], server: "hono" } }`); each file belongs to its nearest package, and packages inherit `style` and `schema`. A config per workspace package works too. Check the effective config in CI with `checkEffectiveConfig(JSON.parse(oxlintPrintConfig))`.

3. Wire the companion configs only for tools installed in step 1:
   - `oxfmt.config.ts`: `import { oxfmtConfig } from "coding-kit"; export default oxfmtConfig();`
   - `tsconfig.json`: `"extends": ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/node.json", "coding-kit/tsconfig/effect.json"]` with an explicit `"include": ["src/**/*.ts", "src/**/*.tsx"]` (swap `node.json` for `cloudflare-workers.json`, `bun.json`, `browser.json`, `react.json`, `tanstack-start.json` or `library.json`). Run `pnpm exec effect-tsgo tsrs --noEmit` for the Effect 4 diagnostics.
   - Astro packages: make the `typecheck` script `astro check`. `tsc` skips `.astro` files, so only `astro check` type-checks their frontmatter and templates.
   - Next.js packages: make the `typecheck` script `next typegen && tsc --noEmit`. Route types and `next-env.d.ts` come only from `next dev`, `next build` or [`next typegen`](https://nextjs.org/docs/app/api-reference/cli/next#next-typegen-options), so a bare `tsc` in CI checks no route types.
   - Optional: `stylelint.config.mjs` (`stylelintConfig`), `.htmlvalidate.mjs` (`htmlValidateConfig`), `knip.config.ts` (`knipConfig`), all imported from `"coding-kit"`.

4. When the repository has feature folders or packages that should stay apart, write `test/architecture.test.ts` with `checkArchitecture()` from `"coding-kit/architecture"` ([Module boundaries](https://github.com/WolfieLeader/coding-kit/blob/main/kits/typescript/coding-kit/README.md#module-boundaries)). Give each import between modules that exists today an edge with its real reason, or tell the user which ones have none.

5. When a report isn't clear, open the rule's page: `coding-kit(no-shell-exec)` is `node_modules/coding-kit/docs/rules/no-shell-exec.md`, with a bad and a good example.

### Path B: only some rules

When a repository keeps its own linter config and wants specific custom rules:

1. Register `"coding-kit/plugin"` in `jsPlugins` and turn on individual `coding-kit/<rule>` entries, including any rule in `OPT_IN_KIT_RULES`.
2. To vendor rules into a local folder (for example `tools/oxlint-rules/`), copy the chosen files from `kits/typescript/coding-kit/src/plugin/rules/` with the shared `kits/typescript/coding-kit/src/plugin/ast.ts`, and add a flagged and a clean fixture test for each.

### Legacy repositories

- Turn `coding-kit` on package by package in a monorepo, new packages first.
- Run `pnpm exec oxlint --suppress-all` once and commit `oxlint-suppressions.json`. It holds the violations of that day, so only new ones fail. Fix the locked rules' violations first: the diff guard (section 4) refuses them there. Run `pnpm exec oxlint --prune-suppressions` after each fix; the guard fails when the file grows.
- Narrow each temporary exception with `override({ files, rules, reason })` naming when it goes, never with broad `disable` comments.

## 2. Go

1. Copy the matching profile from `kits/go/profiles/` (`service.golangci.yml`, `library.golangci.yml` or `cli.golangci.yml`) to `.golangci.yml` beside `go.mod`.
   - In an existing repository, set `issues.new-from-rev: <40-char-commit-sha>` so only new lines fail while old debt is paid down.
   - Swap a `depguard` entry only for an infrastructure choice documented in `kits/go/STACK.md`.

2. Pin the Go analyzers and `deadcode` as Go tools at explicit versions:

   ```sh
   go get -tool github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/coding-kit@v0.4.1
   go get -tool golang.org/x/tools/cmd/deadcode@v0.54.0
   ```

   Run `go tool coding-kit ./...` (prefix `CODING_KIT_ROLE=cli` for a CLI module).

3. Copy `kits/go/templates/Makefile` to the module root (`make verify`, `make full`, `make fix`) and set `ROLE` and `INTEGRATION_TAGS`.

4. Copy the structural templates that apply:
   - `kits/go/templates/routes/`: a test knocks on every route, and fails for one that answers a caller with no session and isn't on the reviewed public list.
   - `kits/go/templates/architecture/architecture_test.go.tmpl`: holds package folders and which modules may import each other. Set `policy` to the folders the repository has.
   - `kits/go/templates/query/`: the type `query.SQL`, for a query whose text changes, such as a filter or a sort order. Copy both files as they are. The Makefile's `-sqltext.strict` refuses other text that wasn't written in the code; leave the flag out while an older project still builds its queries as text.

## 3. SQL and infrastructure kits

Set up each kit whose files the repository has, and follow its `## Quick start`:

| The repository has | Kit |
| --- | --- |
| SQL migrations (goose or Drizzle) | `kits/sql/README.md` |
| `.github/workflows/` | `kits/github-actions/README.md` |
| A `Dockerfile` or a Compose file | `kits/docker/README.md` |
| A Helm chart (`Chart.yaml`) or Kubernetes manifests | `kits/kubernetes/README.md` |
| `.tf` files | `kits/terraform/README.md` |
| `.blood` files | `kits/blood/README.md` |
| A program being rewritten in another language | "Rewriting a program" in `kits/blood/README.md` |

Run each kit's checks in the verify script and in CI. Keep the copied configs as they are; to turn a rule off, edit the copy with a comment that says why.

## 4. Verify script, hooks and pinned tools

1. **Tools:** install the pinned tools (`betterleaks`, `actionlint`, `zizmor`, `shellcheck`, `shfmt`, `typos`, `lychee`, `osv-scanner`, `squawk`) with `sh kits/repo/tools/macos.sh` or `sh kits/repo/tools/ubuntu.sh`, which read `kits/repo/tools/tools.tsv` and check each sha256.
2. **Verify script:** copy and adapt `kits/repo/verify/verify.ts`, with `suite-lock.ts` and `check-diff-integrity.ts` beside it (Node 26 runs TypeScript as is). A default run checks the files changed since `origin/main`; `--full` runs the whole offline suite, in CI too. The diff guard stops a strict compiler option turned off with no reason and a lint baseline that grows, and lists what else the branch takes away (tests, assertions, checks) for the reviewer.
3. **Git hooks:** copy `kits/repo/githooks/commit-msg` (Conventional Commits, no commits on `main`) and `kits/repo/githooks/pre-push` (no pushes to `main`, runs verify) into `.githooks/`, then run:

   ```sh
   git config core.hooksPath .githooks
   ```

4. **Agent setup:** copy `kits/repo/AGENTS.md`, `kits/repo/REVIEW.md` and `kits/repo/CLAUDE.md` to the root, and `settings.json` and `hooks/` from `kits/repo/claude/` to `.claude/`. Fill in what the repository has, and delete the lines that don't apply: each one costs every session.
5. **CI parity:** run `pnpm verify --full` (or `make full` in Go) in CI with the same tool versions as local runs. Put no condition on the job: GitHub counts a skipped required check as passed.
6. **Parallel worktrees:** when several agents or people work in worktrees on one computer, also copy `kits/typescript/templates/dev/local.ts` to `scripts/` (each worktree gets its own ports and Compose project, and `planWorktreeGc` plans a safe cleanup) and `kits/typescript/templates/ts/subprocess.ts` to `src/runtime/` (`ProcessScope` stops the child processes that a script starts). Before you remove a worktree, do the checks in [Many worktrees on one computer](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/README.md#many-worktrees-on-one-computer).

### Rules on GitHub

Two settings guard the checks, and neither does the other's job:

- **`CODEOWNERS`** says who approves a change to the files that decide what passes ([list](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/README.md#quick-start)). It stops a merge only when a ruleset requires a code owner's review.
- **A ruleset on the default branch** requires the CI check by name, from GitHub Actions, with an empty bypass list. Then it counts for admins too, and `gh pr merge --admin` has nothing to skip. [`main.json`](https://github.com/WolfieLeader/coding-kit/blob/main/.github/rulesets/main.json) is an example.

Someone who works alone can't approve their own pull request, so require the check and no review. Auto-merge then merges on a green check alone: turn it on for one pull request at a time, and never where a merge deploys.

### Optional: Claude Code

- `/doctor prompt-audit` (v2.1.283 or later) finds instructions that the current model no longer needs. Run it after you fill in `AGENTS.md`, and again for a new model.
- `/verify` drives the app to see that a change works. A model can skip it, so CI still decides.

### Optional: sessions that nobody watches

For long cloud sessions, add these to the settings above:

- **A Stop hook that runs verify.** When verify fails, print why on stderr and exit `2`: only that sends Claude back to work, and after any other code it stops ([hooks](https://code.claude.com/docs/en/hooks#stop)). Let it give up after three tries and say so, since each tool call resets Claude Code's own limit of eight.
- **`Edit` denies** for `/.claude/hooks/**`, `/.claude/settings*.json` and the verify scripts. A shell command can still change them, so `CODEOWNERS` has the last word.
- **The sandbox limits shell commands only.** File tools, MCP servers and hooks run outside it, and [it isn't a security boundary](https://code.claude.com/docs/en/sandboxing). Your own sandbox settings stay on your computer, so give the cloud environment few hosts and narrow keys.
- **Know where the settings don't reach:** a cloud session with several repositories, or a project's thread, reads none of a repository's deny rules and hooks ([settings](https://code.claude.com/docs/en/settings#settings-in-cloud-sessions)). Only CI and the ruleset hold there.

Prove the hook as in section 6: plant a failing test, and see it exit `2`, then `0` without it.

## 5. Tests the kit is built around

Add the kinds the repository needs. Each one counts only after it has failed on a planted bug.

| Kind | Use it for | Set it up | Prove it |
| --- | --- | --- | --- |
| End-to-end | User-visible flows in a real browser or app | `kits/typescript/templates/testing/playwright.config.ts`, or `kits/typescript/templates/testing/e2e.config.ts` for `@e2e-dev/web` | Break one flow (a wrong label, a dropped route), see the test fail, revert, see it pass |
| Model-based (`@anomaly/tear`) | Multi-step workflows, retries, races, queues, ledgers | `pnpm add -D @anomaly/tear`; its own skill ships at `node_modules/@anomaly/tear/skills/tear/SKILL.md`. Start from `kits/typescript/templates/testing/tear-model.ts` | Declare `bug: "name"` in `test({...})`: `npx tear test FILE --plant-bug` must fail and `npx tear test FILE --fixed` must pass. Run `npx tear doctor` once |
| TLA+ (`tla-ts`) | Protocols, leases, idempotency, anything where an interleaving can corrupt state | `kits/typescript/templates/formal/` into `specs/` and `scripts/`; run `node scripts/verify-tla.ts` | Remove one guard (a fencing token, a lease check), see a counterexample, restore it. Keep that mutant as a test (`kits/typescript/templates/formal/verify-tla.test.ts`) |
| Property | Parsers, encoders, round trips, arithmetic | `fast-check`, or `@anomaly/tear/pbt` | Commit each shrunk counterexample as a plain regression test |

Skip these for plain CRUD, configuration wiring and layout code: unit and integration tests give a better signal there.

## 6. Prove the setup works

Before calling adoption done:

1. Plant one defect per layer you set up: a bare `fetch(url)` with no `signal` in TypeScript, an `http.Client{}` with no timeout in Go, an action pinned to a tag in a workflow, and the planted bugs of section 5. Run the check that owns each one, and see it fail with a message that names the fix.
2. Revert each defect, then run the full verify once (`pnpm verify --full` or `make full`) and see it pass.

## 7. Keep copied files current

The templates live in the repository so it can adapt them:

1. Record the `coding-kit` commit you copied from in a short comment at the top of each copied file, or in `AGENTS.md`.
2. To upgrade, run a 3-way merge (`git merge-file local-file old-template new-template`) or read `git diff <old-sha>..<new-sha> -- <path>` in `coding-kit`, so local changes survive.

For skills beyond this one, see the recommended list in [`SKILLS.md`](https://github.com/WolfieLeader/coding-kit/blob/main/SKILLS.md).

## 8. Report what the kit gets wrong

`coding-kit` sends no telemetry and posts nothing by itself. Report when you hit:

- a **false positive** in a `coding-kit` rule, config or template;
- a **missed check**: a real bug, security hole or repeated agent mistake the kit should have caught;
- **drift**: a template or instruction that no longer matches its tool's current API.

### Anonymize first

`WolfieLeader/coding-kit` is public. Before you write an issue, a PR, a fixture or a test:

1. Replace company, product, domain, table, route and variable names with generic ones (`orders`, `users`, `example.com`, `itemId`).
2. Remove ticket IDs, private repository URLs, workstation paths, author names and email addresses.
3. Remove tokens, keys, cookies and real log payloads.
4. Scan the drafted text and diff for private terms and secrets.

### Steps

1. **Reproduce it, red first:** cut it down to a 3 to 15 line snippet with no private imports, and note the `coding-kit` version (`node -p "require('./node_modules/coding-kit/package.json').version"`).
2. **Choose the contribution, and ask a maintainer before posting unless asked to:**
   - A small, clear bug or false positive: a focused PR on `WolfieLeader/coding-kit` with a red-first `RuleTester` case, passing `pnpm --filter coding-kit check && pnpm --filter coding-kit test`.
   - A rule proposal, a larger trade-off, or no push access: an issue from the `false-positive.yml` or `rule-gap.yml` template, with `gh issue create -R WolfieLeader/coding-kit`.
3. **Don't silence it and walk away:** a temporary `override({ files, rules, reason })` names the upstream issue or PR in its reason, so it goes at the next `coding-kit` upgrade.

To make this a standing rule, add one line to the repository's `AGENTS.md`:

```markdown
- When `coding-kit` reports a false positive or misses a universal bug or check, remove every private name, path and secret, and draft an anonymized issue or red-first PR for `WolfieLeader/coding-kit` (ask a maintainer before posting).
```
