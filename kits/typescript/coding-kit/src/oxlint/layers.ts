import type { BanSpec, DecisionLayerName, LayerSpec } from "./types.ts";

const SCHEMA_JIT_USE =
  "`coding-kit effect-prebuild`, which writes Effect's `SchemaAOTCompiler` decoders to a source file at build time";
const SCHEMA_JIT_WHY =
  "`SchemaJITCompiler` builds decoders with `new Function`. Where that is refused, as on Workers, Effect falls back to its interpreter without a warning; in a `bun compile` executable on Bun 1.5.0 it decoded 100,000 records in 22.8 ms, against 9.0 ms for a module `SchemaAOTCompiler` wrote at build time.";

/** Effect's schema JIT builds decoders from strings, which Workers refuse and `bun compile` interprets. */
const SCHEMA_JIT_BANS: readonly BanSpec[] = [
  { import: "effect/schema", names: ["SchemaJITCompiler"], use: SCHEMA_JIT_USE, why: SCHEMA_JIT_WHY },
  { import: "effect/schema/SchemaJITCompiler", use: SCHEMA_JIT_USE, why: SCHEMA_JIT_WHY },
];

export const layerSpecs: Readonly<Record<DecisionLayerName, LayerSpec>> = {
  base: {
    layer: "base",
    axis: "base",
    why: "Every TypeScript project gets the compiler options, the formatter settings and the bans here.",
    generated: ["**/*.zod.gen.js", "**/*.zod.gen.d.ts", "**/*.effect.gen.js", "**/*.effect.gen.d.ts"],
    bans: [
      {
        property: "Math.random",
        use: "crypto.getRandomValues or crypto.randomUUID",
        why: "`Math.random` is predictable, so an id, token or sample drawn from it can be guessed.",
      },
      {
        property: "Promise.allKeyed",
        use: "`Effect.all({ ... }, { concurrency: N })` inside Effect, or `Promise.all([...])` outside Effect",
        why: "TypeScript 7.1 includes `Promise.allKeyed` in `--lib esnext`, but Node 26 and current runtimes return `undefined` at runtime.",
      },
      {
        property: "Promise.allSettledKeyed",
        use: '`Effect.all({ ... }, { concurrency: N, mode: "either" })` inside Effect, or `Promise.allSettled([...])` outside Effect',
        why: "TypeScript 7.1 includes `Promise.allSettledKeyed` in `--lib esnext`, but Node 26 and current runtimes return `undefined` at runtime.",
      },
    ],
  },
  node: {
    layer: "node",
    axis: "runtime",
    why: "Code that runs on Node 26 gets Node's module resolution and Node's types.",
  },
  bun: {
    layer: "bun",
    axis: "runtime",
    why: "Code that runs on Bun 1.5, under `bun run` or compiled by `bun compile`, gets Bun's types and the backend rules that Node code gets.",
  },
  "bun-compile": {
    layer: "bun-compile",
    axis: "runtime",
    why: "A program built with `bun compile` interprets code that it builds from strings at run time instead of compiling it ahead of time, so in a 100k-record trial on Bun 1.5.0 `z.compile()` took 17 ms there and parsers prebuilt by `coding-kit zod-prebuild` took 3.3 ms. The layer includes the `bun` layer.",
    bans: SCHEMA_JIT_BANS,
  },
  "cloudflare-workers": {
    layer: "cloudflare-workers",
    axis: "runtime",
    why: "Code that runs on Cloudflare Workers gets the runtime's generated types and no Node globals.",
    generated: ["worker-configuration.d.ts"],
    bans: SCHEMA_JIT_BANS,
  },
  react: {
    layer: "react",
    axis: "ui",
    why: "React 19 is the kit's UI library, and React Compiler 1.0 memoizes components so no one writes useMemo or useCallback for speed.",
    bans: [
      {
        import: "react",
        names: ["forwardRef"],
        use: "a `ref` prop on the function component",
        why: "React 19 passes ref as a prop, so forwardRef is no longer necessary and react.dev lists it under legacy APIs.",
      },
      {
        import: "react",
        names: ["createElement"],
        use: "JSX",
        why: "React lists createElement under legacy APIs, and the kit's JSX rules do not read it: on oxlint 1.100.0, jsx-key, jsx-no-script-url and alt-text reported a missing key, a javascript: URL and an image without alt written in JSX, and none of the three written with createElement.",
      },
      {
        import: "prop-types",
        use: "TypeScript prop types",
        why: "React 19 removed propTypes checks, so they are silently ignored and check nothing.",
      },
      {
        import: "effect/ui",
        use: 'React, this package\'s `frontend`, or `frontend: "effect-ui"` in a package of its own',
        why: "Effect UI renders its own component tree, so one package with both gets two renderers and two state models.",
      },
      {
        import: "effect/ui/*",
        use: 'React, this package\'s `frontend`, or `frontend: "effect-ui"` in a package of its own',
        why: "Effect UI renders its own component tree, so one package with both gets two renderers and two state models.",
      },
      ...["vue", "vue/*", "svelte", "svelte/*"].map((specifier) => ({
        import: specifier,
        use: "React, this package's `frontend`, or the other one in a package of its own",
        why: "Each of them renders its own component tree, so one package with both gets two renderers and two state models.",
      })),
    ],
  },
  "react-native": {
    layer: "react-native",
    axis: "runtime",
    why: "Code that runs on phones under React Native's Hermes engine has no DOM, no `crypto` global and no `Temporal`, and what it stores or ships can be read on the device.",
    bans: [
      {
        property: "Math.random",
        use: "`getRandomValues` or `randomUUID` from `expo-crypto`",
        why: "`Math.random` is predictable, so an id, token or sample drawn from it can be guessed. React Native has no global `crypto`.",
      },
      {
        import: "react-native",
        names: ["SafeAreaView"],
        use: "`react-native-safe-area-context`",
        why: "React Native deprecates its `SafeAreaView`, which pads nothing on Android.",
      },
      {
        import: "moment",
        use: "`Intl.DateTimeFormat`, with `date-fns` for arithmetic",
        why: "`moment` is in maintenance mode and ships mutable date objects and un-treeshakable locales. Hermes has no `Temporal`.",
        exceptLayers: ["effect"],
      },
    ],
  },
  "effect-ui": {
    layer: "effect-ui",
    axis: "ui",
    why: "Effect UI (`effect/ui`, marked experimental in Effect 4.2) renders components, routes and queries as Effects, with Effect Schema fields, and renders on the server with `HtmlServer` (`HtmlServerVite` for Vite).",
    bans: [
      ...["react", "react-dom", "react/*", "react-dom/*"].map((specifier) => ({
        import: specifier,
        use: 'Effect UI (`effect/ui`), this package\'s `frontend`, or `frontend: "react"` in a package of its own',
        why: "React renders its own component tree, so one package with both gets two renderers and two state models.",
      })),
      ...["vue", "vue/*", "svelte", "svelte/*"].map((specifier) => ({
        import: specifier,
        use: "Effect UI (`effect/ui`), this package's `frontend`, or the other one in a package of its own",
        why: "Each of them renders its own component tree, so one package with both gets two renderers and two state models.",
      })),
    ],
  },
  vue: {
    layer: "vue",
    axis: "ui",
    why: "Vue 3.5 with `<script setup>`: props, refs and computed values that the compiler and `vue-tsc` type. Oxlint reads the script of a `.vue` file and not its template.",
    bans: ["react", "react-dom", "react/*", "react-dom/*", "svelte", "svelte/*", "effect/ui", "effect/ui/*"].map(
      (specifier) => ({
        import: specifier,
        use: "Vue, this package's `frontend`, or the other one in a package of its own",
        why: "Each of them renders its own component tree, so one package with both gets two renderers and two state models.",
      }),
    ),
  },
  svelte: {
    layer: "svelte",
    axis: "ui",
    why: "Svelte 5 with runes: `$props`, `$state` and `$derived` say what is reactive, in components and in `.svelte.ts` files. Oxlint reads the scripts of a `.svelte` file and not its markup.",
    bans: [
      ...["react", "react-dom", "react/*", "react-dom/*", "vue", "vue/*", "effect/ui", "effect/ui/*"].map(
        (specifier) => ({
          import: specifier,
          use: "Svelte, this package's `frontend`, or the other one in a package of its own",
          why: "Each of them renders its own component tree, so one package with both gets two renderers and two state models.",
        }),
      ),
      {
        import: "svelte",
        names: ["createEventDispatcher"],
        use: "a callback prop (`let { onclose } = $props()`)",
        why: "Svelte 5 deprecates `createEventDispatcher`; a callback prop is typed, and a parent that forgets a required one gets a type error.",
      },
      {
        import: "svelte",
        names: ["beforeUpdate"],
        use: "`$effect.pre`",
        why: "`beforeUpdate` throws in a component that uses runes.",
      },
      {
        import: "svelte",
        names: ["afterUpdate"],
        use: "`$effect`",
        why: "`afterUpdate` throws in a component that uses runes.",
      },
      {
        import: "svelte/legacy",
        use: "runes, and plain event handlers",
        why: "Svelte's migration script writes these helpers to keep Svelte 4 behavior; new code has none to keep.",
      },
    ],
  },
  "tanstack-start": {
    layer: "tanstack-start",
    axis: "framework",
    why: "TanStack Start is the kit's full-stack React framework, with type-safe routes, server functions that validate their input, and SSR on Node or Workers.",
    needs: ["react", "runtime"],
    generated: ["src/routeTree.gen.ts"],
  },
  nextjs: {
    layer: "nextjs",
    axis: "framework",
    why: "Next.js 16 with the App Router: Server Components, Server Actions that take untrusted input, and route answers (`redirect`, `notFound`) that throw. `next start` runs on Node, Bun is a verified adapter, and Cloudflare Workers runs it through `@opennextjs/cloudflare`.",
    needs: ["react", "runtime"],
    generated: ["next-env.d.ts"],
    bans: [
      {
        import: "next/legacy/image",
        use: "`next/image`",
        why: "Next 16 deprecates `next/legacy/image`; its upgrade guide replaces it with `next/image`.",
      },
      {
        import: "webpack",
        use: "Turbopack, configured under `turbopack` in next.config",
        why: "Next 16 builds with Turbopack, and `next build` fails on a custom webpack config unless run with `--webpack`.",
      },
    ],
  },
  astro: {
    layer: "astro",
    axis: "framework",
    why: "Astro 7 renders pages on Node or Workers and hydrates islands from any UI integration; its Actions and content collections validate with the zod 4 that `astro/zod` re-exports.",
    needs: ["runtime"],
    generated: [".astro/**"],
    // The paths as well as `zod/*`: they replace the web-app layer's `zod/mini` bans of the same paths.
    bans: [
      ...["zod", "zod/*", "zod/v4", "zod/v3", "@zod/mini", "astro:schema"].map((specifier) => ({
        import: specifier,
        use: "`z` from `astro/zod`",
        why: "`astro/zod` re-exports the zod 4 that Astro's Actions and content collections were built against, so schemas match the version Astro parses them with; `astro:schema` is deprecated and goes away in Astro 8.",
      })),
      {
        import: "astro:content",
        names: ["z"],
        use: "`z` from `astro/zod`",
        why: "`z` from `astro:content` is deprecated since Astro 6 and goes away in Astro 8.",
      },
    ],
  },
  nuxt: {
    layer: "nuxt",
    axis: "framework",
    why: "Nuxt 4 renders Vue on a server and serves `server/` routes through Nitro. Its docs say never to keep a `ref` at module scope, to return `navigateTo` from middleware, and to keep secrets out of `runtimeConfig.public`.",
    needs: ["vue", "runtime"],
    generated: [".nuxt/**", ".output/**"],
  },
  sveltekit: {
    layer: "sveltekit",
    axis: "framework",
    why: "SvelteKit 3 renders Svelte on a server, with `load` functions, form actions and endpoints that take untrusted input. `redirect` and `error` throw, and its build keeps server-only modules out of the browser.",
    needs: ["svelte", "runtime"],
    generated: [".svelte-kit/**"],
    bans: [
      ...["$env/static/private", "$env/dynamic/private", "$env/static/public", "$env/dynamic/public"].map(
        (specifier) => ({
          import: specifier,
          use: "`$app/env/private` or `$app/env/public`, with each variable declared in `src/env.ts`",
          why: "SvelteKit 3 deprecates the `$env/*` modules, which check no value; `defineEnvVars` checks each one with a schema when the app starts.",
        }),
      ),
      {
        import: "$app/stores",
        use: "`$app/state`",
        why: "SvelteKit 3 removed `$app/stores`, and importing it throws.",
      },
      {
        import: "$app/environment",
        use: "`$app/env`",
        why: "SvelteKit 3 deprecates `$app/environment` and moved what it exports to `$app/env`.",
      },
      {
        import: "@sveltejs/kit",
        names: ["json"],
        use: "`Response.json()`",
        why: "SvelteKit 3 deprecates its own `json` helper for the platform's.",
      },
    ],
  },
  expo: {
    layer: "expo",
    axis: "framework",
    why: "Expo SDK 58 builds React Native apps for Android, iOS and the web, with file-based routes, native modules in Swift and Kotlin, and encrypted storage.",
    needs: ["react", "runtime"],
    generated: ["expo-env.d.ts", ".expo/**"],
  },
  effect: {
    layer: "effect",
    axis: "style",
    why: "Effect 4 is the kit's recommended application style: typed errors, dependencies, concurrency and resources in one model.",
    bans: [
      {
        import: "@effect/schema",
        use: '`Schema` from "effect", or the package\'s `schema` choice',
        why: "Effect 4 moved Schema into `effect`; `@effect/schema` is version 3.",
      },
      {
        import: "@effect/platform",
        use: 'the platform modules of "effect" with "@effect/platform-node" or "@effect/platform-browser"',
        why: "Effect 4 moved the platform abstractions into `effect`; the old package is version 3.",
      },
      {
        import: "@effect/rpc",
        use: 'the RPC modules under "effect/rpc"',
        why: "Effect 4 moved RPC into `effect`; the old package is version 3.",
      },
      {
        import: "@effect/cli",
        use: 'the CLI modules under "effect/cli"',
        why: "Effect 4 moved the CLI module into `effect`; the old package is version 3.",
      },
      {
        import: "@effect/cluster",
        use: 'the cluster modules under "effect/cluster"',
        why: "Effect 4 moved cluster into `effect`; the old package is version 3.",
      },
      {
        import: "@effect/sql",
        use: "the project's Drizzle pick (`drizzle-orm/postgres`)",
        why: "The kit uses Drizzle 1.0 as the single SQL layer wrapped in `Effect.tryPromise`.",
      },
      {
        import: "@effect/ai",
        use: 'the AI modules under "effect/ai"',
        why: "Effect 4 moved AI into `effect`; the old package is version 3.",
      },
      {
        import: "@effect/workflow",
        use: 'the workflow modules under "effect/workflow"',
        why: "Effect 4 moved workflows into `effect`; the old package is version 3.",
      },
      {
        import: "@effect/experimental",
        use: 'the modules of "effect"',
        why: "Effect 4 moved the experimental modules into `effect`; the old package is version 3.",
      },
      {
        import: "@effect/typeclass",
        use: 'the modules of "effect"',
        why: "The type class package is version 3 and has no Effect 4 release.",
      },
      {
        import: "@effect/printer",
        use: 'the modules of "effect"',
        why: "The printer package is version 3 and has no Effect 4 release.",
      },
      {
        import: "@effect/language-service",
        use: "@effect/tsgo",
        why: "`@effect/tsgo` is Effect's language service for TypeScript 7 and tsrs; the old package plugs into TypeScript 5.",
      },
      {
        import: "fp-ts",
        use: "Effect",
        why: "Effect replaces fp-ts, and two functional libraries give two `Option` and two `Either` types.",
      },
      {
        import: "fp-ts/*",
        use: "Effect",
        why: "Effect replaces fp-ts, and two functional libraries give two `Option` and two `Either` types.",
      },
      {
        import: "neverthrow",
        use: "the typed error channel of Effect",
        why: "An Effect carries its error type; a second Result type has to be converted at every boundary.",
      },
      {
        import: "true-myth",
        use: "Option and the typed error channel of Effect",
        why: "Effect has Option and a typed error channel; a second library has to be converted at every boundary.",
      },
      {
        import: "purify-ts",
        use: "Option and the typed error channel of Effect",
        why: "Effect has Option and a typed error channel; a second library has to be converted at every boundary.",
      },
      {
        import: "ts-results",
        use: "the typed error channel of Effect",
        why: "An Effect carries its error type; a second Result type has to be converted at every boundary.",
      },
      {
        import: "p-retry",
        use: "Effect.retry with a Schedule",
        why: "Effect's retry composes with interruption and timeouts; a promise retry loop does not.",
      },
      {
        import: "async-retry",
        use: "Effect.retry with a Schedule",
        why: "Effect's retry composes with interruption and timeouts; a promise retry loop does not.",
      },
      {
        import: "p-limit",
        use: "Effect.forEach with `concurrency`, or a Semaphore",
        why: "Effect bounds concurrency and interrupts the rest on failure; a promise limiter leaves them running.",
      },
      {
        import: "p-queue",
        use: "Effect.forEach with `concurrency`, or a Queue",
        why: "Effect bounds concurrency and interrupts the rest on failure; a promise queue leaves them running.",
      },
      {
        import: "date-fns",
        use: 'DateTime from "effect"',
        why: "Effect's AGENTS.md says to use DateTime instead of Date, and a second date library gives two time models.",
      },
      {
        import: "dayjs",
        use: 'DateTime from "effect"',
        why: "Effect's AGENTS.md says to use DateTime instead of Date, and a second date library gives two time models.",
      },
      {
        import: "luxon",
        use: 'DateTime from "effect"',
        why: "Effect's AGENTS.md says to use DateTime instead of Date, and a second date library gives two time models.",
      },
      {
        import: "moment",
        use: 'DateTime from "effect"',
        why: "Effect's AGENTS.md says to use DateTime instead of Date, and a second date library gives two time models.",
      },
    ],
  },
  service: {
    layer: "service",
    axis: "role",
    why: "A service serves requests, so it reads its configuration once at start and takes the HTTP server pick.",
    needs: ["runtime"],
  },
  "web-app": {
    layer: "web-app",
    axis: "role",
    why: "A web app ships its code to every reader's browser, so it needs the DOM types and pays for every byte of its bundle.",
    needs: ["ui"],
  },
  library: {
    layer: "library",
    axis: "role",
    why: "A library is imported by other projects, so it emits JavaScript and declaration files and never prints into its caller's output.",
    needs: ["runtime"],
  },
  cli: {
    layer: "cli",
    axis: "role",
    why: "A command-line tool prints to its caller and ends with an exit status, so it may use the console and `process.exit`.",
    needs: ["runtime"],
  },
  browser: {
    layer: "browser",
    axis: "runtime",
    why: "Code that runs in the browser gets DOM types and Vite client types without Node globals.",
  },
};
