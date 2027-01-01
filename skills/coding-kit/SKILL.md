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

## 3. Other languages, SQL and infrastructure kits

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
| `Package.swift`, or an Xcode project | `kits/swift/README.md` |
| Kotlin (`build.gradle.kts`) | `kits/kotlin/README.md` |
| C# (`.csproj`) | `kits/csharp/README.md` |
| `.blood` files | `kits/blood/README.md` |
| A program being rewritten in another language | "Rewriting a program" in `kits/blood/README.md` |

Python (31 rules) and Rust (34) also have analyzers, for mistakes that the language's own tools accept. Run them beside the kit:

```sh
uv add --dev coding-kit && uv run coding-kit .                       # Python
cargo install --locked coding-kit && cargo coding-kit .              # Rust
```

The `Makefile` of each kit runs them in `make verify`, and says so when they aren't installed. The C# analyzers are the NuGet package `coding-kit`. The Swift and Kotlin ones are files of a GitHub Release, as each kit's quick start shows.

Run each kit's checks in the verify script and in CI. Keep the copied configs as they are; to turn a rule off, edit the copy with a comment that says why.

## 4. Verify script, hooks and pinned tools

1. **Tools:** install the pinned tools (`betterleaks`, `actionlint`, `zizmor`, `shellcheck`, `shfmt`, `typos`, `lychee`, `osv-scanner`, `squawk`) with `sh kits/repo/tools/macos.sh` or `sh kits/repo/tools/ubuntu.sh`, which read `kits/repo/tools/tools.tsv` and check each sha256.
2. **Verify script:** copy and adapt `kits/repo/verify/verify.ts`, with `suite-lock.ts` and `check-diff-integrity.ts` beside it (Node 26 runs TypeScript as is; see [`kits/repo/README.md`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/README.md) for what each guard covers).
3. **Git hooks:** copy `kits/repo/githooks/commit-msg` (Conventional Commits, no commits on `main`) and `kits/repo/githooks/pre-push` (no pushes to `main`, runs verify) into `.githooks/`. Have a person run the command below once (or run it before copying `.claude/settings.json` in step 4, since the safety hook blocks agents from changing `core.hooksPath`):

   ```sh
   git config core.hooksPath .githooks
   ```

4. **Agent setup:** copy `kits/repo/AGENTS.md`, `kits/repo/OWNERS.md`, `kits/repo/REVIEW.md` and `kits/repo/CLAUDE.md` to the root, `settings.json` and `hooks/` from `kits/repo/claude/` to `.claude/`, and the reviewer prompts (`agents/*.md`, except `README.md`) to `.claude/agents/`. Fill in what the repository has, and delete the lines that don't apply: each one costs every session.
5. **CI parity:** run `pnpm verify --full` (or `make full` in Go) in CI with the same tool versions as local runs. Put no condition on the job: GitHub counts a skipped required check as passed.
6. **Parallel worktrees:** when several agents or people work in worktrees on one computer, also copy `kits/typescript/templates/dev/local.ts` to `scripts/` and `kits/typescript/templates/ts/subprocess.ts` to `src/runtime/`, and follow [Many worktrees on one computer](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/README.md#many-worktrees-on-one-computer).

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

1. Copy `kits/repo/verify/check-drift.ts` to `scripts/`, list the files that should stay the kit's in `.coding-kit.json`, and run `node scripts/check-drift.ts --kit=<folder of coding-kit> --record`. It writes the commit and a hash of each original. From then on an edit fails until an override gives its reason, and so does an override whose text is gone. [The setup](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/README.md#know-what-you-changed-in-a-copy) has four steps.
2. For a file that you rewrote, such as `AGENTS.md`, record the commit in a short comment at its top.
3. To see what the kit changed since, run it with `--kit=<folder of coding-kit>`. To upgrade, run a 3-way merge (`git merge-file local-file old-template new-template`) or read `git diff <old-sha>..<new-sha> -- <path>` in `coding-kit`, so local changes survive.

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

For an opt-in local friction loop, see [Optional friction reports](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/README.md#optional-friction-reports).
