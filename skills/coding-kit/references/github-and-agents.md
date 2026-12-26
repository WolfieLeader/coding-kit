# GitHub and unattended agents

Do this after the verify script and the hooks (section 4 of `SKILL.md`) work.

## Rules on GitHub

Two settings guard the checks, and neither does the other's job:

- **`CODEOWNERS`** says who approves a change to the files that decide what passes ([list](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/README.md#quick-start)). It stops a merge only when a ruleset requires a code owner's review.
- **A ruleset on the default branch** requires the CI check by name, from GitHub Actions, with an empty bypass list. Then it counts for admins too, and `gh pr merge --admin` has nothing to skip. [`main.json`](https://github.com/WolfieLeader/coding-kit/blob/main/.github/rulesets/main.json) is an example.

Someone who works alone can't approve their own pull request, so require the check and no review. Auto-merge then merges on a green check alone: turn it on for one pull request at a time, and never where a merge deploys.

## Optional: Claude Code

- `/doctor prompt-audit` (v2.1.283 or later) finds instructions that the current model no longer needs. Run it after you fill in `AGENTS.md`, and again for a new model.
- `/verify` drives the app to see that a change works. A model can skip it, so CI still decides.

## Optional: sessions that nobody watches

For long cloud sessions, add these to `.claude/settings.json`:

- **A Stop hook that runs verify.** When verify fails, print why on stderr and exit `2`: only that sends Claude back to work, and after any other code it stops ([hooks](https://code.claude.com/docs/en/hooks#stop)). Let it give up after three tries and say so, since each tool call resets Claude Code's own limit of eight.
- **`Edit` denies** for `/.claude/hooks/**`, `/.claude/settings*.json` and the verify scripts. A shell command can still change them, so `CODEOWNERS` has the last word.
- **The sandbox limits shell commands only.** File tools, MCP servers and hooks run outside it, and [it isn't a security boundary](https://code.claude.com/docs/en/sandboxing). Your own sandbox settings stay on your computer, so give the cloud environment few hosts and narrow keys.
- **Know where the settings don't reach:** a cloud session with several repositories, or a project's thread, reads none of a repository's deny rules and hooks ([settings](https://code.claude.com/docs/en/settings#settings-in-cloud-sessions)). Only CI and the ruleset hold there.

Prove the hook as in section 6 of `SKILL.md`: plant a failing test, and see it exit `2`, then `0` without it.
