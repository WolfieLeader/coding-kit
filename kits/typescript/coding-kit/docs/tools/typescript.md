<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: TypeScript

The kit has **61** of these rules on and **52** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [await-thenable](https://oxc.rs/docs/guide/usage/linter/rules/typescript/await-thenable) | Everywhere | `await` on a value that is not a promise does nothing, so the code reads as waiting and does not; a missing call (`await fetchUser`) looks like this. |
| [ban-ts-comment](https://oxc.rs/docs/guide/usage/linter/rules/typescript/ban-ts-comment) | Everywhere | A `@ts-ignore` or `@ts-nocheck` silences every error on its line or file, including the ones nobody has seen yet. |
| [consistent-type-exports](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-type-exports) | Everywhere | Marks a type-only re-export so the bundler drops it; layers that keep `verbatimModuleSyntax` off still get the mark. Its fix is safe. |
| [consistent-type-imports](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-type-imports) | Everywhere | Marks a type-only import so the bundler drops it and a server module never reaches a client bundle through a type; layers that keep `verbatimModuleSyntax` off still get the mark. Its fix is safe. |
| [method-signature-style](https://oxc.rs/docs/guide/usage/linter/rules/typescript/method-signature-style) | Everywhere | A method signature is checked bivariantly even under `strictFunctionTypes`, so a handler that accepts a narrower parameter type passes; a property signature is checked soundly. |
| [no-array-delete](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-array-delete) | Everywhere | `delete arr[i]` leaves a hole and keeps the length; `splice` removes the element. |
| [no-base-to-string](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-base-to-string) | Everywhere | An object in a string prints `[object Object]`; the value the reader expects is lost. |
| [no-confusing-non-null-assertion](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-confusing-non-null-assertion) | Everywhere | `a! == b` reads as `a !== b`. |
| [no-confusing-void-expression](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-confusing-void-expression) | Everywhere | A void call used as a value (`return log(x)` or `expect(save())`) passes `undefined` where something was meant. |
| [no-deprecated](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-deprecated) | Everywhere | A `@deprecated` API is on its way out; the kit's local-time types use the same mark to refuse local-time `Date` methods. |
| [no-duplicate-type-constituents](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-duplicate-type-constituents) | Everywhere | `A \| A` or `A & A` is a leftover; the intended second type is often missing. Its fix is safe. |
| [no-empty-object-type](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-empty-object-type) | Everywhere | The type `{}` accepts every value except null and undefined, numbers and strings included, which is never what an empty object meant. |
| [no-explicit-any](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-explicit-any) | Everywhere | `any` turns off checking for every value it touches, and spreads through inference. |
| [no-extra-non-null-assertion](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-extra-non-null-assertion) | Everywhere | `a!!` asserts twice; one was a typo. |
| [no-floating-promises](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-floating-promises) | Everywhere | A promise nobody awaits loses its rejection, so a failure ends as an unhandled rejection or not at all. |
| [no-for-in-array](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-for-in-array) | Everywhere | `for...in` over an array walks string indices and inherited keys; `for...of` walks the elements. |
| [no-implied-eval](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-implied-eval) | Everywhere | `setTimeout("code")` and `new Function("code")` run a string as code, the root of code injection. |
| [no-import-type-side-effects](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-import-type-side-effects) | Everywhere | `import { type A } from "x"` still loads `x` under `verbatimModuleSyntax`; `import type { A }` does not. Its fix is safe. |
| [no-meaningless-void-operator](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-meaningless-void-operator) | Everywhere | `void` on an expression that is already void is a leftover that hides what the code meant. |
| [no-misused-new](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-misused-new) | Everywhere | A `new` in an interface or a `constructor` method on a type declares a constructor nothing can implement. |
| [no-misused-promises](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-misused-promises) | Everywhere | A promise passed where a boolean or a void callback is expected is always truthy or never awaited, so its failure is lost. |
| [no-misused-spread](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-misused-spread) | Everywhere | Spreading a string splits it into characters, and spreading a promise or a class instance drops its methods. |
| [no-non-null-asserted-nullish-coalescing](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-non-null-asserted-nullish-coalescing) | Everywhere | `a! ?? b` asserts `a` is defined and then handles it being undefined; one of them is wrong. |
| [no-non-null-asserted-optional-chain](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-non-null-asserted-optional-chain) | Everywhere | `a?.b!` asserts the result of a chain that may stop at `a`, so it throws where the chain was meant to protect. |
| [no-redundant-type-constituents](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-redundant-type-constituents) | Everywhere | `string \| "a"` or `unknown \| T` collapses to the wider type, so the narrower member documents nothing. |
| [no-unnecessary-boolean-literal-compare](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-boolean-literal-compare) | Everywhere | `flag === true` on a boolean is a leftover of a looser type; its fix is safe. |
| [no-unnecessary-condition](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-condition) | Everywhere | A check the types say is always true or always false is dead code; its fix removes the defensive branch rather than adding one. Nursery in oxlint 1.100.0; each upgrade rechecks its findings. |
| [no-unnecessary-template-expression](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-template-expression) | Everywhere | `${"text"}` or `${name}` alone in a template is a string written the long way; its fix is safe. |
| [no-unnecessary-type-arguments](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-type-arguments) | Everywhere | A type argument equal to the parameter's default is noise; its fix is safe. |
| [no-unnecessary-type-assertion](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-type-assertion) | Everywhere | An assertion to the type the value already has hides the next real type change; its fix is safe. |
| [no-unnecessary-type-constraint](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-type-constraint) | Everywhere | `T extends unknown` constrains nothing. |
| [no-unnecessary-type-conversion](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-type-conversion) | Everywhere | `String(str)` or `Number(num)` converts a value to its own type. |
| [no-unnecessary-type-parameters](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-type-parameters) | Everywhere | A type parameter used once is an unchecked cast in disguise (`parse<T>(): T`). |
| [no-unsafe-argument](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-argument) | Everywhere | An `any` passed as an argument escapes the parameter's type. |
| [no-unsafe-assignment](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-assignment) | Everywhere | An `any` assigned to a typed binding escapes the binding's type. |
| [no-unsafe-call](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-call) | Everywhere | Calling an `any` skips every check on the call. |
| [no-unsafe-class-instance-assignment](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-class-instance-assignment) | Everywhere | An object literal assigned to a class type passes the type check without being an instance, so `instanceof` and private fields fail at run time. |
| [no-unsafe-declaration-merging](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-declaration-merging) | Everywhere | A class and an interface of the same name merge, so the interface's members look implemented and are not. |
| [no-unsafe-enum-assignment](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-enum-assignment) | Everywhere | A number assigned to a dependency's enum passes the type check without being a member. |
| [no-unsafe-enum-comparison](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-enum-comparison) | Everywhere | Comparing a dependency's enum to a raw literal breaks when the enum's values change. |
| [no-unsafe-function-type](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-function-type) | Everywhere | The `Function` type accepts any callable and returns `any`. |
| [no-unsafe-member-access](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-member-access) | Everywhere | Reading a member of an `any` skips every check on the read. |
| [no-unsafe-return](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-return) | Everywhere | Returning an `any` from a typed function escapes its return type. |
| [no-unsafe-type-assertion](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-type-assertion) | Everywhere | An assertion that narrows (`data as User`) tells the checker something nobody checked; a schema or a type guard checks it. |
| [no-unsafe-unary-minus](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unsafe-unary-minus) | Everywhere | `-x` on a non-number coerces it and usually yields NaN. |
| [no-useless-default-assignment](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-useless-default-assignment) | Everywhere | A default for a parameter that is never undefined is dead code, or the parameter's type is wrong. |
| [no-useless-empty-export](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-useless-empty-export) | Everywhere | `export {}` in a file that already exports is a leftover; its fix is safe. |
| [no-wrapper-object-types](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-wrapper-object-types) | Everywhere | `String`, `Number` and `Boolean` as types accept wrapper objects, which compare and test differently from primitives. |
| [only-throw-error](https://oxc.rs/docs/guide/usage/linter/rules/typescript/only-throw-error) | Everywhere | A thrown string or object has no stack, so the failure cannot be traced. |
| [prefer-as-const](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-as-const) | Everywhere | `"a" as "a"` repeats the literal, and the two drift apart; `as const` cannot. |
| [prefer-find](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-find) | Everywhere | `filter(f)[0]` walks the whole array to read one element. |
| [prefer-promise-reject-errors](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-promise-reject-errors) | Everywhere | A promise rejected with a string or object has no stack, so the failure cannot be traced. |
| [related-getter-setter-pairs](https://oxc.rs/docs/guide/usage/linter/rules/typescript/related-getter-setter-pairs) | Everywhere | A getter whose type the setter does not accept reads back a different type than was written. |
| [require-array-sort-compare](https://oxc.rs/docs/guide/usage/linter/rules/typescript/require-array-sort-compare) | Everywhere | `[10, 9, 1].sort()` sorts as strings and gives `[1, 10, 9]`. |
| [restrict-plus-operands](https://oxc.rs/docs/guide/usage/linter/rules/typescript/restrict-plus-operands) | Everywhere | `1 + "1"` is `"11"`; `+` on a number and a string concatenates. |
| [restrict-template-expressions](https://oxc.rs/docs/guide/usage/linter/rules/typescript/restrict-template-expressions) | Everywhere | An object, `null` or `undefined` in a template prints `[object Object]`, `null` or `undefined` into the text. |
| [return-await](https://oxc.rs/docs/guide/usage/linter/rules/typescript/return-await) | Everywhere | `return promise` inside `try` returns before the promise settles, so its rejection skips the `catch` and the `finally` runs early. |
| [switch-exhaustiveness-check](https://oxc.rs/docs/guide/usage/linter/rules/typescript/switch-exhaustiveness-check) | Everywhere | A switch over a union that misses a member does nothing for it, and TypeScript accepts that. |
| [triple-slash-reference](https://oxc.rs/docs/guide/usage/linter/rules/typescript/triple-slash-reference) | Everywhere | `/// <reference path>` pulls a file in outside the module graph; an import does it inside. |
| [unbound-method](https://oxc.rs/docs/guide/usage/linter/rules/typescript/unbound-method) | Everywhere | `const f = obj.method` loses `this`, so the call throws or reads the wrong object. |
| [use-unknown-in-catch-callback-variable](https://oxc.rs/docs/guide/usage/linter/rules/typescript/use-unknown-in-catch-callback-variable) | Everywhere | `.catch((error) => ...)` types the error as `any`; `useUnknownInCatchVariables` covers only `catch` clauses. |

## Off

| Rule | Why it is off |
| --- | --- |
| [adjacent-overload-signatures](https://oxc.rs/docs/guide/usage/linter/rules/typescript/adjacent-overload-signatures) | Ordering is the author's; TypeScript resolves overloads in declaration order wherever they sit. |
| [array-type](https://oxc.rs/docs/guide/usage/linter/rules/typescript/array-type) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [ban-tslint-comment](https://oxc.rs/docs/guide/usage/linter/rules/typescript/ban-tslint-comment) | TSLint is refused, so its comments do nothing. |
| [ban-types](https://oxc.rs/docs/guide/usage/linter/rules/typescript/ban-types) | Deprecated upstream and split into `no-empty-object-type`, `no-unsafe-function-type` and `no-wrapper-object-types`, which the kit turns on. |
| [class-literal-property-style](https://oxc.rs/docs/guide/usage/linter/rules/typescript/class-literal-property-style) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [consistent-generic-constructors](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-generic-constructors) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [consistent-indexed-object-style](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-indexed-object-style) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [consistent-return](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-return) | `noImplicitReturns` makes TypeScript report a path that returns nothing (TS7030). |
| [consistent-type-assertions](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-type-assertions) | `typescript/no-unsafe-type-assertion` reports every assertion that narrows, such as `{} as User`; the spelling of the rest is taste. |
| [consistent-type-definitions](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-type-definitions) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [dot-notation](https://oxc.rs/docs/guide/usage/linter/rules/typescript/dot-notation) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [explicit-function-return-type](https://oxc.rs/docs/guide/usage/linter/rules/typescript/explicit-function-return-type) | TypeScript infers return types; writing every one restates the body, 12,363 findings in effect. |
| [explicit-member-accessibility](https://oxc.rs/docs/guide/usage/linter/rules/typescript/explicit-member-accessibility) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [explicit-module-boundary-types](https://oxc.rs/docs/guide/usage/linter/rules/typescript/explicit-module-boundary-types) | The library layer sets `isolatedDeclarations`, which makes TypeScript require the types a declaration file needs. |
| [no-duplicate-enum-values](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-duplicate-enum-values) | `erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads. |
| [no-dynamic-delete](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-dynamic-delete) | Deleting a computed key is how a record drops an entry; `Map` is better, but the rewrite reaches every reader of the record. |
| [no-empty-interface](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-empty-interface) | `typescript/no-empty-object-type` reports empty interfaces too. |
| [no-extraneous-class](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-extraneous-class) | A class of only static members works like a module; this is taste. |
| [no-generated-empty-object-type](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-generated-empty-object-type) | It reports `Record<never, never>`, the spelling `no-empty-object-type` leaves for an intended empty type, and generic types whose argument is still open. |
| [no-inferrable-types](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-inferrable-types) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-invalid-void-type](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-invalid-void-type) | Effect writes `void` in type arguments and unions on purpose, 1,100 findings in effect. |
| [no-mixed-enums](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-mixed-enums) | `erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads. |
| [no-namespace](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-namespace) | `erasableSyntaxOnly` refuses a namespace that holds values (TS1294); a `declare namespace` merges into a global, which the kit's local-time types do. |
| [no-non-null-assertion](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-non-null-assertion) | Under `noUncheckedIndexedAccess` most `!` assert an index the code just checked; the fix is a throw no test can reach, the forced-assertion harm the Go kit removed. |
| [no-require-imports](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-require-imports) | `import/no-commonjs` reports `require`, and `import x = require()` is refused by `erasableSyntaxOnly` (TS1294). |
| [no-restricted-types](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-restricted-types) | The kit bans modules, globals and properties; a project adds its own type bans. |
| [no-this-alias](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-this-alias) | A generator function cannot be an arrow, so `const self = this` is how one reads the outer `this`. |
| [no-unnecessary-parameter-property-assignment](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-parameter-property-assignment) | `erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads. |
| [no-unnecessary-qualifier](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-unnecessary-qualifier) | `erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads. |
| [no-var-requires](https://oxc.rs/docs/guide/usage/linter/rules/typescript/no-var-requires) | `import/no-commonjs` reports `require`. |
| [non-nullable-type-assertion-style](https://oxc.rs/docs/guide/usage/linter/rules/typescript/non-nullable-type-assertion-style) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [parameter-properties](https://oxc.rs/docs/guide/usage/linter/rules/typescript/parameter-properties) | `erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads. |
| [prefer-enum-initializers](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-enum-initializers) | `erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads. |
| [prefer-for-of](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-for-of) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-function-type](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-function-type) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-includes](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-includes) | `includes` also finds NaN where `indexOf` does not, so the rewrite is not always the same code; the rest is taste. |
| [prefer-literal-enum-member](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-literal-enum-member) | `erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads. |
| [prefer-namespace-keyword](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-namespace-keyword) | TypeScript 7 refuses `module X {}` for a namespace (TS1540). |
| [prefer-nullish-coalescing](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-nullish-coalescing) | Its fix changes behaviour for `0`, `""` and `false`, which `\|\|` treats as missing on purpose as often as by mistake. |
| [prefer-optional-chain](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-optional-chain) | Its fix changes the result when the left side is a falsy non-null value (`0 && x.y` is 0, `0?.y` is undefined). |
| [prefer-readonly](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-readonly) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-readonly-parameter-types](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-readonly-parameter-types) | It wants every parameter deeply readonly, which no library's types allow. |
| [prefer-reduce-type-parameter](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-reduce-type-parameter) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-regexp-exec](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-regexp-exec) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-return-this-type](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-return-this-type) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-string-starts-ends-with](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-string-starts-ends-with) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [prefer-ts-expect-error](https://oxc.rs/docs/guide/usage/linter/rules/typescript/prefer-ts-expect-error) | `typescript/ban-ts-comment` refuses `@ts-ignore` itself. |
| [promise-function-async](https://oxc.rs/docs/guide/usage/linter/rules/typescript/promise-function-async) | A function that returns a promise from another call needs no `async`; this is taste. |
| [require-await](https://oxc.rs/docs/guide/usage/linter/rules/typescript/require-await) | An `async` method that implements a promise-returning interface needs no `await`, and dropping `async` makes a synchronous throw escape instead of rejecting. |
| [strict-boolean-expressions](https://oxc.rs/docs/guide/usage/linter/rules/typescript/strict-boolean-expressions) | Its easiest fix is `=== true` and `!== undefined` on every condition, and the code reads worse. |
| [strict-void-return](https://oxc.rs/docs/guide/usage/linter/rules/typescript/strict-void-return) | Its real bug, an async callback where a void one is expected, is `no-misused-promises`' `checksVoidReturn`; the rest is `forEach((x) => out.push(x))`, which is harmless. |
| [unified-signatures](https://oxc.rs/docs/guide/usage/linter/rules/typescript/unified-signatures) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
