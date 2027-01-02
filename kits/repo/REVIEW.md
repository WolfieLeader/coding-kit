# Review

What a reviewer of this repository must know, person or agent. Read this file from the default branch: a pull request can't accept its own risk.

**The worst failure here:** for example, one customer sees another customer's data. What can lead there is *important*, however small the change.

## Look at

- **What was asked:** the change does that, all of it, and nothing else.
- **What it rests on:** the premise still holds in the code that calls it.
- **What each new or changed test catches:** name a realistic mistake in the code that would make it fail. With none, the test goes or gets rewritten.
- **What `verify` lists under `look:`** deleted tests, new skips, and changes to the files that decide what passes.

Then only the lines whose left side matches the diff. Each came from something that broke here:

| When the diff touches | Check that | It happened in |
| --- | --- | --- |
| The shape of stored data | Rows written by the last release still load | Example: the incident or pull request |
| A query | It is limited to one customer | |
| A new helper, parser, wrapper or cache | `OWNERS.md` names no owner that could do it. A second copy misses the next fix | |
| A refusal, error or count rule | Walk the screen through zero results, the toast, reload and recovery. Can someone retry and see the right count? | |
| A write to another service, or a retry | A repeat does no harm because the other side checks a key. Without one it is sent once and read back, and a timeout says `unverified` | |
| A secret that a process gets | It comes through stdin or the environment. No argument, log or error holds it, and the stderr of that process is replaced with a fixed message | |
| A flag, a setting or its file | It is in the list that the test compares with the code. One bad value drops only that setting, and the next save doesn't erase the original | |
| A content filter or parser | Run the same representative real inputs on the default branch and this diff. Compare side by side for good inputs newly rejected and bad inputs newly accepted. Keep private examples local. | |
| A feature that is new or unproven | With its flag off nothing starts: the worker, the handler or the job reads it, and not only the UI | |
| What a person or an agent can do | The UI, the SDK, the CLI and `/mcp` call one typed contract, and it runs without a screen: `--json`, or a fixture scene | |
| A claim that something is faster, or no slower | The pull request shows a verdict from base and head run in alternating pairs (`tests/strobe.bench.ts`). One run of each, or `unclear`, proves nothing | |
| An alert or retry clock | Step through repeated retries past the alert deadline. Prove the alert fires even if each retry updates its timestamp. | |

## Report

- **Try to disprove it first.** Trace the caller and existing guards, then try a counterexample. Separate what you read from what you executed and give the command and outcome. Leave an unproven suspicion as a question.
- **Each finding** names its `file:line`, who it hurts and how, and the fix in one line. Without a line it is a question.
- **Severity:** *important* can lead to the worst failure, lose data or break a caller. Style and names are a *nit*: five at most, because each one costs a commit and another look.
- **The same problem in many places** is one finding that lists them all, so every place gets the fix.
- **One round:** the first review holds every finding. A second look reads the fixes, and not the whole change again.
- **A third round is the finding:** when the change still grows, or shows the same kind of edge case again, ask for a simpler approach or a fix in the code that owns the problem. Ask for no more patches.

## Leave out

- Types, format, lint and anything else that a check reports.
- Taste, when the code around it does the same.
- Generated files, and the lines of a lockfile that only follow a manifest. Do look at each package that is new or has a new source: who publishes it, and what it runs at install.

## Accepted risks

A finding listed here is no finding, until its date. After that, `scripts/check-expiry.ts` fails.

| Risk | Why it is fine | Until |
| --- | --- | --- |
| `GET /health` answers without a login | The load balancer has none | No end |
