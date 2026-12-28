---
name: coding-kit
description: Use when adopting coding-kit in a repo, checking that its setup still catches planted bugs (lint, Go analyzers, kits, e2e, tear, tla-ts), or reporting a coding-kit false positive or missed check upstream, anonymized.
license: MIT
---

# `coding-kit`

`coding-kit` plugs into each ecosystem's own tools and wraps none of them. Set up the parts that match the repository, prove each one fails on a planted bug, and send what the kit gets wrong back upstream.

Read only the sections your task needs: 1 to 7 to adopt or upgrade, 6 to check a setup, 8 to report. Copy every file from one tagged `coding-kit` commit, and record that commit (section 7).

## 1. TypeScript, HTML and CSS

Read [typescript.md](references/typescript.md): install the package and name the stack, or take single rules, or start in a legacy repository.

## 2. Go

Read [go.md](references/go.md): the `golangci-lint` profile, the pinned analyzers, the Makefile and the structural templates.

## 3. Python, Rust, SQL and infrastructure kits

Set up each kit whose files the repository has, and follow its `## Quick start`:

| The repository has | Kit |
| --- | --- |
| Python (`pyproject.toml`) | `kits/python/README.md` |
| SQL migrations (goose or Drizzle) | `kits/sql/README.md` |
| `.github/workflows/` | `kits/github-actions/README.md` |
| A `Dockerfile` or a Compose file | `kits/docker/README.md` |
| A Helm chart (`Chart.yaml`) or Kubernetes manifests | `kits/kubernetes/README.md` |
| `.tf` files | `kits/terraform/README.md` |
| `Cargo.toml` | `kits/rust/README.md` |
| `.blood` files | `kits/blood/README.md` |
| A program being rewritten in another language | "Rewriting a program" in `kits/blood/README.md` |

Python and Rust also have analyzers, 30 rules each for mistakes that the language's own tools accept. Run them beside the kit:

```sh
uv add --dev coding-kit && uv run coding-kit .                       # Python
cargo install --locked coding-kit && cargo coding-kit .              # Rust
```

The `Makefile` of each kit runs them in `make verify`, and says so when they aren't installed.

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

Then read [github-and-agents.md](references/github-and-agents.md) for `CODEOWNERS` and the ruleset that make the checks count, and for Claude Code and sessions that nobody watches.

## 5. Tests the kit is built around

Add the kinds the repository needs. Each one counts only after it has failed on a planted bug.

| Kind | Use it for | Set it up | Prove it |
| --- | --- | --- | --- |
| End-to-end | User-visible flows in a real browser or app | `kits/typescript/templates/testing/playwright.config.ts`, or `kits/typescript/templates/testing/e2e.config.ts` for `@e2e-dev/web` | Break one flow (a wrong label, a dropped route), see the test fail, revert, see it pass |
| Model-based (`@anomaly/tear`) | Multi-step workflows, retries, races, queues, ledgers | `pnpm add -D @anomaly/tear`; its own skill ships at `node_modules/@anomaly/tear/skills/tear/SKILL.md`. Start from `kits/typescript/templates/testing/tear-model.ts` | Declare `bug: "name"` in `test({...})`: `npx tear test FILE --plant-bug` must fail and `npx tear test FILE --fixed` must pass. Then read [tear.md](references/tear.md): replay, pin and export |
| TLA+ (`tla-ts`) | Protocols, leases, idempotency, anything where an interleaving can corrupt state | `kits/typescript/templates/formal/` into `specs/` and `scripts/`; run `node scripts/verify-tla.ts` | Remove one guard (a fencing token, a lease check), see a counterexample, restore it. Keep that mutant as a test (`kits/typescript/templates/formal/verify-tla.test.ts`) |
| Property | Parsers, encoders, round trips, arithmetic | `fast-check`, or `@anomaly/tear/pbt` | Commit each shrunk counterexample as a plain regression test |

Skip these for plain CRUD, configuration wiring and layout code: unit and integration tests give a better signal there.

## 6. Prove the setup works

Before calling adoption done:

1. Plant one defect per layer you set up: a bare `fetch(url)` with no `signal` in TypeScript, an `http.Client{}` with no timeout in Go, `token = str(random.random())` in Python, `let token = fastrand::u64(..);` in Rust (both are `guessable-token`), an action pinned to a tag in a workflow, and the planted bugs of section 5. Run the check that owns each one, and see it fail with a message that names the fix.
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

## 9. Optional local friction loop

Only when the project opts in, offer zero to two brief complaints at task end. Name the step, expected outcome and what got in the way. Skip routine noise and omit the section entirely when there is nothing worth reporting. Participation is voluntary. Keep notes local with no telemetry, automatic uploads or scheduled runs.

On an explicit request to post, anonymize as above, search open `friction` issues by cause, then add evidence to a match or label one new issue per cause. On a maintainer's request, batch triage only once at least three distinct issues are open. Deduplicate first, group small safe fixes and prove each with a failing case. Hold changes to guards, security, releases or architecture for a maintainer's decision.
