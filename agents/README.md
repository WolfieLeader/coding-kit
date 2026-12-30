# Fresh-Context Reviewer Agents

Read-only specialist reviewer prompts designed to run in a **fresh context window** (without the implementation session's biases or sunk-cost reasoning).

## Catalog

| Reviewer | Focus | Trigger when |
| --- | --- | --- |
| [`security-auditor`](security-auditor.md) | Auth, tenant isolation, privilege escalation, trust boundaries, business logic, permissions, supply-chain judgment | New logic for auth, external input, permissions or data exposure, or a new package or package source |
| [`data-integrity-reviewer`](data-integrity-reviewer.md) | DB schemas, migrations, locks/rewrites, idempotency, race conditions, append-only and erasure invariants | New logic in migrations, transactions, queues, webhooks, or billing/ledger state |
| [`invariant-reviewer`](invariant-reviewer.md) | Repository invariants, state-machine transitions, cross-module contracts | New state transitions, or a changed contract that several modules rely on |
| [`plan-reviewer`](plan-reviewer.md) | Pre-code architectural plan critique (premises, failure modes, KISS/YAGNI, testability, rollback) | Before a change that is hard to reverse, or that sets a contract between modules |
| [`code-reviewer`](code-reviewer.md) | General diff correctness, edge cases, premise validity, test quality, and dead code | New logic on another high-risk path, such as concurrency or infrastructure |

## When to run vs. skip

These are tools for risky changes that nobody has verified yet, and not a team that every change must pass. Pick the one whose row fits; take a second only for a second, separate risk.

**Run a fresh-context reviewer when:**

- A diff or plan introduces new logic on a high-risk path (auth, data/migrations, money/billing, security, concurrency, infrastructure) that has not yet been independently verified end to end.
- A plan spans multiple modules or irreversible schema/API contracts.

**Skip when:**

- The change is a clean revert, documentation/comment-only edit, formatting fix, or code already verified end to end by tests and execution. Note in one line why the review was skipped.

## Who does what

| | Implementer | Fresh-context reviewer |
| --- | --- | --- |
| Does | Writes the change and proves it | Reads the diff and what it rests on, and tries to disprove it |
| Runs | The targeted tests while working, then the diff-aware `verify` once | One targeted repro, only for a suspected `HIGH` or `CRITICAL` finding. Without a shell, it names the repro and the implementer runs it |
| Never | Reviews its own risky change, or tests line by line what a review finds faster | Runs the whole suite again, or fixes the code |

Each side does its part once: one review, then the implementer answers every finding.

## How to run

Invoke the reviewer in a fresh subagent or separate session with read-only tools (`Read`, `Grep`, `Glob`) and pass:

1. The reviewer prompt from `agents/<name>.md`.
2. The target diff (`git diff origin/main...HEAD`) or plan document, plus the repository's `AGENTS.md`, its `REVIEW.md` from the default branch, and relevant invariant docs. The reviewers can't run `git`: when the diff removes a check, pass the commit that added it too (`git log -p -S'<the check>'`).
3. Explicitly ask the reviewer to return:
   - Verdict (`APPROVE`, `CHANGES_REQUESTED`, or `NEEDS_DECISION`).
   - Concrete findings with `file:line` evidence, a concrete failure scenario, and a one-line fix.
   - Explicit **Checked** and **Not Checked** sections.

Disposition every finding explicitly: **fix it**, **contest it with code/runtime evidence**, or **escalate the trade-off** for a decision.

## Independent reviews and parallel work

For an authorized cross-provider review, give each provider the same scope and evidence in a fresh context. Ask each to follow both the end user and the administrator through failures and recovery, then check security, privacy, cost at scale and complexity. Resolve disagreement by trying to disprove each claim. Report what was read separately from what was run.

Keep parallel assignments small and disjoint. Name the files and decision each reviewer owns, with one owner per finding. The caller runs suites that share a lock once and supplies the results to everyone.
