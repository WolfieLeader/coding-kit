# TypeScript kit

TypeScript, HTML and CSS: the decisions ship as the [`coding-kit`](coding-kit/README.md) npm package, and the starter files to copy are in [`templates/`](templates/README.md).

| Folder | What it is |
| --- | --- |
| [`coding-kit/`](coding-kit/README.md) | The npm package: 843 decided Oxlint rules, 100 custom Oxlint rules, `tsconfig` bases, Stylelint, `html-validate` and Knip configs, and the bundled `coding-kit` skill. |
| [`templates/`](templates/README.md) | Runtime helpers, Vitest, Playwright, `e2e` and `tear` setups, TLA+ models, and stack starters, each with its test. |

## Quick start

Requires Node.js 26 or later. Install the package and its core peers, then follow the package's [Quick Start](coding-kit/README.md#quick-start-) for `oxlint.config.ts` and `tsconfig.json`:

```sh
pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
```
