---
name: upgrade-deps
description: Safe workflow for upgrading dependencies, language toolchains, and CI pins while honoring release-age cooldowns, inspecting real changelogs and installed code, keeping cross-file pin parity, and verifying cleanly. Use when bumping packages, Go modules, CLI tools, or GitHub Actions.
license: MIT
---

# Upgrade Dependencies and Pins Safely

Treat every dependency or toolchain bump as a supply-chain and compatibility change. Verify real behavior from installed code and changelogs rather than guessing.

## 1. Respect supply-chain guardrails

- **Honor release-age cooldowns:** Keep `minimumReleaseAge`, `minimumReleaseAgeStrict`, `trustPolicy: no-downgrade`, and `strictDepBuilds: true` active in `pnpm-workspace.yaml`. Do not weaken cooldowns or bypass lockfile checks to rush a non-security release.
- **Pin everything explicitly:**
  - npm / Go: exact versions in `package.json` (`savePrefix: ""`), `pnpm-lock.yaml`, `go.mod`, and `go.sum`.
  - GitHub Actions: full 40-character commit SHAs with a trailing version comment (for example `uses: actions/checkout@<40-char-sha> # v4.2.2`).
  - CLI installers: exact version + verified SHA-256 checksums (`tools/tools.tsv`).
  - Containers: pin base image tags with `@sha256:<digest>`.
- **Never use floating tags or unchecked remote install scripts.**

## 2. Batch by blast radius

Keep PRs reviewable and bisectable:

- **One major or risky upgrade per PR** (runtime, compiler, linter, framework, ORM, crypto/auth library).
- **Tightly coupled tool groups together** (for example, `oxlint` + `tsrs`, or `golangci-lint` + `go/decisions.yaml` + `tools/tools.tsv`).
- **Security patches isolated** from unrelated feature or refactor commits so they can merge and backport cleanly.

## 3. Inspect real changes before editing code

1. Read the upstream release notes / changelog for the exact version span (from current locked version to target version), checking breaking changes, deprecations, and new default rules.
2. After updating the lockfile, inspect the actual installed types and implementation in `node_modules/` or the Go module cache when any API behavior is unclear—installed code decides what runs.
3. Inspect the lockfile diff (`pnpm-lock.yaml` / `go.sum`) for:
   - Unexpected new transitive packages or major version duplicates.
   - New install/postinstall lifecycle scripts.
   - Peer dependency mismatches.

## 4. Keep cross-file pin parity

Update every file that pins the same runtime or tool in the same commit:

- **Node / pnpm:** `.node-version`, `package.json` (`engines` / `packageManager`), `Dockerfile`, CI workflow setup steps.
- **Go / linters:** `go.mod`, `go/decisions.yaml`, `tools/tools.tsv`, `tools/Brewfile`, CI workflows. Run `sh tools/check.sh` where present.
- **Kit rule drift:** After upgrading a linter (`oxlint`, `golangci-lint`, `stylelint`, `squawk`, `zizmor`), run the kit's completeness tests to decide every newly added or removed rule explicitly instead of silently inheriting defaults.

## 5. Verify before opening the PR

1. Run the repository's full offline verification suite (`pnpm verify --full`, `make full`, or equivalent).
2. Run build and packaging checks (`pnpm run check` / `publint` / `attw` for libraries; `go test -race ./...` for Go).
3. Run vulnerability scans (`osv-scanner` / `govulncheck` when online) and `KIT_ONLINE=1 go test ./...` if Go picks changed.
4. Summarize in the PR: old -> new versions, breaking changes addressed, and exact verification commands run.
