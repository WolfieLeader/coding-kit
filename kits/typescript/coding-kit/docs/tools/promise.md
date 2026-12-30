<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: promises

The kit has **5** of these rules on and **11** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [no-callback-in-promise](https://oxc.rs/docs/guide/usage/linter/rules/promise/no-callback-in-promise) | Everywhere | A callback called inside `.then` runs again from `.catch` when the callback itself throws. |
| [no-multiple-resolved](https://oxc.rs/docs/guide/usage/linter/rules/promise/no-multiple-resolved) | Everywhere | A promise resolved twice keeps only the first value, so the second path's result is silently lost. |
| [no-return-in-finally](https://oxc.rs/docs/guide/usage/linter/rules/promise/no-return-in-finally) | Everywhere | A value returned from `.finally` is ignored, so the code reads as changing the result and does not. Nursery in oxlint 1.100.0; each upgrade rechecks its findings. |
| [prefer-await-to-then](https://oxc.rs/docs/guide/usage/linter/rules/promise/prefer-await-to-then) | Everywhere | With `await` an error lands in `try` and steps run in reading order; a `.then` callback that forgets to `return` breaks the chain silently. |
| [valid-params](https://oxc.rs/docs/guide/usage/linter/rules/promise/valid-params) | Everywhere | `Promise.resolve(a, b)` drops `b`, and `Promise.all()` with no array throws. |

## Off

| Rule | Why it is off |
| --- | --- |
| [always-return](https://oxc.rs/docs/guide/usage/linter/rules/promise/always-return) | `promise/prefer-await-to-then` reports every `.then` chain, so this rule only reports its findings twice. |
| [avoid-new](https://oxc.rs/docs/guide/usage/linter/rules/promise/avoid-new) | Wrapping a callback API needs `new Promise`. |
| [catch-or-return](https://oxc.rs/docs/guide/usage/linter/rules/promise/catch-or-return) | `typescript/no-floating-promises` reports an unhandled promise using types, including those this rule cannot see. |
| [no-nesting](https://oxc.rs/docs/guide/usage/linter/rules/promise/no-nesting) | `promise/prefer-await-to-then` reports every `.then` chain, so this rule only reports its findings twice. |
| [no-new-statics](https://oxc.rs/docs/guide/usage/linter/rules/promise/no-new-statics) | TypeScript reports it as TS7009 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-promise-in-callback](https://oxc.rs/docs/guide/usage/linter/rules/promise/no-promise-in-callback) | Mixing callbacks and promises is taste here; the promise's rejection is still tracked by `typescript/no-floating-promises`. |
| [no-return-wrap](https://oxc.rs/docs/guide/usage/linter/rules/promise/no-return-wrap) | `promise/prefer-await-to-then` reports every `.then` chain, so this rule only reports its findings twice. |
| [param-names](https://oxc.rs/docs/guide/usage/linter/rules/promise/param-names) | Naming the executor's parameters `resolve` and `reject` is taste. |
| [prefer-await-to-callbacks](https://oxc.rs/docs/guide/usage/linter/rules/promise/prefer-await-to-callbacks) | Event emitters and stream callbacks are callbacks by contract, 760 findings in the survey. |
| [prefer-catch](https://oxc.rs/docs/guide/usage/linter/rules/promise/prefer-catch) | `promise/prefer-await-to-then` reports every `.then` chain, so this rule only reports its findings twice. |
| [spec-only](https://oxc.rs/docs/guide/usage/linter/rules/promise/spec-only) | TypeScript reports a non-standard promise static such as `Promise.done` (TS2339). |
