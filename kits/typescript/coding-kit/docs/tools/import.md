<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: imports

The kit has **8** of these rules on and **25** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [no-absolute-path](https://oxc.rs/docs/guide/usage/linter/rules/import/no-absolute-path) | Everywhere | An import by absolute path resolves only on the machine that wrote it. |
| [no-commonjs](https://oxc.rs/docs/guide/usage/linter/rules/import/no-commonjs) | Everywhere | `require` and `module.exports` in an ES module fail at run time, and `@types/node` declares both, so TypeScript accepts them. |
| [no-cycle](https://oxc.rs/docs/guide/usage/linter/rules/import/no-cycle) | Everywhere | An import cycle hands one module the other's bindings before they are initialised, a TDZ error that depends on which file loads first. |
| [no-empty-named-blocks](https://oxc.rs/docs/guide/usage/linter/rules/import/no-empty-named-blocks) | Everywhere | `import {} from "x"` is a side-effect import written by mistake or a list emptied by a refactor; its fix is safe. |
| [no-mutable-exports](https://oxc.rs/docs/guide/usage/linter/rules/import/no-mutable-exports) | Everywhere | An exported `let` is a live binding, so a later assignment changes the value under every importer. |
| [no-named-as-default](https://oxc.rs/docs/guide/usage/linter/rules/import/no-named-as-default) | Everywhere | A default import named after a named export of the same module usually meant the named one. |
| [no-named-as-default-member](https://oxc.rs/docs/guide/usage/linter/rules/import/no-named-as-default-member) | Everywhere | Reading a named export through the default import (`pkg.helper`) works only by accident of how the module was compiled. |
| [no-self-import](https://oxc.rs/docs/guide/usage/linter/rules/import/no-self-import) | Everywhere | A module that imports itself gets its own bindings before they are initialised. |

## Off

| Rule | Why it is off |
| --- | --- |
| [consistent-type-specifier-style](https://oxc.rs/docs/guide/usage/linter/rules/import/consistent-type-specifier-style) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [default](https://oxc.rs/docs/guide/usage/linter/rules/import/default) | TypeScript reports it as TS1192 under the kit's compiler options, so the rule only repeats the compiler. |
| [export](https://oxc.rs/docs/guide/usage/linter/rules/import/export) | TypeScript reports it as TS2323 under the kit's compiler options, so the rule only repeats the compiler. |
| [exports-last](https://oxc.rs/docs/guide/usage/linter/rules/import/exports-last) | Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines. |
| [extensions](https://oxc.rs/docs/guide/usage/linter/rules/import/extensions) | Under `module: nodenext` TypeScript requires the extension (TS2835), and under bundler resolution none is needed. |
| [first](https://oxc.rs/docs/guide/usage/linter/rules/import/first) | Ordering belongs to oxfmt (`sortImports`) or to the author; a lint rule on it only makes commits that move lines. |
| [group-exports](https://oxc.rs/docs/guide/usage/linter/rules/import/group-exports) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [max-dependencies](https://oxc.rs/docs/guide/usage/linter/rules/import/max-dependencies) | The kit keeps one size limit, `complexity`, and never caps a file. |
| [named](https://oxc.rs/docs/guide/usage/linter/rules/import/named) | TypeScript reports it as TS2305 under the kit's compiler options, so the rule only repeats the compiler. |
| [namespace](https://oxc.rs/docs/guide/usage/linter/rules/import/namespace) | TypeScript reports it as TS2339 under the kit's compiler options, so the rule only repeats the compiler. |
| [newline-after-import](https://oxc.rs/docs/guide/usage/linter/rules/import/newline-after-import) | Blank lines belong to oxfmt. |
| [no-amd](https://oxc.rs/docs/guide/usage/linter/rules/import/no-amd) | `define` is not declared in an ES module, so TypeScript reports it (TS2304). |
| [no-anonymous-default-export](https://oxc.rs/docs/guide/usage/linter/rules/import/no-anonymous-default-export) | A Workers entry point (`export default { fetch }`) and every tool's config file (`vitest.config.ts`) export a default by contract. |
| [no-default-export](https://oxc.rs/docs/guide/usage/linter/rules/import/no-default-export) | A Workers entry point (`export default { fetch }`) and every tool's config file (`vitest.config.ts`) export a default by contract. |
| [no-duplicates](https://oxc.rs/docs/guide/usage/linter/rules/import/no-duplicates) | Two imports of one module bind the same module once; this is taste, and oxfmt's `sortImports` keeps them side by side. |
| [no-dynamic-require](https://oxc.rs/docs/guide/usage/linter/rules/import/no-dynamic-require) | `import/no-commonjs` refuses `require` itself. |
| [no-named-default](https://oxc.rs/docs/guide/usage/linter/rules/import/no-named-default) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-named-export](https://oxc.rs/docs/guide/usage/linter/rules/import/no-named-export) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-namespace](https://oxc.rs/docs/guide/usage/linter/rules/import/no-namespace) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [no-nodejs-modules](https://oxc.rs/docs/guide/usage/linter/rules/import/no-nodejs-modules) | The runtime layers ban what a runtime lacks; Workers runs many `node:` modules under `nodejs_compat`. |
| [no-relative-parent-imports](https://oxc.rs/docs/guide/usage/linter/rules/import/no-relative-parent-imports) | Module boundaries are a project's own decision; the rule bans every `../`, 5,102 findings in effect. |
| [no-unassigned-import](https://oxc.rs/docs/guide/usage/linter/rules/import/no-unassigned-import) | A bare import runs a module for its effect on purpose (a polyfill, instrumentation), and `noUncheckedSideEffectImports` makes TypeScript check that it resolves. |
| [no-webpack-loader-syntax](https://oxc.rs/docs/guide/usage/linter/rules/import/no-webpack-loader-syntax) | The kit has no webpack, and a `loader!path` specifier fails to resolve (TS2307). |
| [prefer-default-export](https://oxc.rs/docs/guide/usage/linter/rules/import/prefer-default-export) | Taste: both forms run the same, so a finding is a rewrite with no bug behind it. |
| [unambiguous](https://oxc.rs/docs/guide/usage/linter/rules/import/unambiguous) | The kit's `moduleDetection: force` makes every file a module. |
