# TypeScript, HTML and CSS

Path A suits most repositories. Take path B when one keeps its own linter config.

## Path A: install the package and name your stack

1. Install the core peers at exact versions, within your `pnpm-workspace.yaml` release-age policy:

   ```sh
   pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
   ```

   Add optional peers only for tools you use:
   - HTML and CSS: `stylelint`, `stylelint-plugin-use-baseline`, `html-validate`
   - Dead code: `knip`
   - Effect: `effect`, `@effect/tsgo`

2. Create `oxlint.config.ts` with `defineCodingKitConfig()`. Name where the code runs (`runtime`, required) and how it is written (`style`: `"effect"`, recommended, or `"plain"`, required at the root), then what it uses: `server` (`"hono"` | `"effect-server"`), `frontend` (`"react"` | `"effect-ui"` | `"vue"` | `"svelte"`), `framework` (`"tanstack-start"` | `"nextjs"` | `"astro"` | `"nuxt"` | `"sveltekit"` | `"expo"`), `nativeModules` (`"expo"` | `"nitro"` | `"turbo"`, when the package writes its own native modules), `schema` (`"zod"` | `"effect-schema"` | `"none"`), and `kind` (`"service"` | `"library"` | `"cli"`) when nothing else implies it:

   ```ts
   import { defineCodingKitConfig } from "coding-kit";

   export default defineCodingKitConfig({
     runtime: ["node"],
     style: "effect",
     server: "hono",
     paths: {
       config: ["src/config.ts"],
     },
   });
   ```

   In a monorepo, list each package by folder in one root config (`packages: { "apps/api": { runtime: ["node"], server: "hono" } }`); each file belongs to its nearest package, and packages inherit `style` and `schema`. A config per workspace package works too. Check the effective config in CI with `checkEffectiveConfig(JSON.parse(oxlintPrintConfig))`.

3. Wire the companion configs only for tools installed in step 1:
   - `oxfmt.config.ts`: `import { oxfmtConfig } from "coding-kit"; export default oxfmtConfig();`
   - `tsconfig.json`: `"extends": ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/node.json", "coding-kit/tsconfig/effect.json"]` with an explicit `"include": ["src/**/*.ts", "src/**/*.tsx"]` (swap `node.json` for `cloudflare-workers.json`, `bun.json`, `browser.json`, `react.json`, `react-native.json`, `tanstack-start.json` or `library.json`). Run `pnpm exec effect-tsgo tsrs --noEmit` for the Effect 4 diagnostics.
   - Astro packages: make the `typecheck` script `astro check`. `tsc` skips `.astro` files, so only `astro check` type-checks their frontmatter and templates.
   - Next.js packages: make the `typecheck` script `next typegen && tsc --noEmit`. Route types and `next-env.d.ts` come only from `next dev`, `next build` or [`next typegen`](https://nextjs.org/docs/app/api-reference/cli/next#next-typegen-options), so a bare `tsc` in CI checks no route types.
   - Nuxt packages: make the `typecheck` script `nuxt typecheck`. Nuxt writes its own tsconfigs. Vue packages without Nuxt extend `vue.json` and run `vue-tsc --noEmit`, on TypeScript 6.
   - Svelte packages: keep `svelte.json` out of `tsconfig.json`, where it stops `oxlint --type-aware`. Put `{ "extends": ["./tsconfig.json", "coding-kit/tsconfig/svelte.json"] }` in `tsconfig.svelte.json`, and make the `typecheck` script `svelte-check --tsconfig tsconfig.svelte.json`.
   - Expo and React Native packages: use `runtime: ["react-native"]`, and extend `base.json`, `react.json` and `react-native.json`. With their own native modules, copy [`check-native-modules.ts`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/typescript/templates/native-modules/README.md): no compiler compares the TypeScript side with Swift and Kotlin.
   - Optional: `stylelint.config.mjs` (`stylelintConfig`), `.htmlvalidate.mjs` (`htmlValidateConfig`), `knip.config.ts` (`knipConfig`), all imported from `"coding-kit"`.

4. When the repository has feature folders or packages that should stay apart, write `test/architecture.test.ts` with `checkArchitecture()` from `"coding-kit/architecture"` ([Module boundaries](https://github.com/WolfieLeader/coding-kit/blob/main/kits/typescript/coding-kit/README.md#module-boundaries)). Give each import between modules that exists today an edge with its real reason, or tell the user which ones have none.

5. When a report isn't clear, open the rule's page: `coding-kit(no-shell-exec)` is `node_modules/coding-kit/docs/rules/no-shell-exec.md`, with a bad and a good example.

## Path B: only some rules

When a repository keeps its own linter config and wants specific custom rules:

1. Register `"coding-kit/plugin"` in `jsPlugins` and turn on individual `coding-kit/<rule>` entries, including any rule in `OPT_IN_KIT_RULES`.
2. To vendor rules into a local folder (for example `tools/oxlint-rules/`), copy the chosen files from `kits/typescript/coding-kit/src/plugin/rules/` with the shared `kits/typescript/coding-kit/src/plugin/ast.ts`, and add a flagged and a clean fixture test for each.

## Legacy repositories

- Turn `coding-kit` on package by package in a monorepo, new packages first.
- Run `pnpm exec oxlint --suppress-all` once and commit `oxlint-suppressions.json`. It holds the violations of that day, so only new ones fail. Fix the locked rules' violations first: the diff guard (section 4 of `SKILL.md`) refuses them there. Run `pnpm exec oxlint --prune-suppressions` after each fix; the guard fails when the file grows.
- Narrow each temporary exception with `override({ files, rules, reason, expires, issue, deleteWhen })`, which throws once its date has passed (at most 30 days ahead), never with broad `disable` comments.
