<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: Unicorn

The kit has **29** of these rules on and **109** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [error-message](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/error-message) | Everywhere | An error with no message reaches the log as a bare type name, and nobody can tell which failure it was. |
| [no-abusive-eslint-disable](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-abusive-eslint-disable) | Everywhere | A blanket `oxlint-disable` or `eslint-disable` comment without a specific rule name hides unrelated bugs introduced later on the same line or file. |
| [no-accessor-recursion](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-accessor-recursion) | Everywhere | A getter or setter that reads or writes its own property calls itself until the stack overflows. |
| [no-array-fill-with-reference-type](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-array-fill-with-reference-type) | Everywhere | `new Array(3).fill({})` puts the same object in every slot, so writing one writes all. |
| [no-array-reverse](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-array-reverse) | Everywhere | `reverse` reorders the array in place, including one the caller still holds; `toReversed` returns a copy. |
| [no-array-sort](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-array-sort) | Everywhere | `sort` reorders the array in place, including one the caller still holds; `toSorted` returns a copy. |
| [no-await-in-promise-methods](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-await-in-promise-methods) | Everywhere | `Promise.all([await a, await b])` waits for each in turn before `all` sees them, so nothing runs at once. |
| [no-confusing-array-with](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-confusing-array-with) | Everywhere | `with` on an array returns a copy and leaves the array as it was, which reads as an in-place write. |
| [no-empty-file](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-empty-file) | Everywhere | A file with no code is a leftover from a move or a split. |
| [no-instanceof-array](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-instanceof-array) | Everywhere | `instanceof Array` is false for an array from another realm (a worker, `vm`, an iframe); `Array.isArray` is not. Its fix is safe. |
| [no-instanceof-builtins](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-instanceof-builtins) | Everywhere | `x instanceof String` is false for every string primitive. |
| [no-invalid-fetch-options](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-invalid-fetch-options) | Everywhere | `fetch` with a body on a GET or HEAD request throws a TypeError. |
| [no-invalid-remove-event-listener](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-invalid-remove-event-listener) | Everywhere | `removeEventListener` with a fresh function or `bind` result removes nothing, so the listener leaks. |
| [no-negation-in-equality-check](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-negation-in-equality-check) | Everywhere | `!a === b` negates `a` first; `a !== b` was meant. |
| [no-process-exit](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-process-exit) | `library` | Libraries must return typed errors or throw rather than terminating the host process with `process.exit()` (CLIs remain unrestricted). |
| [no-single-promise-in-promise-methods](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-single-promise-in-promise-methods) | Everywhere | `Promise.all([p])` wraps one promise in an array for nothing, often a list left half-written. |
| [no-thenable](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-thenable) | Everywhere | An object with a `then` method is treated as a promise by `await` and `Promise.resolve`, so the value is never seen. |
| [no-useless-error-capture-stack-trace](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-error-capture-stack-trace) | Everywhere | Dead code: the removed part changes nothing, and the fix is safe. |
| [no-useless-fallback-in-spread](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-fallback-in-spread) | Everywhere | Dead code: the removed part changes nothing, and the fix is safe. |
| [no-useless-length-check](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-length-check) | Everywhere | Dead code: the removed part changes nothing, and the fix is safe. |
| [no-useless-promise-resolve-reject](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-promise-resolve-reject) | Everywhere | Dead code: the removed part changes nothing, and the fix is safe. |
| [no-useless-spread](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-spread) | Everywhere | Dead code: the removed part changes nothing, and the fix is safe. |
| [no-useless-switch-case](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-switch-case) | Everywhere | Dead code: the removed part changes nothing, and the fix is safe. |
| [prefer-math-trunc](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-math-trunc) | Everywhere | `x \| 0` and `~~x` truncate to 32 bits, so a number past 2^31 wraps negative; `Math.trunc` does not. |
| [prefer-module](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-module) | Everywhere | `__dirname`, `__filename` and `require` do not exist in an ES module, yet `@types/node` declares them, so TypeScript accepts code that throws at run time. |
| [prefer-node-protocol](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-node-protocol) | Everywhere | Workers find Node's modules only by their `node:` name, and the prefix says a core module is meant, not a package of the same name. Its fix is safe. |
| [prefer-response-static-json](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-response-static-json) | Everywhere | `Response.json(data)` sets `content-type: application/json`, which a response built from `JSON.stringify` forgets. |
| [prefer-structured-clone](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-structured-clone) | Everywhere | `JSON.parse(JSON.stringify(x))` turns dates into strings and drops `undefined`, maps and sets; `structuredClone` keeps them. |
| [require-module-attributes](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/require-module-attributes) | Everywhere | An empty `with {}` on an import names no attribute, a leftover of a removed `type`. Its fix is safe. |

## Off

| Rule | Why it is off |
| --- | --- |
| [catch-error-name](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/catch-error-name) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [consistent-assert](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/consistent-assert) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [consistent-date-clone](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/consistent-date-clone) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [consistent-empty-array-spread](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/consistent-empty-array-spread) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [consistent-existence-index-check](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/consistent-existence-index-check) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [consistent-function-scoping](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/consistent-function-scoping) | Moving a closure to module scope is taste, and the rule cannot see that a function sent to another context (a browser `evaluate`, a worker) must stay self-contained. |
| [consistent-template-literal-escape](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/consistent-template-literal-escape) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [custom-error-definition](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/custom-error-definition) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [empty-brace-spaces](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/empty-brace-spaces) | Spacing belongs to oxfmt. |
| [escape-case](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/escape-case) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [explicit-length-check](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/explicit-length-check) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [explicit-timer-delay](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/explicit-timer-delay) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [filename-case](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/filename-case) | File naming is taste; the rule reports 2,665 files in effect. |
| [import-style](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/import-style) | It wants a default import of `node:path`; a named import such as `import { join }` says what a file uses. |
| [max-nested-calls](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/max-nested-calls) | The kit keeps one size limit, `complexity`; Effect's pipelines nest calls by design (17,819 findings in effect). |
| [new-for-builtins](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/new-for-builtins) | TypeScript types `Date()` as a string and refuses `Map()` without `new` (TS2348); the rest is taste. |
| [no-anonymous-default-export](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-anonymous-default-export) | A Workers entry point (`export default { fetch }`) is an anonymous default export by contract. |
| [no-array-callback-reference](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-array-callback-reference) | Point-free callbacks are Effect's style (1,338 findings in effect). The cost: TypeScript accepts a callback whose optional parameter takes the index, so `["1", "2"].map(parseInt)` gives `[1, NaN]` with no error. |
| [no-array-for-each](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-array-for-each) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-array-method-this-argument](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-array-method-this-argument) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-array-reduce](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-array-reduce) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-await-expression-member](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-await-expression-member) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-console-spaces](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-console-spaces) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-document-cookie](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-document-cookie) | A browser API; the UI layers decide browser rules. |
| [no-hex-escape](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-hex-escape) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-immediate-mutation](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-immediate-mutation) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-length-as-slice-end](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-length-as-slice-end) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-lonely-if](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-lonely-if) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-magic-array-flat-depth](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-magic-array-flat-depth) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-negated-condition](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-negated-condition) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-nested-ternary](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-nested-ternary) | The formatter breaks a nested conditional over lines, one branch per line; the shape is taste. |
| [no-new-array](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-new-array) | TypeScript knows whether the one argument is a length, and `new Array(length)` is how code preallocates. |
| [no-new-buffer](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-new-buffer) | `@types/node` marks `new Buffer()` `@deprecated` (buffer.buffer.d.ts:15-22), so `typescript/no-deprecated` reports it. |
| [no-null](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-null) | `null` is how JSON, SQL and the DOM say "no value"; banning it moves the distinction, it does not remove it. |
| [no-object-as-default-parameter](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-object-as-default-parameter) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-static-only-class](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-static-only-class) | A class of only static members works like a module; this is taste. |
| [no-this-assignment](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-this-assignment) | A generator function cannot be an arrow, so `const self = this` is how one reads the outer `this`. |
| [no-typeof-undefined](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-typeof-undefined) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-unnecessary-array-flat-depth](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-unnecessary-array-flat-depth) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-unnecessary-array-splice-count](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-unnecessary-array-splice-count) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-unnecessary-await](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-unnecessary-await) | `typescript/await-thenable` reports every await of a non-promise, using types. |
| [no-unnecessary-slice-end](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-unnecessary-slice-end) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-unreadable-array-destructuring](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-unreadable-array-destructuring) | Skipping leading members of a fixed-position value (`[, , third]`) is clearer than indexing by number. |
| [no-unreadable-iife](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-unreadable-iife) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-useless-collection-argument](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-collection-argument) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-useless-iterator-to-array](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-iterator-to-array) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-useless-undefined](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-useless-undefined) | `noImplicitReturns` needs `return undefined` in some branches, a parameter typed `T \| undefined` must still be passed, and `() => undefined` stubs a function in a test; its fix breaks all three. |
| [no-zero-fractions](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/no-zero-fractions) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [number-literal-case](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/number-literal-case) | Number formatting belongs to oxfmt. |
| [numeric-separators-style](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/numeric-separators-style) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-add-event-listener](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-add-event-listener) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-array-find](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-array-find) | `typescript/prefer-find` reports the same calls using types. |
| [prefer-array-flat](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-array-flat) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-array-flat-map](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-array-flat-map) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-array-index-of](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-array-index-of) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-array-some](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-array-some) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-at](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-at) | Under `noUncheckedIndexedAccess` both `a[a.length - 1]` and `a.at(-1)` are `T \| undefined`; the choice is taste. |
| [prefer-bigint-literals](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-bigint-literals) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-blob-reading-methods](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-blob-reading-methods) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-class-fields](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-class-fields) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-classlist-toggle](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-classlist-toggle) | A browser API; the UI layers decide browser rules. |
| [prefer-code-point](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-code-point) | `codePointAt` returns `number \| undefined`, so each fix needs a fallback, and on a binary string `charCodeAt` is the exact read. |
| [prefer-date-now](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-date-now) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-default-parameters](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-default-parameters) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-dom-node-append](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-dom-node-append) | A browser API; the UI layers decide browser rules. |
| [prefer-dom-node-dataset](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-dom-node-dataset) | A browser API; the UI layers decide browser rules. |
| [prefer-dom-node-remove](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-dom-node-remove) | A browser API; the UI layers decide browser rules. |
| [prefer-dom-node-text-content](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-dom-node-text-content) | A browser API; the UI layers decide browser rules. |
| [prefer-event-target](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-event-target) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-export-from](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-export-from) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-global-this](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-global-this) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-import-meta-properties](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-import-meta-properties) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-includes](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-includes) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-keyboard-event-key](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-keyboard-event-key) | A browser API; the UI layers decide browser rules. |
| [prefer-logical-operator-over-ternary](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-logical-operator-over-ternary) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-math-min-max](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-math-min-max) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-modern-dom-apis](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-modern-dom-apis) | A browser API; the UI layers decide browser rules. |
| [prefer-modern-math-apis](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-modern-math-apis) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-native-coercion-functions](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-native-coercion-functions) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-negative-index](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-negative-index) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-number-coercion](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-number-coercion) | Its fix turns `Number.parseFloat` on a length such as `24px` into `Number()`, which returns NaN. |
| [prefer-number-properties](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-number-properties) | TypeScript types the global `isNaN` and `isFinite` to take numbers, so their coercion bug is a type error; the rest is taste. |
| [prefer-object-from-entries](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-object-from-entries) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-optional-catch-binding](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-optional-catch-binding) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-prototype-methods](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-prototype-methods) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-query-selector](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-query-selector) | A browser API; the UI layers decide browser rules. |
| [prefer-reflect-apply](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-reflect-apply) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-regexp-test](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-regexp-test) | Its fix moves a global regular expression to `test`, which keeps `lastIndex` between calls and starts the next match midway. |
| [prefer-set-has](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-set-has) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-set-size](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-set-size) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-single-call](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-single-call) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-spread](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-spread) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-string-raw](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-string-raw) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-string-replace-all](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-string-replace-all) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-string-slice](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-string-slice) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-string-starts-ends-with](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-string-starts-ends-with) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-string-trim-start-end](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-string-trim-start-end) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-ternary](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-ternary) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-top-level-await](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-top-level-await) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-type-error](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/prefer-type-error) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [relative-url-style](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/relative-url-style) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [require-array-join-separator](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/require-array-join-separator) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [require-module-specifiers](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/require-module-specifiers) | `import/no-empty-named-blocks` reports the same empty braces. |
| [require-number-to-fixed-digits-argument](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/require-number-to-fixed-digits-argument) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [require-post-message-target-origin](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/require-post-message-target-origin) | Most `postMessage` calls go to a worker or a MessagePort, whose second argument is a transfer list; the window case belongs to the UI layers. |
| [switch-case-braces](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/switch-case-braces) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [switch-case-break-position](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/switch-case-break-position) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [text-encoding-identifier-case](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/text-encoding-identifier-case) | `utf8` and `utf-8` are the same label to Node and the Encoding standard; the rule's fix also rewrites an HTML `charset`, whose value the HTML standard spells `utf-8`. |
| [throw-new-error](https://oxc.rs/docs/guide/usage/linter/rules/unicorn/throw-new-error) | `Error()` and `new Error()` build the same object. |
