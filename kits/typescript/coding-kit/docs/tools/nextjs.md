<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: Next.js

The kit has **3** of these rules on and **18** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [inline-script-id](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/inline-script-id) | `nextjs` | Next's scripts guide: "An `id` property must be assigned for inline scripts in order for Next.js to track and optimize the script." |
| [no-assign-module-variable](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-assign-module-variable) | `nextjs` | Next's bundlers reserve `module`; Next's message says assigning it is highly likely to cause errors, and renaming the variable is always safe. `eslint-config-next` sets it to error. |
| [no-async-client-component](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-async-client-component) | `nextjs` | React does not support async Client Components, so Next's message says an `async` component in a `"use client"` file "will cause an error"; TypeScript accepts it. |

## Off

| Rule | Why it is off |
| --- | --- |
| [google-font-display](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/google-font-display) | A speed hint for a hand-written Google Fonts `<link>`; `next/font` self-hosts fonts, and a missing `display` value is not a bug. |
| [google-font-preconnect](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/google-font-preconnect) | A speed hint for a hand-written Google Fonts `<link>`; `next/font` self-hosts fonts, so there is no origin to preconnect to. |
| [next-script-for-ga](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/next-script-for-ga) | A speed hint to load Google Analytics through `next/script` or `@next/third-parties`; an inline tag still records the visit. |
| [no-before-interactive-script-outside-document](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-before-interactive-script-outside-document) | Pages Router only: the App Router places `beforeInteractive` scripts in the root layout, and the `nextjs-router` pick bans `next/document`. |
| [no-css-tags](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-css-tags) | A speed hint against `<link rel="stylesheet">`; the stylesheet still applies. |
| [no-document-import-in-page](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-document-import-in-page) | Pages Router only (`pages/_document`); the `nextjs-router` pick bans `next/document` everywhere. |
| [no-duplicate-head](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-duplicate-head) | Pages Router only (`pages/_document`); the `nextjs-router` pick bans `next/document`. |
| [no-head-element](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-head-element) | Pages Router only: it checks `pages/`, and the App Router's root layout writes `<head>` on purpose. |
| [no-head-import-in-document](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-head-import-in-document) | Pages Router only (`pages/_document`); the `nextjs-head` pick bans `next/head`. |
| [no-html-link-for-pages](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-html-link-for-pages) | Pages Router only: it reads the `pages/` folder, and an `<a>` to an internal page still navigates, with a full load. |
| [no-img-element](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-img-element) | A speed hint for `next/image`; `<img>` is right for SVGs, static exports and images the optimizer does not serve, and `coding-kit/require-image-dimensions` keeps the layout-shift check. |
| [no-page-custom-font](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-page-custom-font) | Pages Router only (`pages/_document`), and a speed hint; `next/font` loads fonts in the App Router. |
| [no-script-component-in-head](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-script-component-in-head) | Pages Router only: it needs `next/head`, which the `nextjs-head` pick bans. |
| [no-styled-jsx-in-document](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-styled-jsx-in-document) | Pages Router only (`pages/_document`); the `nextjs-router` pick bans `next/document`. |
| [no-sync-scripts](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-sync-scripts) | A speed hint: a script without `async` or `defer` blocks rendering but runs correctly, and some (consent managers) must run before the page. |
| [no-title-in-document-head](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-title-in-document-head) | Pages Router only: it needs `Head` from `next/document`, which the `nextjs-router` pick bans. |
| [no-typos](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-typos) | Pages Router only: it checks the names of `getStaticProps`, `getStaticPaths` and `getServerSideProps` exports under `pages/`, which the App Router does not call. |
| [no-unwanted-polyfillio](https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-unwanted-polyfillio) | It reports a Polyfill.io feature that Next already ships, a duplicate download, not the compromised domain itself. |
