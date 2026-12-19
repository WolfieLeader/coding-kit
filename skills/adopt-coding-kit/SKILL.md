---
name: adopt-coding-kit
description: Step-by-step workflow to adopt coding-kit in a TypeScript, HTML/CSS, or Go repository (npm package extends, vendored Oxlint rules, Go profiles and kit-vet, verify scripts, and git hooks). Use when onboarding a new or existing repo onto coding-kit tooling.
license: MIT
---

# Adopt `coding-kit`

Adopt `coding-kit` through each ecosystem's native tooling rather than a monolithic wrapper. Pick the path that matches the repository and prove every layer catches a deliberate defect before finishing.

## 1. TypeScript, HTML, and CSS

Choose either the composable npm package (recommended for full stacks and monorepos) or direct rule vendoring (recommended when adopting only a few AST checks).

### Path A: Install `coding-kit` and compose layers

1. Install the core peers (pin exact versions; honor your `pnpm-workspace.yaml` release-age policy):

   ```sh
   pnpm add -D coding-kit oxlint oxfmt tsrs
   ```

   Add optional peers only for layers you use:
   - HTML/CSS: `stylelint`, `stylelint-plugin-use-baseline`, `html-validate`
   - Regex safety: `eslint-plugin-regexp`
   - Dead code: `knip`
   - Effect: `effect`, `@effect/tsgo`

2. Create `oxlint.config.ts` by composing `base` + runtime (`node` | `workers` | `browser`) + style (`effect` | `plain`) + role (`service` | `webApp` | `library` | `cli`), plus `react` / `tanstackStart` when applicable:

   ```ts
   import { defineConfig } from "oxlint";
   import { base, node, override, plain, service } from "coding-kit";

   export default defineConfig({
     extends: [base, node, plain, service],
     overrides: [
       override({
         files: ["src/config.ts"],
         rules: { "coding-kit/env-only-in-config": "off" },
         reason: "Single startup module parses and validates environment variables.",
       }),
     ],
   });
   ```

   In monorepos, give each workspace package its own `oxlint.config.ts` instead of flattening rules into one root config.

3. Wire companion configs only for tools installed in step 1:
   - `oxfmt.config.ts`: `import { oxfmtConfig } from "coding-kit"; export default oxfmtConfig();`
   - `tsconfig.json`: `"extends": ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/node.json"]` (swap `node.json` for `workers.json`, `browser.json`, `react.json`, `tanstack-start.json`, or `library.json`)
   - Optional: `stylelint.config.mjs` (`stylelintConfig`), `.htmlvalidate.mjs` (`htmlValidateConfig`), `knip.config.ts` (`knipConfig`) — all imported directly from `"coding-kit"`.

### Path B: Vendor individual Oxlint rules

When a repository already has its own linter config and only wants specific checks:

1. Copy the desired self-contained rule files from `packages/coding-kit/src/plugin/rules/` (for example `require-fetch-deadline.ts`, `no-plain-secret-compare.ts`, `drizzle-write-needs-where.ts`) into a local directory such as `tools/oxlint-rules/`.
2. Register them as a local JS plugin in `oxlint.config.ts` and add a positive + negative fixture test for each vendored rule.

### Incremental rollout in legacy TypeScript repos

- Enable `coding-kit` package-by-package in monorepos, starting with new packages.
- Narrow any temporary exceptions with `override({ files, rules, reason })` naming a cleanup condition, never with broad `disable` comments across source files.

## 2. Go repositories

1. Copy the matching profile from `kits/go/profiles/` (`service.golangci.yml`, `library.golangci.yml`, or `cli.golangci.yml`) to `.golangci.yml` beside `go.mod`.
   - For existing repos, set `issues.new-from-rev: <40-char-commit-sha>` so only newly touched lines fail while old debt is burned down.
   - Swap `depguard` entries only for documented infrastructure choices in `kits/go/STACK.md`.

2. Pin `kit-vet` and `deadcode` as Go tools in `go.mod` using explicit versions or commits:

   ```sh
   go get -tool github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/kit-vet@<tag-or-commit-sha>
   go get -tool golang.org/x/tools/cmd/deadcode@v0.54.0
   ```

   Run with `go tool kit-vet ./...` (prefix `AGENTIC_KIT_ROLE=cli` for CLI modules).

3. Copy `kits/go/templates/Makefile` to the module root (`make verify`, `make full`, `make fix`) and adjust `ROLE` and `INTEGRATION_TAGS`.

4. Copy optional structural templates where applicable:
   - `kits/go/templates/routes/` to fail tests on unreviewed HTTP route drift.
   - `kits/go/templates/architecture/architecture_test.go.tmpl` to enforce package layout and slice boundaries via plain `go test ./...`.

## 3. Verification script, hooks, and pinned CLI tools

1. **CLI tools:** Install pinned offline tools (`gitleaks`, `actionlint`, `zizmor`, `shellcheck`, `shfmt`, `typos`, `lychee`, `osv-scanner`, `squawk`) using `sh tools/macos.sh` (macOS) or `sh tools/ubuntu.sh` (Ubuntu) backed by `tools/tools.tsv`.

2. **Diff-aware verify script:** Copy and adapt `scripts/verify.ts` (Node 26 native TypeScript) so default runs check only files changed since `origin/main` and `--full` runs the entire offline suite in CI.

3. **Git hooks:** Copy `.githooks/commit-msg` (Conventional Commits, blocks commits on `main`) and `.githooks/pre-push` (blocks direct `main` pushes and runs `verify`), then activate with:

   ```sh
   git config core.hooksPath .githooks
   ```

4. **CI parity:** Wire `pnpm verify --full` (or `make full` for Go) in CI using the exact same tool versions as local development.

## 4. Prove the setup works

Before calling adoption done:

1. Run the full verification command (`pnpm verify --full` or `make verify`) and confirm a clean pass.
2. Introduce one intentional violation (for example, a bare `fetch(url)` without `signal` in TypeScript or an unchecked `http.Client{}` in Go), run the check, and verify it fails with an actionable diagnostic.
3. Revert the intentional violation and confirm the check passes cleanly.

## 5. Upgrading copied templates cleanly

Because templates (`scripts/verify.ts`, `.githooks/`, workflows, testing helpers) live in your repository so you can adapt them freely:

1. Record the `coding-kit` commit SHA you copied from in a short comment at the top of copied files (or in `AGENTS.md`).
2. When upgrading to a newer `coding-kit` SHA, run a 3-way merge (`git merge-file local-file old-template new-template`) or inspect `git diff <old-sha>..<new-sha> -- templates/<path>` so local customizations merge cleanly without overwriting repo-specific rules.
