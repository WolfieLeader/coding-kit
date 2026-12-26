<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: Jest

The kit has **0** of these rules on and **66** off. A rule's name opens its own docs, with examples.

## Off

| Rule | Why it is off |
| --- | --- |
| [consistent-test-it](https://oxc.rs/docs/guide/usage/linter/rules/jest/consistent-test-it) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [expect-expect](https://oxc.rs/docs/guide/usage/linter/rules/jest/expect-expect) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [max-expects](https://oxc.rs/docs/guide/usage/linter/rules/jest/max-expects) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [max-nested-describe](https://oxc.rs/docs/guide/usage/linter/rules/jest/max-nested-describe) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-alias-methods](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-alias-methods) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-commented-out-tests](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-commented-out-tests) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-conditional-expect](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-conditional-expect) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-conditional-in-test](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-conditional-in-test) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-confusing-set-timeout](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-confusing-set-timeout) | It reads `jest.setTimeout`, which Vitest does not have. |
| [no-deprecated-functions](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-deprecated-functions) | It reports Jest APIs Jest removed; Vitest has its own. |
| [no-disabled-tests](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-disabled-tests) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-done-callback](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-done-callback) | Vitest has no `done` callback; a test that takes one fails with a message saying to return a promise. |
| [no-duplicate-hooks](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-duplicate-hooks) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-export](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-export) | A test file that exports is imported elsewhere and runs its tests twice, but Vitest collects only files its `include` names, so the rule adds little; no vitest rule exists to own it. |
| [no-focused-tests](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-focused-tests) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-hooks](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-hooks) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-identical-title](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-identical-title) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-interpolation-in-snapshots](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-interpolation-in-snapshots) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-jasmine-globals](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-jasmine-globals) | It reads Jasmine globals, which Vitest does not have. |
| [no-large-snapshots](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-large-snapshots) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-mocks-import](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-mocks-import) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-restricted-jest-methods](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-restricted-jest-methods) | It reads `jest.*`, and the kit runs Vitest; the kit names no test method to refuse, so a project adds its own list to Vitest's rule. |
| [no-restricted-matchers](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-restricted-matchers) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-standalone-expect](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-standalone-expect) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-test-prefixes](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-test-prefixes) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-test-return-statement](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-test-return-statement) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-unneeded-async-expect-function](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-unneeded-async-expect-function) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [no-untyped-mock-factory](https://oxc.rs/docs/guide/usage/linter/rules/jest/no-untyped-mock-factory) | It reads `jest.mock`; Vitest types `vi.mock` factories. |
| [padding-around-after-all-blocks](https://oxc.rs/docs/guide/usage/linter/rules/jest/padding-around-after-all-blocks) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [padding-around-after-each-blocks](https://oxc.rs/docs/guide/usage/linter/rules/jest/padding-around-after-each-blocks) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [padding-around-all](https://oxc.rs/docs/guide/usage/linter/rules/jest/padding-around-all) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [padding-around-before-all-blocks](https://oxc.rs/docs/guide/usage/linter/rules/jest/padding-around-before-all-blocks) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [padding-around-before-each-blocks](https://oxc.rs/docs/guide/usage/linter/rules/jest/padding-around-before-each-blocks) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [padding-around-describe-blocks](https://oxc.rs/docs/guide/usage/linter/rules/jest/padding-around-describe-blocks) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [padding-around-expect-groups](https://oxc.rs/docs/guide/usage/linter/rules/jest/padding-around-expect-groups) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [padding-around-test-blocks](https://oxc.rs/docs/guide/usage/linter/rules/jest/padding-around-test-blocks) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-called-with](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-called-with) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-comparison-matcher](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-comparison-matcher) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-each](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-each) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-ending-with-an-expect](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-ending-with-an-expect) | A test whose last line acts and whose check is earlier is fine, and the rule also wants every helper call to end in `expect`, 9,800 findings in the survey. |
| [prefer-equality-matcher](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-equality-matcher) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-expect-assertions](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-expect-assertions) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-expect-resolves](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-expect-resolves) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-hooks-in-order](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-hooks-in-order) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-hooks-on-top](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-hooks-on-top) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-importing-jest-globals](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-importing-jest-globals) | It wants imports from `@jest/globals`; the kit imports from `vitest`, and TypeScript reports an undeclared `test` since `types` is `[]`. |
| [prefer-jest-mocked](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-jest-mocked) | It wants `jest.mocked`; Vitest has `vi.mocked`, and the type-aware rules already refuse an untyped mock. |
| [prefer-lowercase-title](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-lowercase-title) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-mock-promise-shorthand](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-mock-promise-shorthand) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-mock-return-shorthand](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-mock-return-shorthand) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-snapshot-hint](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-snapshot-hint) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-spy-on](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-spy-on) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-strict-equal](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-strict-equal) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-to-be](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-to-be) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-to-contain](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-to-contain) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-to-have-been-called](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-to-have-been-called) | It wants `toHaveBeenCalled()` over `toHaveBeenCalledTimes(...)` checks; the vitest plugin decides matcher style. |
| [prefer-to-have-been-called-times](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-to-have-been-called-times) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-to-have-length](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-to-have-length) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [prefer-todo](https://oxc.rs/docs/guide/usage/linter/rules/jest/prefer-todo) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [require-hook](https://oxc.rs/docs/guide/usage/linter/rules/jest/require-hook) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [require-to-throw-message](https://oxc.rs/docs/guide/usage/linter/rules/jest/require-to-throw-message) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [require-top-level-describe](https://oxc.rs/docs/guide/usage/linter/rules/jest/require-top-level-describe) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [valid-describe-callback](https://oxc.rs/docs/guide/usage/linter/rules/jest/valid-describe-callback) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [valid-expect](https://oxc.rs/docs/guide/usage/linter/rules/jest/valid-expect) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [valid-expect-in-promise](https://oxc.rs/docs/guide/usage/linter/rules/jest/valid-expect-in-promise) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
| [valid-title](https://oxc.rs/docs/guide/usage/linter/rules/jest/valid-title) | The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule. |
