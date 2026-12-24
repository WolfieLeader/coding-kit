<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: Oxc's own

The kit has **19** of these rules on and **8** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [approx-constant](https://oxc.rs/docs/guide/usage/linter/rules/oxc/approx-constant) | Everywhere | A hand-typed `3.14` or `2.718` is a less precise `Math.PI` or `Math.E`. |
| [bad-array-method-on-arguments](https://oxc.rs/docs/guide/usage/linter/rules/oxc/bad-array-method-on-arguments) | Everywhere | `arguments` is not an array, so `arguments.map` throws. |
| [bad-bitwise-operator](https://oxc.rs/docs/guide/usage/linter/rules/oxc/bad-bitwise-operator) | Everywhere | `a \| b` in a condition is a mistyped `\|\|` that coerces both sides to integers. |
| [bad-char-at-comparison](https://oxc.rs/docs/guide/usage/linter/rules/oxc/bad-char-at-comparison) | Everywhere | `s.charAt(0) === "ab"` compares one character to two and is always false. |
| [bad-comparison-sequence](https://oxc.rs/docs/guide/usage/linter/rules/oxc/bad-comparison-sequence) | Everywhere | `a < b < c` compares a boolean to `c`. |
| [bad-match-all-arg](https://oxc.rs/docs/guide/usage/linter/rules/oxc/bad-match-all-arg) | Everywhere | `matchAll` with a regular expression lacking the `g` flag throws. |
| [bad-min-max-func](https://oxc.rs/docs/guide/usage/linter/rules/oxc/bad-min-max-func) | Everywhere | `Math.min(Math.max(x, lo), hi)` with the bounds swapped always returns one bound. |
| [bad-object-literal-comparison](https://oxc.rs/docs/guide/usage/linter/rules/oxc/bad-object-literal-comparison) | Everywhere | `x === {}` compares identities and is always false. |
| [bad-replace-all-arg](https://oxc.rs/docs/guide/usage/linter/rules/oxc/bad-replace-all-arg) | Everywhere | `replaceAll` with a regular expression lacking the `g` flag throws. |
| [const-comparisons](https://oxc.rs/docs/guide/usage/linter/rules/oxc/const-comparisons) | Everywhere | A pair of comparisons that can never both hold (`x > 5 && x < 3`) is a dead branch. |
| [double-comparisons](https://oxc.rs/docs/guide/usage/linter/rules/oxc/double-comparisons) | Everywhere | `a === b \|\| a > b` is `a >= b` written as a puzzle, often with a wrong operator. |
| [erasing-op](https://oxc.rs/docs/guide/usage/linter/rules/oxc/erasing-op) | Everywhere | `x * 0` is always 0, so `x` is computed for nothing or a different operand was meant. |
| [misrefactored-assign-op](https://oxc.rs/docs/guide/usage/linter/rules/oxc/misrefactored-assign-op) | Everywhere | `a += a + b` adds `a` twice, a leftover from rewriting `a = a + b`. |
| [missing-throw](https://oxc.rs/docs/guide/usage/linter/rules/oxc/missing-throw) | Everywhere | `new Error(...)` as a statement builds an error and drops it; `throw` was meant. |
| [no-accumulating-spread](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-accumulating-spread) | Everywhere | Spreading the accumulator in every `reduce` step copies it each time, quadratic in the input. |
| [no-this-in-exported-function](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-this-in-exported-function) | Everywhere | An exported function that reads `this` gets `undefined` when imported and called on its own. |
| [number-arg-out-of-range](https://oxc.rs/docs/guide/usage/linter/rules/oxc/number-arg-out-of-range) | Everywhere | `toString(37)` or `toFixed(101)` throws a RangeError. |
| [only-used-in-recursion](https://oxc.rs/docs/guide/usage/linter/rules/oxc/only-used-in-recursion) | Everywhere | A parameter passed only to the recursive call does nothing. |
| [uninvoked-array-callback](https://oxc.rs/docs/guide/usage/linter/rules/oxc/uninvoked-array-callback) | Everywhere | `new Array(3).map(fn)` never calls `fn`, because the array has no elements, only holes. |

## Off

| Rule | Why it is off |
| --- | --- |
| [branches-sharing-code](https://oxc.rs/docs/guide/usage/linter/rules/oxc/branches-sharing-code) | Code repeated at the start of both branches runs the same either way; hoisting it is taste. |
| [no-async-await](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-async-await) | The kit writes async code with `async` and `await`. |
| [no-async-endpoint-handlers](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-async-endpoint-handlers) | It targets Express, which the kit refuses; Hono's handlers are async by contract. |
| [no-barrel-file](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-barrel-file) | A package's entry point is a barrel by contract, and the rule cannot tell it from an internal one; `import/no-cycle` reports the cycles barrels cause. |
| [no-const-enum](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-const-enum) | TypeScript reports it as TS1294 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-map-spread](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-map-spread) | Its fix mutates each element in place instead of copying it, trading a small cost for shared mutable state. |
| [no-optional-chaining](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-optional-chaining) | The kit writes optional chaining where a value may be missing. |
| [no-rest-spread-properties](https://oxc.rs/docs/guide/usage/linter/rules/oxc/no-rest-spread-properties) | The kit writes object spread and rest. |
