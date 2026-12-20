# Data access and validation

Facts on three SQL libraries (Drizzle, Kysely, Prisma 7) and five validation libraries (Zod, Valibot, ArkType, TypeBox, Effect Schema). Data as of 2026-12-13; the trial section, as of 2026-12-20. Downloads are for the week of 2026-12-06 to 2026-12-12 (`api.npmjs.org/downloads/point/last-week`). Commit concentration uses the method in [open-picks.md](open-picks.md#method). Docs pages were read on 2026-12-13.

## SQL: Drizzle, Kysely and Prisma 7

| Fact | Drizzle | Kysely | Prisma 7 |
| --- | --- | --- | --- |
| Latest version | `drizzle-orm` 0.45.4 (2026-10-08) on `latest`; 1.0.0-rc.6 (2026-11-20) on `rc`. `drizzle-kit` 0.31.11 (2026-09-21). | `kysely` 0.29.9 (2026-11-12); 0.30.0-beta.3 on `next` | `@prisma/client` 7.10.1 (2026-10-15). On npm, `prisma@latest` is 8.0.0-rc.43 (2026-12-11), a new CLI from the prisma/prisma-cli repository; `prisma@prev` is 7.10.1. |
| License | `drizzle-orm` Apache-2.0, `drizzle-kit` MIT | MIT | Apache-2.0 |
| Downloads/week | `drizzle-orm` 54,398,821; `drizzle-kit` 45,280,264 | 33,284,098 | `prisma` 27,082,955; `@prisma/client` 25,833,571 |
| GitHub stars | 36,602 | 14,414 | 47,821 (prisma/orm, formerly prisma/prisma) |
| Commit concentration, 52 weeks | The default branch `main` has 18 commits. Tag `v1.0.0-rc.6` has diverged from `main`: 2,333 commits ahead and 33 behind (GitHub compare API). So the default-branch count does not cover 1.0 work. | 415 commits by 26 authors; the top author wrote 387 (93%) | 8,677 commits by 49 authors; 1 author covers 50% |
| SQL migration output | "`drizzle-kit generate` lets you generate SQL migrations based on your Drizzle schema upon declaration or on subsequent schema changes." ([docs](https://orm.drizzle.team/docs/drizzle-kit-generate)). The 1.0 layout is `drizzle/<timestamp>_<name>/migration.sql` plus `snapshot.json` ("Folders v3", [v1.0.0-beta.2](https://github.com/drizzle-team/drizzle-orm/releases/tag/v1.0.0-beta.2)). | Migrations are TypeScript or JavaScript modules exporting `up(db)` and `down(db)`, run by `Migrator` and tracked in the `kysely_migration` table. "Migrations need to be "frozen in time"". The page describes no schema diffing or SQL generation ([kysely.dev/docs/migrations](https://kysely.dev/docs/migrations)). | "A `prisma/migrations` folder with a sub-folder and `migration.sql` file for each migration", plus `migration_lock.toml` ([docs](https://www.prisma.io/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/migration-histories)). `migrate dev` "requires a shadow database". Prisma 8 RC migrations are `migration.ts`, `ops.json` and `migration.json` per folder ([Prisma blog](https://www.prisma.io/blog/typescript-migrations-in-prisma-next)). |
| Type-safety model | Schema written in TypeScript: it "serves as the source of truth for future modifications in queries (using Drizzle-ORM) and migrations (using Drizzle-Kit)" ([docs](https://orm.drizzle.team/docs/sql-schema-declaration)) | A database interface type passed to the `Kysely` constructor: "you're required to provide a database schema type definition to the Kysely constructor. In many cases, defining your database schema definitions manually is good enough." Codegen is third party, e.g. `kysely-codegen` 0.20.0 ([docs](https://kysely.dev/docs/generating-types)). | A generated client: "Prisma Client is an auto-generated and type-safe query builder that's *tailored* to your data", generated from `schema.prisma` ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/introduction)) |
| Cloudflare D1 | `drizzle-orm/d1`: "Drizzle ORM fully supports the Cloudflare D1 database and Cloudflare Workers environment." ([docs](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1)) | Community dialect only. Core dialects are PostgreSQL, MySQL, MSSQL, SQLite and PGlite ([kysely.dev/docs/dialects](https://kysely.dev/docs/dialects)). `kysely-d1` 0.4.0 was last published 2025-04-19. | `@prisma/adapter-d1` 7.10.1, with generator `provider = "prisma-client"` and `runtime = "cloudflare"`. "Cloudflare D1 does not use `prisma migrate dev`"; SQL comes from `prisma migrate diff ... --script` and is applied with `wrangler d1 execute` ([guide](https://www.prisma.io/docs/guides/v7/deployment/cloudflare-d1)). |
| Durable Objects SQLite | `drizzle-orm/durable-sqlite` with `drizzle-orm/durable-sqlite/migrator`; "Drizzle ORM fully supports the Cloudflare Durable Objects database" ([docs](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-do)) | Community: `kysely-durable-objects` 0.3.0 (2026-12-07) and `kysely-do` 0.0.1-rc.1 (2025-06-01) | No adapter found. "durable" does not appear in the Prisma 7 `llms` docs index, and an npm search found none. |
| Effect integration | Effect v4 support in 1.0.0-rc.1, and a `drizzle-orm/effect-schema` entry from 1.0.0-beta.15 | `@effect/sql-kysely` 0.48.0 (2026-07-13), from the Effect 3 line, 7,014/week | None found |
| Effect 4 drivers for the same databases | Effect 4.2.1 ships its own SQL clients (`@effect/sql-d1`, `@effect/sql-sqlite-do`, `@effect/sql-pg` and others). The monorepo's `packages/sql/` at `effect@4.2.1` has no Drizzle or Kysely package. `@effect/sql-drizzle` was last published at 0.51.0 on 2026-07-13. | | |
| Next major | 1.0.0 RC. RC tags since 2026-04-30; rc.6 makes `drizzle-kit` "published as ESM only". | 0.30.0 beta | Prisma 8 RC: "Prisma 8 is a release candidate and we expect it to be Generally Available later this year." "Prisma ORM 7 keeps receiving bug fixes and security updates for 18 months after release 8.0." ([supported databases](https://www.prisma.io/docs/orm/supported-databases)) |

Prisma 7.0.0 shipped on 2025-11-19 ([release](https://github.com/prisma/orm/releases/tag/7.0.0)):

- "The Rust-free/ESM Prisma Client has been in the works ... Now with version 7.0, we're making this the default". The release claims "~90% smaller bundle sizes" and "Up to 3x faster queries".
- The generator moves from `prisma-client-js` to `prisma-client`, and a driver adapter (or Accelerate URL) is required.
- "Currently, MongoDB is not supported in Prisma 7."

## Validation: Zod, Valibot, ArkType and Effect Schema

| Fact | Zod | Valibot | ArkType | Effect Schema |
| --- | --- | --- | --- | --- |
| Version (date) | 4.6.7 (2026-10-12) | 1.6.0 (2026-12-04) | 3.0.6 (2026-12-09). 3.0.0 was published 2026-12-02. | `effect` 4.2.1 (2026-12-06), module `Schema` |
| License | MIT | MIT | MIT | MIT |
| Downloads/week | 480,598,448 | 39,928,161 | 3,157,246 | 60,598,546 (the whole `effect` package) |
| GitHub stars | 44,607 | 9,226 | 7,932 | 17,942 (Effect-TS/effect) |
| Commit concentration, 52 weeks | 527 commits by 24 authors; the top author wrote 445 (84%) | 368 by 17; the top author wrote 257 (70%) | 6,846 by 41; the top author wrote 4,361 (64%), and an account named `claude` wrote 2,430 | 4,608 by 371; 2 authors cover 50% |
| Runtime dependencies | none | none | none | none |
| Size as the project states it | zod.dev/v4 (Rollup, gzip): Zod 4 5.36 kb, Zod 4 mini 1.88 kb, Zod 3 12.47 kb. See [layers.md](layers.md#zodmini) for the mini page's different figures. | "Small bundle size starting at less than 700 bytes" ([valibot.dev introduction](https://valibot.dev/guides/introduction/)). The comparison page says "Zod requires 25 kB with esbuild and 22.7 kB with Rolldown, whereas Valibot requires only 1.4 kB." The docs source at tag v1.6.0 has older figures (17.7 kB and 1.37 kB; [comparison/index.mdx L46, L63](https://github.com/open-circle/valibot/blob/v1.6.0/website/src/routes/guides/(get-started)/comparison/index.mdx?plain=1#L46-L63)). | "Dynamic ArkType is 98.1 kB gzipped ... up from 47.8 kB in 2.2.9" ([arktype.io FAQ](https://arktype.io/docs/faq)). Precompiled with `@ark/aot`: 917 B gzip on the [precompile chart](https://arktype.io/docs/precompile). The 3.0.0 release body gives "`1.21 kB` vs `25.1 kB`". | No figure for Schema alone. Effect's 4.0 release post gives the whole-library "Minimal program size": 3.x 35.6 kB, 4.x 7.1 kB ([effect.website](https://effect.website/blog/releases/effect/40)). Effect CI: the `schema.ts` fixture is 21.75 KB (Rollup, minified, gzip). |
| bundlejs, tree-shaken (esbuild, minify, ESM, gzip) | `object`, `string`: 84.9 kB min, 25.2 kB gzip. `zod/mini` with `check`, `email`, `minLength`, `object`, `string`: 14.2 kB, 5.08 kB. | `email`, `minLength`, `nonEmpty`, `object`, `string`, `pipe`: 3.54 kB, 1.41 kB | `type`: 373 kB, 125 kB | `effect/Schema` with `Struct`, `String`, `decodeUnknownSync`: 76.7 kB, 26.4 kB |
| bundlephobia, whole main entry (min / gzip bytes) | 386,259 / 88,906 | 85,643 / 14,897 | 403,838 / 130,985 | `effect` 920,686 / 288,229 |
| Standard Schema V1 (`~standard`) | Built in: `vendor: "zod"`, `version: 1` (ZNPM `v4/core/schemas.ts` L357) | Built in: `version: 1, vendor: 'valibot'` ([_standardSchema.ts L27-28](https://github.com/open-circle/valibot/blob/v1.6.0/library/src/utils/_standardSchema/_standardSchema.ts#L27-L28)) | Built in: `vendor: "arktype"`, `version: 1` ([root.ts L132-150](https://github.com/arktypeio/arktype/blob/arktype@3.0.6/ark/schema/roots/root.ts#L132-L150)) | Adapter: `Schema.toStandardSchemaV1()` ([Schema.ts L1397](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/Schema.ts#L1397)). Schemas carry no `~standard` of their own. standardschema.dev lists "Effect Schema (⚠️ via adapter)". |
| Standard JSON Schema (`StandardJSONSchemaV1`) | Classic schemas add `jsonSchema` to `~standard` (ZNPM `v4/classic/schemas.ts` L284-292). Zod Mini schemas do not; `z.toJSONSchema()` output carries it. | Not in core. `toStandardJsonSchema()` comes from `@valibot/to-json-schema` 1.8.1 (2026-12-04), which "Defaults to 'draft-07'". | Built in (`jsonSchema` on `~standard`, same file) | Adapter: `Schema.toStandardJSONSchemaV1()` (L1418), for draft-2020-12 and draft-07; any other target throws. Its doc comment says "experimental Standard JSON Schema V1", but the tag is `@stability stable`. Not listed on standardschema.dev/json-schema. |
| JSON Schema targets | draft-04, draft-07, draft-2020-12 (default), openapi-3.0 | draft-07 (default), draft-2020-12, openapi-3.0 (through `@valibot/to-json-schema`) | `target: "openapi-3.0"` added in 3.0; `fromJsonSchema` | draft-2020-12, draft-07 (Standard JSON Schema adapter); the `JsonSchema` module is `stable` |
| Uses `new Function` | `z.compile()` (4.5+); `z.config({ jitless: true })` turns it off | No: 0 hits in `dist/index.mjs` (1.6.0) | Compiles each Type with `new Function`, and falls back when that is refused (`jitless` defaults to a CSP probe). Precompile (`@ark/aot`) is a build step. | `SchemaJITCompiler` and `SchemaAOTCompiler` exist in `effect/schema` (`unstable`). Their runtime use was not checked. |

Standard Schema spec 1.1.0 (`@standard-schema/spec`, 2025-12-15, 204,995,001 downloads/week):

- It defines `StandardSchemaV1` (`readonly version: 1`).
- It also defines `StandardJSONSchemaV1`, with `jsonSchema: { input, output }` converters and `Target = "draft-2020-12" | "draft-07" | "openapi-3.0" | ({} & string)`.
- Quote: "It is *strongly recommended* that implementers support `"draft-2020-12"` and `"draft-07"` ... Libraries should throw if they don't support a specified target." ([spec index.ts @v1.1.0](https://github.com/standard-schema/standard-schema/blob/v1.1.0/packages/spec/src/index.ts))

Consumers of Standard Schema named elsewhere in this atlas: Hono 5 `defineHandler()` options "accept a Standard Schema" ([open-picks.md](open-picks.md#side-by-side)).

ArkType 3.0 against 2.x ([CHANGELOG @arktype@3.0.6 L349-380](https://github.com/arktypeio/arktype/blob/arktype@3.0.6/ark/type/CHANGELOG.md?plain=1#L349-L380)):

- Added: precompile with `@ark/aot`, codecs, locales (`en`, `de`), JSON Schema `target: "openapi-3.0"`, and `fromJsonSchema`.
- Breaking:
  - "`ArkErrors` is no longer an array"
  - "Errors are plain objects"
  - "`configure()` throws once a Type exists"
  - "`number` rejects `Infinity`"
  - "Unprecompiled, `arktype` bundles larger than 2.2.9"
  - "Install `arktype`, not `@ark/type`"

## Trial: Zod, Valibot, ArkType and TypeBox on four runtimes (2026-12-20)

Method: one User schema (6 fields: a string with length bounds, a string with a regex email check, a bounded integer, an enum, a string array, a nullable object), 100,000 seeded records of which all four libraries accept the same 5,995, median of 5 rounds after 2 warm-ups. Versions: zod 4.6.7, valibot 1.6.0, arktype 3.0.11, typebox 1.4.10; Node 26, Bun 1.5.0, `wrangler dev` 4.176.0 (local workerd 1.20261216.1). Calls: zod `safeParse`, valibot `v.safeParse`, calling the arktype Type, and `Check` on TypeBox's `Compile` from `typebox/compile`, which on Workers first ran inside the request. One busy macOS machine.

| ms per 100,000 records | Node 26 | Node, `--disallow-code-generation-from-strings` | `bun run` | `bun compile` | `bun compile`, code generation refused | Workers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| zod | 62.8 | 103.5 | 44.2 | 66.9 | 64.1 | 131 |
| valibot | 68.7 | 70.3 | 35.4 | 48.2 | 48.0 | 68 |
| arktype | 2.8 | 12.0 | 3.9 | 16.8 | 20.7 | 11 |
| typebox | 5.5 | 114 | 4.6 | 10.0 | 84.1 | 105 |

- `bun compile` here is Bun 1.5.0's default, which compiles ahead of time. A second run built with `bun build --compile`, which does not, ran ArkType at 3.7 ms against 3.9 ms under `bun run`, and TypeBox at 4.0 against 3.0 ms.
- Workers: ArkType ran without its JIT (`jitless`). With types precompiled by `@ark/aot` it ran in 2 to 3 ms. TypeBox compiled at module scope ran in 4 ms. Since compatibility date 2025-06-01 Workers allow `new Function` while a Worker starts (`allow_eval_during_startup`, [compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)).
- TypeBox on Workers: `Compile` at module scope, then `Compile` inside a request, threw `EvalError: Code generation from strings disallowed for this context`. TypeBox probes for `new Function` once and caches the answer (`build/system/environment/evaluate.mjs` L21-25 in typebox 1.4.10).

Unknown keys, for `JSON.parse('{"name":"a","extra":1,"__proto__":{"admin":true}}')` against `{ name: string }`, each library's default:

| | Keys in the output | `Object.assign({}, output)` gets the prototype `{ admin: true }` | Setting that drops them |
| --- | --- | --- | --- |
| zod `z.object` | `name` | no | (default) |
| valibot `v.object` | `name` | no | (default) |
| arktype `type({...})` | `name`, `extra`, `__proto__` | yes | `"+": "delete"`, or `configure({ onUndeclaredKey: "delete" })` ([configuration](https://arktype.io/docs/configuration)) |
| typebox `Value.Parse`, `Compile(T).Parse` | `name`, `extra`, `__proto__` | yes | `additionalProperties: false` (rejects), or `Value.Clean` |

Error text, for the string `"sk_live_SECRET123"` where a number is expected:

| | Message | Raw value kept on the error |
| --- | --- | --- |
| zod | `Invalid input: expected number, received string` | no |
| valibot | `Invalid type: Expected number but received "sk_live_SECRET123"` | yes: each issue's `input`, and the parent object on each `path` item |
| arktype | `token must be a number` | `issue.data`, not in `JSON.stringify` of the Standard Schema issues |
| typebox | `must be number` | the whole input, on the non-enumerable `cause` that `console.error` prints |

Other facts (2026-12-20):

- TypeBox 1.4.10 has no Standard Schema (`~standard` appears nowhere in `build/`). Its repository ships a copy-in adapter, `example/standard/`. `@sinclair/typemap`, which gave TypeBox 0.34 one, is deprecated on npm.
- TypeBox's docs: the `typebox/compile` submodule "is being phased out in 1.x in favor of the more versatile `typebox/schema` compiler" (`docs/compile/overview.md`).
- `@sinclair/typebox` 0.34.52 (2026-07-16) is TypeBox's long-term-support line; `typebox` 1.x is ESM only.
- Advisories, 2025-2026, GitHub advisory database: valibot GHSA-vqpr-j7v3-hqw9 (ReDoS in `v.emoji()`, fixed in 1.2.0) and GHSA-5qjj-4xww-7phc (`record()` keys such as `toString` crash `flatten()`, fixed in 1.4.2). None for arktype, `@ark/*`, typebox or `@sinclair/typebox`.
- `javascript:alert(1)` passes valibot `v.url()`, arktype `string.url` and typebox `format: "url"`. arktype `string.url.http` rejects it.

## Coverage limits

- bundlejs figures were measured on 2026-12-13 with each query shown. Results depend on the exports named and are not comparable with the self-stated figures, which use other scripts and bundlers.
- Whether Cloudflare's own docs list Drizzle, Kysely or Prisma was not checked.
- Workers timings come from local workerd through `wrangler dev`, not a deployed Worker.
- Commit concentration counts only the default branch (see the Drizzle row).
