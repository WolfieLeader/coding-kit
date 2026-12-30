# TypeScript atlas

How open-source TypeScript projects and companies type-check, lint, format and test TypeScript: the tools they run, the rules and compiler options they turn on and off, what their CI enforces, how they install packages, how they work with coding agents, and the facts behind the open choices of the first TypeScript slice (HTTP server and client, data access and validation, Node, Cloudflare Workers, React and Effect).

## Snapshot

- Date: 2026-12-13, for repository default branches, release tags, npm registry metadata, download counts and web pages. Links into source code are pinned to a tag or a commit. Facts read on 2026-12-24 say so: the React Compiler and Cloudflare's Oxlint config in [layers.md](layers.md), Vite+ and Rolldown in [tools.md](tools.md).
- Reference versions: TypeScript 7.0.2, oxlint 1.97.0 with oxlint-tsgolint 7.0.2009, typescript-eslint 8.75.0, ESLint 10.17.0, `@effect/tsgo` 0.78.0, Node.js 26, Hono 5.0.2, Effect 4.2.1. Each file lists the versions it read.

## Numbers

| Count | What was counted |
| ---: | --- |
| 355 | Repositories in the tooling survey ([repos.md](repos.md)), kept from 426 candidates: the 300 most-starred TypeScript repositories and 126 added by name. |
| 195 / 120 / 40 | Of the 355: repositories that run ESLint / oxlint / Biome. 41 run two linters; no linter was found in 38. |
| 288 / 75 | Of the 355: repositories whose tsconfig chain sets `strict: true` / `noUncheckedIndexedAccess`. |
| 46 / 1 | Of the 355: repositories that report unused disable directives / refuse inline config (`noInlineConfig`). |
| 889 | Built-in rules in oxlint 1.97.0, 62 of them type-aware ([rules.md](rules.md)). typescript-eslint 8.75.0 has 64 type-checked rules; oxlint has 62 of them. |
| 135 | TypeScript 7.0 compiler options, each with its default and survey count ([tsconfig.md](tsconfig.md)). |
| 107 | Repositories in the agent survey ([agents.md](agents.md)): 86 have an agent instruction file or a `.claude/` folder, and 34 publish an AI contribution policy. |
| 30 | Recurring checks, each with who states or runs it ([recurring-checks.md](recurring-checks.md)). |

## Files

| File | Contents |
| --- | --- |
| [tools.md](tools.md) | 18 type checkers, linters, formatters, dead-code, dependency-graph and scanning tools: version, license, provenance, configuration, output, inline suppression and whether it can be refused, offline behavior, TypeScript 7 status; pnpm install-policy defaults; an overlap table. |
| [rules.md](rules.md) | The oxlint rules by plugin and category, the type-aware set, and the typescript-eslint rules oxlint does not have. |
| [tsconfig.md](tsconfig.md) | The compiler options that change how strictly code is checked, 7.0 defaults and removals, and Node.js 26 type-stripping settings. |
| [repos.md](repos.md) | The 355 repositories: linters, formatters, type-checking, what their configuration turns off, CI, package installs and agent files. |
| [companies.md](companies.md) | What companies publish about their TypeScript quality practice. |
| [practitioners.md](practitioners.md) | Posts, talks, docs and tutorials by practitioners and tool maintainers. |
| [agents.md](agents.md) | Agent instruction files, the checks they point agents at, AI contribution policies and agent guidance, over 107 repositories. |
| [recurring-checks.md](recurring-checks.md) | Checks and practices that recur across companies, projects and practitioners. |
| [open-picks.md](open-picks.md) | Facts on HTTP servers and HTTP clients: versions, downloads, commit concentration, advisories, bundle size and benchmarks. |
| [layers.md](layers.md) | Node 26, Cloudflare Workers, React 19, Effect 4.2 and Zod 4.6, each with the lint rules and checks that exist for it. |
| [data-and-validation.md](data-and-validation.md) | Drizzle, Kysely and Prisma 7; Zod, Valibot, ArkType and Effect Schema. |
| [effect-stack.md](effect-stack.md) | Effect 4.2.1 module by module with its stability, the platform package for each runtime, `HttpClient` defaults, Effect's HTTP server against Hono 5 (run on Node, Bun and `workerd`), `effect/ui`, and monorepo constraints. Dated 2026-12-20. |
| [effect-ui-and-server.md](effect-ui-and-server.md) | `effect/ui` SSR, hydration, escaping and resource lifetimes; Effect's HTTP server errors, logs, body limits, shutdown and client timeouts (probed on Node 26); Effect on each runtime; Effect advisories. Dated 2026-12-20. |
| [schema-libraries.md](schema-libraries.md) | Valibot, ArkType and TypeBox beyond the trial in data-and-validation.md: cadence, package names, unknown keys, coercion, error contents, eval and precompile, extra speed and bundle rows, framework adapters, maintainer quotes. Dated 2026-12-20. |
| [nextjs.md](nextjs.md) | Next.js 16.5: versions and support, what changed in 16, runtimes, the server and client boundary in Next's words, 73 advisories from 2025 and 2026, and the ESLint and Oxlint Next rules. Dated 2026-12-20. |
| [astro.md](astro.md) | Astro 7.5: versions and support, what changed in 6 and 7, islands, zod-only Actions and collections, `astro:env`, runtimes, Oxlint on `.astro` files (run), TypeScript 7 support, and 43 advisories from 2025 and 2026. Dated 2026-12-20. |
| [vue-nuxt.md](vue-nuxt.md) | Vue 3.5 and Nuxt 4.7: versions, state shared on the server, runtime config, what `navigateTo` needs, cached and validated server routes, `vue-tsc` with TypeScript 7, Oxlint on `.vue` files (run), and the advisories. Dated 2026-12-30. |
| [svelte-sveltekit.md](svelte-sveltekit.md) | Svelte 5.63 and SvelteKit 3.7: versions, runes and what they replace, configuration and environment variables in 3, server-only code, redirects, CSRF, type checking through content mappers, Oxlint on `.svelte` files (run), and the advisories. Dated 2026-12-30. |
| [expo-react-native.md](expo-react-native.md) | Expo SDK 58 and React Native 0.89: versions, runtime globals, the Expo Modules API, Nitro and Turbo Modules side by side, and the documented security, crash and performance footguns. Dated 2026-12-30. |

## Method

- Repositories were read through the GitHub API and as raw files at each default branch. Configuration files were parsed; CI signals come from workflow files, package scripts and git hooks.
- Tool facts were read from tagged source and documentation, not from running the tools. Each file states where a claim rests on documentation alone.
- Package facts come from the npm registry, the npm downloads API, the OSV API and GitHub's contributor statistics, each method stated in the file that uses it.
- Quotes are verbatim. Company findings come from the companies' own posts, talks, documentation and public repositories.

## Coverage limits

- The agent survey reads root files only: nested `AGENTS.md` files and per-package tsconfig and lint configurations are not counted, so its counts are floors.
- The tooling survey matches configuration and workflow text: a rule set built in a loop or spread from an imported preset is missed, and a check that CI runs under another script name is not counted.
- A "declares" count means the package is a dependency, not that a script, workflow or hook runs it.
- Practitioner discussion comes from Hacker News. Reddit, Lobsters, X and Bluesky are not covered.
- Each file states its own limits where it has more.
