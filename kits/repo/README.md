# Repo kit

What every repository gets, whatever its stack: the agent instructions and permissions, the diff-aware verifier and its guards, the git hooks that run it, and the pinned CLI installers.

Templates marked **CI-tested** below execute directly in this repository's `pnpm verify --full`. This repository runs the hooks it ships: `.githooks` links to [`githooks/`](githooks/).

## Contents

| Template | Verification | Purpose | Copy To |
| --- | --- | --- | --- |
| [`AGENTS.md`](AGENTS.md) | Lint/docs | Lean repository map, craft bar, and inverted pyramid of constraints | `AGENTS.md` |
| [`CLAUDE.md`](CLAUDE.md) | Lint/docs | Single-line `@AGENTS.md` pointer keeping one canonical instruction file | `CLAUDE.md` |
| [`claude/settings.json`](claude/settings.json) | CI-tested (`settings.test.ts`) | Claude Code settings: deny reads of secret files, `--no-verify` and `gh pr merge --admin`; ask before `reset --hard`, force pushes, merges and `terraform`/`kubectl`/`helm` changes; empty commit and PR attribution | `.claude/settings.json` |
| [`verify/verify.ts`](verify/verify.ts) | CI-tested (`verify.test.ts`) | Zero-dependency Node 26 diff-aware verifier (`--full`, `--fast`, `--part`, `--quiet`, `NODE_COMPILE_CACHE`, `TURBO_SCM_BASE`, locked-disable scan, `buf format`, `buf lint` and `buf breaking` when `buf.yaml` exists) | `scripts/verify.ts` |
| [`verify/suite-lock.ts`](verify/suite-lock.ts) | Typechecked | Atomic `O_CREAT \| O_EXCL` lockfile with PID staleness recovery for heavy test suites | `scripts/suite-lock.ts` |
| [`verify/code-shape.ts`](verify/code-shape.ts) | CI-tested (`code-shape.test.ts`) | Ratcheting non-test file-size ceiling guard (`warn > 800`, `fail > 1,500`; ceilings only drop) | `scripts/code-shape.ts` |
| [`verify/check-dist.ts`](verify/check-dist.ts) | CI-tested (`check-dist.test.ts`) | Production bundle leak guard failing builds if dev-only or secret markers reach `dist/` | `scripts/check-dist.ts` |
| [`verify/check-unicode.ts`](verify/check-unicode.ts) | CI-tested (`check-unicode.test.ts` + repo scan) | Trojan Source BiDi, zero-width, and Unicode Tag block scanner across tracked files | `scripts/check-unicode.ts` |
| [`verify/check-deps.ts`](verify/check-deps.ts) | CI-tested (`check-deps.test.ts`) | Exotic/wildcard direct-dep ban and singleton lockfile duplicate check (`cargo-deny` equivalent) | `scripts/check-deps.ts` |
| [`verify/profile-typecheck.ts`](verify/profile-typecheck.ts) | CI-tested (`profile-typecheck.test.ts`) | `tsrs`/`tsc --extendedDiagnostics` time, memory, and instantiation budget gate | `scripts/profile-typecheck.ts` |
| [`verify/check-peer-ranges.ts`](verify/check-peer-ranges.ts) | CI-tested (`check-peer-ranges.test.ts`) | Ensures `peerDependencies` ranges stay satisfied by tested `devDependencies` | `scripts/check-peer-ranges.ts` |
| [`verify/check-diff-integrity.ts`](verify/check-diff-integrity.ts) | CI-tested (`check-diff-integrity.test.ts`) | Stops a strict compiler option turned off with no reason and an Oxlint baseline that grows, and lists for the reviewer what else a branch takes away: tests, assertions, new skips, and changes to the files that decide what passes. `verify.ts` runs it, and CI adds the list to the job summary | `scripts/check-diff-integrity.ts` |
| [`betterleaks.toml`](betterleaks.toml) | CI-tested (this repository's `.betterleaks.toml` links to it) | Secret scan policy: provider tokens and private keys fail anywhere; generic passwords, keys and credential URLs fail outside tests, fixtures, docs, `.example` and compose files | `.betterleaks.toml` |
| [`githooks/commit-msg`](githooks/commit-msg) | `shellcheck` + `shfmt` | POSIX `sh` hook enforcing feature branches, Conventional Commits, and no AI trailers | `.githooks/commit-msg` |
| [`githooks/pre-push`](githooks/pre-push) | `shellcheck` + `shfmt` | POSIX `sh` hook blocking direct `main` pushes, messages `commit-msg` refuses (`git commit -n` skips it), local-path/private-term leaks, and failing checks | `.githooks/pre-push` |
| [`tools/`](tools/README.md) | `sh tools/check.sh` in CI | Pinned, SHA-256-verified installers for every tool the kits run, on macOS (`macos.sh`, `Brewfile`) and Ubuntu (`ubuntu.sh`), listed in `tools.tsv` | `tools/` |

## Quick start

1. Copy the files you want from the table above into your repository and make the git hooks executable:

   ```sh
   chmod +x .githooks/commit-msg .githooks/pre-push
   git config core.hooksPath .githooks
   ```

2. Wire `package.json` scripts to the verifier. `pre-push` runs `node --run verify -- --quiet`:

   ```json
   {
     "scripts": {
       "prepare": "git config core.hooksPath .githooks || true",
       "verify": "node scripts/verify.ts",
       "verify:full": "node scripts/verify.ts --full"
     }
   }
   ```

3. Update `AGENTS.md` with your repository's map and commands.
