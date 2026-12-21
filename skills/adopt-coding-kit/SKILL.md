---
name: adopt-coding-kit
description: Step-by-step workflow to adopt coding-kit in a repository (npm package extends, vendored Oxlint rules, Go profiles and analyzers, the SQL, GitHub Actions, Docker, Kubernetes, and Terraform kits, verify scripts, and git hooks). Use when onboarding a new or existing repo onto coding-kit tooling.
license: MIT
---

# Adopt `coding-kit`

Adopt `coding-kit` through each ecosystem's native tooling rather than a monolithic wrapper. Pick the path that matches the repository and prove every layer catches a deliberate defect before finishing.

## 1. TypeScript, HTML, and CSS

Choose either the composable npm package (recommended for full stacks and monorepos) or direct rule vendoring (recommended when adopting only a few AST checks).

### Path A: Install `coding-kit` and name your stack

1. Install the core peers (pin exact versions; honor your `pnpm-workspace.yaml` release-age policy):

   ```sh
   pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
   ```

   Add optional peers only for tools you use:
   - HTML/CSS: `stylelint`, `stylelint-plugin-use-baseline`, `html-validate`
   - Dead code: `knip`
   - Effect: `effect`, `@effect/tsgo`

2. Create `oxlint.config.ts` using `defineCodingKitConfig()`. Name where the code runs (`runtime`, required) and how it is written (`style`: `"effect"`, recommended, or `"plain"`, required at the root), then what it uses: `server` (`"hono"` | `"effect-server"`), `frontend` (`"react"` | `"effect-ui"`), `framework` (`"tanstack-start"` | `"nextjs"` | `"astro"`), `schema` (`"zod"` | `"effect-schema"` | `"none"`), and `kind` (`"service"` | `"library"` | `"cli"`) when nothing else implies it:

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

   In monorepos, list each package by folder in one root config (`packages: { "apps/api": { runtime: ["node"], server: "hono" } }`); each file belongs to its nearest package, and packages inherit `style` and `schema`. A config per workspace package works too. Verify the effective config in CI with `checkEffectiveConfig(JSON.parse(oxlintPrintConfig))`.

3. Wire companion configs only for tools installed in step 1:
   - `oxfmt.config.ts`: `import { oxfmtConfig } from "coding-kit"; export default oxfmtConfig();`
   - `tsconfig.json`: `"extends": ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/node.json", "coding-kit/tsconfig/effect.json"]` plus explicit `"include": ["src/**/*.ts", "src/**/*.tsx"]` (swap `node.json` for `cloudflare-workers.json`, `bun.json`, `browser.json`, `react.json`, `tanstack-start.json`, or `library.json`). Run `pnpm exec effect-tsgo tsrs --noEmit` to enforce Effect 4 diagnostics.
   - Astro packages: make the `typecheck` script `astro check`. `tsc` skips `.astro` files entirely, so only `astro check` type-checks their frontmatter and templates.
   - Next.js packages: make the `typecheck` script `next typegen && tsc --noEmit`. Route types and `next-env.d.ts` come only from `next dev`, `next build` or [`next typegen`](https://nextjs.org/docs/app/api-reference/cli/next#next-typegen-options), so a bare `tsc` in CI checks no route types.
   - Optional: `stylelint.config.mjs` (`stylelintConfig`), `.htmlvalidate.mjs` (`htmlValidateConfig`), `knip.config.ts` (`knipConfig`) — all imported directly from `"coding-kit"`.

### Path B: Use `"coding-kit/plugin"` directly (or vendor with `ast.ts`)

When a repository already has its own linter config and only wants specific custom rules:

1. Prefer registering `"coding-kit/plugin"` directly in `jsPlugins` and enabling individual `coding-kit/<rule>` entries (including any rule in `OPT_IN_KIT_RULES`).
2. If you vendor rules into a local directory (for example `tools/oxlint-rules/`), copy both the chosen files from `typescript/coding-kit/src/plugin/rules/` and the shared `typescript/coding-kit/src/plugin/ast.ts` helper, and add a positive + negative fixture test for each vendored rule.

### Incremental rollout in legacy TypeScript repos

- Enable `coding-kit` package-by-package in monorepos, starting with new packages.
- Narrow any temporary exceptions with `override({ files, rules, reason })` naming a cleanup condition, never with broad `disable` comments across source files.

## 2. Go repositories

1. Copy the matching profile from `go/profiles/` (`service.golangci.yml`, `library.golangci.yml`, or `cli.golangci.yml`) to `.golangci.yml` beside `go.mod`.
   - For existing repos, set `issues.new-from-rev: <40-char-commit-sha>` so only newly touched lines fail while old debt is burned down.
   - Swap `depguard` entries only for documented infrastructure choices in `go/STACK.md`.

2. Pin the Go analyzers (`coding-kit`) and `deadcode` as Go tools in `go.mod` using explicit versions or commits:

   ```sh
   go get -tool github.com/WolfieLeader/coding-kit/go/vet/cmd/coding-kit@v0.3.0
   go get -tool golang.org/x/tools/cmd/deadcode@v0.54.0
   ```

   Run with `go tool coding-kit ./...` (prefix `CODING_KIT_ROLE=cli` for CLI modules).

3. Copy `go/templates/Makefile` to the module root (`make verify`, `make full`, `make fix`) and adjust `ROLE` and `INTEGRATION_TAGS`.

4. Copy optional structural templates where applicable:
   - `go/templates/routes/` to fail tests on unreviewed HTTP route drift.
   - `go/templates/architecture/architecture_test.go.tmpl` to enforce package layout and slice boundaries via plain `go test ./...`.

## 3. SQL and infrastructure kits

Set up each kit whose files the repository has. Copy the kit's files from the same tagged `coding-kit` commit, and follow its `## Quick start` exactly:

| The repository has | Kit |
| --- | --- |
| SQL migrations (goose or Drizzle) | `kits/sql/README.md` |
| `.github/workflows/` | `kits/github-actions/README.md` |
| A `Dockerfile` or a Compose file | `kits/docker/README.md` |
| A Helm chart (`Chart.yaml`) or Kubernetes manifests | `kits/kubernetes/README.md` |
| `.tf` files | `kits/terraform/README.md` |

Run each kit's checks in the verify script and in CI. Keep the copied configs as they are; to turn a rule off, edit the copy with a comment that says why.

## 4. Verification script, hooks, and pinned CLI tools

1. **CLI tools:** Install pinned offline tools (`gitleaks`, `actionlint`, `zizmor`, `shellcheck`, `shfmt`, `typos`, `lychee`, `osv-scanner`, `squawk`) using `sh tools/macos.sh` (macOS) or `sh tools/ubuntu.sh` (Ubuntu) backed by `tools/tools.tsv`.

2. **Diff-aware verify script:** Copy and adapt `scripts/verify.ts` (Node 26 native TypeScript) so default runs check only files changed since `origin/main` and `--full` runs the entire offline suite in CI.

3. **Git hooks:** Copy `templates/githooks/commit-msg` (Conventional Commits, blocks commits on `main`) and `templates/githooks/pre-push` (blocks direct `main` pushes and runs `verify`) into `.githooks/`, then activate with:

   ```sh
   git config core.hooksPath .githooks
   ```

4. **CI parity:** Wire `pnpm verify --full` (or `make full` for Go) in CI using the exact same tool versions as local development.

## 5. Close the feedback loop (optional)

`coding-kit` ships zero telemetry and never posts externally on its own. To help improve shared rules and templates for every adopting repo:

1. **Enable `kit-feedback`:** TypeScript repos get `skills/kit-feedback/SKILL.md` and `skills/adopt-coding-kit/SKILL.md` bundled inside the `coding-kit` npm package (`node_modules/coding-kit/skills/`, surfaced automatically by package managers with native skill discovery such as `pnpm` 12). For non-TypeScript repos, copy `skills/kit-feedback/SKILL.md` into `.agents/skills/kit-feedback/SKILL.md`.
2. **Add one opt-in line to your repository's `AGENTS.md`:**

   ```markdown
   - When `coding-kit` reports a false positive or misses a universal bug/check, strip all private names, paths, and secrets and draft an anonymized issue or red-first PR for `WolfieLeader/coding-kit` (ask a maintainer before posting); consult `WolfieLeader/coding-kit/atlases/` when auditing checks or skills.
   ```

## 6. Prove the setup works

Before calling adoption done:

1. Run the full verification command (`pnpm verify --full` or `make verify`) and confirm a clean pass.
2. Introduce one intentional violation (for example, a bare `fetch(url)` without `signal` in TypeScript, an unchecked `http.Client{}` in Go, or a workflow action pinned to a tag instead of a commit), run the check, and verify it fails with an actionable diagnostic.
3. Revert the intentional violation and confirm the check passes cleanly.

## 7. Upgrading copied templates cleanly

Because templates (`scripts/verify.ts`, `.githooks/`, workflows, testing helpers) live in your repository so you can adapt them freely:

1. Record the `coding-kit` commit SHA you copied from in a short comment at the top of copied files (or in `AGENTS.md`).
2. When upgrading to a newer `coding-kit` SHA, run a 3-way merge (`git merge-file local-file old-template new-template`) or inspect `git diff <old-sha>..<new-sha> -- templates/<path>` so local customizations merge cleanly without overwriting repo-specific rules.
