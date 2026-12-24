<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: Node.js

The kit has **1** of these rules on and **10** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [no-path-concat](https://oxc.rs/docs/guide/usage/linter/rules/node/no-path-concat) | `node`, `bun` | `dirname + "/file"` breaks on Windows and on a trailing slash; `path.join(import.meta.dirname, "file")` does not. |

## Off

| Rule | Why it is off |
| --- | --- |
| [callback-return](https://oxc.rs/docs/guide/usage/linter/rules/node/callback-return) | Node APIs have promise forms (`node:fs/promises`); its findings in the survey are callbacks that return on purpose. |
| [exports-style](https://oxc.rs/docs/guide/usage/linter/rules/node/exports-style) | `import/no-commonjs` refuses CommonJS, the only code this rule reads. |
| [global-require](https://oxc.rs/docs/guide/usage/linter/rules/node/global-require) | `import/no-commonjs` refuses CommonJS, the only code this rule reads. |
| [handle-callback-err](https://oxc.rs/docs/guide/usage/linter/rules/node/handle-callback-err) | Node APIs have promise forms, whose rejections `typescript/no-floating-promises` tracks. |
| [no-exports-assign](https://oxc.rs/docs/guide/usage/linter/rules/node/no-exports-assign) | `import/no-commonjs` refuses CommonJS, the only code this rule reads. |
| [no-mixed-requires](https://oxc.rs/docs/guide/usage/linter/rules/node/no-mixed-requires) | `import/no-commonjs` refuses CommonJS, the only code this rule reads. |
| [no-new-require](https://oxc.rs/docs/guide/usage/linter/rules/node/no-new-require) | `import/no-commonjs` refuses CommonJS, the only code this rule reads. |
| [no-process-env](https://oxc.rs/docs/guide/usage/linter/rules/node/no-process-env) | Superseded by coding-kit/env-only-in-config, which covers process.env, Bun.env, Deno.env, and import.meta.env with one owner per finding. |
| [no-sync](https://oxc.rs/docs/guide/usage/linter/rules/node/no-sync) | A command-line tool and a service's start-up read files synchronously on purpose; the rule cannot tell them from a request path. |
| [no-top-level-await](https://oxc.rs/docs/guide/usage/linter/rules/node/no-top-level-await) | Every file is an ES module, where top-level `await` is part of the language. |
