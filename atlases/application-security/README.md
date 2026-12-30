# Application security atlas

Attacks on applications, and what stops them in TypeScript, Go and Blood: nine public attack lists, a sample of each attack that code can hold, which of this repository's checks reports it, and what OWASP and each platform have against it.

## Snapshot

- Date: 2026-12-23, for fetched pages, tool runs and repository commits; 2026-12-24 for this repository's own TypeScript rules and Go analyzers.
- This repository's rules on that date, with the tool versions that its lockfile and `tools.tsv` pin.
- CodeQL CLI 2.27.7 with `security-extended`.
- Node 26.15.1, Hono 5.0.5, Drizzle 1.0.0-beta.22, jose 6.3.1, Zod 4.6.7, React 19.3.1; Go 1.27.5 with pgx v5; Blood 0.0.19.
- OWASP cheat sheets at `43afc3e`.

## Numbers

| Count | What was counted |
| ---: | --- |
| 9 | Attack lists, with 134 names in all. Many names are on several lists |
| 71 | Attacks with a sample in at least one of TypeScript, Go and Blood |
| 58 of 68 | TypeScript samples of an attack that this repository's checks name |
| 48 of 57 | Go samples of an attack that they name |
| 35 of 44 | Blood samples of an attack that they name, the compiler included |
| 6 of 68, 11 of 57 | The same TypeScript and Go samples that CodeQL names. It lists neither Hono nor pgx as supported |
| 6 of 6, 6 of 6, 6 of 6 | SQL injection samples that the checks name in TypeScript, Go (through pgx) and Blood |
| 9 of 71 | Attacks that nothing in the bench reports, in any language |
| 1 of 14 | Samples of 7 slow habits, such as one query per row, that the checks name |

## What only a test finds

Nothing in the bench reports these nine, because the code isn't wrong: a rule of the app is missing. The kits have a test to copy for seven.

| Attack | Test |
| --- | --- |
| [no-auth](samples.md#no-auth), [csrf](samples.md#csrf), [clickjacking](samples.md#clickjacking) | It knocks on every route: [Hono](../../kits/typescript/templates/testing/route-walk.ts), [Go](../../kits/go/templates/routes/walk_test.go) |
| [owner](samples.md#owner), [brute-force](samples.md#brute-force), [user-enumeration](samples.md#user-enumeration), [negative-amount](samples.md#negative-amount) | A helper for each, and one for races: [TypeScript](../../kits/typescript/templates/testing/abuse.ts), [Go](../../kits/go/templates/routes/abuse_test.go) |
| [graphql](samples.md#graphql), [prompt-injection](samples.md#prompt-injection) | None yet |

## Files

| File | Contents |
| --- | --- |
| [attacks.md](attacks.md) | Each name on the nine lists: OWASP Top 10:2025, API Security Top 10 2023 and Agentic Applications 2026, CWE Top 25 2026, PortSwigger, Fortinet, Trend, Cloudflare, and one article. For each: its samples, and how many of them the checks name. |
| [bench.md](bench.md) | Each sample with the rule that names it in TypeScript, Go and Blood, and whether CodeQL does. |
| [python-rust-bench.md](python-rust-bench.md) | The same attacks in Python and Rust, with the rule of each kit that names it. Run on 2026-12-30. |
| [defences.md](defences.md) | For each attack one line of its OWASP cheat sheet, and the API that Node and its libraries, Go and Blood have for it. |
| [scanners-and-skills.md](scanners-and-skills.md) | Studies of code that models write, scanner behavior seen in the runs, and eight repositories of security skills. |
| [samples.md](samples.md) | The code of every sample. |

Covered elsewhere, and only linked from here:

- Scanners as tools, with releases, licenses and false-positive counts: [security-tools](../security-tools/README.md).
- Attacks on CI, images, clusters, infrastructure and SQL migrations: [github-actions](../github-actions/README.md), [docker](../docker/README.md), [kubernetes](../kubernetes/README.md), [terraform](../terraform/README.md), [sql](../sql/README.md).
- Skills that aren't about security: [skills](../skills/README.md).

## Method

- **Lists.** Each name on each page has a row. The pages that couldn't be read in full are under Coverage limits.
- **Samples.** One small file per attack and language, written for this atlas from the lists, the OWASP cheat sheets and the security skills. All of them compile: `tsc` and `go build` accept them, and `blood check` accepts all but the one that it is meant to refuse.
- **Runs.** The repository's own configuration on all samples at once. A report counts when its rule is about the attack; a report about something else in the file doesn't.
- **OWASP.** A script checked that each quoted line is in its sheet, at the commit above.

## Coverage limits

- A sample is one shape of an attack. A named sample doesn't mean that every shape is caught, and a missed one may have shapes that are caught. How often a rule is right on real code is in the [corpus](../../corpus/README.md).
- The samples were written by the same project as the rules.
- Cloudflare's page and the Medium article answer 403 to a program. Their names come from search excerpts, and so do the names in the Agentic Applications PDF.
- Attacks on people, devices and networks have a row and no sample: no check of a repository sees them.
- CodeQL ran on small files with Hono and pgx, which it doesn't list as supported. Its counts say nothing about programs on frameworks that it does support.
- Only two samples were run as an attack. [samples.md](samples.md) names them.
