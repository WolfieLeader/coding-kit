# Kenn Software and ports between languages

Dated facts about how Kenn Software (`kenn-io`) shares lint rules between repositories and reviews its commits, and what proved that six ports to another language, and one engine used from three, behave like the original.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-22, for the posts and for the repositories at the commits linked below.
- The counts, costs and rates are the authors' own.

## Kenn's shared lint configuration

Source: [`kenn-io/kit`, `docs/adopting-kennlint.md`](https://github.com/kenn-io/kit/blob/df2187248655dbcc3a1e707af33cf494f16b512a/docs/adopting-kennlint.md).

- **One configuration, and an overlay in each repository:** "each repository used to copy a config and drift. Instead a repository commits only an overlay with its local additions, and `kennlint config` renders the merged `.golangci.yml` from the canonical file plus the overlay. A `-check` mode fails CI when the committed file is stale."
- **A counted baseline:** `kennlint baseline check` "compares counts for every rule in the baseline", and "A stale entry fails". On a pull request it also compares with the baseline at the merge base, which "rejects any increase in an existing guard's entry count".
- **Repeating the changed tests:** `kennlint stress -base REF` finds the tests added or edited since `REF` "and runs only those up to 30 times, in shuffled order and under the race detector, so a flaky test fails on the pull request that adds or edits it instead of later on main." The default time budget is 10 minutes.
- **Its own Go analyzers** ([`lint/`](https://github.com/kenn-io/kit/tree/df2187248655dbcc3a1e707af33cf494f16b512a/lint)):

| Analyzer | What it reports |
| --- | --- |
| `errtext` | Code that matches on the text of an error and not on its identity |
| `errcollapse` | A branch that treats a failure and another outcome as one |
| `logdrop` | An error branch that logs a failure and then hides it from the caller |
| `cleanuporder` | Test teardown that releases a resource before the worker that uses it stops |
| `detachedctx` | A detached context passed with no limit to an operation that blocks |
| `deadlinetest` | A wall-clock budget under a second in a test, outside `synctest.Test` |
| `compatmarker` | A compatibility shim that is due for removal |
| `benchfiles` | A benchmark or a wall-clock check hidden in a TypeScript, JavaScript, Python, Rust or Swift test, read with tree-sitter |

## Kenn's review panel (roborev)

Source: ["How I use roborev"](https://kenn.io/blog/how-i-use-roborev/), 2026-12-14.

- **Several reviewers see more than one:** of 1,048 findings that someone went on to fix, on 585 commits:

| Reviewers | Share of the 1,048 |
| --- | ---: |
| The best single reviewer | 63% |
| The best pair | 78% |
| All three general reviewers | 85% |

- **Wrong findings:** "About 5% of findings are wrong across the board, and all of the reviewers rate problems as more severe than they actually are."
- **Agreement is no proof:** "On one commit, every member of my panel claimed that os.Rename on Unix replaces directories, which it doesn't."
- **A reviewer for the tests alone (`test-value`):** "For every test added or changed in a commit, it asks which realistic mistake in the production code would make that test fail. If there isn't one, it recommends deleting or rewriting the test. It never asks for more tests." On 719 commits, 153 findings came from no other reviewer. Of the 100 that got a reply, 70 were fixed and 4 were wrong.
- **More findings can be worse:** an agent that fixes everything a model reports "adds code for cases that never happen".

## Ports, and what proved them

| Port | Reported effort | What the new code was compared with | Reported result |
| --- | --- | --- | --- |
| [Bun](https://bun.com/blog/bun-in-rust), Zig to Rust, 2026-07-08 | 11 days, one engineer with agents | Its own test suite, which is written in TypeScript and so runs on either version | 100% of the suite on all platforms, then "19 known regressions, each of which has been fixed" |
| [Ladybird's LibJS front end](https://ladybird.org/posts/adopting-rust/), C++ to Rust, 2026-02-23 | About two weeks, 25,000 lines | "byte-for-byte identical output from both pipelines", which also ran side by side while browsing | 0 regressions in 52,898 test262 tests and 12,461 of its own |
| [Anthropic's Messages API](https://www.anthropic.com/research/migrating-api-to-rust), Python to Rust, 2026-11-25 | Not compared here | Live requests, with one model reply played back to the new code | "when we audited the ported tests, we found more than 100 weakened assertions" |
| [tspp](https://kenn.io/blog/building-tspp/), Go to C++20, 2026-12-18 | Eight days, $2,555 at API prices | The original at every stage, and the compiler's own test baselines | 14,077 of 14,077 test configurations |
| [tsrs](https://github.com/oxc-project/tsrs/blob/514f4ae347549e8a59c9e21fc9120dae6ee866bd/testdata/known-differences.txt), Go to Rust | Not stated there | The compiler's own test baselines, byte for byte | 5 listed differences, each with its reason |
| [ts-rust](https://github.com/pingdotgg/ts-rust/blob/d1892731fa08bec8d5d3c3dbee8dd8a047e5b5ec/README.md), Go to Rust | Over $400,000 at API prices for a first try that "never got past like 84% compat", then about $24,047 over two weeks from scratch | All test cases of TypeScript, builds, watch mode and 13 languages | 88,612 runs with 20 known differences and no others |
| [tear's property tests](https://github.com/anomalyco/tear/blob/e73fcb524830ee7d73935979b9e7f8d8bfb71e77/pbt/spec/README.md), one engine for TypeScript, Rust and Swift | Not stated there | One written spec with "language-neutral JSON fixtures" and a runner for each language | Not stated there |

How three of them keep what already passes:

- **tspp:** [`tools/conformance/passing.txt`](https://github.com/kenn-io/tspp/blob/14644810fba7ea466ff38ed2f96fe8e7040946fe/AGENTS.md) lists the configurations that pass, and the run "fails if one of them stops passing".
- **tsrs:** a listed difference "is reported as `known`", "never as a pass". One that no longer differs is `stale` "and fails the run". "Fix tsrs rather than add an entry".
- **Bun:** most regressions "came from code that's syntactically identical in both languages but semantically different". Zig's `assert` runs its argument in every build, and Rust's `debug_assert!` drops it from a release build.
