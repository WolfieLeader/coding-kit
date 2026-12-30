import type { AllOxlintDecisions, PendingPluginDecision } from "./types.ts";

export const pendingOxlintPlugins: readonly PendingPluginDecision[] = [];

export const oxlintDecisions: AllOxlintDecisions = {
  eslint: {
    "accessor-pairs": {
      off: "A setter without a getter is a deliberate write-only property, not a bug.",
    },
    "array-callback-return": {
      on: ["base"],
      why: "A `map`, `filter` or `find` callback that forgets to return yields undefined for every element, and TypeScript accepts it when the result is typed loosely.",
    },
    "arrow-body-style": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "block-scoped-var": {
      off: "`no-var` removes `var`, the only declaration this rule is about.",
    },
    "capitalized-comments": {
      off: "A rule about comment wording moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "class-methods-use-this": {
      off: "A method that implements an interface or overrides a base class must stay a method even when it ignores `this`; its fix breaks that contract.",
    },
    complexity: {
      on: ["base"],
      why: "A function past 30 independent paths is an outlier that hides untested branches; 30, looser than oxlint's 20, flags 9 functions in hono and 5 in trpc against 19 and 22.",
      prodOnly: true,
      options: {
        max: {
          value: 30,
          why: "The same outlier bar the Go kit sets for gocognit; at 20 every flat parser and switch over a protocol's cases is reported.",
        },
      },
    },
    "constructor-super": {
      off: "TypeScript reports it as TS2377 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    curly: {
      off: "The formatter re-indents every line, so a second statement under an unbraced `if` sits visibly outside it; braces are taste.",
    },
    "default-case": {
      off: "`typescript/switch-exhaustiveness-check` reports a case left out; a `default` this rule demands would hide that case.",
    },
    "default-case-last": {
      on: ["base"],
      why: "A `default` placed before other cases still runs only when none match, which readers misread as falling through in order.",
    },
    "default-param-last": {
      on: ["base"],
      why: "A parameter with a default before a required one can never take its default without passing `undefined`.",
    },
    eqeqeq: {
      on: ["base"],
      why: 'Loose equality coerces types (`"0" == false` is true), a bug TypeScript allows when both sides are unions or `any`.',
      args: [
        {
          value: "always",
          why: "Strict equality everywhere except the null comparison below.",
        },
      ],
      options: {
        null: {
          value: "ignore",
          why: "`x == null` is the one idiom that means null or undefined; rewriting it to `=== null` would stop matching undefined, so the rule leaves it alone.",
        },
      },
    },
    "for-direction": {
      on: ["base"],
      why: "A `for` loop whose counter moves away from its bound never ends.",
    },
    "func-name-matching": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "func-names": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "func-style": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "getter-return": {
      off: "TypeScript reports it as TS2378 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "grouped-accessor-pairs": {
      off: "Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines.",
    },
    "guard-for-in": {
      on: ["base"],
      why: "`for...in` walks inherited keys too, so a polluted prototype leaks into the loop; `Object.keys` or `Object.entries` walk only the object's own.",
    },
    "id-denylist": {
      off: "The kit has no identifiers to deny; picks ban modules, globals and properties instead.",
    },
    "id-length": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "id-match": {
      off: "The kit sets no naming pattern; naming is taste.",
    },
    "init-declarations": {
      off: "TypeScript reports a read before assignment (TS2454), so an initializer the rule demands is often a fake value.",
    },
    "logical-assignment-operators": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "max-classes-per-file": {
      off: "The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments.",
    },
    "max-depth": {
      off: "The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments.",
    },
    "max-lines": {
      off: "The kit never caps lines per file: the cap splits one module into fragments that import each other.",
    },
    "max-lines-per-function": {
      off: "The kit never caps lines per function: a cap made agents pack statements onto long lines, and the code read no better.",
    },
    "max-nested-callbacks": {
      off: "The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments.",
    },
    "max-params": {
      off: "The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments.",
    },
    "max-statements": {
      off: "The kit keeps one size limit, `complexity`; a second cap reports the same functions and pushes code into fragments.",
    },
    "new-cap": {
      off: "Effect's constructors are capitalised functions (`Schema.Struct(...)`, `Data.TaggedError(...)`), 21,424 findings in effect's production code alone.",
    },
    "no-alert": {
      off: "Only a browser has `alert`, and the UI layers decide browser rules.",
    },
    "no-array-constructor": {
      on: ["base"],
      why: "`Array(3)` makes three empty slots and `Array(3, 4)` makes two elements: one call shape with two meanings.",
    },
    "no-async-promise-executor": {
      on: ["base"],
      why: "An async executor swallows its own thrown error, so the promise never rejects.",
    },
    "no-await-in-loop": {
      off: "Its fix, `Promise.all`, runs the calls at once, which is wrong for ordered steps, rate-limited APIs and retries, the shape of most of its 648 findings.",
    },
    "no-bitwise": {
      off: "Hashes, flags and binary protocols use bitwise operators on purpose.",
    },
    "no-caller": {
      on: ["base"],
      why: "`arguments.callee` and `arguments.caller` throw a TypeError in strict code, which every module is.",
    },
    "no-case-declarations": {
      on: ["base"],
      why: "A `let` or `const` in one case is visible in the others but uninitialised there, which TypeScript does not report.",
    },
    "no-class-assign": {
      off: "TypeScript reports it as TS2629 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-compare-neg-zero": {
      on: ["base"],
      why: "`x === -0` is also true for `+0`; `Object.is(x, -0)` is the comparison that tells them apart.",
    },
    "no-cond-assign": {
      on: ["base"],
      why: "An assignment in a condition is usually a mistyped comparison, which TypeScript accepts when the value is truthy-typed.",
    },
    "no-console": {
      on: ["library", "effect"],
      why: "A library that prints writes into its caller's output, and Effect code logs through `Effect.log` or `Console`, which tests can capture and silence.",
    },
    "no-const-assign": {
      off: "TypeScript reports it as TS2588 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-constant-binary-expression": {
      on: ["base"],
      why: "A comparison whose result never changes, such as `a + b ?? c` or `x === []`, is always a bug; TypeScript reports only the `??` case (TS2869).",
    },
    "no-constant-condition": {
      on: ["base"],
      why: "An `if` on a constant is dead code or a mistyped condition; TypeScript reports neither.",
    },
    "no-constructor-return": {
      on: ["base"],
      why: "A value returned from a constructor replaces the instance `new` builds, which breaks `instanceof` and every field set before it.",
    },
    "no-continue": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-control-regex": {
      off: "Its 27 findings in the survey all strip or validate control characters on purpose, which has no other spelling.",
    },
    "no-debugger": {
      on: ["base"],
      why: "A `debugger` statement left in code pauses every run that has a debugger attached.",
    },
    "no-delete-var": {
      off: "TypeScript reports it as TS1102 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-div-regex": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-dupe-class-members": {
      off: "TypeScript reports it as TS2393 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-dupe-else-if": {
      on: ["base"],
      why: "A repeated condition in an `else if` chain makes its branch unreachable; TypeScript does not report it.",
    },
    "no-dupe-keys": {
      off: "TypeScript reports it as TS1117 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-duplicate-case": {
      on: ["base"],
      why: "A repeated `case` label makes its body unreachable; TypeScript does not report it.",
    },
    "no-duplicate-imports": {
      off: "Two imports of one module bind the same module once; this is taste, and oxfmt's `sortImports` keeps them side by side.",
    },
    "no-else-return": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-empty": {
      on: ["base"],
      why: "An empty block, most often an empty `catch`, drops an error without a word; a comment inside the block says it is deliberate.",
    },
    "no-empty-character-class": {
      on: ["base"],
      why: "`[]` in a regular expression matches nothing, so the expression can never match.",
    },
    "no-empty-function": {
      off: "A no-op callback (`() => {}`) is the idiomatic default for a handler, 593 findings in effect alone.",
    },
    "no-empty-pattern": {
      on: ["base"],
      why: "`const {} = x` binds nothing and is usually a destructuring left unfinished.",
      options: {
        allowObjectPatternsAsParameters: {
          value: true,
          why: "Vitest reads a fixture's first parameter to decide which fixtures to build, so a test that needs none must write `({}, use)`.",
        },
      },
    },
    "no-empty-static-block": {
      on: ["base"],
      why: "An empty `static {}` block is leftover code.",
    },
    "no-eq-null": {
      off: "`eqeqeq` already allows `== null` on purpose, the idiom for null or undefined.",
    },
    "no-eval": {
      on: ["base"],
      why: "`eval` runs a string as code with the caller's scope, the root of code injection.",
    },
    "no-ex-assign": {
      on: ["base"],
      why: "Assigning to the caught error replaces it, so the original failure is lost.",
    },
    "no-extend-native": {
      on: ["base"],
      why: "Adding to a built-in prototype changes every object in the process and breaks `for...in` everywhere.",
    },
    "no-extra-bind": {
      on: ["base"],
      why: "`bind` on a function that never reads `this` allocates a new function for nothing and suggests `this` matters.",
    },
    "no-extra-boolean-cast": {
      on: ["base"],
      why: "`!!x` inside a condition is already a boolean test; the cast hides whether a value or a flag is meant. Its fix is safe.",
    },
    "no-extra-label": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-fallthrough": {
      off: "TypeScript reports it as TS7029 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-func-assign": {
      off: "TypeScript reports it as TS2630 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-global-assign": {
      on: ["base"],
      why: "Assigning to a global such as `undefined` or `window` changes it for every module; TypeScript reports only `undefined` (TS2539).",
    },
    "no-implicit-coercion": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-implicit-globals": {
      off: "Every file is an ES module, so a top-level declaration is never a global.",
    },
    "no-implied-eval": {
      off: "`typescript/no-implied-eval` reports the same string timers with types, so this one would report them a second time.",
    },
    "no-import-assign": {
      off: "TypeScript reports it as TS2632 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-inline-comments": {
      off: "A rule about comment wording moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "no-inner-declarations": {
      off: "A function declared in a block is block-scoped in strict code, which every module is.",
    },
    "no-invalid-regexp": {
      on: ["base"],
      why: "A `RegExp` built from an invalid pattern throws at run time; TypeScript checks only regular expression literals (TS1506).",
    },
    "no-irregular-whitespace": {
      on: ["base"],
      why: "A no-break or zero-width space in code looks like a space but is not one, and hides in strings and identifiers.",
      options: {
        skipStrings: {
          value: false,
          why: "Inspect string literals so invisible whitespace cannot hide in user-facing or security-sensitive strings.",
        },
        skipTemplates: {
          value: false,
          why: "Inspect template literals alongside string literals so invisible whitespace cannot hide there either.",
        },
      },
    },
    "no-iterator": {
      on: ["base"],
      why: "`__iterator__` is a dead SpiderMonkey extension; `Symbol.iterator` is the protocol.",
    },
    "no-label-var": {
      off: "A label that shares a variable's name changes nothing at run time.",
    },
    "no-labels": {
      off: "A labelled `break` is the plain way to leave nested loops.",
    },
    "no-lone-blocks": {
      off: "A bare block scopes a `const` in a test or a long function on purpose.",
    },
    "no-lonely-if": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-loop-func": {
      off: "A closure in a loop captures a fresh binding per iteration with `let` and `const`; the bug needs `var`, which `no-var` removes.",
    },
    "no-loss-of-precision": {
      on: ["base"],
      why: "A number literal past what a double holds is silently rounded, so `9007199254740993` is a different number at run time.",
    },
    "no-magic-numbers": {
      off: "Its fix names every number, nearly 98,000 findings in the survey, and a constant named `TWO` explains nothing.",
    },
    "no-misleading-character-class": {
      on: ["base"],
      why: "A character class with a combined emoji or accented letter matches its parts one by one, not the character.",
    },
    "no-multi-assign": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-multi-str": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-negated-condition": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-nested-ternary": {
      off: "The formatter breaks a nested conditional over lines, one branch per line; the shape is taste.",
    },
    "no-new": {
      off: "Its fix stores the instance in a variable nobody reads, which `no-unused-vars` then reports.",
    },
    "no-new-func": {
      off: "`typescript/no-implied-eval` reports `new Function()` and `Function()` with types, so this one would report them a second time.",
    },
    "no-new-native-nonconstructor": {
      off: "TypeScript reports it as TS7009 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-new-wrappers": {
      on: ["base"],
      why: '`new String("a")` is an object, so it is truthy when empty and unequal to `"a"`; TypeScript does not report it.',
    },
    "no-nonoctal-decimal-escape": {
      on: ["base"],
      why: '`"\\8"` and `"\\9"` are legacy escapes that read as digits; they are a typo for `"\\\\8"` or a different character.',
    },
    "no-obj-calls": {
      off: "TypeScript reports it as TS2349 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-object-constructor": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-param-reassign": {
      off: "Reassigning a parameter changes only the local binding, which is taste; mutation through it is what `readonly` types catch.",
    },
    "no-plusplus": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-promise-executor-return": {
      off: "Nearly every finding is `new Promise((r) => setTimeout(r, ms))`, whose returned timer id is harmless; the real bug, returning instead of resolving, leaves the promise pending and the first test that awaits it fails.",
    },
    "no-proto": {
      on: ["base"],
      why: "`__proto__` reads and writes the prototype through a property, the path of prototype pollution; `Object.getPrototypeOf` and `Object.setPrototypeOf` are the API.",
    },
    "no-prototype-builtins": {
      on: ["base"],
      why: "`obj.hasOwnProperty(key)` throws on an object made with `Object.create(null)` and lies on one that defines its own `hasOwnProperty`.",
    },
    "no-redeclare": {
      off: "TypeScript reports it as TS2451 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-regex-spaces": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-restricted-exports": {
      off: "Export hygiene is enforced by `knip` (unused exports) and `tsconfig/library.json` (`isolatedDeclarations`); banning specific export names is project-specific.",
    },
    "no-restricted-globals": {
      on: ["base"],
      why: "It carries the bans of the kit's layers and picks; the message of each ban names what to use.",
    },
    "no-restricted-imports": {
      on: ["base"],
      why: "It carries the bans of the kit's layers and picks; the message of each ban names what to use.",
    },
    "no-restricted-properties": {
      on: ["base"],
      why: "It carries the bans of the kit's layers and picks; the message of each ban names what to use.",
    },
    "no-return-assign": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-script-url": {
      on: ["base"],
      why: "A `javascript:` URL runs its text as code when followed, the shape of a cross-site scripting hole.",
      prodOnly: true,
    },
    "no-self-assign": {
      on: ["base"],
      why: "`x = x` does nothing and is usually a typo for another name.",
    },
    "no-self-compare": {
      on: ["base"],
      why: "`x !== x` is a hidden NaN test, and anything else compared to itself is a typo; `Number.isNaN(x)` says what it means.",
    },
    "no-sequences": {
      on: ["base"],
      why: "The comma operator evaluates and drops its left side, so `if (a, b)` tests only `b`.",
    },
    "no-setter-return": {
      off: "TypeScript reports it as TS2408 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-shadow": {
      off: "Nearly every finding is an inner `error` or `result` that reuses a name on purpose; its fix renames it to `error2`, which reads worse.",
    },
    "no-shadow-restricted-names": {
      on: ["base"],
      why: "A binding named `undefined`, `NaN` or `Infinity` changes what the name means in that scope.",
    },
    "no-sparse-arrays": {
      on: ["base"],
      why: "`[1, , 3]` has a hole that `map` and `forEach` skip; it is almost always a doubled comma.",
    },
    "no-template-curly-in-string": {
      on: ["base"],
      why: '`"Hello ${name}"` in plain quotes prints the placeholder; backticks were meant.',
    },
    "no-ternary": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-this-before-super": {
      off: "TypeScript reports it as TS17009 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-throw-literal": {
      off: "`typescript/only-throw-error` reports every non-Error throw this rule does, and more, using types.",
    },
    "no-unassigned-vars": {
      off: "TypeScript reports it as TS2454 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-undef": {
      off: "TypeScript reports it as TS2304 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-undefined": {
      off: "`undefined` is the value of a missing optional property under `exactOptionalPropertyTypes`, and the rule bans naming it.",
    },
    "no-underscore-dangle": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-unexpected-multiline": {
      on: ["base"],
      why: "A line that starts with `(`, `[` or a template continues the line above, so `a\\n(b)` calls `a`.",
    },
    "no-unmodified-loop-condition": {
      on: ["base"],
      why: "A loop whose condition reads only variables the body never changes runs forever or never.",
    },
    "no-unneeded-ternary": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-unreachable": {
      off: "TypeScript reports it as TS7027 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-unreachable-loop": {
      on: ["base"],
      why: "A loop whose body always exits on the first pass is an `if` written as a loop, usually a misplaced `return`. Nursery in oxlint 1.100.0; each upgrade rechecks its findings.",
    },
    "no-unsafe-finally": {
      on: ["base"],
      why: "A `return` or `throw` in `finally` replaces the error or value of the `try`, so the original failure is lost.",
    },
    "no-unsafe-negation": {
      off: "TypeScript reports it as TS2322 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-unsafe-optional-chaining": {
      off: "TypeScript reports it as TS2722 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-unused-expressions": {
      on: ["base"],
      why: "An expression whose value is dropped, such as `a && b` or a bare `x.y`, is a missing call or assignment.",
      options: {
        allowTaggedTemplates: {
          value: false,
          why: "A tagged template's result is dropped like any other value.",
        },
      },
    },
    "no-unused-labels": {
      off: "TypeScript reports it as TS7028 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-unused-private-class-members": {
      on: ["base"],
      why: "A private member nothing reads is dead code; TypeScript reports it only under `noUnusedLocals`, which the kit leaves to `no-unused-vars`.",
    },
    "no-unused-vars": {
      on: ["base"],
      why: "An unused variable, import or parameter is dead code or a value someone forgot to use; it owns what TypeScript's `noUnusedLocals` would report.",
      options: {
        args: {
          value: "after-used",
          why: "A callback keeps the parameters before the last one it reads, because the caller passes them by position.",
        },
        argsIgnorePattern: {
          value: "^_",
          why: "A parameter a contract requires but the body does not read is named with a leading underscore.",
        },
        varsIgnorePattern: {
          value: "^_",
          why: "The same leading underscore marks a deliberately unused binding.",
        },
        caughtErrors: {
          value: "all",
          why: "A caught error that is never read was dropped; `catch {}` says that on purpose.",
        },
        ignoreRestSiblings: {
          value: true,
          why: "`const { secret, ...rest } = row` is how an object drops a key without mutating it.",
        },
      },
    },
    "no-use-before-define": {
      off: "TypeScript reports a `let`, `const` or class read before its declaration (TS2448, TS2449); a function declaration may be called before it on purpose.",
    },
    "no-useless-assignment": {
      on: ["base"],
      why: "A value assigned and overwritten before anyone reads it is dead code or a lost result. Nursery in oxlint 1.100.0; each upgrade rechecks its findings.",
    },
    "no-useless-backreference": {
      on: ["base"],
      why: "A backreference to a group that cannot have matched yet always matches the empty string.",
    },
    "no-useless-call": {
      on: ["base"],
      why: "`fn.call(undefined, a)` is `fn(a)` with an extra step that hides the call's type check.",
    },
    "no-useless-catch": {
      on: ["base"],
      why: "A `catch` that only rethrows adds a frame and nothing else.",
    },
    "no-useless-computed-key": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-useless-concat": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-useless-constructor": {
      on: ["base"],
      why: "A constructor that only calls `super` with the same arguments is dead code.",
    },
    "no-useless-escape": {
      on: ["base"],
      why: 'A needless backslash usually means a regular expression written in a string, where `"\\d"` is just `d`.',
    },
    "no-useless-rename": {
      on: ["base"],
      why: "`import { a as a }` renames to the same name; its fix is safe.",
    },
    "no-useless-return": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-var": {
      on: ["base"],
      why: "`var` is function-scoped and hoisted, so a closure in a loop shares one binding; `let` and `const` are block-scoped.",
    },
    "no-void": {
      off: "`void promise` is the marked escape `typescript/no-floating-promises` accepts for a promise left running on purpose.",
    },
    "no-warning-comments": {
      off: "A ban on TODO comments gets them deleted or reworded, and the note is lost; unfinished work is a review finding.",
    },
    "no-with": {
      off: "TypeScript reports it as TS1101 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "object-shorthand": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "one-var": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "operator-assignment": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-arrow-callback": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-const": {
      on: ["base"],
      why: "`let` says a value changes; a `let` never reassigned misleads every reader, and its fix is safe.",
    },
    "prefer-destructuring": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-exponentiation-operator": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-named-capture-group": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-numeric-literals": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-object-has-own": {
      on: ["base"],
      why: "`Object.hasOwn` works on objects without a prototype, where `Object.prototype.hasOwnProperty.call` is the long way to the same answer; its fix is safe.",
    },
    "prefer-object-spread": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-promise-reject-errors": {
      off: "`typescript/prefer-promise-reject-errors` reports the same rejections using types.",
    },
    "prefer-regex-literals": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-rest-params": {
      on: ["base"],
      why: "`arguments` indexes to `any` in TypeScript, so every read escapes the type check; rest parameters are typed.",
    },
    "prefer-spread": {
      off: "`strictBindCallApply` already types `fn.apply(this, args)`, so the rewrite is taste.",
    },
    "prefer-template": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "preserve-caught-error": {
      on: ["base"],
      why: "An error thrown from a `catch` without `{ cause }` drops the original stack, the one clue to the real failure.",
    },
    radix: {
      off: "Since ES5 `parseInt` reads decimal unless the text starts with `0x`, and adding `10` changes exactly that case.",
    },
    "require-await": {
      off: "An `async` function without an `await` can implement a promise-returning interface, and dropping `async` makes a synchronous throw escape instead of rejecting; the typed rule is off for the same reason.",
    },
    "require-unicode-regexp": {
      off: "Adding the `u` flag changes what an expression means: `\\-` and other escapes become syntax errors.",
    },
    "require-yield": {
      off: "`Effect.gen(function* () { return x })` is valid Effect code, and the generator needs no `yield` to be correct.",
    },
    "sort-imports": {
      off: "Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines.",
    },
    "sort-keys": {
      off: "Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines.",
    },
    "sort-vars": {
      off: "Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines.",
    },
    "symbol-description": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "unicode-bom": {
      off: "A byte order mark changes nothing for Node, Workers or a bundler.",
    },
    "use-isnan": {
      off: "TypeScript reports it as TS2845 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "valid-typeof": {
      off: "TypeScript reports it as TS2367 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "vars-on-top": {
      off: "`no-var` removes `var`, the only declaration this rule is about.",
    },
    yoda: {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
  },
  import: {
    "consistent-type-specifier-style": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    default: {
      off: "TypeScript reports it as TS1192 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    export: {
      off: "TypeScript reports it as TS2323 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "exports-last": {
      off: "Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines.",
    },
    extensions: {
      off: "Under `module: nodenext` TypeScript requires the extension (TS2835), and under bundler resolution none is needed.",
    },
    first: {
      off: "Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines.",
    },
    "group-exports": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "max-dependencies": {
      off: "The kit keeps one size limit, `complexity`, and never caps a file.",
    },
    named: {
      off: "TypeScript reports it as TS2305 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    namespace: {
      off: "TypeScript reports it as TS2339 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "newline-after-import": {
      off: "Blank lines belong to oxfmt.",
    },
    "no-absolute-path": {
      on: ["base"],
      why: "An import by absolute path resolves only on the machine that wrote it.",
    },
    "no-amd": {
      off: "`define` is not declared in an ES module, so TypeScript reports it (TS2304).",
    },
    "no-anonymous-default-export": {
      off: "A Workers entry point (`export default { fetch }`) and every tool's config file (`vitest.config.ts`) export a default by contract.",
    },
    "no-commonjs": {
      on: ["base"],
      why: "`require` and `module.exports` in an ES module fail at run time, and `@types/node` declares both, so TypeScript accepts them.",
    },
    "no-cycle": {
      on: ["base"],
      why: "An import cycle hands one module the other's bindings before they are initialised, a TDZ error that depends on which file loads first.",
      options: {
        ignoreTypes: {
          value: true,
          why: "A type-only import is erased (`verbatimModuleSyntax`), so a cycle through one never runs.",
        },
      },
    },
    "no-default-export": {
      off: "A Workers entry point (`export default { fetch }`) and every tool's config file (`vitest.config.ts`) export a default by contract.",
    },
    "no-duplicates": {
      off: "Two imports of one module bind the same module once; this is taste, and oxfmt's `sortImports` keeps them side by side.",
    },
    "no-dynamic-require": {
      off: "`import/no-commonjs` refuses `require` itself.",
    },
    "no-empty-named-blocks": {
      on: ["base"],
      why: '`import {} from "x"` is a side-effect import written by mistake or a list emptied by a refactor; its fix is safe.',
    },
    "no-mutable-exports": {
      on: ["base"],
      why: "An exported `let` is a live binding, so a later assignment changes the value under every importer.",
    },
    "no-named-as-default": {
      on: ["base"],
      why: "A default import named after a named export of the same module usually meant the named one.",
    },
    "no-named-as-default-member": {
      on: ["base"],
      why: "Reading a named export through the default import (`pkg.helper`) works only by accident of how the module was compiled.",
    },
    "no-named-default": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-named-export": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-namespace": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-nodejs-modules": {
      off: "The runtime layers ban what a runtime lacks; Workers runs many `node:` modules under `nodejs_compat`.",
    },
    "no-relative-parent-imports": {
      off: "Module boundaries are a project's own decision; the rule bans every `../`, 5,102 findings in effect.",
    },
    "no-self-import": {
      on: ["base"],
      why: "A module that imports itself gets its own bindings before they are initialised.",
    },
    "no-unassigned-import": {
      off: "A bare import runs a module for its effect on purpose (a polyfill, instrumentation), and `noUncheckedSideEffectImports` makes TypeScript check that it resolves.",
    },
    "no-webpack-loader-syntax": {
      off: "The kit has no webpack, and a `loader!path` specifier fails to resolve (TS2307).",
    },
    "prefer-default-export": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    unambiguous: {
      off: "The kit's `moduleDetection: force` makes every file a module.",
    },
  },
  jest: {
    "consistent-test-it": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "expect-expect": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "max-expects": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "max-nested-describe": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-alias-methods": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-commented-out-tests": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-conditional-expect": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-conditional-in-test": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-confusing-set-timeout": {
      off: "It reads `jest.setTimeout`, which Vitest does not have.",
    },
    "no-deprecated-functions": {
      off: "It reports Jest APIs Jest removed; Vitest has its own.",
    },
    "no-disabled-tests": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-done-callback": {
      off: "Vitest has no `done` callback; a test that takes one fails with a message saying to return a promise.",
    },
    "no-duplicate-hooks": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-export": {
      off: "A test file that exports is imported elsewhere and runs its tests twice, but Vitest collects only files its `include` names, so the rule adds little; no vitest rule exists to own it.",
    },
    "no-focused-tests": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-hooks": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-identical-title": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-interpolation-in-snapshots": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-jasmine-globals": {
      off: "It reads Jasmine globals, which Vitest does not have.",
    },
    "no-large-snapshots": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-mocks-import": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-restricted-jest-methods": {
      off: "It reads `jest.*`, and the kit runs Vitest; the kit names no test method to refuse, so a project adds its own list to Vitest's rule.",
    },
    "no-restricted-matchers": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-standalone-expect": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-test-prefixes": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-test-return-statement": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-unneeded-async-expect-function": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "no-untyped-mock-factory": {
      off: "It reads `jest.mock`; Vitest types `vi.mock` factories.",
    },
    "padding-around-after-all-blocks": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "padding-around-after-each-blocks": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "padding-around-all": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "padding-around-before-all-blocks": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "padding-around-before-each-blocks": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "padding-around-describe-blocks": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "padding-around-expect-groups": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "padding-around-test-blocks": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-called-with": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-comparison-matcher": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-each": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-ending-with-an-expect": {
      off: "A test whose last line acts and whose check is earlier is fine, and the rule also wants every helper call to end in `expect`, 9,800 findings in the survey.",
    },
    "prefer-equality-matcher": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-expect-assertions": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-expect-resolves": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-hooks-in-order": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-hooks-on-top": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-importing-jest-globals": {
      off: "It wants imports from `@jest/globals`; the kit imports from `vitest`, and TypeScript reports an undeclared `test` since `types` is `[]`.",
    },
    "prefer-jest-mocked": {
      off: "It wants `jest.mocked`; Vitest has `vi.mocked`, and the type-aware rules already refuse an untyped mock.",
    },
    "prefer-lowercase-title": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-mock-promise-shorthand": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-mock-return-shorthand": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-snapshot-hint": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-spy-on": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-strict-equal": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-to-be": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-to-contain": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-to-have-been-called": {
      off: "It wants `toHaveBeenCalled()` over `toHaveBeenCalledTimes(...)` checks; the vitest plugin decides matcher style.",
    },
    "prefer-to-have-been-called-times": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-to-have-length": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "prefer-todo": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "require-hook": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "require-to-throw-message": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "require-top-level-describe": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "valid-describe-callback": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "valid-expect": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "valid-expect-in-promise": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
    "valid-title": {
      off: "The kit runs Vitest; `docs/tools/vitest.md` has the decision for the same rule.",
    },
  },
  jsdoc: {
    "check-access": {
      off: "A rule about doc-comment content moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "check-property-names": {
      off: "A rule about doc-comment content moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "check-tag-names": {
      off: "Effect and TypeDoc define their own tags (`@since`, `@category`), 29,740 findings in effect alone.",
    },
    "empty-tags": {
      off: "A rule about doc-comment content moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "implements-on-classes": {
      off: "A rule about doc-comment content moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "no-bad-blocks": {
      off: "A rule about doc-comment content moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "no-blank-blocks": {
      off: "A rule about doc-comment content moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "no-defaults": {
      off: "TypeScript types the code; a JSDoc type repeats it and drifts from it.",
    },
    "require-asterisk-prefix": {
      off: "Comment layout belongs to the author and oxfmt.",
    },
    "require-hyphen-before-param-description": {
      off: "A rule about doc-comment content moves an explanation somewhere worse or deletes it; the kit has no comment rules.",
    },
    "require-param": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-param-description": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-param-name": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-param-type": {
      off: "TypeScript types the code; a JSDoc type repeats it and drifts from it.",
    },
    "require-property": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-property-description": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-property-name": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-property-type": {
      off: "TypeScript types the code; a JSDoc type repeats it and drifts from it.",
    },
    "require-returns": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-returns-description": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-returns-type": {
      off: "TypeScript types the code; a JSDoc type repeats it and drifts from it.",
    },
    "require-template-description": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-throws-description": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-throws-type": {
      off: "TypeScript types the code; a JSDoc type repeats it and drifts from it.",
    },
    "require-yields": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-yields-description": {
      off: "Requiring a tag fills files with comments that repeat the signature, the comment rule the kit refuses.",
    },
    "require-yields-type": {
      off: "TypeScript types the code; a JSDoc type repeats it and drifts from it.",
    },
  },
  jsx_a11y: {
    "alt-text": {
      on: ["react"],
      why: "An image, area or input of type image without alt text is announced as its file name or not at all (WCAG 1.1.1).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/alt_text.rs",
    },
    "anchor-ambiguous-text": {
      off: 'It matches a fixed English word list ("click here", "learn more"), so it misses every other language, and WCAG 2.4.4 accepts link text whose purpose comes from its context.',
    },
    "anchor-has-content": {
      on: ["react"],
      why: 'A link with no accessible content is announced as "link" with nothing to say where it goes (WCAG 2.4.4).',
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/anchor_has_content.rs",
    },
    "anchor-is-valid": {
      on: ["react"],
      why: 'An <a> without a real href, or with href="#" and an onClick, is not a link to the keyboard or to assistive technology; a button is the element for an action.',
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/anchor_is_valid.rs",
    },
    "aria-activedescendant-has-tabindex": {
      on: ["react"],
      why: "An element with aria-activedescendant that cannot take focus never gets keyboard input, so the active item it points to cannot be reached.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/aria_activedescendant_has_tabindex.rs",
    },
    "aria-props": {
      on: ["react"],
      why: "A misspelled aria-* attribute passes tsc, which allows any hyphenated name, and assistive technology ignores it.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/aria_props.rs",
    },
    "aria-proptypes": {
      on: ["react"],
      why: "An ARIA attribute with a value outside its allowed tokens is ignored or misread by assistive technology, and @types/react types several of them as plain strings.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/aria_proptypes.rs",
    },
    "aria-role": {
      on: ["react"],
      why: "React types role as any string, so a misspelled or abstract role passes tsc and assistive technology falls back to no role (WCAG 4.1.2).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/aria_role.rs",
    },
    "aria-unsupported-elements": {
      on: ["react"],
      why: "ARIA on elements that are never rendered, such as meta, script or style, does nothing and hides a mistake.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/aria_unsupported_elements.rs",
    },
    "autocomplete-valid": {
      on: ["react"],
      why: "React types autoComplete as any string, so a misspelled token passes tsc and the browser cannot fill the field (WCAG 1.3.5).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/autocomplete_valid.rs",
    },
    "click-events-have-key-events": {
      on: ["react"],
      why: "A non-interactive element with onClick and no key handler cannot be used from the keyboard (WCAG 2.1.1).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/click_events_have_key_events.rs",
    },
    "control-has-associated-label": {
      off: 'On five public React apps 122 of its 221 findings were elements passed as a render prop (render={<a href="#" />}), which get their text from the component, and it missed text inside nested components; the aria-label its message asks for would override the visible text (WCAG 2.5.3).',
    },
    "heading-has-content": {
      on: ["react"],
      why: "An empty heading is announced as a heading with no text and breaks navigation by headings (WCAG 2.4.6).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/heading_has_content.rs",
    },
    "html-has-lang": {
      on: ["react"],
      why: "Without lang on <html>, a screen reader reads the page in the user's default language, whatever the page is in (WCAG 3.1.1); a TanStack Start root route renders <html> in JSX.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/html_has_lang.rs",
    },
    "iframe-has-title": {
      on: ["react"],
      why: "A screen reader announces an iframe by its title, so an untitled frame cannot be told apart from others (WCAG 4.1.2).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/iframe_has_title.rs",
    },
    "img-redundant-alt": {
      off: 'It reports credits such as alt="Photo by <author> on Unsplash" (found on a public React app), where dropping the word breaks the sentence, and the gain is one repeated word.',
    },
    "interactive-supports-focus": {
      on: ["react"],
      why: "An element with an interactive role and a click or key handler that cannot take focus cannot be reached with the keyboard (WCAG 2.1.1).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/interactive_supports_focus.rs",
    },
    "label-has-associated-control": {
      on: ["react"],
      why: "A label tied to no control, through nesting or htmlFor, names nothing, and clicking it does not focus the field (WCAG 1.3.1).",
      options: {
        depth: {
          value: 25,
          why: "The default depth of 2 missed the text in <label><div><span>{text}</span></div><input /></label> on a public React app and asked for an aria-label the label already has; 25 is the rule's cap (label_has_associated_control.rs line 148).",
        },
      },
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/label_has_associated_control.rs",
    },
    lang: {
      on: ["react"],
      why: "A lang value that is not a BCP 47 tag is ignored, so the screen reader falls back to the user's default language (WCAG 3.1.1).",
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/lang.rs",
    },
    "media-has-caption": {
      on: ["react"],
      why: "Audio or video without a captions track shuts out deaf users (WCAG 1.2.2); muted video is exempt, so a decorative loop does not trip it.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/media_has_caption.rs",
    },
    "mouse-events-have-key-events": {
      on: ["react"],
      why: "Content shown on mouseover with no focus handler never appears for keyboard users (WCAG 2.1.1).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/mouse_events_have_key_events.rs",
    },
    "no-access-key": {
      on: ["react"],
      why: "`accessKey` shortcuts collide with screen reader and browser shortcuts, and differ by browser.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/no_access_key.rs",
    },
    "no-aria-hidden-on-focusable": {
      on: ["react"],
      why: 'A focusable element with aria-hidden="true" takes keyboard focus but is silent to a screen reader, which then announces nothing.',
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/no_aria_hidden_on_focusable.rs",
    },
    "no-autofocus": {
      on: ["react"],
      why: "`autoFocus` moves focus without user input and skips a screen reader past the content before it; dialogs and popovers are exempt.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/no_autofocus.rs",
    },
    "no-distracting-elements": {
      on: ["react"],
      why: "`<marquee>` and `<blink>` move or flash content the user cannot pause (WCAG 2.2.2), and browsers have dropped blink.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/no_distracting_elements.rs",
    },
    "no-interactive-element-to-noninteractive-role": {
      on: ["react"],
      why: "A non-interactive role on a button, link or input hides the control from assistive technology while it still works by mouse.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/no_interactive_element_to_noninteractive_role.rs",
    },
    "no-noninteractive-element-interactions": {
      off: "On public React apps it reported an onKeyDown on <form> that cancels on Escape and an onClick on an input group that focuses its input, both correct; no-static-element-interactions and click-events-have-key-events cover clicks on divs and spans.",
    },
    "no-noninteractive-element-to-interactive-role": {
      on: ["react"],
      why: "An interactive role on content such as <li> or <h2> promises keyboard behavior the element does not have; use the real control.",
      options: {
        ul: {
          value: ["listbox", "menu", "menubar", "radiogroup", "tablist", "tree", "treegrid"],
          why: "The defaults plus listbox, which the WAI-ARIA Authoring Practices listbox example puts on a <ul> (https://www.w3.org/WAI/ARIA/apg/patterns/listbox/examples/listbox-scrollable/).",
        },
        ol: {
          value: ["listbox", "menu", "menubar", "radiogroup", "tablist", "tree", "treegrid"],
          why: "An ordered list takes the same composite roles as <ul>.",
        },
        li: {
          value: ["menuitem", "menuitemcheckbox", "menuitemradio", "option", "row", "tab", "treeitem"],
          why: "The defaults plus option, which the Authoring Practices listbox example puts on each <li>.",
        },
        fieldset: {
          value: ["radiogroup", "presentation"],
          why: "The rule's default for <fieldset>, kept because a list replaces the whole map.",
        },
      },
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/no_noninteractive_element_to_interactive_role.rs",
    },
    "no-noninteractive-tabindex": {
      off: "Its fix removes tabIndex={0} from scrolling regions such as <pre> code blocks, which keyboard users need to scroll them (axe-core 4.14.1 rule scrollable-region-focusable, WCAG 2.1.1), and from articles in an ARIA feed, which the feed pattern makes focusable.",
    },
    "no-redundant-roles": {
      on: ["react"],
      why: 'A role that the element has anyway, as in <button role="button">, says nothing and hides which roles in the code do.',
      options: {
        ul: {
          value: ["list"],
          why: "Safari's VoiceOver drops the list when CSS sets list-style none, and this role brings it back (WebKit bug 170179).",
        },
        ol: { value: ["list"], why: "Safari drops an ordered list the same way." },
        li: { value: ["listitem"], why: "The items of such a list lose their role with it." },
      },
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/no_redundant_roles.rs",
    },
    "no-static-element-interactions": {
      on: ["react"],
      why: "A <div> or <span> with a click handler and no role is invisible to assistive technology as a control (WCAG 4.1.2).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/no_static_element_interactions.rs",
    },
    "prefer-tag-over-role": {
      off: 'It asks for <output> in place of every role="status" live region and <section> for every role="region" (oxlint 1.100.0 on a probe file), rewrites that change no behavior for the user.',
    },
    "role-has-required-aria-props": {
      on: ["react"],
      why: "A role without its required state, such as checkbox without aria-checked, is announced with no state (WCAG 4.1.2).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/role_has_required_aria_props.rs",
    },
    "role-supports-aria-props": {
      on: ["react"],
      why: "An ARIA attribute the element's role does not support is ignored, so the state it was meant to convey is lost.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/role_supports_aria_props.rs",
    },
    scope: {
      on: ["react"],
      why: "`scope` on anything but <th> misleads screen readers about which cells a header covers.",
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/scope.rs",
    },
    "tabindex-no-positive": {
      on: ["react"],
      why: "A positive tabIndex moves the element ahead of the page's order, so keyboard focus jumps around the page (WCAG 2.4.3).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/jsx_a11y/tabindex_no_positive.rs",
    },
  },
  nextjs: {
    "google-font-display": {
      off: "A speed hint for a hand-written Google Fonts `<link>`; `next/font` self-hosts fonts, and a missing `display` value is not a bug.",
    },
    "google-font-preconnect": {
      off: "A speed hint for a hand-written Google Fonts `<link>`; `next/font` self-hosts fonts, so there is no origin to preconnect to.",
    },
    "inline-script-id": {
      on: ["nextjs"],
      why: 'Next\'s scripts guide: "An `id` property must be assigned for inline scripts in order for Next.js to track and optimize the script."',
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/nextjs/inline_script_id.rs",
    },
    "next-script-for-ga": {
      off: "A speed hint to load Google Analytics through `next/script` or `@next/third-parties`; an inline tag still records the visit.",
    },
    "no-assign-module-variable": {
      on: ["nextjs"],
      why: "Next's bundlers reserve `module`; Next's message says assigning it is highly likely to cause errors, and renaming the variable is always safe. `eslint-config-next` sets it to error.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/nextjs/no_assign_module_variable.rs",
    },
    "no-async-client-component": {
      on: ["nextjs"],
      why: 'React does not support async Client Components, so Next\'s message says an `async` component in a `"use client"` file "will cause an error"; TypeScript accepts it.',
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/nextjs/no_async_client_component.rs",
    },
    "no-before-interactive-script-outside-document": {
      off: "Pages Router only: the App Router places `beforeInteractive` scripts in the root layout, and the `nextjs-router` pick bans `next/document`.",
    },
    "no-css-tags": {
      off: 'A speed hint against `<link rel="stylesheet">`; the stylesheet still applies.',
    },
    "no-document-import-in-page": {
      off: "Pages Router only (`pages/_document`); the `nextjs-router` pick bans `next/document` everywhere.",
    },
    "no-duplicate-head": {
      off: "Pages Router only (`pages/_document`); the `nextjs-router` pick bans `next/document`.",
    },
    "no-head-element": {
      off: "Pages Router only: it checks `pages/`, and the App Router's root layout writes `<head>` on purpose.",
    },
    "no-head-import-in-document": {
      off: "Pages Router only (`pages/_document`); the `nextjs-head` pick bans `next/head`.",
    },
    "no-html-link-for-pages": {
      off: "Pages Router only: it reads the `pages/` folder, and an `<a>` to an internal page still navigates, with a full load.",
    },
    "no-img-element": {
      off: "A speed hint for `next/image`; `<img>` is right for SVGs, static exports and images the optimizer does not serve, and `coding-kit/require-image-dimensions` keeps the layout-shift check.",
    },
    "no-page-custom-font": {
      off: "Pages Router only (`pages/_document`), and a speed hint; `next/font` loads fonts in the App Router.",
    },
    "no-script-component-in-head": {
      off: "Pages Router only: it needs `next/head`, which the `nextjs-head` pick bans.",
    },
    "no-styled-jsx-in-document": {
      off: "Pages Router only (`pages/_document`); the `nextjs-router` pick bans `next/document`.",
    },
    "no-sync-scripts": {
      off: "A speed hint: a script without `async` or `defer` blocks rendering but runs correctly, and some (consent managers) must run before the page.",
    },
    "no-title-in-document-head": {
      off: "Pages Router only: it needs `Head` from `next/document`, which the `nextjs-router` pick bans.",
    },
    "no-typos": {
      off: "Pages Router only: it checks the names of `getStaticProps`, `getStaticPaths` and `getServerSideProps` exports under `pages/`, which the App Router does not call.",
    },
    "no-unwanted-polyfillio": {
      off: "It reports a Polyfill.io feature that Next already ships, a duplicate download, not the compromised domain itself.",
    },
  },
  node: {
    "callback-return": {
      off: "Node APIs have promise forms (`node:fs/promises`); its findings in the survey are callbacks that return on purpose.",
    },
    "exports-style": {
      off: "`import/no-commonjs` refuses CommonJS, the only code this rule reads.",
    },
    "global-require": {
      off: "`import/no-commonjs` refuses CommonJS, the only code this rule reads.",
    },
    "handle-callback-err": {
      off: "Node APIs have promise forms, whose rejections `typescript/no-floating-promises` tracks.",
    },
    "no-exports-assign": {
      off: "`import/no-commonjs` refuses CommonJS, the only code this rule reads.",
    },
    "no-mixed-requires": {
      off: "`import/no-commonjs` refuses CommonJS, the only code this rule reads.",
    },
    "no-new-require": {
      off: "`import/no-commonjs` refuses CommonJS, the only code this rule reads.",
    },
    "no-path-concat": {
      on: ["node", "bun"],
      why: '`dirname + "/file"` breaks on Windows and on a trailing slash; `path.join(import.meta.dirname, "file")` does not.',
    },
    "no-process-env": {
      off: "Superseded by coding-kit/env-only-in-config, which covers process.env, Bun.env, Deno.env, and import.meta.env with one owner per finding.",
    },
    "no-sync": {
      off: "A command-line tool and a service's start-up read files synchronously on purpose; the rule cannot tell them from a request path.",
    },
    "no-top-level-await": {
      off: "Every file is an ES module, where top-level `await` is part of the language.",
    },
  },
  oxc: {
    "approx-constant": {
      on: ["base"],
      why: "A hand-typed `3.14` or `2.718` is a less precise `Math.PI` or `Math.E`.",
    },
    "bad-array-method-on-arguments": {
      on: ["base"],
      why: "`arguments` is not an array, so `arguments.map` throws.",
    },
    "bad-bitwise-operator": {
      on: ["base"],
      why: "`a | b` in a condition is a mistyped `||` that coerces both sides to integers.",
    },
    "bad-char-at-comparison": {
      on: ["base"],
      why: '`s.charAt(0) === "ab"` compares one character to two and is always false.',
    },
    "bad-comparison-sequence": {
      on: ["base"],
      why: "`a < b < c` compares a boolean to `c`.",
    },
    "bad-match-all-arg": {
      on: ["base"],
      why: "`matchAll` with a regular expression lacking the `g` flag throws.",
    },
    "bad-min-max-func": {
      on: ["base"],
      why: "`Math.min(Math.max(x, lo), hi)` with the bounds swapped always returns one bound.",
    },
    "bad-object-literal-comparison": {
      on: ["base"],
      why: "`x === {}` compares identities and is always false.",
    },
    "bad-replace-all-arg": {
      on: ["base"],
      why: "`replaceAll` with a regular expression lacking the `g` flag throws.",
    },
    "branches-sharing-code": {
      off: "Code repeated at the start of both branches runs the same either way; hoisting it is taste.",
    },
    "const-comparisons": {
      on: ["base"],
      why: "A pair of comparisons that can never both hold (`x > 5 && x < 3`) is a dead branch.",
    },
    "double-comparisons": {
      on: ["base"],
      why: "`a === b || a > b` is `a >= b` written as a puzzle, often with a wrong operator.",
    },
    "erasing-op": {
      on: ["base"],
      why: "`x * 0` is always 0, so `x` is computed for nothing or a different operand was meant.",
    },
    "misrefactored-assign-op": {
      on: ["base"],
      why: "`a += a + b` adds `a` twice, a leftover from rewriting `a = a + b`.",
    },
    "missing-throw": {
      on: ["base"],
      why: "`new Error(...)` as a statement builds an error and drops it; `throw` was meant.",
    },
    "no-accumulating-spread": {
      on: ["base"],
      why: "Spreading the accumulator in every `reduce` step copies it each time, quadratic in the input.",
    },
    "no-async-await": {
      off: "The kit writes async code with `async` and `await`.",
    },
    "no-async-endpoint-handlers": {
      off: "It targets Express, which the kit refuses; Hono's handlers are async by contract.",
    },
    "no-barrel-file": {
      off: "A package's entry point is a barrel by contract, and the rule cannot tell it from an internal one; `import/no-cycle` reports the cycles barrels cause.",
    },
    "no-const-enum": {
      off: "TypeScript reports it as TS1294 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-map-spread": {
      off: "Its fix mutates each element in place instead of copying it, trading a small cost for shared mutable state.",
    },
    "no-optional-chaining": {
      off: "The kit writes optional chaining where a value may be missing.",
    },
    "no-rest-spread-properties": {
      off: "The kit writes object spread and rest.",
    },
    "no-this-in-exported-function": {
      on: ["base"],
      why: "An exported function that reads `this` gets `undefined` when imported and called on its own.",
    },
    "number-arg-out-of-range": {
      on: ["base"],
      why: "`toString(37)` or `toFixed(101)` throws a RangeError.",
    },
    "only-used-in-recursion": {
      on: ["base"],
      why: "A parameter passed only to the recursive call does nothing.",
    },
    "uninvoked-array-callback": {
      on: ["base"],
      why: "`new Array(3).map(fn)` never calls `fn`, because the array has no elements, only holes.",
    },
  },
  promise: {
    "always-return": {
      off: "`promise/prefer-await-to-then` reports every `.then` chain, so this rule only reports its findings twice.",
    },
    "avoid-new": {
      off: "Wrapping a callback API needs `new Promise`.",
    },
    "catch-or-return": {
      off: "`typescript/no-floating-promises` reports an unhandled promise using types, including those this rule cannot see.",
    },
    "no-callback-in-promise": {
      on: ["base"],
      why: "A callback called inside `.then` runs again from `.catch` when the callback itself throws.",
    },
    "no-multiple-resolved": {
      on: ["base"],
      why: "A promise resolved twice keeps only the first value, so the second path's result is silently lost.",
    },
    "no-nesting": {
      off: "`promise/prefer-await-to-then` reports every `.then` chain, so this rule only reports its findings twice.",
    },
    "no-new-statics": {
      off: "TypeScript reports it as TS7009 under the kit's compiler options, so the rule only repeats the compiler.",
    },
    "no-promise-in-callback": {
      off: "Mixing callbacks and promises is taste here; the promise's rejection is still tracked by `typescript/no-floating-promises`.",
    },
    "no-return-in-finally": {
      on: ["base"],
      why: "A value returned from `.finally` is ignored, so the code reads as changing the result and does not. Nursery in oxlint 1.100.0; each upgrade rechecks its findings.",
    },
    "no-return-wrap": {
      off: "`promise/prefer-await-to-then` reports every `.then` chain, so this rule only reports its findings twice.",
    },
    "param-names": {
      off: "Naming the executor's parameters `resolve` and `reject` is taste.",
    },
    "prefer-await-to-callbacks": {
      off: "Event emitters and stream callbacks are callbacks by contract, 760 findings in the survey.",
    },
    "prefer-await-to-then": {
      on: ["base"],
      why: "With `await` an error lands in `try` and steps run in reading order; a `.then` callback that forgets to `return` breaks the chain silently.",
    },
    "prefer-catch": {
      off: "`promise/prefer-await-to-then` reports every `.then` chain, so this rule only reports its findings twice.",
    },
    "spec-only": {
      off: "TypeScript reports a non-standard promise static such as `Promise.done` (TS2339).",
    },
    "valid-params": {
      on: ["base"],
      why: "`Promise.resolve(a, b)` drops `b`, and `Promise.all()` with no array throws.",
    },
  },
  react: {
    "button-has-type": {
      on: ["react"],
      why: "A <button> without a type submits its enclosing form, so a button meant for a menu or a dialog sends the form.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/button_has_type.rs",
    },
    "capitalized-calls": {
      off: "It reports Effect Schema constructors such as Schema.Struct(...) called in a component (oxlint 1.100.0 on a probe file), and the Effect style allows Effect Schema; static-components covers the component-defined-in-render bug.",
    },
    "checked-requires-onchange-or-readonly": {
      on: ["react"],
      why: "A checkbox with checked and no onChange or readOnly cannot be toggled, and React logs that it rendered a read-only field.",
      source:
        "https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/react-dom/components/input.md?plain=1#L480",
    },
    "display-name": {
      off: "A missing displayName only changes the name React DevTools shows; it changes no behavior.",
    },
    "error-boundaries": {
      on: ["react"],
      why: "A try/catch around JSX never sees a child's render error, because the child renders later; only an error boundary catches it.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/error_boundaries.rs",
    },
    "exhaustive-deps": {
      on: ["react"],
      why: "A hook dependency list that misses a value it reads runs the effect or memo with a stale value from an earlier render.",
      source:
        "https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/eslint-plugin-react-hooks/index.md?plain=1#L23",
    },
    "exhaustive-effect-dependencies": {
      off: "`exhaustive-deps` reports the same missing effect dependencies and is in React's recommended preset; this compiler twin is in no preset.",
    },
    "forbid-component-props": {
      off: "It has no default list; a project bans its own props via override() in oxlint.config.ts.",
    },
    "forbid-dom-props": {
      on: ["react"],
      why: "An iframe's srcDoc renders a string as a whole HTML document, an XSS sink that no-danger does not see.",
      options: {
        forbid: {
          value: [
            {
              propName: "srcDoc",
              message: "srcDoc renders a string as HTML. Load the frame from a URL (src) on an origin you control.",
            },
          ],
          why: "`srcDoc` is the one DOM prop that takes a whole document as a string; the rule has no default list.",
        },
      },
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/forbid_dom_props.rs",
    },
    "forbid-elements": {
      off: "It has no default list; a project bans its own elements via override() in oxlint.config.ts.",
    },
    "forward-ref-uses-ref": {
      off: "The React layer bans importing forwardRef (React 19 passes ref as a prop), so no forwardRef call is left to check.",
    },
    "function-component-definition": {
      off: "Declaration, expression and arrow components behave the same; the form is taste.",
    },
    globals: {
      on: ["react"],
      why: "Writing to a module variable during render makes the output depend on how often React rendered, which Strict Mode and concurrent rendering change.",
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/globals.rs",
    },
    "hook-use-state": {
      off: "The names of a useState pair are taste.",
    },
    hooks: {
      off: "`rules-of-hooks` reports the same conditional and out-of-order hook calls; oxlint's own docs say upstream ships this one disabled for that overlap.",
    },
    "iframe-missing-sandbox": {
      on: ["react"],
      why: "An iframe without sandbox runs its page with every permission, and sandbox with both allow-scripts and allow-same-origin lets the framed page remove its own sandbox.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/iframe_missing_sandbox.rs",
    },
    immutability: {
      on: ["react"],
      why: "Mutating props, state or a hook's value in place skips React's change check, so the screen keeps showing the old value.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/immutability.rs",
    },
    "incompatible-library": {
      on: ["react"],
      why: "APIs such as TanStack Table's useReactTable expect a re-render on every change, so under React Compiler's memoization the screen stops updating.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/incompatible_library.rs",
    },
    invariant: {
      off: "It reports bugs inside the React Compiler port, not in the project's code, so the project cannot fix what it reports.",
    },
    "jsx-boolean-value": {
      off: "`flag` and `flag={true}` are the same prop; the form is taste.",
    },
    "jsx-curly-brace-presence": {
      off: '`a="x"` and `a={"x"}` are the same prop; the form is taste.',
    },
    "jsx-filename-extension": {
      off: "The type checker already refuses JSX in a .ts file, and the kit has no .jsx files.",
    },
    "jsx-fragments": {
      off: "`<></>` and `<Fragment>` render the same; the form is taste.",
    },
    "jsx-handler-names": {
      off: "Handler naming is taste.",
    },
    "jsx-key": {
      on: ["react"],
      why: "Without a key, React matches list items by position, so state and focus move to the wrong item when the list changes.",
      source:
        "https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/learn/rendering-lists.md?plain=1#L422",
    },
    "jsx-max-depth": {
      off: "A nesting cap pushes code into extra components without fixing a bug.",
    },
    "jsx-no-comment-textnodes": {
      on: ["react"],
      why: "JSX text that starts with // or /* renders on the page as text instead of being a comment.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/jsx_no_comment_textnodes.rs",
    },
    "jsx-no-constructed-context-values": {
      off: "React Compiler memoizes an object literal passed as a context value (compiled with oxc-transform-react 0.164.0), so it keeps its identity between renders.",
    },
    "jsx-no-duplicate-props": {
      off: 'The type checker owns it (TS17001, "JSX elements cannot have multiple attributes with the same name").',
    },
    "jsx-no-literals": {
      off: "It asks for a translation call around every string, which only an app with i18n wants.",
    },
    "jsx-no-script-url": {
      on: ["react"],
      why: 'A "javascript:" URL is an XSS sink, and React 19 blocks it at runtime, so the link never works.',
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/jsx_no_script_url.rs",
    },
    "jsx-no-target-blank": {
      off: 'The HTML standard makes target="_blank" imply noopener unless rel says opener, and the default referrer policy sends only the origin, so the missing rel it reports leaks nothing today (html.spec.whatwg.org/multipage/links.html, "get an element\'s noopener").',
    },
    "jsx-no-undef": {
      off: 'The type checker owns it (TS2304, "Cannot find name").',
    },
    "jsx-no-useless-fragment": {
      off: "A fragment around one child renders the same DOM; removing it is taste.",
    },
    "jsx-pascal-case": {
      off: "Component name casing is taste; React only needs the first letter in upper case, which the JSX transform already relies on.",
    },
    "jsx-props-no-spread-multi": {
      on: ["react"],
      why: "Spreading the same object twice silently overrides every prop written between the two spreads.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/jsx_props_no_spread_multi.rs",
    },
    "jsx-props-no-spreading": {
      off: "Forwarding props with a spread is how a wrapper component passes them on; banning it forces long prop lists.",
    },
    "memo-dependencies": {
      off: "`exhaustive-deps` reports the same missing useMemo and useCallback dependencies and is in React's recommended preset; this compiler twin is in no preset.",
    },
    "no-array-index-key": {
      off: "React's docs accept an index key for a list that never reorders (rendering-lists.md line 1146), the rule cannot tell such a list apart, and a fixed list of placeholders has no other key.",
    },
    "no-children-prop": {
      off: "React renders a children prop the same as nested children; the form is taste.",
    },
    "no-clone-element": {
      on: ["react"],
      why: 'React lists cloneElement under its legacy APIs and says it "can lead to fragile code"; pass data through props or context instead.',
      source:
        "https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/react/cloneElement.md?plain=1#L7",
    },
    "no-danger": {
      on: ["react"],
      why: "`dangerouslySetInnerHTML` renders a string as HTML, the XSS sink React's escaping exists to avoid; the one module that sanitizes with DOMPurify takes an override() with a reason.",
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/no_danger.rs",
    },
    "no-danger-with-children": {
      on: ["react"],
      why: "React throws when an element has both children and dangerouslySetInnerHTML, and this still holds where no-danger is lifted.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/no_danger_with_children.rs",
    },
    "no-deriving-state-in-effects": {
      off: "`set-state-in-effect` already reports every synchronous setState in an effect body, which includes each value this rule reports.",
    },
    "no-did-mount-set-state": {
      off: "React's docs allow setState in componentDidMount to measure a DOM node before paint (Component.md line 285); it costs a render, not correctness.",
    },
    "no-did-update-set-state": {
      off: "React's docs allow setState in componentDidUpdate behind a condition (Component.md line 352), and the rule reports guarded calls too.",
    },
    "no-direct-mutation-state": {
      on: ["react"],
      why: "Writing this.state directly skips a render and a later setState overwrites it; error boundaries are still classes, so this can happen in React 19.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/no_direct_mutation_state.rs",
    },
    "no-find-dom-node": {
      off: "The type checker owns it (TS2339, react-dom 19 has no findDOMNode).",
    },
    "no-is-mounted": {
      off: "The type checker owns it (TS2339, React 19's Component type has no isMounted).",
    },
    "no-multi-comp": {
      off: "Several small components in one file is how a page is built; the file split is taste.",
    },
    "no-namespace": {
      off: "The type checker owns it (TS2339, \"Property 'svg:circle' does not exist on type 'JSX.IntrinsicElements'\").",
    },
    "no-object-type-as-default-prop": {
      off: "React Compiler memoizes a default such as items = [] (compiled with oxc-transform-react 0.164.0), so it keeps its identity between renders.",
    },
    "no-react-children": {
      on: ["react"],
      why: 'React lists Children under its legacy APIs and says it "can lead to fragile code"; pass data as props instead.',
      source:
        "https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/react/Children.md?plain=1#L7",
    },
    "no-redundant-should-component-update": {
      off: "It is about PureComponent classes, which prefer-function-component already refuses.",
    },
    "no-render-return-value": {
      off: "The type checker owns it (TS2339, react-dom 19 has no render).",
    },
    "no-set-state": {
      off: "It bans component state, which React apps need.",
    },
    "no-string-refs": {
      off: "The type checker owns it (TS2322, a string is not assignable to Ref<T> in @types/react 19).",
    },
    "no-this-in-sfc": {
      off: "The type checker owns it under strict (TS2683, \"'this' implicitly has type 'any'\").",
    },
    "no-unescaped-entities": {
      off: "The characters it reports, such as ' and >, render as written in JSX text, and its fix replaces them with entities that are harder to read.",
    },
    "no-unknown-property": {
      on: ["react"],
      why: "A hyphenated DOM attribute such as stroke-width passes tsc, which allows any hyphenated name, but React expects strokeWidth and warns.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/no_unknown_property.rs",
    },
    "no-unsafe": {
      on: ["react"],
      why: "`componentWillMount`, `componentWillReceiveProps` and `componentWillUpdate` are deprecated since React 16.9 and misbehave under concurrent rendering, with or without the UNSAFE_ prefix.",
      options: {
        checkAliases: {
          value: true,
          why: "The unprefixed names run the same way, so they are reported too.",
        },
      },
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/no_unsafe.rs",
    },
    "no-unstable-nested-components": {
      off: "`static-components` reports the same component defined during render and is in React's recommended preset; this one also reports render props that are not components.",
    },
    "no-will-update-set-state": {
      off: "`no-unsafe` with checkAliases already reports every componentWillUpdate, the only place this rule looks.",
    },
    "only-export-components": {
      off: "It protects Fast Refresh state during development only and changes nothing in a build; TanStack route files export a Route object by design.",
    },
    "prefer-es6-class": {
      off: "It is about createReactClass versus class syntax, and prefer-function-component refuses both.",
    },
    "prefer-function-component": {
      on: ["react"],
      why: "React lists class components under its legacy APIs; an error boundary, which React 19 can only write as a class, stays allowed by the rule's default.",
      source:
        "https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/react/Component.md?plain=1#L1341",
    },
    "preserve-manual-memoization": {
      on: ["react"],
      why: "When React Compiler cannot keep a hand-written useMemo, useCallback or memo, it skips the whole component, so the memoization the code asks for is lost.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/preserve_manual_memoization.rs",
    },
    purity: {
      on: ["react"],
      why: "Date.now(), Math.random() or new Date() during render give a different screen for the same props and state, and break hydration and memoization.",
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/purity.rs",
    },
    "react-in-jsx-scope": {
      off: "The react-jsx transform the React layer sets imports the runtime itself, so no React import is needed.",
    },
    refs: {
      on: ["react"],
      why: "Reading or writing ref.current during render reads a value React may not have attached yet and does not re-render when it changes.",
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/refs.rs",
    },
    "require-render-return": {
      off: "It is in oxlint's nursery category and checks class render methods, which prefer-function-component refuses outside error boundaries.",
    },
    "rule-suppression": {
      off: "At oxlint 1.100.0 it reports nothing (its docs say so); `coding-kit/disable-needs-reason` and `reportUnusedDisableDirectives` enforce suppression hygiene.",
    },
    "rules-of-hooks": {
      on: ["react"],
      why: "React keeps hook state by call order, so a hook called conditionally or in a loop reads another hook's state.",
      source:
        "https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/rules/rules-of-hooks.md",
    },
    "self-closing-comp": {
      off: "`<X></X>` and `<X />` are the same element; the form is taste.",
    },
    "set-state-in-effect": {
      on: ["react"],
      why: "A synchronous setState in an effect renders twice and shows a stale screen first; derive the value during render or use useSyncExternalStore.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/set_state_in_effect.rs",
    },
    "set-state-in-render": {
      on: ["react"],
      why: "An unconditional setState during render schedules another render, forever.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/set_state_in_render.rs",
    },
    "state-in-constructor": {
      off: "Where a class initializes state is taste, and prefer-function-component refuses classes outside error boundaries.",
    },
    "static-components": {
      on: ["react"],
      why: "A component created during render is a new type every render, so React unmounts it and loses its state and DOM each time.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/static_components.rs",
    },
    "style-prop-object": {
      off: "The type checker owns it (TS2559, a string is not a CSSProperties object).",
    },
    syntax: {
      on: ["react"],
      why: "It reports code React Compiler finds invalid, such as assigning to a const, which throws at runtime.",
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/syntax.rs",
    },
    todo: {
      off: "It reports what the React Compiler port has not implemented yet, not a mistake; its docs call it an off-by-default hint, and an agent would rewrite working code to dodge it.",
    },
    "unsupported-syntax": {
      on: ["react"],
      why: "`eval` or `with` inside a component makes React Compiler skip it for good, and eval runs strings as code.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/unsupported_syntax.rs",
    },
    "use-memo": {
      on: ["react"],
      why: "An async or generator useMemo callback memoizes a promise or iterator instead of the value.",
      source: "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/use_memo.rs",
    },
    "void-dom-elements-no-children": {
      on: ["react"],
      why: "React throws when a void element such as <img> or <br> gets children, and tsc lets it through (checked with tsrs 7.1.0 and TypeScript 7.0.2).",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/void_dom_elements_no_children.rs",
    },
    "void-use-memo": {
      on: ["react"],
      why: "A useMemo callback that returns nothing, or whose result is unused, is a side effect hidden in render.",
      source:
        "https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/rules/react/void_use_memo.rs",
    },
  },
  react_perf: {
    "jsx-no-jsx-as-prop": {
      off: "React Compiler 1.0 memoizes a JSX element passed as a prop, so the child gets the same element until its inputs change.",
    },
    "jsx-no-new-array-as-prop": {
      off: "React Compiler 1.0 memoizes an array literal passed as a prop, so the child gets the same array until its inputs change.",
    },
    "jsx-no-new-function-as-prop": {
      off: "React Compiler 1.0 memoizes an inline function passed as a prop, so the child gets the same function until its inputs change.",
    },
    "jsx-no-new-object-as-prop": {
      off: "React Compiler 1.0 memoizes an object literal passed as a prop, so the child gets the same object until its inputs change.",
    },
  },
  typescript: {
    "adjacent-overload-signatures": {
      off: "Ordering is the author's; TypeScript resolves overloads in declaration order wherever they sit.",
    },
    "array-type": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "await-thenable": {
      on: ["base"],
      why: "`await` on a value that is not a promise does nothing, so the code reads as waiting and does not; a missing call (`await fetchUser`) looks like this.",
    },
    "ban-ts-comment": {
      on: ["base"],
      why: "A `@ts-ignore` or `@ts-nocheck` silences every error on its line or file, including the ones nobody has seen yet.",
      options: {
        "ts-expect-error": {
          value: "allow-with-description",
          why: "An expected error with its reason fails once the error is gone, so it cannot outlive its cause.",
        },
        "ts-ignore": {
          value: true,
          why: "`@ts-expect-error` does the same and fails when the error is gone.",
        },
        "ts-nocheck": {
          value: true,
          why: "A file the checker skips hides every error in it.",
        },
        "ts-check": {
          value: false,
          why: "`@ts-check` turns checking on, never off.",
        },
        minimumDescriptionLength: {
          value: 10,
          why: "A reason shorter than a few words names nothing.",
        },
      },
    },
    "ban-tslint-comment": {
      off: "TSLint is refused, so its comments do nothing.",
    },
    "ban-types": {
      off: "Deprecated upstream and split into `no-empty-object-type`, `no-unsafe-function-type` and `no-wrapper-object-types`, which the kit turns on.",
    },
    "class-literal-property-style": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-generic-constructors": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-indexed-object-style": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-return": {
      off: "`noImplicitReturns` makes TypeScript report a path that returns nothing (TS7030).",
    },
    "consistent-type-assertions": {
      off: "`typescript/no-unsafe-type-assertion` reports every assertion that narrows, such as `{} as User`; the spelling of the rest is taste.",
    },
    "consistent-type-definitions": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-type-exports": {
      on: ["base"],
      why: "Marks a type-only re-export so the bundler drops it; layers that keep `verbatimModuleSyntax` off still get the mark. Its fix is safe.",
    },
    "consistent-type-imports": {
      on: ["base"],
      why: "Marks a type-only import so the bundler drops it and a server module never reaches a client bundle through a type; layers that keep `verbatimModuleSyntax` off still get the mark. Its fix is safe.",
    },
    "dot-notation": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "explicit-function-return-type": {
      off: "TypeScript infers return types; writing every one restates the body, 12,363 findings in effect.",
    },
    "explicit-member-accessibility": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "explicit-module-boundary-types": {
      off: "The library layer sets `isolatedDeclarations`, which makes TypeScript require the types a declaration file needs.",
    },
    "method-signature-style": {
      on: ["base"],
      why: "A method signature is checked bivariantly even under `strictFunctionTypes`, so a handler that accepts a narrower parameter type passes; a property signature is checked soundly.",
    },
    "no-array-delete": {
      on: ["base"],
      why: "`delete arr[i]` leaves a hole and keeps the length; `splice` removes the element.",
    },
    "no-base-to-string": {
      on: ["base"],
      why: "An object in a string prints `[object Object]`; the value the reader expects is lost.",
    },
    "no-confusing-non-null-assertion": {
      on: ["base"],
      why: "`a! == b` reads as `a !== b`.",
    },
    "no-confusing-void-expression": {
      on: ["base"],
      why: "A void call used as a value (`return log(x)` or `expect(save())`) passes `undefined` where something was meant.",
      options: {
        ignoreArrowShorthand: {
          value: true,
          why: "`() => close()` hands back nothing anyone reads, and braces would add nothing.",
        },
      },
    },
    "no-deprecated": {
      on: ["base"],
      why: "A `@deprecated` API is on its way out; the kit's local-time types use the same mark to refuse local-time `Date` methods.",
    },
    "no-duplicate-enum-values": {
      off: "`erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads.",
    },
    "no-duplicate-type-constituents": {
      on: ["base"],
      why: "`A | A` or `A & A` is a leftover; the intended second type is often missing. Its fix is safe.",
    },
    "no-dynamic-delete": {
      off: "Deleting a computed key is how a record drops an entry; `Map` is better, but the rewrite reaches every reader of the record.",
    },
    "no-empty-interface": {
      off: "`typescript/no-empty-object-type` reports empty interfaces too.",
    },
    "no-empty-object-type": {
      on: ["base"],
      why: "The type `{}` accepts every value except null and undefined, numbers and strings included, which is never what an empty object meant.",
      options: {
        allowInterfaces: {
          value: "with-single-extends",
          why: "`interface Props extends Base {}` names a type for a later extension and accepts what `Base` does.",
        },
      },
    },
    "no-explicit-any": {
      on: ["base"],
      why: "`any` turns off checking for every value it touches, and spreads through inference.",
    },
    "no-extra-non-null-assertion": {
      on: ["base"],
      why: "`a!!` asserts twice; one was a typo.",
    },
    "no-extraneous-class": {
      off: "A class of only static members works like a module; this is taste.",
    },
    "no-floating-promises": {
      on: ["base"],
      why: "A promise nobody awaits loses its rejection, so a failure ends as an unhandled rejection or not at all.",
    },
    "no-for-in-array": {
      on: ["base"],
      why: "`for...in` over an array walks string indices and inherited keys; `for...of` walks the elements.",
    },
    "no-generated-empty-object-type": {
      off: "It reports `Record<never, never>`, the spelling `no-empty-object-type` leaves for an intended empty type, and generic types whose argument is still open.",
    },
    "no-implied-eval": {
      on: ["base"],
      why: '`setTimeout("code")` and `new Function("code")` run a string as code, the root of code injection.',
    },
    "no-import-type-side-effects": {
      on: ["base"],
      why: '`import { type A } from "x"` still loads `x` under `verbatimModuleSyntax`; `import type { A }` does not. Its fix is safe.',
    },
    "no-inferrable-types": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-invalid-void-type": {
      off: "Effect writes `void` in type arguments and unions on purpose, 1,100 findings in effect.",
    },
    "no-meaningless-void-operator": {
      on: ["base"],
      why: "`void` on an expression that is already void is a leftover that hides what the code meant.",
    },
    "no-misused-new": {
      on: ["base"],
      why: "A `new` in an interface or a `constructor` method on a type declares a constructor nothing can implement.",
    },
    "no-misused-promises": {
      on: ["base"],
      why: "A promise passed where a boolean or a void callback is expected is always truthy or never awaited, so its failure is lost.",
    },
    "no-misused-spread": {
      on: ["base"],
      why: "Spreading a string splits it into characters, and spreading a promise or a class instance drops its methods.",
    },
    "no-mixed-enums": {
      off: "`erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads.",
    },
    "no-namespace": {
      off: "`erasableSyntaxOnly` refuses a namespace that holds values (TS1294); a `declare namespace` merges into a global, which the kit's local-time types do.",
    },
    "no-non-null-asserted-nullish-coalescing": {
      on: ["base"],
      why: "`a! ?? b` asserts `a` is defined and then handles it being undefined; one of them is wrong.",
    },
    "no-non-null-asserted-optional-chain": {
      on: ["base"],
      why: "`a?.b!` asserts the result of a chain that may stop at `a`, so it throws where the chain was meant to protect.",
    },
    "no-non-null-assertion": {
      off: "Under `noUncheckedIndexedAccess` most `!` assert an index the code just checked; the fix is a throw no test can reach, the forced-assertion harm the Go kit removed.",
    },
    "no-redundant-type-constituents": {
      on: ["base"],
      why: '`string | "a"` or `unknown | T` collapses to the wider type, so the narrower member documents nothing.',
    },
    "no-require-imports": {
      off: "`import/no-commonjs` reports `require`, and `import x = require()` is refused by `erasableSyntaxOnly` (TS1294).",
    },
    "no-restricted-types": {
      off: "The kit bans modules, globals and properties; a project adds its own type bans.",
    },
    "no-this-alias": {
      off: "A generator function cannot be an arrow, so `const self = this` is how one reads the outer `this`.",
    },
    "no-unnecessary-boolean-literal-compare": {
      on: ["base"],
      why: "`flag === true` on a boolean is a leftover of a looser type; its fix is safe.",
    },
    "no-unnecessary-condition": {
      on: ["base"],
      why: "A check the types say is always true or always false is dead code; its fix removes the defensive branch rather than adding one. Nursery in oxlint 1.100.0; each upgrade rechecks its findings.",
    },
    "no-unnecessary-parameter-property-assignment": {
      off: "`erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads.",
    },
    "no-unnecessary-qualifier": {
      off: "`erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads.",
    },
    "no-unnecessary-template-expression": {
      on: ["base"],
      why: '`${"text"}` or `${name}` alone in a template is a string written the long way; its fix is safe.',
    },
    "no-unnecessary-type-arguments": {
      on: ["base"],
      why: "A type argument equal to the parameter's default is noise; its fix is safe.",
    },
    "no-unnecessary-type-assertion": {
      on: ["base"],
      why: "An assertion to the type the value already has hides the next real type change; its fix is safe.",
    },
    "no-unnecessary-type-constraint": {
      on: ["base"],
      why: "`T extends unknown` constrains nothing.",
    },
    "no-unnecessary-type-conversion": {
      on: ["base"],
      why: "`String(str)` or `Number(num)` converts a value to its own type.",
    },
    "no-unnecessary-type-parameters": {
      on: ["base"],
      why: "A type parameter used once is an unchecked cast in disguise (`parse<T>(): T`).",
    },
    "no-unsafe-argument": {
      on: ["base"],
      why: "An `any` passed as an argument escapes the parameter's type.",
    },
    "no-unsafe-assignment": {
      on: ["base"],
      why: "An `any` assigned to a typed binding escapes the binding's type.",
    },
    "no-unsafe-call": {
      on: ["base"],
      why: "Calling an `any` skips every check on the call.",
    },
    "no-unsafe-class-instance-assignment": {
      on: ["base"],
      why: "An object literal assigned to a class type passes the type check without being an instance, so `instanceof` and private fields fail at run time.",
    },
    "no-unsafe-declaration-merging": {
      on: ["base"],
      why: "A class and an interface of the same name merge, so the interface's members look implemented and are not.",
    },
    "no-unsafe-enum-assignment": {
      on: ["base"],
      why: "A number assigned to a dependency's enum passes the type check without being a member.",
    },
    "no-unsafe-enum-comparison": {
      on: ["base"],
      why: "Comparing a dependency's enum to a raw literal breaks when the enum's values change.",
    },
    "no-unsafe-function-type": {
      on: ["base"],
      why: "The `Function` type accepts any callable and returns `any`.",
    },
    "no-unsafe-member-access": {
      on: ["base"],
      why: "Reading a member of an `any` skips every check on the read.",
    },
    "no-unsafe-return": {
      on: ["base"],
      why: "Returning an `any` from a typed function escapes its return type.",
    },
    "no-unsafe-type-assertion": {
      on: ["base"],
      why: "An assertion that narrows (`data as User`) tells the checker something nobody checked; a schema or a type guard checks it.",
    },
    "no-unsafe-unary-minus": {
      on: ["base"],
      why: "`-x` on a non-number coerces it and usually yields NaN.",
    },
    "no-useless-default-assignment": {
      on: ["base"],
      why: "A default for a parameter that is never undefined is dead code, or the parameter's type is wrong.",
    },
    "no-useless-empty-export": {
      on: ["base"],
      why: "`export {}` in a file that already exports is a leftover; its fix is safe.",
    },
    "no-var-requires": {
      off: "`import/no-commonjs` reports `require`.",
    },
    "no-wrapper-object-types": {
      on: ["base"],
      why: "`String`, `Number` and `Boolean` as types accept wrapper objects, which compare and test differently from primitives.",
    },
    "non-nullable-type-assertion-style": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "only-throw-error": {
      on: ["base"],
      why: "A thrown string or object has no stack, so the failure cannot be traced.",
    },
    "parameter-properties": {
      off: "`erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads.",
    },
    "prefer-as-const": {
      on: ["base"],
      why: '`"a" as "a"` repeats the literal, and the two drift apart; `as const` cannot.',
    },
    "prefer-enum-initializers": {
      off: "`erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads.",
    },
    "prefer-find": {
      on: ["base"],
      why: "`filter(f)[0]` walks the whole array to read one element.",
    },
    "prefer-for-of": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-function-type": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-includes": {
      off: "`includes` also finds NaN where `indexOf` does not, so the rewrite is not always the same code; the rest is taste.",
    },
    "prefer-literal-enum-member": {
      off: "`erasableSyntaxOnly` refuses enums, value namespaces and parameter properties (TS1294), the only code this rule reads.",
    },
    "prefer-namespace-keyword": {
      off: "TypeScript 7 refuses `module X {}` for a namespace (TS1540).",
    },
    "prefer-nullish-coalescing": {
      off: 'Its fix changes behaviour for `0`, `""` and `false`, which `||` treats as missing on purpose as often as by mistake.',
    },
    "prefer-optional-chain": {
      off: "Its fix changes the result when the left side is a falsy non-null value (`0 && x.y` is 0, `0?.y` is undefined).",
    },
    "prefer-promise-reject-errors": {
      on: ["base"],
      why: "A promise rejected with a string or object has no stack, so the failure cannot be traced.",
    },
    "prefer-readonly": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-readonly-parameter-types": {
      off: "It wants every parameter deeply readonly, which no library's types allow.",
    },
    "prefer-reduce-type-parameter": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-regexp-exec": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-return-this-type": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-string-starts-ends-with": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-ts-expect-error": {
      off: "`typescript/ban-ts-comment` refuses `@ts-ignore` itself.",
    },
    "promise-function-async": {
      off: "A function that returns a promise from another call needs no `async`; this is taste.",
    },
    "related-getter-setter-pairs": {
      on: ["base"],
      why: "A getter whose type the setter does not accept reads back a different type than was written.",
    },
    "require-array-sort-compare": {
      on: ["base"],
      why: "`[10, 9, 1].sort()` sorts as strings and gives `[1, 10, 9]`.",
    },
    "require-await": {
      off: "An `async` method that implements a promise-returning interface needs no `await`, and dropping `async` makes a synchronous throw escape instead of rejecting.",
    },
    "restrict-plus-operands": {
      on: ["base"],
      why: '`1 + "1"` is `"11"`; `+` on a number and a string concatenates.',
    },
    "restrict-template-expressions": {
      on: ["base"],
      why: "An object, `null` or `undefined` in a template prints `[object Object]`, `null` or `undefined` into the text.",
    },
    "return-await": {
      on: ["base"],
      why: "`return promise` inside `try` returns before the promise settles, so its rejection skips the `catch` and the `finally` runs early.",
    },
    "strict-boolean-expressions": {
      off: "Its easiest fix is `=== true` and `!== undefined` on every condition, and the code reads worse.",
    },
    "strict-void-return": {
      off: "Its real bug, an async callback where a void one is expected, is `no-misused-promises`' `checksVoidReturn`; the rest is `forEach((x) => out.push(x))`, which is harmless.",
    },
    "switch-exhaustiveness-check": {
      on: ["base"],
      why: "A switch over a union that misses a member does nothing for it, and TypeScript accepts that.",
      options: {
        considerDefaultExhaustiveForUnions: {
          value: true,
          why: "A `default` is the author's choice to handle the rest; demanding every member of a dependency's union anyway is the harm the Go kit removed from `exhaustive`.",
        },
      },
    },
    "triple-slash-reference": {
      on: ["base"],
      why: "`/// <reference path>` pulls a file in outside the module graph; an import does it inside.",
    },
    "unbound-method": {
      on: ["base"],
      why: "`const f = obj.method` loses `this`, so the call throws or reads the wrong object.",
    },
    "unified-signatures": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "use-unknown-in-catch-callback-variable": {
      on: ["base"],
      why: "`.catch((error) => ...)` types the error as `any`; `useUnknownInCatchVariables` covers only `catch` clauses.",
    },
  },
  unicorn: {
    "catch-error-name": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-assert": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-date-clone": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-empty-array-spread": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-existence-index-check": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-function-scoping": {
      off: "Moving a closure to module scope is taste, and the rule cannot see that a function sent to another context (a browser `evaluate`, a worker) must stay self-contained.",
    },
    "consistent-template-literal-escape": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "custom-error-definition": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "empty-brace-spaces": {
      off: "Spacing belongs to oxfmt.",
    },
    "error-message": {
      on: ["base"],
      why: "An error with no message reaches the log as a bare type name, and nobody can tell which failure it was.",
    },
    "escape-case": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "explicit-length-check": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "explicit-timer-delay": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "filename-case": {
      off: "File naming is taste; the rule reports 2,665 files in effect.",
    },
    "import-style": {
      off: "It wants a default import of `node:path`; a named import such as `import { join }` says what a file uses.",
    },
    "max-nested-calls": {
      off: "The kit keeps one size limit, `complexity`; Effect's pipelines nest calls by design (17,819 findings in effect).",
    },
    "new-for-builtins": {
      off: "TypeScript types `Date()` as a string and refuses `Map()` without `new` (TS2348); the rest is taste.",
    },
    "no-abusive-eslint-disable": {
      off: "`coding-kit/disable-needs-reason` reports a disable without a rule name, and no comment can turn that rule off.",
    },
    "no-accessor-recursion": {
      on: ["base"],
      why: "A getter or setter that reads or writes its own property calls itself until the stack overflows.",
    },
    "no-anonymous-default-export": {
      off: "A Workers entry point (`export default { fetch }`) is an anonymous default export by contract.",
    },
    "no-array-callback-reference": {
      off: 'Point-free callbacks are Effect\'s style (1,338 findings in effect). The cost: TypeScript accepts a callback whose optional parameter takes the index, so `["1", "2"].map(parseInt)` gives `[1, NaN]` with no error.',
    },
    "no-array-fill-with-reference-type": {
      on: ["base"],
      why: "`new Array(3).fill({})` puts the same object in every slot, so writing one writes all.",
    },
    "no-array-for-each": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-array-method-this-argument": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-array-reduce": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-array-reverse": {
      on: ["base"],
      why: "`reverse` reorders the array in place, including one the caller still holds; `toReversed` returns a copy.",
    },
    "no-array-sort": {
      on: ["base"],
      why: "`sort` reorders the array in place, including one the caller still holds; `toSorted` returns a copy.",
    },
    "no-await-expression-member": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-await-in-promise-methods": {
      on: ["base"],
      why: "`Promise.all([await a, await b])` waits for each in turn before `all` sees them, so nothing runs at once.",
    },
    "no-confusing-array-with": {
      on: ["base"],
      why: "`with` on an array returns a copy and leaves the array as it was, which reads as an in-place write.",
    },
    "no-console-spaces": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-document-cookie": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "no-empty-file": {
      on: ["base"],
      why: "A file with no code is a leftover from a move or a split.",
    },
    "no-hex-escape": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-immediate-mutation": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-instanceof-array": {
      on: ["base"],
      why: "`instanceof Array` is false for an array from another realm (a worker, `vm`, an iframe); `Array.isArray` is not. Its fix is safe.",
    },
    "no-instanceof-builtins": {
      on: ["base"],
      why: "`x instanceof String` is false for every string primitive.",
    },
    "no-invalid-fetch-options": {
      on: ["base"],
      why: "`fetch` with a body on a GET or HEAD request throws a TypeError.",
    },
    "no-invalid-remove-event-listener": {
      on: ["base"],
      why: "`removeEventListener` with a fresh function or `bind` result removes nothing, so the listener leaks.",
    },
    "no-length-as-slice-end": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-lonely-if": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-magic-array-flat-depth": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-negated-condition": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-negation-in-equality-check": {
      on: ["base"],
      why: "`!a === b` negates `a` first; `a !== b` was meant.",
    },
    "no-nested-ternary": {
      off: "The formatter breaks a nested conditional over lines, one branch per line; the shape is taste.",
    },
    "no-new-array": {
      off: "TypeScript knows whether the one argument is a length, and `new Array(length)` is how code preallocates.",
    },
    "no-new-buffer": {
      off: "`@types/node` marks `new Buffer()` `@deprecated` (buffer.buffer.d.ts:15-22), so `typescript/no-deprecated` reports it.",
    },
    "no-null": {
      off: '`null` is how JSON, SQL and the DOM say "no value"; banning it moves the distinction, it does not remove it.',
    },
    "no-object-as-default-parameter": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-process-exit": {
      on: ["library"],
      why: "Libraries must return typed errors or throw rather than terminating the host process with `process.exit()` (CLIs remain unrestricted).",
    },
    "no-single-promise-in-promise-methods": {
      on: ["base"],
      why: "`Promise.all([p])` wraps one promise in an array for nothing, often a list left half-written.",
    },
    "no-static-only-class": {
      off: "A class of only static members works like a module; this is taste.",
    },
    "no-thenable": {
      on: ["base"],
      why: "An object with a `then` method is treated as a promise by `await` and `Promise.resolve`, so the value is never seen.",
    },
    "no-this-assignment": {
      off: "A generator function cannot be an arrow, so `const self = this` is how one reads the outer `this`.",
    },
    "no-typeof-undefined": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-unnecessary-array-flat-depth": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-unnecessary-array-splice-count": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-unnecessary-await": {
      off: "`typescript/await-thenable` reports every await of a non-promise, using types.",
    },
    "no-unnecessary-slice-end": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-unreadable-array-destructuring": {
      off: "Skipping leading members of a fixed-position value (`[, , third]`) is clearer than indexing by number.",
    },
    "no-unreadable-iife": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-useless-collection-argument": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-useless-error-capture-stack-trace": {
      on: ["base"],
      why: "Dead code: the removed part changes nothing, and the fix is safe.",
    },
    "no-useless-fallback-in-spread": {
      on: ["base"],
      why: "Dead code: the removed part changes nothing, and the fix is safe.",
    },
    "no-useless-iterator-to-array": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "no-useless-length-check": {
      on: ["base"],
      why: "Dead code: the removed part changes nothing, and the fix is safe.",
    },
    "no-useless-promise-resolve-reject": {
      on: ["base"],
      why: "Dead code: the removed part changes nothing, and the fix is safe.",
    },
    "no-useless-spread": {
      on: ["base"],
      why: "Dead code: the removed part changes nothing, and the fix is safe.",
    },
    "no-useless-switch-case": {
      on: ["base"],
      why: "Dead code: the removed part changes nothing, and the fix is safe.",
    },
    "no-useless-undefined": {
      off: "`noImplicitReturns` needs `return undefined` in some branches, a parameter typed `T | undefined` must still be passed, and `() => undefined` stubs a function in a test; its fix breaks all three.",
    },
    "no-zero-fractions": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "number-literal-case": {
      off: "Number formatting belongs to oxfmt.",
    },
    "numeric-separators-style": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-add-event-listener": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-array-find": {
      off: "`typescript/prefer-find` reports the same calls using types.",
    },
    "prefer-array-flat": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-array-flat-map": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-array-index-of": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-array-some": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-at": {
      off: "Under `noUncheckedIndexedAccess` both `a[a.length - 1]` and `a.at(-1)` are `T | undefined`; the choice is taste.",
    },
    "prefer-bigint-literals": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-blob-reading-methods": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-class-fields": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-classlist-toggle": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "prefer-code-point": {
      off: "`codePointAt` returns `number | undefined`, so each fix needs a fallback, and on a binary string `charCodeAt` is the exact read.",
    },
    "prefer-date-now": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-default-parameters": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-dom-node-append": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "prefer-dom-node-dataset": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "prefer-dom-node-remove": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "prefer-dom-node-text-content": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "prefer-event-target": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-export-from": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-global-this": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-import-meta-properties": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-includes": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-keyboard-event-key": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "prefer-logical-operator-over-ternary": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-math-min-max": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-math-trunc": {
      on: ["base"],
      why: "`x | 0` and `~~x` truncate to 32 bits, so a number past 2^31 wraps negative; `Math.trunc` does not.",
    },
    "prefer-modern-dom-apis": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "prefer-modern-math-apis": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-module": {
      on: ["base"],
      why: "`__dirname`, `__filename` and `require` do not exist in an ES module, yet `@types/node` declares them, so TypeScript accepts code that throws at run time.",
    },
    "prefer-native-coercion-functions": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-negative-index": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-node-protocol": {
      on: ["base"],
      why: "Workers find Node's modules only by their `node:` name, and the prefix says a core module is meant, not a package of the same name. Its fix is safe.",
    },
    "prefer-number-coercion": {
      off: "Its fix turns `Number.parseFloat` on a length such as `24px` into `Number()`, which returns NaN.",
    },
    "prefer-number-properties": {
      off: "TypeScript types the global `isNaN` and `isFinite` to take numbers, so their coercion bug is a type error; the rest is taste.",
    },
    "prefer-object-from-entries": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-optional-catch-binding": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-prototype-methods": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-query-selector": {
      off: "A browser API; the UI layers decide browser rules.",
    },
    "prefer-reflect-apply": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-regexp-test": {
      off: "Its fix moves a global regular expression to `test`, which keeps `lastIndex` between calls and starts the next match midway.",
    },
    "prefer-response-static-json": {
      on: ["base"],
      why: "`Response.json(data)` sets `content-type: application/json`, which a response built from `JSON.stringify` forgets.",
    },
    "prefer-set-has": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-set-size": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-single-call": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-spread": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-string-raw": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-string-replace-all": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-string-slice": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-string-starts-ends-with": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-string-trim-start-end": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-structured-clone": {
      on: ["base"],
      why: "`JSON.parse(JSON.stringify(x))` turns dates into strings and drops `undefined`, maps and sets; `structuredClone` keeps them.",
    },
    "prefer-ternary": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-top-level-await": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-type-error": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "relative-url-style": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "require-array-join-separator": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "require-module-attributes": {
      on: ["base"],
      why: "An empty `with {}` on an import names no attribute, a leftover of a removed `type`. Its fix is safe.",
    },
    "require-module-specifiers": {
      off: "`import/no-empty-named-blocks` reports the same empty braces.",
    },
    "require-number-to-fixed-digits-argument": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "require-post-message-target-origin": {
      off: "Most `postMessage` calls go to a worker or a MessagePort, whose second argument is a transfer list; the window case belongs to the UI layers.",
    },
    "switch-case-braces": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "switch-case-break-position": {
      off: "Taste: both forms run the same, so a finding is a rewrite with no bug behind it.",
    },
    "text-encoding-identifier-case": {
      off: "`utf8` and `utf-8` are the same label to Node and the Encoding standard; the rule's fix also rewrites an HTML `charset`, whose value the HTML standard spells `utf-8`.",
    },
    "throw-new-error": {
      off: "`Error()` and `new Error()` build the same object.",
    },
  },
  vitest: {
    "consistent-each-for": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-test-filename": {
      off: "Vitest's `include` decides which files are tests; a second naming rule only disagrees with it.",
    },
    "consistent-test-it": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "consistent-vitest-vi": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "expect-expect": {
      on: ["base"],
      why: "A test with no assertion passes whatever the code does.",
      options: {
        additionalTestBlockFunctions: {
          value: ["it.effect", "it.live", "it.flakyTest", "it.prop", "it.effect.prop"],
          why: "`@effect/vitest` 4.2.1 registers tests through these (packages/vitest/src/index.ts), and an assertion inside one counts.",
        },
      },
    },
    "hoisted-apis-on-top": {
      on: ["base"],
      why: "`vi.mock` is hoisted above the imports whatever line it is on, so one written below them reads as running later and does not.",
    },
    "max-expects": {
      off: "A size cap on tests; the kit keeps one size limit, on production code.",
    },
    "max-nested-describe": {
      off: "A size cap on tests; the kit keeps one size limit, on production code.",
    },
    "no-alias-methods": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "no-commented-out-tests": {
      on: ["base"],
      why: "A commented-out test is a disabled test nobody sees in the report; restore it or delete it.",
    },
    "no-conditional-expect": {
      on: ["base"],
      why: "An `expect` inside `if` or `catch` may never run, so the test passes when the code under it changes; `expect(...).rejects` and `toThrow` assert a failure unconditionally.",
    },
    "no-conditional-in-test": {
      off: "A loop or branch over a table of cases is a normal test; the rule reports 2,800 of them in the survey.",
    },
    "no-conditional-tests": {
      on: ["base"],
      why: "A test registered inside an `if` silently stops running when the condition changes, and the suite still passes.",
    },
    "no-disabled-tests": {
      on: ["base"],
      why: "A skipped test reports green while testing nothing; fix it or delete it.",
    },
    "no-duplicate-hooks": {
      on: ["base"],
      why: "Two `beforeEach` hooks in one block are a merge leftover, and their order decides the setup.",
    },
    "no-focused-tests": {
      on: ["base"],
      why: "`.only` runs one test and skips the rest of the file, so a suite passes on a fraction of itself.",
    },
    "no-hooks": {
      off: "Hooks are how a suite shares setup; a ban moves setup into every test.",
    },
    "no-identical-title": {
      on: ["base"],
      why: "Two tests with one title report as one, so a failure points at the wrong test.",
    },
    "no-import-node-test": {
      on: ["base"],
      why: "A test written against `node:test` in a Vitest file registers nothing Vitest runs, so it never fails.",
    },
    "no-importing-vitest-globals": {
      off: "The kit imports `test` and `expect` from `vitest`, because `types` is `[]` and no global is declared.",
    },
    "no-interpolation-in-snapshots": {
      on: ["base"],
      why: "A value interpolated into an inline snapshot is rebuilt by the test itself, so the snapshot compares the value to itself.",
    },
    "no-large-snapshots": {
      off: "A size cap on tests; the kit keeps one size limit, on production code.",
    },
    "no-mocks-import": {
      on: ["base"],
      why: "Importing from `__mocks__` loads the mock as a real module, so the test exercises the fake.",
    },
    "no-restricted-matchers": {
      off: "The kit names no matcher to refuse; a project adds its own.",
    },
    "no-restricted-vi-methods": {
      off: "The kit names no `vi` method to refuse; a project adds its own.",
    },
    "no-standalone-expect": {
      on: ["base"],
      why: "An `expect` outside a test runs at import time or never, and its failure is not tied to a test.",
      options: {
        additionalTestBlockFunctions: {
          value: ["it.effect", "it.live", "it.flakyTest", "it.prop", "it.effect.prop", "propTest"],
          why: "`@effect/vitest` 4.2.1 (`it.effect`, `it.live`, `it.flakyTest`, `it.prop`, `it.effect.prop`) and `@anomaly/tear` (`propTest`) register tests through these helpers.",
        },
      },
    },
    "no-test-prefixes": {
      off: "`vitest/no-disabled-tests` reports `xit` and `xtest`, and `fit` is a spelling of `.only`, which `vitest/no-focused-tests` reports.",
    },
    "no-test-return-statement": {
      off: "A test that returns its promise is awaited by Vitest; this is taste.",
    },
    "no-unneeded-async-expect-function": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "padding-around-after-all-blocks": {
      off: "Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing.",
    },
    "padding-around-after-each-blocks": {
      off: "Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing.",
    },
    "padding-around-all": {
      off: "Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing.",
    },
    "padding-around-before-all-blocks": {
      off: "Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing.",
    },
    "padding-around-before-each-blocks": {
      off: "Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing.",
    },
    "padding-around-describe-blocks": {
      off: "Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing.",
    },
    "padding-around-expect-groups": {
      off: "Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing.",
    },
    "padding-around-test-blocks": {
      off: "Blank lines belong to oxfmt; a padding rule made an agent commit a change that only moved spacing.",
    },
    "prefer-called-exactly-once-with": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-called-once": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-called-times": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-called-with": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-comparison-matcher": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-describe-function-title": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-each": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-equality-matcher": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-expect-assertions": {
      off: "It wants `expect.assertions(n)` in every test, 17,000 findings in the survey; `no-conditional-expect` covers the tests whose assertions may not run.",
    },
    "prefer-expect-resolves": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-expect-type-of": {
      off: "Its fix replaces a run-time `typeof` check with a compile-time one, so the test stops checking the value.",
    },
    "prefer-hooks-in-order": {
      off: "Hooks run in their own order whatever order they are written in; this is taste.",
    },
    "prefer-hooks-on-top": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-import-in-mock": {
      on: ["base"],
      why: '`vi.mock("./db")` with a string keeps passing after `./db` moves, mocking nothing; `vi.mock(import("./db"))` fails the type check instead. Its fix is safe.',
    },
    "prefer-importing-vitest-globals": {
      off: "TypeScript already reports an undeclared `test` or `expect`, because `types` is `[]`.",
    },
    "prefer-lowercase-title": {
      off: "Test titles are prose; their case is taste.",
    },
    "prefer-mock-promise-shorthand": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-mock-return-shorthand": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-snapshot-hint": {
      on: ["base"],
      why: "Two unnamed snapshots in one test are told apart only by order, so reordering the assertions swaps them silently.",
    },
    "prefer-spy-on": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-strict-boolean-matchers": {
      off: "Its fix turns `toBeTruthy()` into `toBe(true)`, which fails for a truthy object the test meant to accept.",
    },
    "prefer-strict-equal": {
      on: ["base"],
      why: "`toEqual` ignores keys whose value is `undefined` and the class of an object, both of which matter under `exactOptionalPropertyTypes`; `toStrictEqual` compares them.",
    },
    "prefer-to-be": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-to-be-falsy": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-to-be-object": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-to-be-truthy": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-to-contain": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-to-have-been-called-times": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-to-have-length": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "prefer-todo": {
      off: "Taste: both forms test the same thing, so a finding is a rewrite with no bug behind it.",
    },
    "require-awaited-expect-poll": {
      on: ["base"],
      why: "An `expect.poll` nobody awaits never checks, so the test ends before the assertion runs.",
    },
    "require-hook": {
      off: "Setup at the top of a test file is often a constant, and the rule reports every one, 2,100 findings in the survey.",
    },
    "require-local-test-context-for-concurrent-snapshots": {
      on: ["base"],
      why: "In a concurrent test, the global `expect` writes snapshots to whichever test is running, so they land in the wrong place.",
    },
    "require-mock-type-parameters": {
      on: ["base"],
      why: "`vi.fn()` without a type accepts any call and returns `any`, so a mock of the wrong shape passes the type check.",
    },
    "require-test-timeout": {
      off: "Vitest's `testTimeout` sets one deadline for every test; a timeout on each test repeats it.",
    },
    "require-to-throw-message": {
      on: ["base"],
      why: "`toThrow()` with no expected message passes for any error, including a TypeError from a typo.",
    },
    "require-top-level-describe": {
      off: "A test file is already a group; a mandatory `describe` only adds a level.",
    },
    "valid-describe-callback": {
      on: ["base"],
      why: "An async or returning `describe` callback registers its tests after Vitest has collected them, so they never run.",
    },
    "valid-expect": {
      on: ["base"],
      why: "An `expect` with no matcher, or a `.resolves` nobody awaits, asserts nothing.",
      options: {
        maxArgs: {
          value: 2,
          why: "Vitest `expect(value, message)` accepts a second argument for a failure message.",
        },
      },
    },
    "valid-expect-in-promise": {
      on: ["base"],
      why: "An `expect` inside a `.then` the test does not return or await runs after the test has passed.",
    },
    "valid-title": {
      on: ["base"],
      why: "An empty or non-string title makes a failure impossible to find in the report.",
    },
    "warn-todo": {
      on: ["base"],
      why: "A `test.todo` reports as planned work in a green suite; the kit wants the test or nothing.",
    },
  },
  vue: {
    "component-definition-name-casing": {
      off: "Taste: Vue finds a component registered in either casing, so a finding is a rename with no bug behind it.",
    },
    "define-emits-declaration": {
      off: "Taste: `defineEmits` with types and with a list or an object declare the same events.",
    },
    "define-props-declaration": {
      off: "Taste: `defineProps` with types and with an object declare the same props.",
    },
    "define-props-destructuring": {
      off: "Taste: since Vue 3.5 destructured props stay reactive, so both forms work.",
    },
    "max-props": {
      off: "It counts props, not problems: a table or a form field has many on purpose, and the default limit is one.",
    },
    "next-tick-style": {
      off: "Taste: awaiting `nextTick()` and passing it a callback both run after the update.",
    },
    "no-arrow-functions-in-watch": {
      on: ["vue"],
      why: "An arrow function has no `this` of its own, so a watcher written as one reads and writes nothing of its component.",
    },
    "no-async-in-computed-properties": {
      on: ["vue"],
      why: "A computed property that waits holds a promise, not the value, and what it reads after the first `await` is not tracked.",
    },
    "no-computed-properties-in-data": {
      on: ["vue"],
      why: "`data()` runs before the computed properties exist, so the value it copies from one is undefined.",
    },
    "no-deprecated-data-object-declaration": {
      off: "`vue/no-shared-component-data` reports the same object, also in `defineComponent()` and `createApp()`.",
    },
    "no-deprecated-delete-set": {
      on: ["vue"],
      why: "Vue 3 has no `$set`, `$delete`, `Vue.set` or `Vue.delete`, so the call throws when it runs.",
    },
    "no-deprecated-destroyed-lifecycle": {
      on: ["vue"],
      why: "Vue 3 never calls `destroyed` or `beforeDestroy`, so the cleanup in them silently stops running; they are `unmounted` and `beforeUnmount` now.",
    },
    "no-deprecated-events-api": {
      on: ["vue"],
      why: "Vue 3 components have no `$on`, `$off` or `$once`, so an event bus built on them throws when it runs.",
    },
    "no-deprecated-model-definition": {
      on: ["vue"],
      why: "Vue 3 ignores the `model` option, so `v-model` on the component looks for `modelValue` and never updates.",
    },
    "no-deprecated-props-default-this": {
      on: ["vue"],
      why: "Vue 3 calls a prop's default function without the component, so `this` in it is undefined.",
    },
    "no-deprecated-vue-config-keycodes": {
      on: ["vue"],
      why: "Vue 3 ignores `config.keyCodes`, so the key names set there match no key.",
    },
    "no-dupe-keys": {
      on: ["vue"],
      why: "A prop, a data field and a method of one name share one key on the component, so one of them hides the others.",
    },
    "no-export-in-script-setup": {
      off: 'Vue\'s compiler refuses it: "<script setup> cannot contain ES module exports".',
    },
    "no-expose-after-await": {
      on: ["vue"],
      why: "What is exposed after an `await` comes too late: a parent's ref already got the component without it.",
    },
    "no-import-compiler-macros": {
      off: "The import does nothing: the compiler removes it and says so while it builds.",
    },
    "no-lifecycle-after-await": {
      on: ["vue"],
      why: "After an `await` in `setup()` Vue no longer knows which component is being set up, so the hook is never registered.",
    },
    "no-multiple-slot-args": {
      on: ["vue"],
      why: "A slot that a template compiled takes one object of props, so every argument after the first is dropped.",
    },
    "no-required-prop-with-default": {
      off: "The type checker makes the parent pass the prop, so its default is only never used.",
    },
    "no-reserved-component-names": {
      off: "It also reports a component named `Button` or `Table`, which Vue tells apart from `<button>` by its capital; Vue itself warns about a real clash.",
    },
    "no-reserved-keys": {
      on: ["vue"],
      why: "A `$`-name in `data`, `computed` or `methods` replaces Vue's own, and a `_`-name in `data` is not on `this` at all.",
    },
    "no-reserved-props": {
      on: ["vue"],
      why: "Vue takes `key` and `ref` for itself, so a prop of that name never receives a value.",
    },
    "no-shared-component-data": {
      on: ["vue"],
      why: "`data` as an object is one object for every instance, and Vue 3 no longer accepts it.",
    },
    "no-side-effects-in-computed-properties": {
      on: ["vue"],
      why: "A computed property runs when it is read, any number of times or never, so `list.value.sort()` in one reorders the source on every read and can loop.",
    },
    "no-this-in-before-route-enter": {
      on: ["vue"],
      why: "`beforeRouteEnter` runs before the component is made, so `this` in it is undefined.",
    },
    "no-watch-after-await": {
      on: ["vue"],
      why: "A watcher made after an `await` in `setup()` belongs to no component, so it keeps running after the component is gone.",
    },
    "prefer-import-from-vue": {
      on: ["vue"],
      why: "`@vue/reactivity` and the other parts can resolve to a second copy, whose refs the app's own Vue doesn't track.",
    },
    "prop-name-casing": {
      off: "Taste: a template may write a prop in either casing, and Vue matches both.",
    },
    "require-default-export": {
      on: ["vue"],
      why: "A component file whose plain `<script>` has no default export renders without any of the script's options, and nothing says so.",
    },
    "require-default-prop": {
      off: "A prop without a default is undefined when it is left out, its type says so, and the type checker makes the code handle that.",
    },
    "require-direct-export": {
      off: "Taste: a component exported through a constant is the same component.",
    },
    "require-prop-type-constructor": {
      on: ["vue"],
      why: 'Vue checks a prop against a constructor, so `type: "String"` checks nothing.',
    },
    "require-prop-types": {
      off: "The kit's compiler options refuse an untyped value where it is used; `defineProps` with types has them already.",
    },
    "require-render-return": {
      on: ["vue"],
      why: "A `render` function that returns nothing renders nothing, without an error.",
    },
    "require-slots-as-functions": {
      on: ["vue"],
      why: "In Vue 3 `$slots.default` is a function, so using it as a list of nodes throws.",
    },
    "require-typed-ref": {
      on: ["vue"],
      why: "`ref()` with no value and no type is a `Ref<any>`, which turns off type checking for all that reads it; no other check here sees that `any`.",
    },
    "return-in-computed-property": {
      on: ["vue"],
      why: "A computed property that can end without `return` is undefined there, and the template shows nothing.",
    },
    "return-in-emits-validator": {
      on: ["vue"],
      why: "A validator in `emits` that returns nothing reads as a refusal, so Vue warns about every event.",
    },
    "valid-define-emits": {
      off: "Vue's compiler refuses the same mistakes: a local variable in it, types together with an argument, and a second call.",
    },
    "valid-define-options": {
      off: "Vue's compiler refuses the same mistakes: a local variable in it, and props or events that have macros of their own.",
    },
    "valid-define-props": {
      off: "Vue's compiler refuses the same mistakes: a local variable in it, types together with an argument, and a second call.",
    },
    "valid-next-tick": {
      on: ["vue"],
      why: "`nextTick` that is neither called nor awaited waits for nothing, so the code after it reads the DOM from before the update.",
    },
  },
};
