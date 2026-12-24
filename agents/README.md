# Fresh-Context Reviewer Agents

Read-only specialist reviewer prompts designed to run in a **fresh context window** (without the implementation session's biases or sunk-cost reasoning).

## Catalog

| Reviewer | Focus | Trigger when |
| --- | --- | --- |
| [`security-auditor`](security-auditor.md) | Auth, trust boundaries, secrets, injection (SQLi/SSRF/XSS/redirect/ReDoS), permissions, supply chain | Diff adds or modifies unverified security-sensitive logic, external inputs, auth, or dependency/CI pins |
| [`data-integrity-reviewer`](data-integrity-reviewer.md) | DB schemas, migrations, locks/rewrites, idempotency, race conditions, append-only and erasure invariants | Diff touches SQL migrations, ORM writes, transactions, queues, webhooks, or billing/ledger state |
| [`invariant-reviewer`](invariant-reviewer.md) | Repository invariants, state-machine transitions, cross-module contracts | Diff modifies state transitions, shared domain types, or multi-module contracts |
| [`plan-reviewer`](plan-reviewer.md) | Pre-code architectural plan critique (premises, failure modes, KISS/YAGNI, testability, rollback) | Before implementing large, multi-file, security-sensitive, or hard-to-reverse changes |
| [`code-reviewer`](code-reviewer.md) | General diff correctness, edge cases, premise validity, test quality, and dead code | Non-trivial implementation diffs before opening or merging a PR |

## When to run vs. skip

**Run a fresh-context reviewer when:**

- A diff or plan introduces new logic on a high-risk path (auth, data/migrations, money/billing, security, concurrency, infrastructure) that has not yet been independently verified end to end.
- A plan spans multiple modules or irreversible schema/API contracts.

**Skip when:**

- The change is a clean revert, documentation/comment-only edit, formatting fix, or code already verified end to end by tests and execution. Note in one line why the review was skipped.

## How to run

Invoke the reviewer in a fresh subagent or separate session with read-only tools (`Read`, `Grep`, `Glob`) and pass:

1. The reviewer prompt from `agents/<name>.md`.
2. The target diff (`git diff origin/main...HEAD`) or plan document, plus the repository's `AGENTS.md`, its `REVIEW.md` from the default branch, and relevant invariant docs. The reviewers can't run `git`: when the diff removes a check, pass the commit that added it too (`git log -p -S'<the check>'`).
3. Explicitly ask the reviewer to return:
   - Verdict (`APPROVE`, `CHANGES_REQUESTED`, or `NEEDS_DECISION`).
   - Concrete findings with `file:line` evidence, a concrete failure scenario, and a one-line fix.
   - Explicit **Checked** and **Not Checked** sections.

Disposition every finding explicitly: **fix it**, **contest it with code/runtime evidence**, or **escalate the trade-off** for a decision.
