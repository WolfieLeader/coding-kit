<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: Vitest

The kit has **25** of these rules on and **54** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [expect-expect](https://oxc.rs/docs/guide/usage/linter/rules/vitest/expect-expect) | Everywhere | A test with no assertion passes whatever the code does. |
| [hoisted-apis-on-top](https://oxc.rs/docs/guide/usage/linter/rules/vitest/hoisted-apis-on-top) | Everywhere | `vi.mock` is hoisted above the imports whatever line it is on, so one written below them reads as running later and does not. |
| [no-commented-out-tests](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-commented-out-tests) | Everywhere | A commented-out test is a disabled test nobody sees in the report; restore it or delete it. |
| [no-conditional-expect](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-conditional-expect) | Everywhere | An `expect` inside `if` or `catch` may never run, so the test passes when the code under it changes; `expect(...).rejects` and `toThrow` assert a failure unconditionally. |
| [no-conditional-tests](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-conditional-tests) | Everywhere | A test registered inside an `if` silently stops running when the condition changes, and the suite still passes. |
| [no-disabled-tests](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-disabled-tests) | Everywhere | A skipped test reports green while testing nothing; fix it or delete it. |
| [no-duplicate-hooks](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-duplicate-hooks) | Everywhere | Two `beforeEach` hooks in one block are a merge leftover, and their order decides the setup. |
| [no-focused-tests](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-focused-tests) | Everywhere | `.only` runs one test and skips the rest of the file, so a suite passes on a fraction of itself. |
| [no-identical-title](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-identical-title) | Everywhere | Two tests with one title report as one, so a failure points at the wrong test. |
| [no-import-node-test](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-import-node-test) | Everywhere | A test written against `node:test` in a Vitest file registers nothing Vitest runs, so it never fails. |
| [no-interpolation-in-snapshots](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-interpolation-in-snapshots) | Everywhere | A value interpolated into an inline snapshot is rebuilt by the test itself, so the snapshot compares the value to itself. |
| [no-mocks-import](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-mocks-import) | Everywhere | Importing from `__mocks__` loads the mock as a real module, so the test exercises the fake. |
| [no-standalone-expect](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-standalone-expect) | Everywhere | An `expect` outside a test runs at import time or never, and its failure is not tied to a test. |
| [prefer-import-in-mock](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-import-in-mock) | Everywhere | `vi.mock("./db")` with a string keeps passing after `./db` moves, mocking nothing; `vi.mock(import("./db"))` fails the type check instead. Its fix is safe. |
| [prefer-snapshot-hint](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-snapshot-hint) | Everywhere | Two unnamed snapshots in one test are told apart only by order, so reordering the assertions swaps them silently. |
| [prefer-strict-equal](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-strict-equal) | Everywhere | `toEqual` ignores keys whose value is `undefined` and the class of an object, both of which matter under `exactOptionalPropertyTypes`; `toStrictEqual` compares them. |
| [require-awaited-expect-poll](https://oxc.rs/docs/guide/usage/linter/rules/vitest/require-awaited-expect-poll) | Everywhere | An `expect.poll` nobody awaits never checks, so the test ends before the assertion runs. |
| [require-local-test-context-for-concurrent-snapshots](https://oxc.rs/docs/guide/usage/linter/rules/vitest/require-local-test-context-for-concurrent-snapshots) | Everywhere | In a concurrent test, the global `expect` writes snapshots to whichever test is running, so they land in the wrong place. |
| [require-mock-type-parameters](https://oxc.rs/docs/guide/usage/linter/rules/vitest/require-mock-type-parameters) | Everywhere | `vi.fn()` without a type accepts any call and returns `any`, so a mock of the wrong shape passes the type check. |
| [require-to-throw-message](https://oxc.rs/docs/guide/usage/linter/rules/vitest/require-to-throw-message) | Everywhere | `toThrow()` with no expected message passes for any error, including a TypeError from a typo. |
| [valid-describe-callback](https://oxc.rs/docs/guide/usage/linter/rules/vitest/valid-describe-callback) | Everywhere | An async or returning `describe` callback registers its tests after Vitest has collected them, so they never run. |
| [valid-expect](https://oxc.rs/docs/guide/usage/linter/rules/vitest/valid-expect) | Everywhere | An `expect` with no matcher, or a `.resolves` nobody awaits, asserts nothing. |
| [valid-expect-in-promise](https://oxc.rs/docs/guide/usage/linter/rules/vitest/valid-expect-in-promise) | Everywhere | An `expect` inside a `.then` the test does not return or await runs after the test has passed. |
| [valid-title](https://oxc.rs/docs/guide/usage/linter/rules/vitest/valid-title) | Everywhere | An empty or non-string title makes a failure impossible to find in the report. |
| [warn-todo](https://oxc.rs/docs/guide/usage/linter/rules/vitest/warn-todo) | Everywhere | A `test.todo` reports as planned work in a green suite; the kit wants the test or nothing. |

## Off

| Rule | Why it is off |
| --- | --- |
| [consistent-each-for](https://oxc.rs/docs/guide/usage/linter/rules/vitest/consistent-each-for) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [consistent-test-filename](https://oxc.rs/docs/guide/usage/linter/rules/vitest/consistent-test-filename) | Vitest's `include` decides which files are tests; a second naming rule only disagrees with it. |
| [consistent-test-it](https://oxc.rs/docs/guide/usage/linter/rules/vitest/consistent-test-it) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [consistent-vitest-vi](https://oxc.rs/docs/guide/usage/linter/rules/vitest/consistent-vitest-vi) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [max-expects](https://oxc.rs/docs/guide/usage/linter/rules/vitest/max-expects) | A size cap on tests; the kit keeps one size limit, on production code. |
| [max-nested-describe](https://oxc.rs/docs/guide/usage/linter/rules/vitest/max-nested-describe) | A size cap on tests; the kit keeps one size limit, on production code. |
| [no-alias-methods](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-alias-methods) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [no-conditional-in-test](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-conditional-in-test) | A loop or branch over a table of cases is a normal test; the rule reports 2,800 of them in the survey. |
| [no-hooks](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-hooks) | Hooks are how a suite shares setup; a ban moves setup into every test. |
| [no-importing-vitest-globals](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-importing-vitest-globals) | The kit imports `test` and `expect` from `vitest`, because `types` is `[]` and no global is declared. |
| [no-large-snapshots](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-large-snapshots) | A size cap on tests; the kit keeps one size limit, on production code. |
| [no-restricted-matchers](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-restricted-matchers) | The kit names no matcher to refuse; a project adds its own. |
| [no-restricted-vi-methods](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-restricted-vi-methods) | The kit names no `vi` method to refuse; a project adds its own. |
| [no-test-prefixes](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-test-prefixes) | `vitest/no-disabled-tests` reports `xit` and `xtest`, and `fit` is a spelling of `.only`, which `vitest/no-focused-tests` reports. |
| [no-test-return-statement](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-test-return-statement) | A test that returns its promise is awaited by Vitest; this is taste. |
| [no-unneeded-async-expect-function](https://oxc.rs/docs/guide/usage/linter/rules/vitest/no-unneeded-async-expect-function) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [padding-around-after-all-blocks](https://oxc.rs/docs/guide/usage/linter/rules/vitest/padding-around-after-all-blocks) | Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing. |
| [padding-around-after-each-blocks](https://oxc.rs/docs/guide/usage/linter/rules/vitest/padding-around-after-each-blocks) | Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing. |
| [padding-around-all](https://oxc.rs/docs/guide/usage/linter/rules/vitest/padding-around-all) | Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing. |
| [padding-around-before-all-blocks](https://oxc.rs/docs/guide/usage/linter/rules/vitest/padding-around-before-all-blocks) | Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing. |
| [padding-around-before-each-blocks](https://oxc.rs/docs/guide/usage/linter/rules/vitest/padding-around-before-each-blocks) | Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing. |
| [padding-around-describe-blocks](https://oxc.rs/docs/guide/usage/linter/rules/vitest/padding-around-describe-blocks) | Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing. |
| [padding-around-expect-groups](https://oxc.rs/docs/guide/usage/linter/rules/vitest/padding-around-expect-groups) | Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing. |
| [padding-around-test-blocks](https://oxc.rs/docs/guide/usage/linter/rules/vitest/padding-around-test-blocks) | Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing. |
| [prefer-called-exactly-once-with](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-called-exactly-once-with) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-called-once](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-called-once) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-called-times](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-called-times) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-called-with](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-called-with) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-comparison-matcher](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-comparison-matcher) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-describe-function-title](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-describe-function-title) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-each](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-each) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-equality-matcher](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-equality-matcher) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-expect-assertions](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-expect-assertions) | It wants `expect.assertions(n)` in every test, 17,000 findings in the survey; `no-conditional-expect` covers the tests whose assertions may not run. |
| [prefer-expect-resolves](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-expect-resolves) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-expect-type-of](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-expect-type-of) | Its fix replaces a run-time `typeof` check with a compile-time one, so the test stops checking the value. |
| [prefer-hooks-in-order](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-hooks-in-order) | Hooks run in their own order whatever order they are written in; this is taste. |
| [prefer-hooks-on-top](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-hooks-on-top) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-importing-vitest-globals](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-importing-vitest-globals) | TypeScript already reports an undeclared `test` or `expect`, because `types` is `[]`. |
| [prefer-lowercase-title](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-lowercase-title) | Test titles are prose; their case is taste. |
| [prefer-mock-promise-shorthand](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-mock-promise-shorthand) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-mock-return-shorthand](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-mock-return-shorthand) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-spy-on](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-spy-on) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-strict-boolean-matchers](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-strict-boolean-matchers) | Its fix turns `toBeTruthy()` into `toBe(true)`, which fails for a truthy object the test meant to accept. |
| [prefer-to-be](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-to-be) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-to-be-falsy](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-to-be-falsy) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-to-be-object](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-to-be-object) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-to-be-truthy](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-to-be-truthy) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-to-contain](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-to-contain) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-to-have-been-called-times](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-to-have-been-called-times) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-to-have-length](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-to-have-length) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [prefer-todo](https://oxc.rs/docs/guide/usage/linter/rules/vitest/prefer-todo) | Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it. |
| [require-hook](https://oxc.rs/docs/guide/usage/linter/rules/vitest/require-hook) | Setup at the top of a test file is often a constant, and the rule reports every one, 2,100 findings in the survey. |
| [require-test-timeout](https://oxc.rs/docs/guide/usage/linter/rules/vitest/require-test-timeout) | Vitest's `testTimeout` sets one deadline for every test; a timeout on each test repeats it. |
| [require-top-level-describe](https://oxc.rs/docs/guide/usage/linter/rules/vitest/require-top-level-describe) | A test file is already a group; a mandatory `describe` only adds a level. |
