# Trophies

What it is: bugs in other public projects that we found while building these kits, each with the fix we sent.
Why: a rule is worth more when the mistake it is about turns up in real, well-kept code.
The one rule: a trophy is a bug in code that people run. It gave a wrong result, lost data, opened a hole, took the service down, or got slower as the data grew.

**Status on 2027-01-01:** ✅ 1 merged · ⏳ 2 open.

| | Project | What went wrong | What the fix does |
| --- | --- | --- | --- |
| ✅ | [usememos/memos #6986](https://github.com/usememos/memos/pull/6986) | Deleting 100 attachments at once sent 305 statements to Postgres, and 405 to MySQL | It sends 7, for 1 attachment or for 100 |
| ⏳ | [sveltejs/kit #18223](https://github.com/sveltejs/kit/pull/18223) | On the server, `fetch` failed for an address such as `https://example.com/100%`, which browsers accept | The request goes out as written |
| ⏳ | [alchemy-run/alchemy #4937](https://github.com/alchemy-run/alchemy/pull/4937) | A list of closed pull requests could come back empty, because the open ones were removed after the page was cut | The database picks the closed ones first |

## Add one

- **It counts** when somebody who uses the project would notice. A fix to a test, a typo or a lint warning is welcome there, and is no trophy.
- **Reproduce it first,** with the project's own code. The same test fails before the fix and passes after it.
- **Keep a security hole out of public.** It goes to the project in private, and comes here once the fix is out.
- **Check every state** on the day you add one, and change the date above. A pull request that is closed without a merge leaves this list.
- **Say what people would notice,** in words that need no knowledge of the code.
