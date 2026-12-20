import type { BanSpec, DecisionLayerName, LayerSpec } from "./types.ts";

/** Effect's schema JIT builds decoders from strings, which Workers refuse and `bun compile` interprets. */
const SCHEMA_JIT_BAN: BanSpec = {
  import: "effect/schema",
  names: ["SchemaJITCompiler"],
  use: "`coding-kit effect-prebuild`, which writes Effect's `SchemaAOTCompiler` decoders to a source file at build time",
  why: "`SchemaJITCompiler` builds decoders with `new Function`. Where that is refused, as on Workers, Effect falls back to its interpreter without a warning; in a `bun compile` executable on Bun 1.5.0 it decoded 100,000 records in 22.8 ms, against 9.0 ms for a module `SchemaAOTCompiler` wrote at build time.",
};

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
    bans: [SCHEMA_JIT_BAN],
  },
  workers: {
    layer: "workers",
    axis: "runtime",
    why: "Code that runs on Cloudflare Workers gets the runtime's generated types and no Node globals.",
    generated: ["worker-configuration.d.ts"],
    bans: [SCHEMA_JIT_BAN],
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
        why: "React lists createElement under legacy APIs, and the kit's JSX rules do not read it: on oxlint 1.98.0, jsx-key, jsx-no-script-url and alt-text reported a missing key, a javascript: URL and an image without alt written in JSX, and none of the three written with createElement.",
      },
      {
        import: "prop-types",
        use: "TypeScript prop types",
        why: "React 19 removed propTypes checks, so they are silently ignored and check nothing.",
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
  effect: {
    layer: "effect",
    axis: "style",
    why: "Effect 4 is the kit's single TypeScript application style for typed errors, dependencies, concurrency, and resources (paired with Zod 4, Drizzle, Hono, and TanStack Start).",
    bans: [
      {
        import: "@effect/schema",
        use: 'Zod 4 ("zod" / "zod/mini")',
        why: "The kit uses Zod 4 as the single schema language across server, browser, and Effect boundaries.",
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
    bans: [
      {
        import: "hono/quick",
        use: '`import { Hono } from "hono"`',
        why: "Hono's docs recommend `hono` for servers that stay up and keep `hono/quick` for platforms that start the app on every request; its LinearRouter checks routes one by one, so with 200 routes on Bun 1.5.0 a request took 23 µs against 0.8 µs.",
      },
      {
        import: "hono/tiny",
        use: '`import { Hono } from "hono"`',
        why: "Hono's docs recommend `hono` for servers that stay up and keep `hono/tiny`, the smallest router, for platforms with limited resources; with 200 routes on Bun 1.5.0 a request took 4 µs against 0.8 µs.",
      },
    ],
  },
  "web-app": {
    layer: "web-app",
    axis: "role",
    why: "A web app ships its code to every reader's browser, so it needs the DOM types and pays for every byte of its bundle.",
    needs: ["ui"],
    bans: [
      {
        import: "zod",
        use: "zod/mini",
        why: "Zod Mini has the same validation as zod with a function API that bundlers can tree-shake; zod's own example bundles to 2.12 kB gzip with zod/mini and 5.91 kB with zod.",
      },
      {
        import: "zod/v4",
        use: "zod/mini",
        why: "The zod/v4 path is the full zod API under another path, so it ships the same methods that bundlers cannot tree-shake.",
      },
      {
        import: "zod/v3",
        use: "zod/mini",
        why: "The zod/v3 path is the zod 3 API, kept in the package so libraries can still support zod 3 users, and it cannot be tree-shaken.",
      },
      {
        import: "@zod/mini",
        use: "zod/mini",
        why: "The @zod/mini package only re-exports zod/mini from its zod peer, so it is a second package to keep on zod's version.",
      },
    ],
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
