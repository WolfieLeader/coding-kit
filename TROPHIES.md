# Trophies

What it is: fixes sent to other public projects while building these kits.
Why: a rule is worth more when the mistake it is about turns up in real, well-kept code.
The one rule: each entry links to a public pull request, and says plainly what went wrong and what changes.

**Status on 2026-12-30:** all 12 are open, and none is merged yet. A pull request that is closed without a merge leaves this list.

## Faster

| Project | What was slow | What changes |
| --- | --- | --- |
| [usememos/memos #6986](https://github.com/usememos/memos/pull/6986) | Deleting 100 attachments at once sent 305 statements to Postgres, and 405 to MySQL | It sends 7, for 1 attachment or for 100 |

## Wrong results

| Project | What went wrong | What changes |
| --- | --- | --- |
| [sveltejs/kit #18223](https://github.com/sveltejs/kit/pull/18223) | On the server, `fetch` failed for an address such as `https://example.com/100%`, which browsers accept | The request goes out as written |
| [pypi/warehouse #21161](https://github.com/pypi/warehouse/pull/21161) | An upload may run for 10 minutes, and that limit stayed on the database connection for the next request | The limit ends with the upload |
| [alchemy-run/alchemy #4937](https://github.com/alchemy-run/alchemy/pull/4937) | A list of closed pull requests could come back empty, because the open ones were removed after the page was cut | The database picks the closed ones first |
| [MirrexOne/unqueryvet #10](https://github.com/MirrexOne/unqueryvet/pull/10) | A linter suggested `SELECT *`, which the same linter warns about | The suggestion names its columns |
| [MirrexOne/unqueryvet #11](https://github.com/MirrexOne/unqueryvet/pull/11) | The linter warned about a query in a loop, though the loop already loads many rows at a time | That loop passes |

## Tests that could not fail

A test that passes when the code is broken looks like proof, and is none.

| Project | What the test missed | What changes |
| --- | --- | --- |
| [openfga/openfga #3528](https://github.com/openfga/openfga/pull/3528) | It never ran the second query that it is about | It counts how often that query runs |
| [openfga/openfga #3529](https://github.com/openfga/openfga/pull/3529) | Each case named a number of database queries, and nothing compared it. One number was wrong | It compares the number, and the wrong one is right now |
| [npgsql/npgsql #6833](https://github.com/npgsql/npgsql/pull/6833) | Three tests copied rows and never looked at the values. One threw its rows away before anyone could | They read the rows back and compare them |
| [apple/swift-nio #3882](https://github.com/apple/swift-nio/pull/3882) | An error in one of its two tasks was dropped | The error fails the test |

## Tests that waited and hoped

| Project | What went wrong | What changes |
| --- | --- | --- |
| [swift-server/async-http-client #974](https://github.com/swift-server/async-http-client/pull/974) | Two tests slept for half a second, and hoped that the redirect had happened by then | They wait for the redirect itself |
| [simonw/datasette #3330](https://github.com/simonw/datasette/pull/3330) | One test never turned on the setting in its name. Another slept for a tenth of a second, and hoped that the write was done | The setting is on, and both wait for the write |

## Add one

- The pull request is public, and is not about a security hole. Those go to the project in private.
- Check its state on the day you add it, and change the date above.
- Say what a user or a maintainer would notice, in words that need no knowledge of the code.
