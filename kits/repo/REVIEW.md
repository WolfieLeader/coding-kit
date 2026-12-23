# Review

What a reviewer of this repository must know, person or agent. Read this file from the default branch: a pull request can't accept its own risk.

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

## Leave out

- Types, format, lint and anything else that a check reports.
- Taste, when the code around it does the same.
- Generated files.

## Accepted risks

A finding listed here is no finding, until its date.

| Risk | Why it is fine | Until |
| --- | --- | --- |
| `GET /health` answers without a login | The load balancer has none | No end |
