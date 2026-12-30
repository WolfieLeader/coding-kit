<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: JavaScript

The kit has **68** of these rules on and **119** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [array-callback-return](https://oxc.rs/docs/guide/usage/linter/rules/eslint/array-callback-return) | Everywhere | A `map`, `filter` or `find` callback that forgets to return yields undefined for every element, and TypeScript accepts it when the result is typed loosely. |
| [complexity](https://oxc.rs/docs/guide/usage/linter/rules/eslint/complexity) | Everywhere, not in tests | A function past 30 independent paths is an outlier that hides untested branches; 30, looser than oxlint's 20, flags 9 functions in hono and 5 in trpc against 19 and 22. |
| [default-case-last](https://oxc.rs/docs/guide/usage/linter/rules/eslint/default-case-last) | Everywhere | A `default` placed before other cases still runs only when none match, which readers misread as falling through in order. |
| [default-param-last](https://oxc.rs/docs/guide/usage/linter/rules/eslint/default-param-last) | Everywhere | A parameter with a default before a required one can never take its default without passing `undefined`. |
| [eqeqeq](https://oxc.rs/docs/guide/usage/linter/rules/eslint/eqeqeq) | Everywhere | Loose equality coerces types (`"0" == false` is true), a bug TypeScript allows when both sides are unions or `any`. |
| [for-direction](https://oxc.rs/docs/guide/usage/linter/rules/eslint/for-direction) | Everywhere | A `for` loop whose counter moves away from its bound never ends. |
| [guard-for-in](https://oxc.rs/docs/guide/usage/linter/rules/eslint/guard-for-in) | Everywhere | `for...in` walks inherited keys too, so a polluted prototype leaks into the loop; `Object.keys` or `Object.entries` walk only the object's own. |
| [no-array-constructor](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-array-constructor) | Everywhere | `Array(3)` makes three empty slots and `Array(3, 4)` makes two elements: one call shape with two meanings. |
| [no-async-promise-executor](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-async-promise-executor) | Everywhere | An async executor swallows its own thrown error, so the promise never rejects. |
| [no-caller](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-caller) | Everywhere | `arguments.callee` and `arguments.caller` throw a TypeError in strict code, which every module is. |
| [no-case-declarations](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-case-declarations) | Everywhere | A `let` or `const` in one case is visible in the others but uninitialised there, which TypeScript does not report. |
| [no-compare-neg-zero](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-compare-neg-zero) | Everywhere | `x === -0` is also true for `+0`; `Object.is(x, -0)` is the comparison that tells them apart. |
| [no-cond-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-cond-assign) | Everywhere | An assignment in a condition is usually a mistyped comparison, which TypeScript accepts when the value is truthy-typed. |
| [no-console](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-console) | `library`, `effect` | A library that prints writes into its caller's output, and Effect code logs through `Effect.log` or `Console`, which tests can capture and silence. |
| [no-constant-binary-expression](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-constant-binary-expression) | Everywhere | A comparison whose result never changes, such as `a + b ?? c` or `x === []`, is always a bug; TypeScript reports only the `??` case (TS2869). |
| [no-constant-condition](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-constant-condition) | Everywhere | An `if` on a constant is dead code or a mistyped condition; TypeScript reports neither. |
| [no-constructor-return](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-constructor-return) | Everywhere | A value returned from a constructor replaces the instance `new` builds, which breaks `instanceof` and every field set before it. |
| [no-debugger](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-debugger) | Everywhere | A `debugger` statement left in code pauses every run that has a debugger attached. |
| [no-dupe-else-if](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-dupe-else-if) | Everywhere | A repeated condition in an `else if` chain makes its branch unreachable; TypeScript does not report it. |
| [no-duplicate-case](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-duplicate-case) | Everywhere | A repeated `case` label makes its body unreachable; TypeScript does not report it. |
| [no-empty](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-empty) | Everywhere | An empty block, most often an empty `catch`, drops an error without a word; a comment inside the block says it is deliberate. |
| [no-empty-character-class](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-empty-character-class) | Everywhere | `[]` in a regular expression matches nothing, so the expression can never match. |
| [no-empty-pattern](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-empty-pattern) | Everywhere | `const {} = x` binds nothing and is usually a destructuring left unfinished. |
| [no-empty-static-block](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-empty-static-block) | Everywhere | An empty `static {}` block is leftover code. |
| [no-eval](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-eval) | Everywhere | `eval` runs a string as code with the caller's scope, the root of code injection. |
| [no-ex-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-ex-assign) | Everywhere | Assigning to the caught error replaces it, so the original failure is lost. |
| [no-extend-native](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-extend-native) | Everywhere | Adding to a built-in prototype changes every object in the process and breaks `for...in` everywhere. |
| [no-extra-bind](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-extra-bind) | Everywhere | `bind` on a function that never reads `this` allocates a new function for nothing and suggests `this` matters. |
| [no-extra-boolean-cast](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-extra-boolean-cast) | Everywhere | `!!x` inside a condition is already a boolean test; the cast hides whether a value or a flag is meant. Its fix is safe. |
| [no-global-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-global-assign) | Everywhere | Assigning to a global such as `undefined` or `window` changes it for every module; TypeScript reports only `undefined` (TS2539). |
| [no-invalid-regexp](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-invalid-regexp) | Everywhere | A `RegExp` built from an invalid pattern throws at run time; TypeScript checks only regular expression literals (TS1506). |
| [no-irregular-whitespace](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-irregular-whitespace) | Everywhere | A no-break or zero-width space in code looks like a space but is not one, and hides in strings and identifiers. |
| [no-iterator](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-iterator) | Everywhere | `__iterator__` is a dead SpiderMonkey extension; `Symbol.iterator` is the protocol. |
| [no-loss-of-precision](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-loss-of-precision) | Everywhere | A number literal past what a double holds is silently rounded, so `9007199254740993` is a different number at run time. |
| [no-misleading-character-class](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-misleading-character-class) | Everywhere | A character class with a combined emoji or accented letter matches its parts one by one, not the character. |
| [no-new-wrappers](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-new-wrappers) | Everywhere | `new String("a")` is an object, so it is truthy when empty and unequal to `"a"`; TypeScript does not report it. |
| [no-nonoctal-decimal-escape](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-nonoctal-decimal-escape) | Everywhere | `"\8"` and `"\9"` are legacy escapes that read as digits; they are a typo for `"\\8"` or a different character. |
| [no-proto](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-proto) | Everywhere | `__proto__` reads and writes the prototype through a property, the path of prototype pollution; `Object.getPrototypeOf` and `Object.setPrototypeOf` are the API. |
| [no-prototype-builtins](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-prototype-builtins) | Everywhere | `obj.hasOwnProperty(key)` throws on an object made with `Object.create(null)` and lies on one that defines its own `hasOwnProperty`. |
| [no-restricted-globals](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-restricted-globals) | Everywhere | It carries the bans of the kit's layers and picks; the message of each ban names what to use. |
| [no-restricted-imports](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-restricted-imports) | Everywhere | It carries the bans of the kit's layers and picks; the message of each ban names what to use. |
| [no-restricted-properties](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-restricted-properties) | Everywhere | It carries the bans of the kit's layers and picks; the message of each ban names what to use. |
| [no-script-url](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-script-url) | Everywhere, not in tests | A `javascript:` URL runs its text as code when followed, the shape of a cross-site scripting hole. |
| [no-self-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-self-assign) | Everywhere | `x = x` does nothing and is usually a typo for another name. |
| [no-self-compare](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-self-compare) | Everywhere | `x !== x` is a hidden NaN test, and anything else compared to itself is a typo; `Number.isNaN(x)` says what it means. |
| [no-sequences](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-sequences) | Everywhere | The comma operator evaluates and drops its left side, so `if (a, b)` tests only `b`. |
| [no-shadow-restricted-names](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-shadow-restricted-names) | Everywhere | A binding named `undefined`, `NaN` or `Infinity` changes what the name means in that scope. |
| [no-sparse-arrays](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-sparse-arrays) | Everywhere | `[1, , 3]` has a hole that `map` and `forEach` skip; it is almost always a doubled comma. |
| [no-template-curly-in-string](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-template-curly-in-string) | Everywhere | `"Hello ${name}"` in plain quotes prints the placeholder; backticks were meant. |
| [no-unexpected-multiline](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unexpected-multiline) | Everywhere | A line that starts with `(`, `[` or a template continues the line above, so `a\n(b)` calls `a`. |
| [no-unmodified-loop-condition](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unmodified-loop-condition) | Everywhere | A loop whose condition reads only variables the body never changes runs forever or never. |
| [no-unreachable-loop](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unreachable-loop) | Everywhere | A loop whose body always exits on the first pass is an `if` written as a loop, usually a misplaced `return`. Nursery in oxlint 1.100.0; each upgrade rechecks its findings. |
| [no-unsafe-finally](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unsafe-finally) | Everywhere | A `return` or `throw` in `finally` replaces the error or value of the `try`, so the original failure is lost. |
| [no-unused-expressions](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unused-expressions) | Everywhere | An expression whose value is dropped, such as `a && b` or a bare `x.y`, is a missing call or assignment. |
| [no-unused-private-class-members](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unused-private-class-members) | Everywhere | A private member nothing reads is dead code; TypeScript reports it only under `noUnusedLocals`, which the kit leaves to `no-unused-vars`. |
| [no-unused-vars](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unused-vars) | Everywhere | An unused variable, import or parameter is dead code or a value someone forgot to use; it owns what TypeScript's `noUnusedLocals` would report. |
| [no-useless-assignment](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-assignment) | Everywhere | A value assigned and overwritten before anyone reads it is dead code or a lost result. Nursery in oxlint 1.100.0; each upgrade rechecks its findings. |
| [no-useless-backreference](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-backreference) | Everywhere | A backreference to a group that cannot have matched yet always matches the empty string. |
| [no-useless-call](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-call) | Everywhere | `fn.call(undefined, a)` is `fn(a)` with an extra step that hides the call's type check. |
| [no-useless-catch](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-catch) | Everywhere | A `catch` that only rethrows adds a frame and nothing else. |
| [no-useless-constructor](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-constructor) | Everywhere | A constructor that only calls `super` with the same arguments is dead code. |
| [no-useless-escape](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-escape) | Everywhere | A needless backslash usually means a regular expression written in a string, where `"\d"` is just `d`. |
| [no-useless-rename](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-rename) | Everywhere | `import { a as a }` renames to the same name; its fix is safe. |
| [no-var](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-var) | Everywhere | `var` is function-scoped and hoisted, so a closure in a loop shares one binding; `let` and `const` are block-scoped. |
| [prefer-const](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-const) | Everywhere | `let` says a value changes; a `let` never reassigned misleads every reader, and its fix is safe. |
| [prefer-object-has-own](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-object-has-own) | Everywhere | `Object.hasOwn` works on objects without a prototype, where `Object.prototype.hasOwnProperty.call` is the long way to the same answer; its fix is safe. |
| [prefer-rest-params](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-rest-params) | Everywhere | `arguments` indexes to `any` in TypeScript, so every read escapes the type check; rest parameters are typed. |
| [preserve-caught-error](https://oxc.rs/docs/guide/usage/linter/rules/eslint/preserve-caught-error) | Everywhere | An error thrown from a `catch` without `{ cause }` drops the original stack, the one clue to the real failure. |

## Off

| Rule | Why it is off |
| --- | --- |
| [accessor-pairs](https://oxc.rs/docs/guide/usage/linter/rules/eslint/accessor-pairs) | A setter without a getter is a deliberate write-only property, not a bug. |
| [arrow-body-style](https://oxc.rs/docs/guide/usage/linter/rules/eslint/arrow-body-style) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [block-scoped-var](https://oxc.rs/docs/guide/usage/linter/rules/eslint/block-scoped-var) | `no-var` removes `var`, the only declaration this rule is about. |
| [capitalized-comments](https://oxc.rs/docs/guide/usage/linter/rules/eslint/capitalized-comments) | A rule about comment wording moves an explanation somewhere worse or deletes it; the kit has no comment rules. |
| [class-methods-use-this](https://oxc.rs/docs/guide/usage/linter/rules/eslint/class-methods-use-this) | A method that implements an interface or overrides a base class must stay a method even when it ignores `this`; its fix breaks that contract. |
| [constructor-super](https://oxc.rs/docs/guide/usage/linter/rules/eslint/constructor-super) | TypeScript reports it as TS2377 under the kit's compiler options, so the rule only repeats the compiler. |
| [curly](https://oxc.rs/docs/guide/usage/linter/rules/eslint/curly) | The formatter re-indents every line, so a second statement under an unbraced `if` sits visibly outside it; braces are taste. |
| [default-case](https://oxc.rs/docs/guide/usage/linter/rules/eslint/default-case) | `typescript/switch-exhaustiveness-check` reports a case left out; a `default` this rule demands would hide that case. |
| [func-name-matching](https://oxc.rs/docs/guide/usage/linter/rules/eslint/func-name-matching) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [func-names](https://oxc.rs/docs/guide/usage/linter/rules/eslint/func-names) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [func-style](https://oxc.rs/docs/guide/usage/linter/rules/eslint/func-style) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [getter-return](https://oxc.rs/docs/guide/usage/linter/rules/eslint/getter-return) | TypeScript reports it as TS2378 under the kit's compiler options, so the rule only repeats the compiler. |
| [grouped-accessor-pairs](https://oxc.rs/docs/guide/usage/linter/rules/eslint/grouped-accessor-pairs) | Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines. |
| [id-denylist](https://oxc.rs/docs/guide/usage/linter/rules/eslint/id-denylist) | The kit has no identifiers to deny; picks ban modules, globals and properties instead. |
| [id-length](https://oxc.rs/docs/guide/usage/linter/rules/eslint/id-length) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [id-match](https://oxc.rs/docs/guide/usage/linter/rules/eslint/id-match) | The kit sets no naming pattern; naming is taste. |
| [init-declarations](https://oxc.rs/docs/guide/usage/linter/rules/eslint/init-declarations) | TypeScript reports a read before assignment (TS2454), so an initializer the rule demands is often a fake value. |
| [logical-assignment-operators](https://oxc.rs/docs/guide/usage/linter/rules/eslint/logical-assignment-operators) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [max-classes-per-file](https://oxc.rs/docs/guide/usage/linter/rules/eslint/max-classes-per-file) | The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments. |
| [max-depth](https://oxc.rs/docs/guide/usage/linter/rules/eslint/max-depth) | The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments. |
| [max-lines](https://oxc.rs/docs/guide/usage/linter/rules/eslint/max-lines) | The kit never caps lines per file: the cap splits one module into fragments that import each other. |
| [max-lines-per-function](https://oxc.rs/docs/guide/usage/linter/rules/eslint/max-lines-per-function) | The kit never caps lines per function: a cap made agents pack statements onto long lines, and the code read no better. |
| [max-nested-callbacks](https://oxc.rs/docs/guide/usage/linter/rules/eslint/max-nested-callbacks) | The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments. |
| [max-params](https://oxc.rs/docs/guide/usage/linter/rules/eslint/max-params) | The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments. |
| [max-statements](https://oxc.rs/docs/guide/usage/linter/rules/eslint/max-statements) | The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments. |
| [new-cap](https://oxc.rs/docs/guide/usage/linter/rules/eslint/new-cap) | Effect's constructors are capitalised functions (`Schema.Struct(...)`, `Data.TaggedError(...)`), 21,424 findings in effect's production code alone. |
| [no-alert](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-alert) | Only a browser has `alert`, and the UI layers decide browser rules. |
| [no-await-in-loop](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-await-in-loop) | Its fix, `Promise.all`, runs the calls at once, which is wrong for ordered steps, rate-limited APIs and retries, the shape of most of its 648 findings. |
| [no-bitwise](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-bitwise) | Hashes, flags and binary protocols use bitwise operators on purpose. |
| [no-class-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-class-assign) | TypeScript reports it as TS2629 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-const-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-const-assign) | TypeScript reports it as TS2588 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-continue](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-continue) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-control-regex](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-control-regex) | Its 27 findings in the survey all strip or validate control characters on purpose, which has no other spelling. |
| [no-delete-var](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-delete-var) | TypeScript reports it as TS1102 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-div-regex](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-div-regex) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-dupe-class-members](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-dupe-class-members) | TypeScript reports it as TS2393 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-dupe-keys](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-dupe-keys) | TypeScript reports it as TS1117 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-duplicate-imports](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-duplicate-imports) | Two imports of one module bind the same module once; this is taste, and oxfmt's `sortImports` keeps them side by side. |
| [no-else-return](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-else-return) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-empty-function](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-empty-function) | A no-op callback (`() => {}`) is the idiomatic default for a handler, 593 findings in effect alone. |
| [no-eq-null](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-eq-null) | `eqeqeq` already allows `== null` on purpose, the idiom for null or undefined. |
| [no-extra-label](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-extra-label) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-fallthrough](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-fallthrough) | TypeScript reports it as TS7029 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-func-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-func-assign) | TypeScript reports it as TS2630 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-implicit-coercion](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-implicit-coercion) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-implicit-globals](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-implicit-globals) | Every file is an ES module, so a top-level declaration is never a global. |
| [no-implied-eval](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-implied-eval) | `typescript/no-implied-eval` reports the same string timers with types, so this one would report them a second time. |
| [no-import-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-import-assign) | TypeScript reports it as TS2632 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-inline-comments](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-inline-comments) | A rule about comment wording moves an explanation somewhere worse or deletes it; the kit has no comment rules. |
| [no-inner-declarations](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-inner-declarations) | A function declared in a block is block-scoped in strict code, which every module is. |
| [no-label-var](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-label-var) | A label that shares a variable's name changes nothing at run time. |
| [no-labels](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-labels) | A labelled `break` is the plain way to leave nested loops. |
| [no-lone-blocks](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-lone-blocks) | A bare block scopes a `const` in a test or a long function on purpose. |
| [no-lonely-if](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-lonely-if) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-loop-func](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-loop-func) | A closure in a loop captures a fresh binding per iteration with `let` and `const`; the bug needs `var`, which `no-var` removes. |
| [no-magic-numbers](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-magic-numbers) | Its fix names every number, nearly 98,000 findings in the survey, and a constant named `TWO` explains nothing. |
| [no-multi-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-multi-assign) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-multi-str](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-multi-str) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-negated-condition](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-negated-condition) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-nested-ternary](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-nested-ternary) | The formatter breaks a nested conditional over lines, one branch per line; the shape is taste. |
| [no-new](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-new) | Its fix stores the instance in a variable nobody reads, which `no-unused-vars` then reports. |
| [no-new-func](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-new-func) | `typescript/no-implied-eval` reports `new Function()` and `Function()` with types, so this one would report them a second time. |
| [no-new-native-nonconstructor](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-new-native-nonconstructor) | TypeScript reports it as TS7009 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-obj-calls](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-obj-calls) | TypeScript reports it as TS2349 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-object-constructor](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-object-constructor) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-param-reassign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-param-reassign) | Reassigning a parameter changes only the local binding, which is taste; mutation through it is what `readonly` types catch. |
| [no-plusplus](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-plusplus) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-promise-executor-return](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-promise-executor-return) | Nearly every finding is `new Promise((r) => setTimeout(r, ms))`, whose returned timer id is harmless; the real bug, returning instead of resolving, leaves the promise pending and the first test that awaits it fails. |
| [no-redeclare](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-redeclare) | TypeScript reports it as TS2451 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-regex-spaces](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-regex-spaces) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-restricted-exports](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-restricted-exports) | Export hygiene is enforced by `knip` (unused exports) and `tsconfig/library.json` (`isolatedDeclarations`); banning specific export names is project-specific. |
| [no-return-assign](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-return-assign) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-setter-return](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-setter-return) | TypeScript reports it as TS2408 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-shadow](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-shadow) | Nearly every finding is an inner `error` or `result` that reuses a name on purpose; its fix renames it to `error2`, which reads worse. |
| [no-ternary](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-ternary) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-this-before-super](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-this-before-super) | TypeScript reports it as TS17009 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-throw-literal](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-throw-literal) | `typescript/only-throw-error` reports every non-Error throw this rule does, and more, using types. |
| [no-unassigned-vars](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unassigned-vars) | TypeScript reports it as TS2454 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-undef](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-undef) | TypeScript reports it as TS2304 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-undefined](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-undefined) | `undefined` is the value of a missing optional property under `exactOptionalPropertyTypes`, and the rule bans naming it. |
| [no-underscore-dangle](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-underscore-dangle) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-unneeded-ternary](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unneeded-ternary) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-unreachable](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unreachable) | TypeScript reports it as TS7027 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-unsafe-negation](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unsafe-negation) | TypeScript reports it as TS2322 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-unsafe-optional-chaining](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unsafe-optional-chaining) | TypeScript reports it as TS2722 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-unused-labels](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-unused-labels) | TypeScript reports it as TS7028 under the kit's compiler options, so the rule only repeats the compiler. |
| [no-use-before-define](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-use-before-define) | TypeScript reports a `let`, `const` or class read before its declaration (TS2448, TS2449); a function declaration may be called before it on purpose. |
| [no-useless-computed-key](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-computed-key) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-useless-concat](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-concat) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-useless-return](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-useless-return) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-void](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-void) | `void promise` is the marked escape `typescript/no-floating-promises` accepts for a promise left running on purpose. |
| [no-warning-comments](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-warning-comments) | A ban on TODO comments gets them deleted or reworded, and the note is lost; unfinished work is a review finding. |
| [no-with](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-with) | TypeScript reports it as TS1101 under the kit's compiler options, so the rule only repeats the compiler. |
| [object-shorthand](https://oxc.rs/docs/guide/usage/linter/rules/eslint/object-shorthand) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [one-var](https://oxc.rs/docs/guide/usage/linter/rules/eslint/one-var) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [operator-assignment](https://oxc.rs/docs/guide/usage/linter/rules/eslint/operator-assignment) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-arrow-callback](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-arrow-callback) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-destructuring](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-destructuring) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-exponentiation-operator](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-exponentiation-operator) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-named-capture-group](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-named-capture-group) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-numeric-literals](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-numeric-literals) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-object-spread](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-object-spread) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-promise-reject-errors](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-promise-reject-errors) | `typescript/prefer-promise-reject-errors` reports the same rejections using types. |
| [prefer-regex-literals](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-regex-literals) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-spread](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-spread) | `strictBindCallApply` already types `fn.apply(this, args)`, so the rewrite is taste. |
| [prefer-template](https://oxc.rs/docs/guide/usage/linter/rules/eslint/prefer-template) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [radix](https://oxc.rs/docs/guide/usage/linter/rules/eslint/radix) | Since ES5 `parseInt` reads decimal unless the text starts with `0x`, and adding `10` changes exactly that case. |
| [require-await](https://oxc.rs/docs/guide/usage/linter/rules/eslint/require-await) | An `async` function without an `await` can implement a promise-returning interface, and dropping `async` makes a synchronous throw escape instead of rejecting; the typed rule is off for the same reason. |
| [require-unicode-regexp](https://oxc.rs/docs/guide/usage/linter/rules/eslint/require-unicode-regexp) | Adding the `u` flag changes what an expression means: `\-` and other escapes become syntax errors. |
| [require-yield](https://oxc.rs/docs/guide/usage/linter/rules/eslint/require-yield) | `Effect.gen(function* () { return x })` is valid Effect code, and the generator needs no `yield` to be correct. |
| [sort-imports](https://oxc.rs/docs/guide/usage/linter/rules/eslint/sort-imports) | Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines. |
| [sort-keys](https://oxc.rs/docs/guide/usage/linter/rules/eslint/sort-keys) | Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines. |
| [sort-vars](https://oxc.rs/docs/guide/usage/linter/rules/eslint/sort-vars) | Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines. |
| [symbol-description](https://oxc.rs/docs/guide/usage/linter/rules/eslint/symbol-description) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [unicode-bom](https://oxc.rs/docs/guide/usage/linter/rules/eslint/unicode-bom) | A byte order mark changes nothing for Node, Workers or a bundler. |
| [use-isnan](https://oxc.rs/docs/guide/usage/linter/rules/eslint/use-isnan) | TypeScript reports it as TS2845 under the kit's compiler options, so the rule only repeats the compiler. |
| [valid-typeof](https://oxc.rs/docs/guide/usage/linter/rules/eslint/valid-typeof) | TypeScript reports it as TS2367 under the kit's compiler options, so the rule only repeats the compiler. |
| [vars-on-top](https://oxc.rs/docs/guide/usage/linter/rules/eslint/vars-on-top) | `no-var` removes `var`, the only declaration this rule is about. |
| [yoda](https://oxc.rs/docs/guide/usage/linter/rules/eslint/yoda) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
