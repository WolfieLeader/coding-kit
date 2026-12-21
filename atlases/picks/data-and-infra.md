# Data stores and infrastructure: facts per job

Facts for choosing one library or service per data and infrastructure job, for the TypeScript kit (Node 26, Cloudflare Workers, React 19 in the browser) and the Go kit. This atlas records no decision and makes no recommendation.

Context the facts are read against: the TypeScript layers already chosen are Drizzle ORM 1.0 (`drizzle-orm` 1.0.0-rc.6) and Zod 4.6. The Go kit's stack line lists pgx with sqlc, goose, connect, franz-go and valkey-go ([kits/go/README.md](../../kits/go/README.md)).

Data as of 2026-12-14. Sources: the npm registry and downloads API, proxy.golang.org, pkg.go.dev, the OSV API, the GitHub API, and the files and pages linked in each row. How each number was collected is in [Method](#method); what was not checked is in [Coverage limits](#coverage-limits).

## Jobs

1. [PostgreSQL driver](#1-postgresql-driver)
2. [Migrations](#2-migrations)
3. [Valkey and Redis](#3-valkey-and-redis)
4. [Job queues and background work](#4-job-queues-and-background-work)
5. [Messaging: brokers and clients](#5-messaging-brokers-and-clients)
6. [Durable workflow engines](#6-durable-workflow-engines)
7. [Event schemas and wire formats](#7-event-schemas-and-wire-formats)
8. [Object storage](#8-object-storage)
9. [Document databases](#9-document-databases)
10. [Embedded and edge SQL (SQLite family)](#10-embedded-and-edge-sql-sqlite-family)
11. [Analytics: ClickHouse clients](#11-analytics-clickhouse-clients)
12. [Search engines](#12-search-engines)
13. [Vector search](#13-vector-search)
14. [Graph databases](#14-graph-databases)

## Summary

- **PostgreSQL driver.** `drizzle-orm/postgres` is Drizzle's own wire-protocol client, bundled into `drizzle-orm` 1.0.0-rc.6 from an internal package whose README says "Not supported for outside use". No connection page on orm.drizzle.team covers it (the Batch API and Realtime pages use it), and it is not in Cloudflare's Hyperdrive driver table, which lists `pg` and `postgres`. Its pool never evicts idle connections by default, and TLS is off unless set.
- **Migrations.** The Drizzle 1.0 migrator runs every pending migration in one transaction, and rc.6 removed `.concurrently()` for that reason. goose, Atlas and dbmate can run a migration outside a transaction. Atlas's Drizzle integration and its CONCURRENTLY lint rules need Atlas Pro.
- **Valkey and Redis.** Redis 8 is tri-licensed RSALv2, SSPLv1 or AGPLv3; Valkey stays BSD-3 under the Linux Foundation. ioredis is now "best-effort" maintenance, and Redis Ltd. recommends node-redis. Valkey GLIDE has no Sentinel support in Node and ships only as native N-API binaries, with no Workers path found.
- **Job queues.** BullMQ 6 runs on Redis or, since 2026-07-30, PostgreSQL; pg-boss and Graphile Worker are PostgreSQL-only; all are at-least-once. None documents Workers; Cloudflare Queues is the Workers-native option.
- **Messaging.** kafkajs has had no release since 2023-02-27 and no commit since 2024-05-16. `@platformatic/kafka` is pure JS, ESM only and tested on Node 26; Confluent's client is a native addon with Node 26 prebuilds and no Bun support. Redpanda moved to binary-only releases under a 50-core community license from 26.3.1. The `nats` npm package is deprecated in favour of `@nats-io/*`.
- **Durable workflows.** Temporal workers need real Node.js; Inngest, Restate and Hatchet serve steps from inside a Worker. Licenses differ: Temporal MIT, Inngest SSPL with a delayed Apache-2.0 grant, Restate BSL 1.1, Trigger.dev Apache-2.0, DBOS MIT with a proprietary Conductor.
- **Event schemas.** Confluent Schema Registry is under the Confluent Community License; Apicurio and Karapace are Apache-2.0 and speak its API. Buf sold Bufstream to CoreWeave, and the BSR's Confluent-compatible API page now redirects away. The `cloudevents` npm package's `engines` stops at Node 24.
- **Object storage.** The MinIO server repository is archived and "NO LONGER MAINTAINED"; minio-go is still released. AWS SDKs compute CRC32 checksums by default since January 2025. Cloudflare's R2 docs need an `@aws-sdk/xml-builder` alias for some S3 calls on Workers and say nothing about the checksum default.
- **Document databases.** MongoDB is SSPL. The `mongodb` driver runs on Workers through `nodejs_compat` TCP, but Hyperdrive does not support MongoDB, and each request opens a new connection. Drizzle has no MongoDB driver.
- **Embedded and edge SQL.** `node:sqlite` is a release candidate in Node 26 and a stub on Workers. Turso now points new projects to its Rust rewrite (0.8.4, before 1.0). D1 rejects `BEGIN`/`COMMIT`, and each database is capped at 10 GB.
- **ClickHouse.** `@clickhouse/client-web` is the client ClickHouse names for Workers; it inserts only arrays and JSON formats. clickhouse-go speaks native TCP and HTTP.
- **Search.** Elasticsearch is AGPLv3, SSPL or ELv2; its JS client has "no official support for the browser environment", and a Workers request was closed as not planned. Meilisearch's Enterprise Edition parts are BUSL-1.1, Typesense is GPL-3.0, and OpenSearch is Apache-2.0. `@opensearch-project/opensearch` versions 3.5.3, 3.6.2, 3.7.0 and 3.8.0 were published with malware in May 2026.
- **Vector search.** pgvector reached 1.0 on 2026-12-08, with HNSW iterative scans on by default and PostgreSQL 13 and 14 dropped; Drizzle rc.6 types its `vector`, `halfvec`, distance helpers and HNSW/IVFFlat opclasses. Weaviate moved enterprise features under a separate license from v1.40.0, and ParadeDB is AGPLv3. Vectorize caps vectors at 1,536 dimensions. Pinecone, Turbopuffer and `@weaviate/web` state Workers support. Every benchmark found was run by a vendor, except ann-benchmarks (April 2025).
- **Graph databases.** Neo4j Community is GPLv3, and Cypher "supports the majority of mandatory GQL features". Memgraph, ArangoDB and SurrealDB use BSL 1.1, and FalkorDB uses SSPL or AGPL. Kuzu is archived, and AppleInsider reports Apple bought it. Dgraph was sold to Istari Digital. The Apache AGE Go driver has an unfixed SQL-injection advisory.

## 1. PostgreSQL driver

Subject: Drizzle's own client `drizzle-orm/postgres`, with `pg` (node-postgres), `postgres` (postgres.js) and `@neondatabase/serverless` as comparison rows. Go: pgx v5 is the Go kit's pick; lib/pq is recorded for its status. Abbreviations in links: **D** is `drizzle-team/drizzle-orm` at [`v1.0.0-rc.6`](https://github.com/drizzle-team/drizzle-orm/tree/v1.0.0-rc.6), **CL** is the rc.6 changelog [D/changelogs/drizzle-orm/1.0.0-rc.6.md](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/changelogs/drizzle-orm/1.0.0-rc.6.md) (same text as the release body), **NP** is `brianc/node-postgres` at commit [`0980cef`](https://github.com/brianc/node-postgres/tree/0980cefebe0ae461da8883703be049fe13ca96cf) (pg 8.23.1), **PJ** is `porsager/postgres` at `v4.3.0`, **NS** is `neondatabase/serverless` at `v1.2.2`.

### Numbers

`drizzle-orm` 1.0.0-rc.6 was published on 2026-11-20 under the npm tag `rc`; the `drizzle-orm` row below is the `latest` tag (0.45.4). The OSV entry for `drizzle-orm`, [GHSA-gpj5-g38j-94v9](https://github.com/advisories/GHSA-gpj5-g38j-94v9) (HIGH, 2026-04-08, "SQL injection via improperly escaped SQL identifiers"), does not affect 0.45.4 or 1.0.0-rc.6. `pg` 8.23.1 pins `pg-types` 2.2.0; the `pg-types` row is the separate 4.x line, which `pg` does not use.

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `drizzle-orm` | 0.45.4 (2026-10-08) | Apache-2.0 | 54,398,821 | 180 (3) | ESM + CJS | bundled | — | 1 / 1 (1) / 0 |
| `pg` | 8.23.1 (2026-09-30) | MIT | 115,199,865 | 10 (10) | ESM + CJS | not bundled | `>= 16.0.0` | 1 / 0 (0) / 0 |
| `pg-pool` | 3.14.0 (2026-05-18) | MIT | 108,349,949 | 4 (4) | ESM + CJS | not bundled | — | 0 / 0 (0) / 0 |
| `pg-types` | 4.1.0 (2025-07-30) | MIT | 122,674,888 | 0 (0) | CJS only | bundled | `>=10` | 0 / 0 (0) / 0 |
| `pg-cloudflare` | 1.4.1 (2026-09-30) | MIT | 108,224,604 | 3 (3) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `@types/pg` | 8.23.1 (2026-08-17) | MIT | 112,248,572 | 9 (9) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `postgres` | 4.3.0 (2026-12-08) | Unlicense | 43,240,236 | 9 (9) | ESM only | bundled | `>=18` | 0 / 0 (0) / 0 |
| `@neondatabase/serverless` | 1.2.2 (2026-11-27) | MIT | 8,060,825 | 4 (4) | ESM + CJS | bundled | `>=19.0.0` | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/jackc/pgx/v5` | v5.13.0 (2026-11-11) | 12,108 | 10 / 6 (2) / 0 |
| `github.com/lib/pq` | v1.12.3 (2026-04-03) | 47,675 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [drizzle-team/drizzle-orm](https://github.com/drizzle-team/drizzle-orm) | 36,602 | Apache-2.0 | 18 | 6 | 38% | 2 | 25 |
| [brianc/node-postgres](https://github.com/brianc/node-postgres) | 13,252 | MIT | 91 | 11 | 39% | 2 | 0 |
| [porsager/postgres](https://github.com/porsager/postgres) | 8,773 | Unlicense | 172 | 24 | 50% | 1 | 9 |
| [neondatabase/serverless](https://github.com/neondatabase/serverless) | 564 | MIT | 14 | 4 | 64% | 1 | 0 |
| [jackc/pgx](https://github.com/jackc/pgx) | 14,629 | MIT | 383 | 23 | 50% | 1 | 1 |
| [lib/pq](https://github.com/lib/pq) | 9,977 | NOASSERTION | 145 | 28 | 80% | 1 | 7 |

The drizzle-team/drizzle-orm row counts the default branch, which does not carry the 1.0 work; see [Migrations](#2-migrations) for the count on the rc.6 tag. pgx's 2026 OSV entries include two CRITICAL memory-safety advisories ([GHSA-9jj7-4m8r-rfcm](https://github.com/advisories/GHSA-9jj7-4m8r-rfcm), [GHSA-xgrm-4fwx-7qm8](https://github.com/advisories/GHSA-xgrm-4fwx-7qm8), both 2026-04-07) and a LOW SQL-injection advisory with dollar-quoted literals ([GHSA-j88v-2chj-qfwx](https://github.com/advisories/GHSA-j88v-2chj-qfwx), 2026-04-22); none affects v5.13.0.

### What `drizzle-orm/postgres` is

- The rc.6 changelog: "the Drizzle Postgres driver (formerly `@drizzle-team/minipg`) now ships inside `drizzle-orm`", and the "`@drizzle-team/minipg` peer dependency" was removed ([CL L167-L170](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/changelogs/drizzle-orm/1.0.0-rc.6.md?plain=1#L167-L170)).
- It is its own wire-protocol implementation: "A minimal, dependency-free PostgreSQL driver for Node, Bun, Deno, and Cloudflare Workers. It covers the wire protocol directly" ([D/postgres/README.md L7-L9](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/README.md?plain=1#L7-L9)). Its history file: "a dependency-free PostgreSQL driver in pure TypeScript … built in roughly two weeks (June 26 – July 10, 2026)" ([D/postgres/HISTORY.md L3](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/HISTORY.md?plain=1#L3)). No statement that it forks or vendors another driver was found.
- The source package is `@drizzle-team/postgres` 0.5.0, MIT; its README says: "Internal Drizzle Team package. Not supported for outside use. Breaking changes can land without notice." ([D/postgres/README.md L3-L5](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/README.md?plain=1#L3-L5)). Inside `drizzle-orm` (Apache-2.0) it is reached through the `#postgres` import map, which picks `cf.js` under `workerd`, `deno.js` under `deno`, and `index.js` under `bun`/`node`, with no `default` condition.
- Entry points: `drizzle-orm/postgres` plus `/cf`, `/deno`, `/core`, `/http`, `/neon-http`, `/neon-ws`, `/pglite`, `/aurora`, `/cdc`, `/migrator`, and Effect variants. The bundled client imports only `node:crypto`, `node:async_hooks`, `node:stream`, `node:net`/`node:tls`, `node:module` and `cloudflare:sockets`; `drizzle-orm` itself has no `dependencies`.
- "There is no fallback on purpose: a target with no TCP … fails to resolve the root import at build time." ([D/postgres/README.md L131-L154](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/README.md?plain=1#L131-L154))
- Docs: no page on orm.drizzle.team covers `drizzle-orm/postgres` as a connection option, and the word "hyperdrive" appears nowhere in the Drizzle docs source ([drizzle-orm-docs @c42c074](https://github.com/drizzle-team/drizzle-orm-docs/tree/c42c074ed6273500fc645d9f9d6e9ef93ed9cce7/src/content/docs)). The PostgreSQL connect page documents `node-postgres` and `postgres.js` only. Two pages use it: [Batch API](https://orm.drizzle.team/docs/batch-api) ("available on the Drizzle Postgres driver (`drizzle-orm/postgres`)") and [Realtime](https://orm.drizzle.team/docs/realtime-overview).
- `drizzle-orm/postgres/http` is not Neon. It talks to Drizzle's "httpostgres gateway": "POST /query with a JSON request, and the RESPONSE BODY IS the Postgres wire stream"; "the bearer token is the whole identity — the gateway owns DATABASE_URL" ([D/postgres/src/http.ts L1-L9](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/src/http.ts#L1-L9)). The gateway ships as the image `ghcr.io/drizzle-team/postgres-http-gateway`; no public source repository for it was found. Neon has its own entries, `postgres/neon-http` and `postgres/neon-ws`.

### Side by side

| Fact | `drizzle-orm/postgres` (rc.6) | `pg` 8.23.1 | `postgres` 4.3.0 | `@neondatabase/serverless` 1.2.2 |
| --- | --- | --- | --- | --- |
| Owner | Drizzle Team | a personal account | a personal account | Neon (neondatabase org) |
| How Drizzle 1.0 rc.6 declares it | Bundled; no peer | Peer `"pg": ">=8"` ([D/drizzle-orm/package.json L106](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/package.json#L106)) | Peer `"postgres": ">=3"` (L107) | Peer `">=0.10.0"` |
| Implementation | Own wire protocol, TypeScript | Own wire protocol (`pg-protocol`), JavaScript; optional native `pg-native` | Own wire protocol, JavaScript | node-postgres over WebSockets, or SQL over HTTP |
| Runtimes stated | "Node, Bun, Deno, and Cloudflare Workers" | "all current and LTS versions of node as well as bun, deno, and cloudflare workers" ([NP docs index.mdx L16](https://github.com/brianc/node-postgres/blob/0980cefebe0ae461da8883703be049fe13ca96cf/docs/pages/index.mdx?plain=1#L16)) | "Node.js 18 or later, Bun, or Cloudflare Workers" ([PJ/README.md L22](https://github.com/porsager/postgres/blob/v4.3.0/README.md?plain=1#L22)) | Node >= 19; built for serverless and edge |
| Workers transport | `postgres/cf`: `connect()` from `cloudflare:sockets` with `secureTransport: 'starttls'`, then `startTls()` ([D/postgres/src/cf.ts L17-L29](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/src/cf.ts#L17-L29)); "Requires the `nodejs_compat` compatibility flag (for Buffer, node:crypto, node:stream)" | `pg-cloudflare` (optional dependency, `workerd` export condition) does `await import('cloudflare:sockets')` ([NP pg-cloudflare/src/index.ts L1, L39-L42](https://github.com/brianc/node-postgres/blob/0980cefebe0ae461da8883703be049fe13ca96cf/packages/pg-cloudflare/src/index.ts#L39-L42)) | `"workerd": "./src/cf.js"` export, `import { connect } from 'cloudflare:sockets'` ([PJ/src/cf.js L1, L23](https://github.com/porsager/postgres/blob/v4.3.0/src/cf.js#L23)) | HTTP `fetch` (`neon()`), or WebSocket `Pool`/`Client` |
| Hyperdrive | Not in Cloudflare's driver table. Client README: "checked from a deployed Worker against Neon, PlanetScale Postgres and Neki" ([D/postgres/README.md L116-L117](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/README.md?plain=1#L116-L117)) | Listed, minimum `pg@8.16.3`; "Node-postgres (`pg`) is the recommended driver" | Listed, minimum `postgres@3.4.5` (the table predates postgres.js 4) | Neon's docs: "When using Hyperdrive with Neon, use native Postgres drivers like node-postgres or Postgres.js instead of the Neon serverless driver" ([neon.com](https://neon.com/docs/guides/cloudflare-workers)) |
| Pool defaults | `max` 10; `idleTimeoutMillis` 0, "never evict"; `acquireTimeoutMillis` 30000; `connectTimeout` 30000; no max-lifetime or max-uses option ([D/postgres/src/pool.ts L147-L165](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/src/pool.ts#L147-L165)) | pg-pool 3.14.0: `max` 10, `min` 0, `idleTimeoutMillis` 10000, `maxUses` Infinity, `maxLifetimeSeconds` 0, `connectionTimeoutMillis` unset (no timeout) ([pg-pool index.js L89-L100](https://github.com/brianc/node-postgres/blob/544b1ce8152bc280e398dc1e8a66920abe6a640e/packages/pg-pool/index.js#L89-L100)). `pg.defaults` says `idleTimeoutMillis: 30000`, but pg-pool does not read it. | README: `max` 10, `idle_timeout` 0, `max_lifetime` 30–60 min random; source: `max : globalThis.Cloudflare ? 3 : 10` ([PJ/src/index.js L528-L539](https://github.com/porsager/postgres/blob/v4.3.0/src/index.js#L528-L539)) | WebSocket `Pool` follows node-postgres |
| int8 / bigint | Raw client: `BigInt`. Drizzle column codecs `bigint` (BigInt), `bigint:number`, `bigint:string`; `bigint()` requires `{ mode }` | **string** (pg-types 2.2.0 `parseBigInteger`, [textParsers.js L113-L117, L167](https://github.com/brianc/node-pg-types/blob/v2.2.0/lib/textParsers.js#L113-L117)) | string ([PJ/README.md L1218-L1230](https://github.com/porsager/postgres/blob/v4.3.0/README.md?plain=1#L1218-L1230)) | as node-postgres |
| numeric | Raw client: exact string. Codecs `numeric` (string, default), `numeric:number`, `numeric:bigint` ([D/drizzle-orm/src/postgres/shape.ts L30-L56](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres/shape.ts#L30-L56)) | **string**: OID 1700 is not registered, so `noParse` ([pg-types index.js L16-L31](https://github.com/brianc/node-pg-types/blob/v2.2.0/index.js#L16-L31)) | string | as node-postgres |
| timestamptz / timestamp | `Date`; "naive (no-offset) values are treated as UTC, timestamptz applies its offset" ([D/postgres/src/decode.ts L502-L507](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/src/decode.ts#L502-L507)); non-ISO `DateStyle` text throws. Drizzle `date()` columns default to **string** mode. | OIDs 1082, 1114, 1184 → `Date` via postgres-date; docs: DATE and TIMESTAMP become "the **local** time of the node process" ([NP docs types.mdx L95-L105](https://github.com/brianc/node-postgres/blob/0980cefebe0ae461da8883703be049fe13ca96cf/docs/pages/features/types.mdx?plain=1#L95-L105)) | v4 reads `timestamp` as UTC; v3 read it as local time ([PJ/README.md L2102-L2106](https://github.com/porsager/postgres/blob/v4.3.0/README.md?plain=1#L2102-L2106)) | as node-postgres |
| Prepared statements | Plain `.execute()` is unnamed; `.prepare(name?)` names it. Client `prepare: 'auto'` is "off when a pooler is detected (Neon `-pooler` host, port 6543 … port 6432 …)"; "Cloudflare Hyperdrive and Neki keep them too and need no detection" ([D/postgres/src/types.ts L195-L210](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/src/types.ts#L195-L210)) | Named statements are "cached on the PostgreSQL server on a **per connection basis**" | `prepare: true` by default; "`prepare: false` … what a pooler in transaction mode without support for prepared statements needs". Cloudflare: "Do not use `prepare: false` with Postgres.js" on Hyperdrive. | HTTP: none |
| TLS default | Off: `ssl: config.ssl && config.ssl !== 'disable' ? config.ssl : false` ([D/postgres/src/connection.ts L823](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/postgres/src/connection.ts#L823)). URL `require` means "encrypt (no hostname verification)" on Node. On Workers "cloudflare:sockets verifies the server cert whenever TLS is on, so sslmode=require … effectively behaves like verify-full", and "Workers ignore all `ssl` options". | `ssl: false`. pg-connection-string: "The SSL modes 'prefer', 'require', and 'verify-ca' are treated as aliases for 'verify-full'" | `ssl: false`; on Workers "The server certificate is always checked" | TLS through Neon's proxy |
| Types; module format | Bundled; ESM only ("`drizzle-orm` is published as ESM only", [CL L166](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/changelogs/drizzle-orm/1.0.0-rc.6.md?plain=1#L166)) | `@types/pg` (DefinitelyTyped); ESM + CJS | Bundled; ESM only | Bundled; ESM + CJS |
| Workers footgun | "TCP sockets cannot be created in global scope and shared across requests" (Cloudflare) | "close and dispose of the pool by calling `pool.end()`… In Cloudflare the pooler is Hyperdrive" | "A connection belongs to the request that opened it" | "`Pool` or `Client` objects must be connected, used and closed **within a single request handler**"; "on Cloudflare Workers, consider using Cloudflare Hyperdrive instead of this driver" ([NS/README.md L133-L137](https://github.com/neondatabase/serverless/blob/v1.2.2/README.md?plain=1#L133-L137)) |
| Module scope on workerd (run 2026-12-20: wrangler 4.176.0, a local WebSocket relay to Postgres 18, 2 requests each) | `postgres/client/neon-ws` `createPool`: per request, both answered; at module scope, the 1st answered and the 2nd failed in 2 ms with "Cannot perform I/O on behalf of a different request" | Not run | Not run | `new Pool()`: per request, both answered; at module scope, the 1st answered and the 2nd hung (stopped at 5 s) while workerd logged the same error |

Drizzle rc.6 changes to the other drivers: `node-postgres` now uses per-query `types` that return date, timestamp, timestamptz, interval and numeric[] as text, decoded by Drizzle codecs ([CL L108](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/changelogs/drizzle-orm/1.0.0-rc.6.md?plain=1#L108)); "Drivers no longer configure output decoding" (L5-L10); "Removed cast codecs" (L105); query caching (`drizzle-orm/cache/*`) was removed (L158). The codecs docs page still describes the removed SQL cast layer ([orm.drizzle.team/docs/codecs](https://orm.drizzle.team/docs/codecs)).

### Cloudflare Workers and Hyperdrive

- `nodejs_compat` is on by default "For compatibility dates of `2026-08-04` or later"; for dates from 2024-09-23 to 2026-08-03 it must be added ([Workers Node.js APIs](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)). `node:net` is "🟢 supported" and `node:tls` "🟡 partially supported", both built on `connect()` from `cloudflare:sockets`.
- Cloudflare's [Hyperdrive driver table](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/#supported-drivers): `pg@8.16.3` (recommended), `postgres@3.4.5`, Drizzle `0.26.2`, Kysely `0.26.3`. The `pg` row: "`8.11.4` … will not work … Requires `nodejs_compat` and a compatibility date of `2024-09-23` or later". The pg page: "Create a new client instance for each request." The postgres.js page sets `max: 5`, "due to Workers' limits on concurrent external connections". `drizzle-orm/postgres` is not in the table.
- Hyperdrive pools in transaction mode and "supports named prepared statements as implemented in the `postgres.js` and `node-postgres` drivers" ([how Hyperdrive works](https://developers.cloudflare.com/hyperdrive/concepts/how-hyperdrive-works/#pooling-mode)). SQL-level `PREPARE`/`EXECUTE`/`DEALLOCATE`, `LISTEN`/`NOTIFY` and session advisory locks are not supported ([supported features](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/)). Query caching is on by default with `max_age` 60 s, and Hyperdrive does not purge the cache on writes ([query caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/)).
- Limits: "Simultaneous outgoing connections/request | 6", and `connect()` sockets count toward it ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/#simultaneous-open-connections)). Hyperdrive origin connections: about 20 on Free, up to 1,500 on Paid; query duration 60 s; "Hyperdrive does not limit the number of concurrent client connections from your Workers." ([Hyperdrive limits](https://developers.cloudflare.com/hyperdrive/platform/limits/))
- `cloudflare:sockets`: `secureTransport` is "off" | "on" | "starttls" (default off); `startTls()` works only with `starttls`; outbound sockets to Cloudflare IP ranges are blocked; port 25 is prohibited ([TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)).

### Go: pgx and lib/pq

- pgx v5.13.0 was tagged 2026-11-11 ([CHANGELOG](https://github.com/jackc/pgx/blob/v5.13.0/CHANGELOG.md?plain=1#L1)).
- lib/pq v1.12.3 (2026-04-03). Its README at that tag has no maintenance-status sentence; it begins "pq is a Go PostgreSQL driver for database/sql." ([README @v1.12.3](https://github.com/lib/pq/blob/v1.12.3/README.md?plain=1#L1-L4)). At v1.10.9 (2023-04-26) it said: "This package is currently in maintenance mode … we recommend using [pgx](https://github.com/jackc/pgx) which is under active development." ([README @v1.10.9](https://github.com/lib/pq/blob/v1.10.9/README.md?plain=1#L28-L36)). lib/pq had 145 commits from 28 authors in the last 52 weeks and 7 GitHub releases in 2026 (table above).

## 2. Migrations

Candidates: drizzle-kit 1.0 (rc line), goose (the Go kit's pick), Atlas, dbmate and graphile-migrate. Abbreviations in links: **D** is `drizzle-team/drizzle-orm` at tag [`v1.0.0-rc.6`](https://github.com/drizzle-team/drizzle-orm/tree/v1.0.0-rc.6) (commit `f163324`), **G** is `pressly/goose` at `v3.30.2`, **A** is `ariga/atlas` at `v1.4.0`, **M** is `amacneil/dbmate` at `v2.39.0`, **GM** is `graphile/migrate` at `v2.0.0-rc.7`.

### Numbers

`drizzle-kit` 1.0.0-rc.6 was published on 2026-11-20 under the npm tag `rc`; the row below is the `latest` tag. `graphile-migrate` 2.0.0-rc.6 was published on 2026-10-14 under `rc`, and the GitHub prerelease `v2.0.0-rc.7` (2026-10-15) is not on npm.

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `drizzle-kit` | 0.31.11 (2026-09-21) | MIT | 45,280,264 | 178 (3) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `graphile-migrate` | 1.4.1 (2022-12-20) | MIT | 105,709 | 4 (0) | CJS only | bundled | — | 0 / 0 (0) / 0 |
| `dbmate` | 2.39.0 (2026-12-09) | MIT | 785,375 | 20 (20) | ESM only | bundled | — | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/pressly/goose/v3` | v3.30.2 (2026-11-25) | 3,081 | 0 / 0 (0) / 0 |
| `ariga.io/atlas` | v1.4.0 (2026-11-17) | 117 (`sql/migrate`) | 0 / 0 (0) / 0 |
| `github.com/amacneil/dbmate/v2` | v2.39.0 (2026-12-09) | 77 (`pkg/dbmate`) | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [pressly/goose](https://github.com/pressly/goose) | 11,934 | NOASSERTION | 61 | 20 | 67% | 1 | 9 |
| [ariga/atlas](https://github.com/ariga/atlas) | 8,872 | Apache-2.0 | 48 | 8 | 31% | 2 | 4 |
| [amacneil/dbmate](https://github.com/amacneil/dbmate) | 7,597 | MIT | 122 | 43 | 33% | 3 | 20 |
| [graphile/migrate](https://github.com/graphile/migrate) | 836 | MIT | 94 | 4 | 94% | 1 | 4 |

drizzle-team/drizzle-orm: its default branch does not carry the 1.0 work (see [PostgreSQL driver](#1-postgresql-driver)). Counted on the tag instead, 1,031 commits reachable from `v1.0.0-rc.6` are dated after 2025-12-14, by 17 authors; the top author wrote 415 (40%), and 2 authors cover 50%.

### Side by side

| Fact | drizzle-kit 1.0.0-rc.6 | goose v3.30.2 | Atlas v1.4.0 | dbmate v2.39.0 | graphile-migrate 2.0.0-rc.7 |
| --- | --- | --- | --- | --- | --- |
| License | MIT (`drizzle-kit`); runtime migrator in `drizzle-orm`, Apache-2.0 | MIT ([G/LICENSE](https://github.com/pressly/goose/blob/v3.30.2/LICENSE#L1)); GitHub reports NOASSERTION | Repository Apache-2.0. The standard binary is "free to download and use under the terms of the Atlas MSA"; the Community Edition is "a minimal build distributed under the Apache 2.0 license" ([atlasgo.io/community-edition](https://atlasgo.io/community-edition)) | MIT | MIT |
| Source of SQL | Generated from the TypeScript schema (`generate`), or hand-written (`--custom`) | Hand-written SQL or Go functions | Planned from a desired schema (declarative or versioned) | Hand-written SQL | Hand-written, iterated in `current.sql` |
| Layout | `<14-digit UTC timestamp>_<name>/migration.sql` plus `snapshot.json` ([D generate-common.ts L75-L94, L150-L160](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-common.ts#L75-L94)) | Numbered or timestamped `.sql`/`.go` files | Migration directory plus `atlas.sum` | `db/migrations/*.sql` | `migrations/committed/*.sql` plus `current.sql` |
| Tracking table | `drizzle.__drizzle_migrations` (`id`, `hash`, `created_at`, `name`, `applied_at`) ([D pg-program.ts L169-L204](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L169-L204)) | `goose_db_version` ([G provider_options.go L12-L16](https://github.com/pressly/goose/blob/v3.30.2/provider_options.go#L12-L16)) | `atlas_schema_revisions` ([A migrate.go L1286-L1298](https://github.com/ariga/atlas/blob/v1.4.0/cmd/atlas/internal/cmdapi/migrate.go#L1286-L1298)) | `schema_migrations` ([M db.go L93](https://github.com/amacneil/dbmate/blob/v2.39.0/pkg/dbmate/db.go#L93)) | `graphile_migrate.migrations` and `graphile_migrate.current` ([GM migration.ts L291-L306](https://github.com/graphile/migrate/blob/v2.0.0-rc.7/src/migration.ts#L291-L306)) |
| Transaction unit | **All pending migrations in one transaction** (see below) | One transaction per file; `-- +goose NO TRANSACTION` opts a file out ([G/README.md L322-L325](https://github.com/pressly/goose/blob/v3.30.2/README.md#L322-L325)) | `--tx-mode none\|file\|all`, default `file`; file directive `-- atlas:txmode none\|file` ([A migrate.go L153, L1414-L1428](https://github.com/ariga/atlas/blob/v1.4.0/cmd/atlas/internal/cmdapi/migrate.go#L153)) | One transaction per migration section; `-- migrate:up transaction:false` opts out ([M/README.md L576-L589](https://github.com/amacneil/dbmate/blob/v2.39.0/README.md#L576-L589)) | One transaction per migration; `--! no-transaction` as the first line, and such a migration "must contain exactly one statement" ([GM/README.md L707-L720](https://github.com/graphile/migrate/blob/v2.0.0-rc.7/README.md#L707-L720)) |
| `CREATE INDEX CONCURRENTLY` | Never emitted; `.concurrently()` was removed (see below) | Allowed in a `NO TRANSACTION` file | Allowed with `atlas:txmode none`; lint rule PG101 is Pro | Allowed with `transaction:false` | Allowed in a `--! no-transaction` migration |
| Concurrent runs | No lock: a grep for "advisory" or "lock" in `up-migrations/` and `migrator.ts` finds nothing. Issue [#874](https://github.com/drizzle-team/drizzle-orm/issues/874), "`migrate` isn't protected against simultaneous execution" (2023-07-10), is open. | Off unless set: "If WithSessionLocker is not called, locking is disabled." `NewPostgresSessionLocker` uses `pg_try_advisory_lock` ([G provider_options.go L70-L92](https://github.com/pressly/goose/blob/v3.30.2/provider_options.go#L70-L92); [G lock/postgres.go L60-L75](https://github.com/pressly/goose/blob/v3.30.2/lock/postgres.go#L60-L75)). The CLI has no lock flag. | Not checked | `--migration-lock` (PostgreSQL only); "A transaction-pooling proxy such as PgBouncer in transaction mode will not hold it" ([M/README.md L148-L149, L522-L529](https://github.com/amacneil/dbmate/blob/v2.39.0/README.md#L522-L529)) | `pg_try_advisory_lock` around each migration ([GM migration.ts L576-L604](https://github.com/graphile/migrate/blob/v2.0.0-rc.7/src/migration.ts#L576-L604)) |
| Out of order | Runs every local folder whose name is missing from the table, "even if its timestamp is older"; the stored hash is not compared on later runs ([D migrator.utils.ts L20-L30](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.utils.ts#L20-L30); [upgrade-v1 docs](https://orm.drizzle.team/docs/upgrade-v1)) | `-allow-missing`; Provider `WithAllowOutofOrder`: "Out-of-order migrations are always applied first, followed by new migrations." | `atlas.sum` "will raise merge conflicts" when two branches add files ([docs](https://atlasgo.io/concepts/migration-directory-integrity)) | "dbmate does not prevent migrations from being applied out of order" ([M/README.md L518](https://github.com/amacneil/dbmate/blob/v2.39.0/README.md#L518)) | Hash chain (`previous_hash`) |
| Down migrations | No `drop`; "To drop a migration you can remove a migration folder manually" ([D cli/index.ts L111-L112](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/index.ts#L111-L112)) | `-- +goose Down` | `migrate down` is not in the Community Edition | `-- migrate:down` | None |
| Embedding | Reads folders with `node:fs` `readdirSync` for PostgreSQL ([D postgres/migrator.ts](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres/migrator.ts#L1-L13)); a bundled-record reader exists only for SQLite-family migrators | `goose.SetBaseFS` and `NewProvider(..., fsys fs.FS)` take an `embed.FS` ([G goose.go L30-L39](https://github.com/pressly/goose/blob/v3.30.2/goose.go#L30-L39)) | CLI | CLI; npm `dbmate` wraps a native binary (`@dbmate/<platform>` optional dependencies) | CLI |
| Lint | `drizzle-kit check` "does not verify the applied history in your database" | None | `migrate lint` is Pro: "Migration Linting \| Pro" ([atlasgo.io/features](https://atlasgo.io/features)) | None | None |
| Paid tier | None | None | Atlas Pro, "$9/seat per month"; "New users get a free 30-day trial, after which a license is required" | None | None |

### drizzle-kit and the Drizzle migrator, 1.0.0-rc.6

- **No journal.** Both the migrator and `drizzle-kit migrate` throw if `meta/_journal.json` exists: "You must upgrade drizzle-kit and run \"drizzle-kit up\"" ([D migrator.ts L41-L48](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L48)). Snapshots form a chain: the first is `type: 'base'`, later ones are `type: 'diff'` with `prevIds` ([D generate-postgres.ts L54-L60](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-postgres.ts#L54-L60)). Docs: "Keep the entire snapshot chain." ([upgrade-v1](https://orm.drizzle.team/docs/upgrade-v1))
- **`drizzle-kit up`** moves each 0.x journal entry into a folder and deletes `meta/`; it writes files only after every snapshot converts, so "a failure leaves the folder as it was" ([D up-postgres.ts L57-L61](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/up-postgres.ts#L57-L61)). A 0.x tracking table is upgraded by the migrator on its first run ([D pg-program.ts L81-L96](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L81-L96)). The docs disagree with each other here: v0-v1-changes says the table is "automatically upgraded when you run `drizzle-kit up`"; upgrade-v1 says the migrator does it. The code matches upgrade-v1.
- **Statements** are split on `--> statement-breakpoint` (on by default, [D validations/common.ts L127](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/validations/common.ts#L127)); the stored hash is the sha256 of the whole file ([D migrator.ts L65-L75](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L65-L75)).
- **Renames in CI.** Prompts run only when `output === 'text' && !!process.stdin.isTTY` ([D schema.ts L86](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L86)). Without a TTY, an ambiguous rename with no `--hints`/`--hints-file` entry makes `generate` return `missing_hints` before writing anything, with exit code 2 ([D generate-postgres.ts L113-L115](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-postgres.ts#L113-L115)). Docs: "JSON mode is non-interactive. When a command needs a rename or data-loss decision, provide it through `--hints` or `--hints-file`" ([v0-v1-changes](https://orm.drizzle.team/docs/v0-v1-changes)).
- **One transaction for the whole batch.** The statements of every pending migration and their tracking inserts go into one list and run in one `runner.atomically(statements)` call ([D pg-program.ts L222-L228](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228)). The docstring: "Applies the migrations that the database doesn't have yet, in one transaction (or the driver's equivalent)". For `drizzle-orm/postgres/migrator`, the runner's default mode is `'transaction'` and it calls `session.transaction(...)` ([D up-migrations/pg.ts L7-L35](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg.ts#L7-L35); [D runtime/async.ts L50-L62](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/runtime/async.ts#L50-L62)). `node-postgres`, `postgres-js` and `pglite` take the same path. `postgres/http` and `neon-http` use `'batch'` mode: "HTTP has no interactive transactions: statements apply atomically as one batch" ([D postgres/http/migrator.ts L20-L21](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres/http/migrator.ts#L20-L21)). `xata-http` runs statements one by one with no transaction.
- **CONCURRENTLY.** The rc.6 changelog: "`pg`: removed `.concurrently()` from indexes - migrations run inside a transaction, where `create index concurrently` can't be executed" ([D changelogs/drizzle-orm/1.0.0-rc.6.md L161](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/changelogs/drizzle-orm/1.0.0-rc.6.md?plain=1#L161)). The kit's convertor writes `CREATE INDEX` or `CREATE UNIQUE INDEX` only ([D convertor.ts L512-L549](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L512-L549)). PostgreSQL: "a regular `CREATE INDEX` command can be performed within a transaction block, but `CREATE INDEX CONCURRENTLY` cannot" ([docs](https://www.postgresql.org/docs/current/sql-createindex.html)). So a hand-written `CREATE INDEX CONCURRENTLY` in a `--custom` migration runs inside the batch transaction and fails, rolling back the batch (derived from the code and the PostgreSQL docs; not run).
- **`push`** runs statements one by one with `db.query` and no transaction ([D push-postgres.ts L179-L185](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/push-postgres.ts#L179-L185)); the docs call it "the best approach for rapid prototyping". Without a TTY it returns `missing_hints` for data-loss statements instead of prompting.
- **`drizzle-kit migrate` client order** ([D connections.ts L1166-L1206](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/connections.ts#L1166-L1206)): `dbCredentials.client`, then `pg`, `postgres`, `@vercel/postgres`, `@neondatabase/serverless`, `bun`, and last the bundled `drizzle-orm/postgres` with pool `max: 1`.
- **Open issues on the same topics** (state on 2026-12-14): [#860](https://github.com/drizzle-team/drizzle-orm/issues/860) "Can't create index concurrently due to transaction block" (2023-07-04); [#874](https://github.com/drizzle-team/drizzle-orm/issues/874) (above); [#3249](https://github.com/drizzle-team/drizzle-orm/issues/3249) "Drizzle kit applies multiple migration files in the same transaction" (2024-10-29).

### Atlas and Drizzle

- No `ariga/atlas-provider-drizzle` repository exists (GitHub API 404). Atlas's Drizzle guide uses `data "external_schema"` running `npx drizzle-kit export`, and says "Atlas replaces the `drizzle-kit migrate` command" ([guide](https://atlasgo.io/guides/orms/drizzle/getting-started)).
- The open-source build stubs that data source: "data.external_schema is not supported by the community version of Atlas" ([A cmdext.go L639-L642](https://github.com/ariga/atlas/blob/v1.4.0/cmd/atlas/internal/cmdext/cmdext.go#L639-L642)).
- PostgreSQL lint rules ([atlasgo.io/lint/analyzers](https://atlasgo.io/lint/analyzers)), all under "Concurrent Index Policy (PostgreSQL) [Atlas Pro]": PG101 "Missing the `CONCURRENTLY` in index creation", PG102 for deletion, PG103 "Missing `atlas:txmode none` directive in file header". "By default, detected concurrent index violations are reported but do not cause migration linting to fail."

### Migration linters

| Linter | Version (date) | License | Flags `CREATE INDEX` without `CONCURRENTLY` | Flags `CONCURRENTLY` inside a transaction |
| --- | --- | --- | --- | --- |
| squawk | v2.75.0 (2026-12-07) | Apache-2.0 OR MIT ([Cargo.toml L10](https://github.com/sbdchd/squawk/blob/v2.75.0/Cargo.toml#L10)) | Yes, [require-concurrent-index-creation](https://squawkhq.com/docs/require-concurrent-index-creation) | Yes, [ban-concurrent-index-creation-in-transaction](https://squawkhq.com/docs/ban-concurrent-index-creation-in-transaction); `--assume-in-transaction` "Assume that a transaction will wrap each SQL file when run by a migration tool" |
| eugene | 0.8.5 (2026-12-11) | MIT | Yes, hint [E6](https://github.com/kaaveland/eugene/blob/0.8.5/eugene/docs/src/hints/E6/index.md) | No hint in the 0.8.5 list |
| Atlas `migrate lint` | v1.4.0 | Pro only | Yes, PG101 | PG103 flags a `CONCURRENTLY` file without `atlas:txmode none` |

Whether squawk understands goose, dbmate or Drizzle file markers was not verified: a GitHub code search for "goose" and "statement-breakpoint" in its repository found nothing.

## 3. Valkey and Redis

### Servers

| Fact | Redis | Valkey |
| --- | --- | --- |
| Owner | Redis Ltd. | Linux Foundation project; supporters at launch named AWS, Google Cloud, Oracle, Ericsson and Snap ([LF press release, 2024-03-28](https://www.linuxfoundation.org/press/linux-foundation-launches-open-source-valkey-community)) |
| Latest release | 8.12.2, 2026-12-08, "Update urgency: `SECURITY`"; patch releases 8.10.5, 8.8.6, 8.6.10, 8.4.10 and 8.2.13 the same day | 9.2.2, 2026-12-09; 9.1.5, 9.0.9, 8.1.13, 8.0.14 and 7.2.17 the same day. 9.0.0 was released 2025-10-21, 9.2.0 on 2026-11-19. |
| License now | "Version 8.0.x and subsequent releases are subject to the tri-license RSALv2/SSPLv1/AGPLv3"; "7.2 and prior releases remain subject to the BSDv3 clause license" ([LICENSE.txt L1-L6](https://github.com/redis/redis/blob/8.12.2/LICENSE.txt#L1-L6); [README L499-L503](https://github.com/redis/redis/blob/8.12.2/README.md?plain=1#L499-L503)) | BSD-3-Clause ([COPYING L1](https://github.com/valkey-io/valkey/blob/9.2.2/COPYING#L1)) |
| License history | 2024-03-20: "Starting with Redis 7.4, Redis will be dual-licensed under the [RSALv2] and [SSPLv1]"; "Redis will no longer be distributed under the three-clause Berkeley Software Distribution (BSD)"; the change "is not retroactive" ([blog](https://redis.io/blog/redis-adopts-dual-source-available-licensing/)). 2025-05-01: "Adding the OSI-approved AGPL as an additional licensing option for Redis, starting with Redis 8" ([blog](https://redis.io/blog/agplv3/)). | "Valkey will continue development on Redis 7.2.4 and will keep the project available… under the open source Berkeley Software Distribution (BSD) 3-clause license" (LF press release) |
| Compatibility | Redis 8 folds "JSON, Time Series, probabilistic data types, Redis Query Engine and more into core Redis 8 under AGPL". Under AGPLv3 or SSPLv1 "you cannot use it together with the Intel Optimizations (Leanvec and LVQ binaries)" ([README L476-L478](https://github.com/redis/redis/blob/8.12.2/README.md?plain=1#L476-L478)). | "Valkey is compatible with Redis OSS 7.2 and all earlier open-source Redis versions"; "Redis Community Edition (CE) version 7.4 and later produce data files that are not compatible with Valkey." ([migration](https://valkey.io/topics/migration/)). `INFO` reports `redis_version:7.2.4`. |

### Client numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `ioredis` | 6.1.1 (2026-12-02) | MIT | 47,955,071 | 14 (12) | CJS only | bundled | `>=20.0.0` | 0 / 0 (0) / 0 |
| `redis` | 6.4.0 (2026-11-23) | MIT | 24,462,644 | 17 (15) | CJS only | bundled | `>= 20.0.0` | 1 / 0 (0) / 0 |
| `iovalkey` | 0.4.0 (2026-07-27) | MIT | 1,331,413 | 1 (1) | CJS only | bundled | `>=18.12.0` | 0 / 0 (0) / 0 |
| `@valkey/valkey-glide` | 2.6.0 (2026-11-10) | Apache-2.0 | 847,389 | 42 (15) | ESM + CJS | bundled | `>=20` | 0 / 0 (0) / 0 |
| `@upstash/redis` | 1.41.1 (2026-11-24) | MIT | 8,400,543 | 406 (14) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/valkey-io/valkey-go` | v1.0.80 (2026-11-16) | 335 | 0 / 0 (0) / 0 |
| `github.com/redis/go-redis/v9` | v9.24.1 (2026-11-27) | 16,692 | 2 / 0 (0) / 0 |
| `github.com/valkey-io/valkey-glide/go/v2` | v2.6.1 (2026-11-17) | 12 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [redis/ioredis](https://github.com/redis/ioredis) | 15,374 | MIT | 189 | 43 | 37% | 2 | 14 |
| [redis/node-redis](https://github.com/redis/node-redis) | 17,605 | MIT | 469 | 35 | 26% | 3 | 10 |
| [valkey-io/iovalkey](https://github.com/valkey-io/iovalkey) | 243 | MIT | 13 | 4 | 76% | 1 | 1 |
| [valkey-io/valkey-glide](https://github.com/valkey-io/valkey-glide) | 815 | Apache-2.0 | 870 | 46 | 33% | 4 | 20 |
| [upstash/redis-js](https://github.com/upstash/redis-js) | 988 | MIT | 90 | 13 | 51% | 1 | 63 |
| [valkey-io/valkey-go](https://github.com/valkey-io/valkey-go) | 702 | Apache-2.0 | 202 | 52 | 22% | 7 | 10 |
| [redis/go-redis](https://github.com/redis/go-redis) | 22,301 | BSD-2-Clause | 557 | 38 | 36% | 3 | 14 |
| [valkey-io/valkey](https://github.com/valkey-io/valkey) | 28,119 | BSD-3-Clause | 1,197 | 137 | 12% | 7 | 43 |
| [redis/redis](https://github.com/redis/redis) | 77,947 | NOASSERTION | 811 | 85 | 14% | 7 | 70 |

`redis` (node-redis) is on v6; v5 lives on the npm tag `maintenance-v5` (5.12.5). The valkey-glide repository holds the Node, Go, Python and Java clients, so its commit counts cover all of them.

### TypeScript clients

| Fact | `ioredis` 6.1.1 | `redis` (node-redis) 6.4.0 | `iovalkey` 0.4.0 | `@valkey/valkey-glide` 2.6.0 | `@upstash/redis` 1.41.1 |
| --- | --- | --- | --- | --- | --- |
| Owner, license | Redis Ltd. (org redis), MIT | Redis Ltd., MIT | Valkey project, MIT; "a friendly fork of ioredis" | Valkey project, "Backed and Supported by AWS and GCP"; Apache-2.0 | Upstash, MIT |
| Servers stated | "Supports Redis >= 2.6.12. Completely compatible with Redis 7.x."; 6.x row: "6.2 ~ latest" ([README L15, L46-L50](https://github.com/redis/ioredis/blob/v6.1.1/README.md?plain=1#L46-L50)). No Valkey statement. | Supported 8.2, 8.0, 7.4, 7.2; "< 7.2" not supported ([SUPPORTED_REDIS_VERSIONS.md](https://github.com/redis/node-redis/blob/redis@6.4.0/SUPPORTED_REDIS_VERSIONS.md?plain=1#L5-L13)). No Valkey statement. | "Supports Redis >= 2.6.12. Supports Valkey >= 7.0.0." ([README L6](https://github.com/valkey-io/iovalkey/blob/v0.4.0/README.md?plain=1#L6)) | Valkey 7.2, 8.0, 8.1, 9.0, 9.1; Redis 6.2, 7.0, 7.1, 7.2 ([README L28-L35](https://github.com/valkey-io/valkey-glide/blob/v2.6.0/README.md?plain=1#L28-L35)) | The Upstash REST API; Upstash "supports Redis client protocol up to version `8.4`" ([compatibility](https://upstash.com/docs/redis/overall/compatibility)). Other servers only through the community proxy SRH, which the docs frame for CI and local development. |
| Status notice | "ioredis is a stable project and maintenance is done on a best-effort basis… For new projects, node-redis is the recommended client library." ([README L17](https://github.com/redis/ioredis/blob/v6.1.1/README.md?plain=1#L17)) | redis.io: "`node-redis` is the recommended JavaScript client library for most use cases" | Previous release v0.3.1 on 2025-03-10 | `next` tag 2.7.0-rc2 | "This project is in GA Stage." |
| Cluster / Sentinel | Yes / yes | Yes / yes | Yes / yes | Yes / **no**: "[Feature] Support for Sentinel" ([#2761](https://github.com/valkey-io/valkey-glide/issues/2761)) is open since 2024-11-26 | n/a (HTTP) |
| RESP3 | Default since 6.0.0 ("requires Node.js 20 or newer and uses RESP3 by default"); replies keep RESP2 shapes unless `replyMapping: "resp3"` | Default since v6 ([v5-to-v6.md L8-L11](https://github.com/redis/node-redis/blob/redis@6.4.0/docs/v5-to-v6.md?plain=1#L8-L11)) | None found in README or built source | Default ("If not set, `RESP3` will be used.") | n/a |
| Client-side caching | None documented | `clientSideCache`, "Requires RESP3" | None | Yes. Default is TTL-only: "Cached entries may become stale before their TTL expires if any client modifies the underlying data"; server-assisted tracking is opt-in ([docs](https://glide.valkey.io/concepts/client-features/client-side-caching/)) | n/a |
| Cloudflare Workers | No statement; transport is `require("net")`/`require("tls")` | No statement; `node:net`/`node:tls` | No statement; same transport as ioredis | No path found: a Rust core loaded as N-API `.node` binaries (prebuilt for darwin x64/arm64, linux x64/arm64 glibc and musl; no Windows) | Yes: `@upstash/redis/cloudflare`, over `fetch` ([deployment](https://upstash.com/docs/redis/sdks/ts/deployment)) |
| Module format | CJS only; types bundled | CJS; types bundled; `engines` >= 20 | CJS only; types bundled | `"type":"commonjs"`; `import` and `require` resolve to the same CJS file; README "Node.js 16 or higher", `engines` `>=20` | ESM + CJS; types bundled |
| Footguns from the docs | Commands are flushed with an error after 20 retries; `maxRetriesPerRequest: null` waits forever. Offline queue on by default. Blocking commands are resent on reconnect and have no client-side timeout unless `blockingTimeout` is set. Auto-pipelining is opt-in. | "You **MUST** listen to `error` events… the Node.js process will exit". Offline queue on by default. v6 changed `commandOptions.timeout` from none to `5000` ms, and blocking commands are "not timed out after they are sent". | Same retry defaults as ioredis v5 | `requestTimeout` 250 ms by default; "Opening a new client for each blocking command is recommended to avoid blocking the connection." | JSON (de)serialization on by default; auto-pipelining on by default; 5 retries; anonymous telemetry on by default (opt out with `UPSTASH_DISABLE_TELEMETRY`) |

Cloudflare Workers context for every TCP client: `node:net` is supported and built on `cloudflare:sockets`; "TCP sockets cannot be created in global scope and shared across requests"; at most six connections per invocation can wait for a response at once ([TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/), [limits](https://developers.cloudflare.com/workers/platform/limits/)). None of the four TCP clients above was run on Workers or Bun for this file.

### Go clients

| Fact | valkey-go v1.0.80 | go-redis v9.24.1 | valkey-glide Go v2.6.1 |
| --- | --- | --- | --- |
| Owner, license | Valkey project, Apache-2.0 | Redis Ltd., BSD-2-Clause; "official Redis client library for the Go programming language" | Valkey project, Apache-2.0 |
| `go` directive | 1.26.0 | 1.26.0; "supports 2 last Go versions" | 1.22 |
| Servers stated | No version statement in the README | "aiming to support the last three releases of Redis"; lists CE 8.0 to 8.12; "should be able to work with any Redis 7.0+" ([README L17-L31](https://github.com/redis/go-redis/blob/v9.24.1/README.md?plain=1#L17-L31)). No Valkey statement. | Same table as the Node client |
| cgo | No | No | Yes: "Valkey GLIDE uses CGO to interface with its Rust-based core" ([kits/go/README.md L368](https://github.com/valkey-io/valkey-glide/blob/go/v2.6.1/go/README.md?plain=1#L368)). The README says both "Alpine Linux / MUSL is NOT supported" (L34) and to use `-tags=musl` (L57-L63). |
| Cluster / Sentinel | Yes / yes | Yes / yes | Yes / not checked |
| RESP3 | "Valkey RESP3 client"; `AlwaysRESP2` forces RESP2 | `Protocol` defaults to 3 ([options.go L84-L90](https://github.com/redis/go-redis/blob/v9.24.1/options.go#L84-L90)) | Default |
| Client-side caching | Server-assisted, "enabled by default"; `DisableCache` for providers without it, such as Google Cloud Memorystore | "Experimental", "requires RESP3 and database 0" | Yes |
| Footguns | Concurrent non-blocking commands are auto-pipelined by default; read-only commands retry by default; write retries need `ToRetryable()`, "only use this feature with idempotent operations"; replica changes are missed without `ShardsRefreshInterval` | `MaxRetries` defaults to 3; `ContextTimeoutEnabled` defaults to false, and it "controls whether the client respects context timeouts and deadlines" ([options.go L206-L210](https://github.com/redis/go-redis/blob/v9.24.1/options.go#L206-L210)) | |

Client lists: [valkey.io/clients](https://valkey.io/clients/) names iovalkey and Valkey GLIDE for Node.js, and Valkey GLIDE and valkey-go for Go; "Anything that speaks the Redis 7.2 wire protocol works with Valkey 7.2 and later". [redis.io client docs](https://redis.io/docs/latest/develop/clients/) mark node-redis, ioredis and go-redis "Supported: Yes", and say "`ioredis` is an older library that is still supported, but lacks some of the newer features".

## 4. Job queues and background work

Libraries that run jobs from a store the application already has (Redis-compatible or PostgreSQL), plus Cloudflare's two managed primitives. Brokers are in [Messaging](#5-messaging-brokers-and-clients); engines with replay are in [Durable workflow engines](#6-durable-workflow-engines).

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `bullmq` | 6.7.14 (2026-12-12) | MIT | 15,339,836 | 144 (144) | ESM + CJS | bundled | `>=14.18.0` | 0 / 0 (0) / 0 |
| `pg-boss` | 12.41.0 (2026-12-04) | MIT | 6,242,871 | 69 (69) | ESM only | bundled | `>=22.12.0` | 0 / 0 (0) / 0 |
| `graphile-worker` | 0.18.1 (2026-12-02) | MIT | 1,471,455 | 6 (6) | ESM only | bundled | `>=22.18.0` | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/riverqueue/river` | v0.51.2 (2026-11-09) | 216 | 0 / 0 (0) / 0 |
| `github.com/hibiken/asynq` | v0.26.0 (2026-02-03) | 1,284 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [taskforcesh/bullmq](https://github.com/taskforcesh/bullmq) | 9,672 | MIT | 341 | 30 | 30% | 2 | 100+ |
| [timgit/pg-boss](https://github.com/timgit/pg-boss) | 4,207 | MIT | 1,025 | 57 | 65% | 1 | 94 |
| [graphile/worker](https://github.com/graphile/worker) | 2,463 | MIT | 252 | 14 | 88% | 1 | 2 |
| [riverqueue/river](https://github.com/riverqueue/river) | 5,997 | MPL-2.0 | 344 | 27 | 62% | 1 | 52 |
| [hibiken/asynq](https://github.com/hibiken/asynq) | 13,884 | MIT | 22 | 10 | 31% | 2 | 1 |

"100+" means the first page of the GitHub releases API (100 entries) was all from 2026.

### Side by side

| Fact | BullMQ 6.7.14 | pg-boss 12.41.0 | Graphile Worker 0.18.1 | River v0.51.2 (Go) | asynq v0.26.0 (Go) |
| --- | --- | --- | --- | --- | --- |
| Owner, license | BullForce Labs AB (org taskforcesh), MIT | an individual; "maintained by one person" ([README L82](https://github.com/timgit/pg-boss/blob/12.41.0/README.md?plain=1#L82)); MIT | org graphile, MIT | River Software, LLC, MPL-2.0 | an individual, MIT |
| Store | "Redis 6.2 or newer and compatible servers such as Valkey and Dragonfly, using any of the supported clients (ioredis, node-redis, Bun's Redis client or Valkey GLIDE)"; PostgreSQL 13+ since v6.0.0 (2026-07-30) ([introduction.md L26-L29](https://github.com/taskforcesh/bullmq/blob/v6.7.14/docs/gitbook/guide/introduction.md?plain=1#L26-L29)). The code's hard minimum is Redis 5.0.0, recommended 6.2.0 ([redis-connection.ts L154-L155](https://github.com/taskforcesh/bullmq/blob/v6.7.14/src/classes/redis-connection.ts#L154-L155)). CI runs Valkey 8 and Dragonfly jobs. | "PostgreSQL 13 or higher"; auto-creates schema `pgboss` | "PostgreSQL 12+ and Node 22.18+" | PostgreSQL through `riverpgxv5`, "River's main supported driver"; docs say "three most recent major versions", CI tests 14–18; SQLite is "experimental" | Redis "Version `4.0` or higher is required"; go-redis v9 inside; no Valkey statement |
| Delivery | "At-least-once delivery… design your processors to be idempotent" | "Jobs are delivered at least once… Write handlers so that running one twice does no harm" | "each job will execute at least once. Most jobs will execute exactly once"; 25 attempts over about 3 days | "at-least-once"; 25 attempts by default | "Guaranteed at least one execution of a task" |
| Runtimes | "Node.js / Bun". Workers: no statement; the docs point to the HTTP "BullMQ Proxy" | "Node 22.12 or higher, or Bun". Workers: no statement; a "runtime-neutral" HTTP `@pg-boss/proxy` exists | Not stated beyond Node | Go 1.26.0 in go.mod | Go |
| Paid tier | BullMQ Pro: Groups, Batches, Observables and more; Standard "$1,395 /year or $139/monthly", "available for organizations with fewer than 100 employees" ([bullmq.io](https://bullmq.io)) | None | Worker Pro (proprietary): "Live migration" and "Crashed worker recovery", by sponsorship | River Pro: workflows, batching, sequences, concurrency limits, dead letter queue, encrypted jobs and more; "$125 USD per month" for up to 20 developers (billing period not verified) | None |
| Footguns from the docs | ioredis connections for workers need `maxRetriesPerRequest: null`, or BullMQ "will throw an exception"; `maxmemory-policy` must be `noeviction`; ioredis `keyPrefix` is "not compatible"; Redis Cluster needs a `{prefix}` hash tag; ElastiCache Serverless has an "incompatible maxmemory-policy" ([connections.md](https://github.com/taskforcesh/bullmq/blob/v6.7.14/docs/gitbook/guide/connections.md?plain=1#L380-L384), [going-to-production.md L36](https://github.com/taskforcesh/bullmq/blob/v6.7.14/docs/gitbook/guide/going-to-production.md?plain=1#L36)) | `createQueue()` must run before sending; one long-lived instance per process; `registerInstance: false` on serverless | Jobs stay locked for at least 4 hours after a hard crash; PgBouncer transaction mode breaks `LISTEN/NOTIFY` | Running clients need a direct or session-pooled connection, not transaction pooling | "Some of the lua scripts… may not be compatible with Redis Cluster"; API "could change without a major version update before v1.0.0" |
| Module format | ESM + CJS, types bundled | ESM only, types bundled | ESM only since 0.18.0, types bundled | | |

### Cloudflare Queues and Workflows

| Fact | Cloudflare Queues | Cloudflare Workflows |
| --- | --- | --- |
| Status | GA 2024-09-26 | GA 2025-04-07 ([changelog](https://developers.cloudflare.com/workflows/reference/changelog/)) |
| Delivery | "at least once delivery by default"; no ordering guarantee | Steps retry; "your steps should (ideally) be idempotent"; "Code outside of a `step.do` can run more than once" ([rules](https://developers.cloudflare.com/workflows/build/rules-of-workflows/)) |
| Defaults | Batch size 10, batch timeout 5 s, `max_retries` 3, then the dead-letter queue or deletion; "the entire batch is retried" unless messages are acked one by one | Step retries: limit 5, delay 10 s, exponential backoff; step timeout 10 min |
| Limits | Message 128 KB; consumer batch up to 100; `sendBatch` 100 messages or 256 KB; 5,000 msg/s and 25 GB backlog per queue; retention up to 14 days; 250 concurrent consumer invocations; `delaySeconds` up to 24 h ([limits](https://developers.cloudflare.com/queues/platform/limits/)) | Free / Paid: CPU per step 10 ms / 30 s (up to 5 min); steps per workflow 1,024 / 10,000 (up to 25,000); step result and event payload 1 MiB each; state per instance 100 MB / 1 GB; concurrent instances 100 / 50,000; retention 3 / 7 days (up to 30) ([limits](https://developers.cloudflare.com/workflows/reference/limits/)) |
| Plans | Free: 10,000 operations a day, 24 h retention. Paid: 1M operations a month, then $0.40 per million; about 3 operations per message (64 KB units). | Step and storage billing starts 2026-08-10; Paid includes 500,000 steps, then $0.80 per 100,000 ([pricing](https://developers.cloudflare.com/workflows/reference/pricing/)) |

Both run only on Cloudflare. For Workflows' programming model and self-hosting see [Durable workflow engines](#6-durable-workflow-engines).

## 5. Messaging: brokers and clients

The Go kit picks franz-go for Kafka. This section covers the brokers, then the TypeScript and Go clients for each.

### Brokers

| Broker | Owner, license | Latest release | Facts from the project |
| --- | --- | --- | --- |
| Apache Kafka | Apache Software Foundation, Apache-2.0 | 4.4.0, "Released October 22, 2026"; 4.3.2 on October 23 ([downloads](https://kafka.apache.org/community/downloads/)) | 4.0 (2025-03-18) is "the first major release to operate entirely without Apache ZooKeeper®"; "Apache Kafka 4.0 only supports KRaft mode - ZooKeeper mode has been removed." "Users should ensure brokers are version 2.1 or higher before upgrading Java clients … to 4.0" (KIP-896); clients outside Apache Kafka need the same care ([4.0 announcement](https://kafka.apache.org/blog/2025/03/18/apache-kafka-4.0.0-release-announcement/), [upgrade notes](https://kafka.apache.org/44/getting-started/upgrade/)). Queues (KIP-932 share groups): early access in 4.0, preview in 4.1, "now production-ready" in 4.2 ([4.2 announcement](https://kafka.apache.org/blog/2026/02/17/apache-kafka-4.2.0-release-announcement/)); 4.4.0 adds dead-letter queues for share groups (KIP-1191). |
| Redpanda | Redpanda Data, Inc. Up to 26.2.x: "BSL covers our core and RCL (Redpanda Community License) which covers enterprise features" ([licenses/README.md @v26.2.2](https://github.com/redpanda-data/redpanda/blob/v26.2.2/licenses/README.md?plain=1#L3-L4)). From 26.3.1: "Redpanda Streaming/Operator will no longer be source available starting with 26.3.1. We will continue to maintain a Redpanda Community Edition free to use up to 50 cores" ([blog, 2026-11-12](https://www.redpanda.com/blog/r2-the-engine-of-engines)); it is "provided as binaries, under the Redpanda Community Edition License, which limits use to 50 cores per organization" ([community README](https://github.com/redpanda-data/community/blob/116491cc52bb65a056ea637f1eca1bea427e7884/README.md?plain=1#L61)) | v26.3.2 (2026-12-09), binary only; last source release on GitHub v26.2.2 (2026-08-22) | "Apache Kafka® clients developed for Kafka protocol version 0.11 or later work with Redpanda with minimal or no changes"; exceptions include accepted-but-ignored topic configs such as `min.insync.replicas`, and no server-side KIP-890 ([docs](https://docs.redpanda.com/current/develop/kafka-clients/)) |
| NATS with JetStream | CNCF project, Apache-2.0; Synadia is "a major contributor". Graduated on 2026-11-02 ([cncf.io](https://www.cncf.io/projects/nats/)). In 2025 Synadia gave notice it would "withdraw" NATS and "adopt the Business Source License (BUSL)"; on 2025-05-01 "Synadia has agreed to assign its two NATS trademark registrations to the Linux Foundation", and the repositories stay with CNCF under Apache-2.0 ([CNCF announcement](https://www.cncf.io/announcements/2025/05/01/cncf-and-synadia-align-on-securing-the-future-of-the-nats-io-project/)) | nats-server v2.15.3 and v2.14.10 (2026-11-11) | "Core NATS delivers messages only to subscribers connected at the moment of publication - at most once … JetStream adds a persistence layer on top, giving you at-least-once delivery" ([docs](https://docs.nats.io/nats-concepts/jetstream)) |
| RabbitMQ | Broadcom; "RabbitMQ server and its tier 1 (core) plugins source code is licensed under the MPL 2.0" ([LICENSE](https://github.com/rabbitmq/rabbitmq-server/blob/v4.4.1/LICENSE#L1-L2)) | v4.4.1 and v4.3.8 (2026-11-16) | 4.0: "AMQP 1.0 is now a core protocol that is always enabled"; "Mirroring (replication) of classic queues was removed … use quorum queues and/or streams"; quorum queues default to a redelivery limit of 20 ([4.0.1 notes](https://github.com/rabbitmq/rabbitmq-server/blob/v4.4.1/release-notes/4.0.1.md?plain=1#L14-L49)). Streams "model an append-only log of messages that can be repeatedly read until they expire" ([docs](https://www.rabbitmq.com/docs/streams)). AMQP 1.0 over WebSocket is listed as "supported in VMware Tanzu RabbitMQ", the commercial edition. |
| Valkey / Redis Streams | See [Valkey and Redis](#3-valkey-and-redis) | Valkey 9.2.2; Redis 8.12.2 | Consumer groups keep a pending list until `XACK`; on recovery "we might process a message multiple times or one time"; "By default the asynchronous replication will not guarantee that `XADD` commands or consumer groups state changes are replicated"; "There is currently no option to tell the stream to just retain items that are not older than a given period" ([valkey.io](https://valkey.io/topics/streams-intro/)). "Beginning with Redis 8.6, Redis streams support idempotent message processing (at-most-once production)" ([redis.io](https://redis.io/docs/latest/develop/data-types/streams/)). |
| Amazon SQS / SNS | AWS, managed | n/a | Standard: "at-least-once message delivery … messages may occasionally arrive out of order". FIFO: "strictly preserved and a message is delivered once", deduplication "within the 5-minute deduplication interval". Message up to 1 MiB; retention up to 14 days (default 4); visibility timeout up to 12 hours ([quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)). SNS: 256 KiB by default, up to 1 MiB; "SNS FIFO topics can't deliver messages to customer managed endpoints, such as email … or HTTP(S) endpoints." |
| Google Cloud Pub/Sub | Google, managed | n/a | "By default, Pub/Sub offers at-least-once delivery with no ordering guarantees". Exactly-once is "within a cloud region", pull subscriptions only, and "only applies when subscribers connect to the service in the same region" ([docs](https://cloud.google.com/pubsub/docs/exactly-once-delivery)). Message data up to 10 MB; topic retention up to 31 days. |
| Cloudflare Queues | Cloudflare, managed | n/a | See [Job queues](#cloudflare-queues-and-workflows) |
| PostgreSQL as a queue | PostgreSQL License | n/a | "With `SKIP LOCKED`, any selected rows that cannot be immediately locked are skipped… can be used to avoid lock contention with multiple consumers accessing a queue-like table." ([SELECT](https://www.postgresql.org/docs/current/sql-select.html)). Libraries: pg-boss, Graphile Worker, River, BullMQ 6 ([Job queues](#4-job-queues-and-background-work)). |

### Client numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `kafkajs` | 2.2.4 (2023-02-27) | MIT | 5,662,455 | 0 (0) | CJS only | bundled | `>=14.0.0` | 0 / 0 (0) / 0 |
| `@confluentinc/kafka-javascript` | 1.11.1 (2026-12-03) | MIT | 1,807,742 | 17 (8) | CJS only | bundled | `>=18.0.0` | 0 / 0 (0) / 0 |
| `@platformatic/kafka` | 2.21.0 (2026-12-07) | Apache-2.0 | 703,814 | 51 (43) | ESM only | bundled | `>= 22.22.0 \|\| >= 24.6.0` | 0 / 0 (0) / 0 |
| `@nats-io/transport-node` | 3.5.0 (2026-11-16) | Apache-2.0 | 1,364,468 | 9 (3) | ESM + CJS | bundled | `>= 22` | 0 / 0 (0) / 0 |
| `@nats-io/nats-core` | 3.5.0 (2026-11-16) | Apache-2.0 | 1,464,736 | 9 (3) | ESM + CJS | bundled | `>= 22` | 0 / 0 (0) / 0 |
| `@nats-io/jetstream` | 3.5.0 (2026-11-16) | Apache-2.0 | 1,267,275 | 9 (3) | ESM + CJS | bundled | `>= 22` | 0 / 0 (0) / 0 |
| `nats` | 2.29.3 (2025-03-19) (deprecated on npm) | Apache-2.0 | 1,943,956 | 0 (0) | CJS only | bundled | `>= 14.0.0` | 2 / 0 (0) / 0 |
| `amqplib` | 2.4.4 (2026-12-11) | MIT | 4,758,609 | 25 (25) | CJS only | bundled | `>=18` | 0 / 0 (0) / 0 |
| `rabbitmq-amqp-js-client` | 1.0.0 (2026-06-25) | ISC | 5,496 | 2 (1) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `@aws-sdk/client-sqs` | 3.1189.0 (2026-12-10) | Apache-2.0 | 24,286,219 | 223 (223) | ESM + CJS | bundled | `>=20.0.0` | 0 / 0 (0) / 0 |
| `@aws-sdk/client-sns` | 3.1189.0 (2026-12-10) | Apache-2.0 | 9,156,818 | 223 (223) | ESM + CJS | bundled | `>=20.0.0` | 0 / 0 (0) / 0 |
| `@google-cloud/pubsub` | 6.5.0 (2026-12-08) | Apache-2.0 | 11,626,112 | 15 (15) | CJS only | bundled | `>=22` | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/twmb/franz-go` | v1.22.4 (2026-12-02) | 712 (`pkg/kgo`) | 0 / 0 (0) / 0 |
| `github.com/IBM/sarama` | v1.62.0 (2026-11-20) | 2,112 | 0 / 0 (0) / 0 |
| `github.com/segmentio/kafka-go` | v0.4.51 (2026-04-23) | 3,810 | 0 / 0 (0) / 0 |
| `github.com/confluentinc/confluent-kafka-go/v2` | v2.16.1 (2026-10-27) | 699 (`kafka`) | 0 / 0 (0) / 0 |
| `github.com/nats-io/nats.go` | v1.56.0 (2026-11-17) | 5,798 | 0 / 0 (0) / 0 |
| `github.com/rabbitmq/amqp091-go` | v1.17.0 (2026-11-17) | 4,544 | 22 / 22 (10) / 0 |
| `github.com/streadway/amqp` | v1.1.0 (2023-06-19) | 7,296 | 0 / 0 (0) / 0 |
| `cloud.google.com/go/pubsub/v2` | v2.9.0 (2026-11-10) | 216 | 0 / 0 (0) / 0 |
| `cloud.google.com/go/pubsub` | v1.52.0 (2026-11-04) | 2,077 | 0 / 0 (0) / 0 |
| `github.com/aws/aws-sdk-go-v2/service/sqs` | v1.54.1 (2026-12-10) | 1,241 | 0 / 0 (0) / 0 |
| `github.com/aws/aws-sdk-go-v2/service/sns` | v1.49.1 (2026-12-10) | 585 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [tulios/kafkajs](https://github.com/tulios/kafkajs) | 3,997 | MIT | 0 | 0 | — | — | 0 |
| [confluentinc/confluent-kafka-javascript](https://github.com/confluentinc/confluent-kafka-javascript) | 313 | MIT | 85 | 21 | 24% | 4 | 17 |
| [platformatic/kafka](https://github.com/platformatic/kafka) | 436 | Apache-2.0 | 405 | 39 | 41% | 2 | 50 |
| [twmb/franz-go](https://github.com/twmb/franz-go) | 3,176 | BSD-3-Clause | 1,207 | 53 | 80% | 1 | 0 |
| [nats-io/nats.js](https://github.com/nats-io/nats.js) | 460 | Apache-2.0 | 122 | 9 | 87% | 1 | 9 |
| [nats-io/nats.go](https://github.com/nats-io/nats.go) | 6,830 | Apache-2.0 | 211 | 42 | 45% | 2 | 9 |
| [amqp-node/amqplib](https://github.com/amqp-node/amqplib) | 3,846 | NOASSERTION | 239 | 9 | 55% | 1 | 15 |
| [rabbitmq/amqp091-go](https://github.com/rabbitmq/amqp091-go) | 2,046 | NOASSERTION | 191 | 15 | 61% | 1 | 7 |

- franz-go publishes tags, not GitHub releases (latest tag v1.22.4, 2026-12-02); hence 0 releases above. `github.com/nats-io/nats.go/jetstream` alone has 1,107 importers.
- tulios/kafkajs had no default-branch commit in the 52 weeks; its last commit was on 2024-05-16.
- `amqp091-go`: 22 OSV entries published in 2026, 10 of them HIGH or CRITICAL (for example [GHSA-33mj-cw25-m34h](https://github.com/advisories/GHSA-33mj-cw25-m34h), "Missing Explicit TLS Minimum Version Configuration In URI Parser", and [GHSA-c5pq-fr2g-9jpf](https://github.com/advisories/GHSA-c5pq-fr2g-9jpf), "Protocol Desynchronization and Frame Injection via Integer Overflow", both 2026-09-17); none affects v1.17.0.
- `@google-cloud/pubsub` moved to googleapis/google-cloud-node (`handwritten/pubsub`); googleapis/nodejs-pubsub is archived.

### Kafka clients for TypeScript

| Fact | `kafkajs` 2.2.4 | `@confluentinc/kafka-javascript` 1.11.1 | `@platformatic/kafka` 2.21.0 |
| --- | --- | --- | --- |
| Owner, license | a personal account, MIT | Confluent, MIT | Platformatic, Apache-2.0 |
| Status | Last release 2023-02-27. Issue [#1603](https://github.com/tulios/kafkajs/issues/1603) "Looking for maintainers" (open since 2023-08-08): "I haven't been able to tend the garden for the past year or two". Issue #1753 "KafkaJS status" (2025-05-21) has 23 comments, none from an owner, member or collaborator. Not deprecated on npm. | Commercial support from Confluent; bundles librdkafka 2.16.0 | 50 GitHub releases in 2026 |
| Implementation | Pure JS on `net`/`tls`; "compatible with Kafka 0.10+" | "based on node-rdkafka yet also API compatible with KafkaJS"; "a lightweight wrapper around librdkafka" ([README L4-L11](https://github.com/confluentinc/confluent-kafka-javascript/blob/v1.11.1/README.md?plain=1#L4-L11)); a NAN native addon (N-API migration PR #471 open) | "pure TypeScript/JavaScript"; "no native addon needed"; "Supported Apache Kafka versions are from **3.5.0** to **4.2.0**" ([README L3-L21](https://github.com/platformatic/kafka/blob/v2.21.0/README.md?plain=1#L3-L21)) |
| Node 26 | `engines` >= 14; no statement | Prebuilt binaries for Node 18, 20, 21, 22, 23, 24 and 26 on Linux (glibc, musl), macOS arm64 and Windows x64; "Pre-built binary support will be dropped after the EOL of the node version or the OS" | CI matrix 22.x, 24.x, 26.x; `engines` `>= 22.22.0 \|\| >= 24.6.0` |
| Bun / Workers | No statement | "at the moment, we don't support bun (or any runtime except node itself)" ([#264](https://github.com/confluentinc/confluent-kafka-javascript/issues/264#issuecomment-2686816543)); a native addon cannot load on Workers | No statement; needs `node:net`, `node:tls`, `node:async_hooks` |
| Module format | CJS, types bundled, zero dependencies | CJS, types bundled | ESM only, types bundled |
| Footguns | | KafkaJS-compatible API differences: configs go in a `kafkaJS: {}` block; `acks`, `compression` and `timeout` are not per-`send()`; "`autoCommitThreshold` is not supported"; custom partitioners and assignors are not supported ([MIGRATION.md](https://github.com/confluentinc/confluent-kafka-javascript/blob/v1.11.1/MIGRATION.md)) | Schema Registry support "does not follow semver and may change in minor/patch releases"; consumer stream `highWaterMark` defaults to 1024: "If each object is 1MB, this means 1GB of RAM per stream." |

None of the three documents Cloudflare Workers. Workers can open TCP sockets through `node:net` and `cloudflare:sockets`, but a Kafka consumer group needs a long-lived connection, and "TCP sockets cannot be created in global scope and shared across requests" ([TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)).

### Other TypeScript clients

| Client | Facts |
| --- | --- |
| `@nats-io/*` 3.5.0 (`transport-node`, `nats-core`, `jetstream`, `kv`) | Apache-2.0; "The npm packages require Node 22 or better, and ship both ESM and CommonJS" ([README L98-L99](https://github.com/nats-io/nats.js/blob/v3.5.0/README.md?plain=1#L98-L99)). Runtimes: "Deno / Node/Bun / Browsers (W3C websocket)". `nats-core` "provides a W3C WebSocket transport… via the `wsconnect()` function"; "wsconnect assumes `wss://` connections … the port for WebSocket protocol is NOT 4222". Workers supports `new WebSocket(url)`, but nats.js makes no Workers statement and none was run. |
| `nats` 2.29.3 | Deprecated on npm: "Package moved. Use @nats-io/transport-node from https://github.com/nats-io/nats.js". The nats.node repository is archived. |
| `amqplib` 2.4.4 | MIT; "an AMQP 0-9-1 client for Node.JS v18+. This library does not implement AMQP1.0" ([README L7](https://github.com/amqp-node/amqplib/blob/v2.4.4/README.md?plain=1#L7)). Types bundled since v1.2.0; CJS only; zero runtime dependencies; built-in reconnection since v1.1.0. "Only `0.10.7` and later versions of this library are compatible with RabbitMQ 4.1.0". v2.0.0: "`heartbeat: 0` now disables heartbeats". |
| `rabbitmq-amqp-js-client` 1.0.0 | RabbitMQ lists it: "The RabbitMQ team supports the following libraries: … RabbitMQ AMQP 1.0 JavaScript client" ([client libraries](https://www.rabbitmq.com/client-libraries/amqp-client-libraries)). The repository belongs to coders51, not the rabbitmq org; npm says ISC, the repository has no LICENSE file; it depends on `"rhea": "github:amqp/rhea"`, a git dependency. |
| `@aws-sdk/client-sqs`, `@aws-sdk/client-sns` 3.1189.0 | Apache-2.0; Node >= 20; SQS uses the JSON 1.0 protocol, SNS the Query (XML) protocol. "If … your execution environment does not have `DOMParser`, add it as a polyfill" ([README L119-L124](https://github.com/aws/aws-sdk-js-v3/blob/v3.1189.0/README.md?plain=1#L119-L124)). No AWS statement on Workers or Bun. |
| `@google-cloud/pubsub` 6.5.0 | Apache-2.0; Node >= 22; gRPC through google-gax and `@grpc/grpc-js`. No Workers statement. |

### Go clients

- **franz-go** v1.22.4 (2026-12-02), BSD-3-Clause. The [go-lint atlas](../go-lint/data-stores.md#franz-go) lists its documented pitfalls.
- **nats.go** v1.56.0, Apache-2.0, no v2 module. "The current JetStream API replaces the legacy JetStream API"; js.go: "JetStreamContext is part of legacy API. Users are encouraged to switch to the new JetStream API" ([js.go L309-L313](https://github.com/nats-io/nats.go/blob/v1.56.0/js.go#L309-L313)).
- **amqp091-go** v1.17.0: "a Go AMQP 0.9.1 client maintained by the RabbitMQ core team"; BSD-2-Clause; "supports two most recent Go release series" ([README](https://github.com/rabbitmq/amqp091-go/blob/v1.17.0/README.md?plain=1#L7-L43)). streadway/amqp: "Unmaintained Fork … NOT ACTIVELY MAINTAINED. Consider using … rabbitmq/amqp091-go"; last tag v1.1.0 (2023-06-19), yet it still has 7,296 importers.
- **cloud.google.com/go/pubsub/v2** v2.9.0. For v1: "support for the Go PubSub client library v1 version will continue until December 31st, 2026 … no new features" ([MIGRATING.md L7-L9](https://github.com/googleapis/google-cloud-go/blob/pubsub/v2.9.0/pubsub/MIGRATING.md?plain=1#L7-L9)).

## 6. Durable workflow engines

A durable workflow engine records each step's result and replays the function after a crash or a long wait. Cloudflare Workflows is covered here as an engine and in [Job queues](#cloudflare-queues-and-workflows) as a Cloudflare product.

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `@temporalio/client` | 1.28.0 (2026-12-09) | MIT | 7,575,823 | 33 (32) | CJS only | bundled | `>= 20.3.0` | 0 / 0 (0) / 0 |
| `@temporalio/worker` | 1.28.0 (2026-12-09) | MIT | 6,760,163 | 33 (32) | CJS only | bundled | `>= 20.3.0` | 0 / 0 (0) / 0 |
| `inngest` | 4.27.0 (2026-11-23) | Apache-2.0 | 3,324,563 | 449 (65) | ESM + CJS | bundled | `>=20` | 1 / 1 (1) / 0 |
| `@trigger.dev/sdk` | 4.9.7 (2026-12-11) | MIT | 1,774,499 | 153 (58) | ESM + CJS | bundled | `>=18.20.0` | 0 / 0 (0) / 0 |
| `@restatedev/restate-sdk` | 1.19.0 (2026-12-04) | MIT | 519,950 | 236 (38) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `@restatedev/restate-sdk-cloudflare-workers` | 1.19.0 (2026-12-04) | MIT | 17,812 | 234 (38) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `@dbos-inc/dbos-sdk` | 5.7.0 (2026-11-24) | MIT | 917,385 | 214 (30) | ESM + CJS | bundled | `>=20` | 0 / 0 (0) / 0 |
| `workflow` | 5.10.1 (2026-12-11) | Apache-2.0 | 3,226,901 | 155 (59) | ESM + CJS | bundled | — | 1 / 1 (0) / 0 |
| `@hatchet-dev/typescript-sdk` | 1.50.1 (2026-12-12) | MIT | 504,146 | 94 (87) | CJS only | bundled | `>=22` | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `go.temporal.io/sdk` | v1.53.0 (2026-12-08) | 796 (`client`) | 0 / 0 (0) / 0 |
| `github.com/inngest/inngestgo` | v0.16.5 (2026-10-02) | 11 | 0 / 0 (0) / 0 |
| `github.com/restatedev/sdk-go` | v1.2.1 (2026-12-10) | 23 | 0 / 0 (0) / 0 |
| `github.com/dbos-inc/dbos-transact-golang` | v1.10.0 (2026-11-24) | 15 (`dbos`) | 0 / 0 (0) / 0 |
| `github.com/hatchet-dev/hatchet` | v0.124.6 (2026-12-11) | 6 (`sdks/go`) | 14 / 14 (1) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [temporalio/temporal](https://github.com/temporalio/temporal) | 25,049 | MIT | 2,714 | 132 | 15% | 8 | 32 |
| [temporalio/sdk-typescript](https://github.com/temporalio/sdk-typescript) | 959 | MIT | 534 | 56 | 25% | 4 | 30 |
| [temporalio/sdk-go](https://github.com/temporalio/sdk-go) | 1,013 | MIT | 470 | 44 | 34% | 3 | 41 |
| [inngest/inngest](https://github.com/inngest/inngest) | 6,127 | NOASSERTION | 1,409 | 42 | 9% | 7 | 70 |
| [inngest/inngest-js](https://github.com/inngest/inngest-js) | 1,029 | GPL-3.0 | 463 | 23 | 21% | 3 | 82 |
| [triggerdotdev/trigger.dev](https://github.com/triggerdotdev/trigger.dev) | 16,946 | Apache-2.0 | 2,783 | 35 | 23% | 4 | 100+ |
| [restatedev/restate](https://github.com/restatedev/restate) | 4,818 | NOASSERTION | 1,845 | 38 | 38% | 2 | 39 |
| [restatedev/sdk-typescript](https://github.com/restatedev/sdk-typescript) | 128 | MIT | 232 | 17 | 53% | 1 | 45 |
| [dbos-inc/dbos-transact-ts](https://github.com/dbos-inc/dbos-transact-ts) | 1,473 | MIT | 287 | 22 | 75% | 1 | 30 |
| [dbos-inc/dbos-transact-golang](https://github.com/dbos-inc/dbos-transact-golang) | 888 | MIT | 223 | 26 | 80% | 1 | 23 |
| [hatchet-dev/hatchet](https://github.com/hatchet-dev/hatchet) | 8,455 | MIT | 1,735 | 61 | 27% | 3 | 100+ |

- `inngest`: [GHSA-2jf5-6wwv-vhxx](https://github.com/advisories/GHSA-2jf5-6wwv-vhxx) (HIGH, 2026-05-05), "Inngest TypeScript SDK exposes environment variables via serve() handler on unhandled HTTP"; it does not affect 4.27.0. `workflow`: [GHSA-9r75-g2cr-3h76](https://github.com/advisories/GHSA-9r75-g2cr-3h76) (MODERATE, 2026-03-06); it does not affect 5.10.1.
- The GitHub API reports the inngest-js repository license as GPL-3.0, yet the repository has no root LICENSE at the tag and the published package's LICENSE is Apache-2.0 ([LICENSE.md](https://github.com/inngest/inngest-js/blob/inngest@4.27.0/packages/inngest/LICENSE.md?plain=1#L1-L2)).

### Side by side

| Fact | Temporal | Inngest | Trigger.dev | Restate | DBOS | Cloudflare Workflows |
| --- | --- | --- | --- | --- | --- | --- |
| Owner | Temporal Technologies, Inc. | Inngest, Inc. | Trigger.dev | Restate Software, Inc. and Restate GmbH | DBOS, Inc. | Cloudflare |
| Server license | MIT; the LICENSE still lists Uber, from the Cadence fork ([LICENSE](https://github.com/temporalio/temporal/blob/v1.32.3/LICENSE#L1-L5)) | "Server Side Public License, Version 1.0" plus an "Apache 2.0 Future License", "effective on the third anniversary of the date we make the Software available" ([LICENSE.md](https://github.com/inngest/inngest/blob/v1.56.0/LICENSE.md?plain=1#L1-L2)) | Apache-2.0 ([LICENSE](https://github.com/triggerdotdev/trigger.dev/blob/v4.9.7/LICENSE#L1-L3)) | Business Source License 1.1; use allowed except "for a Public Restate Platform Service"; "Change Date: 4 years after release"; "Change License: Apache License, Version 2.0" ([LICENSE](https://github.com/restatedev/restate/blob/v1.8.1/LICENSE#L1-L40)) | No server: an MIT library. The self-hosted Conductor "is released under a proprietary license and requires a license key" ([docs](https://docs.dbos.dev/conductor/self-hosting/hosting-conductor)) | Managed service; workerd is Apache-2.0 |
| License history | None found | GPL-3.0 to SSPL on 2022-05-27 ([commit](https://github.com/inngest/inngest/commit/0232be3d929062619574416871d460b7a912ea33)); future Apache-2.0 grant added 2024-09-23 ([commit](https://github.com/inngest/inngest/commit/a47cb89d3545c80eee0c79ac177439826c2787cb)) | None found | BSL since 2023-08-03 ([commit](https://github.com/restatedev/restate/commit/35ff8e0f5d1401b9cdc88df94fae17df1290a691)); grant clarified 2025-06-11 | None found | n/a |
| Latest server | v1.32.3 (2026-12-07) | v1.56.0 (2026-12-13) | v4.9.7 (2026-12-11) | v1.8.1 (2026-10-21); v1.8.1-hotfix.3 on 2026-11-20 | n/a | GA 2025-04-07 ([changelog](https://developers.cloudflare.com/workflows/reference/changelog/)) |
| SDK licenses | TS and Go MIT | TS and Go Apache-2.0 | SDK MIT; no Go SDK (an HTTP management API exists) | TS and Go MIT | TS and Go MIT | n/a |
| Model | Deterministic replay of workflow code against the Event History; side effects go in Activities. "A Workflow Definition must be deterministic to support replay." ([docs](https://docs.temporal.io/workflow-definition)) | Step functions served over HTTP; "Inngest saves each step's result once and returns it when the handler replays." ([docs](https://www.inngest.com/docs/durable-execution/durable-workflows)) | Tasks run on Trigger.dev's runners: "the code is packaged up into a Docker image and deployed to your Trigger.dev instance"; waits use CRIU checkpoints ([docs](https://trigger.dev/docs/how-it-works)) | "distributed durable async/await"; the server calls your service over HTTP and replays a journal ([README](https://github.com/restatedev/sdk-typescript/blob/v1.19.0/README.md?plain=1#L9)) | "There's no separate orchestration server and no infrastructure required besides Postgres"; "one database write per step … plus two additional database writes per workflow" ([docs](https://docs.dbos.dev/architecture)) | `step.do`, `step.sleep`, `step.waitForEvent` ("The default timeout is 24 hours") ([Workers API](https://developers.cloudflare.com/workflows/build/workers-api/)) |
| Node 26 | "officially supported on Node 20, 22, and 24" ([README L62](https://github.com/temporalio/sdk-typescript/blob/v1.28.0/README.md?plain=1#L62)) | `engines` >= 20 | Runtime `node-26` (26.15.0) offered ([config](https://trigger.dev/docs/config/config-file)) | "NodeJS >= v22 or Bun or Deno" | `engines` >= 20 | n/a |
| Runs on Workers | Worker: no; it needs Node-API native modules, `worker_threads` and `vm`: "we strongly discourage running Temporal Workers in anything except authentic Node.js at this time." Client: "believed to work … including Bun, Deno, and Cloudflare Workers … Use at your own risk!" ([README L69-L90](https://github.com/temporalio/sdk-typescript/blob/v1.28.0/README.md?plain=1#L69-L90)) | Yes, through `inngest/cloudflare` `serve()`: "Add nodejs_compat to your compatibility flags and use a compatibility date of 2024-09-23 or later." ([docs](https://www.inngest.com/docs/learn/serving-inngest-functions)) | Tasks no (they run on Trigger.dev runners); triggering: "supports the edge runtime out of the box" is stated for Vercel Edge; a Workers statement exists only for the AI-chat handler | Yes, with `nodejs_compat` ([docs](https://docs.restate.dev/services/deploy/cloudflare-workers)); "Services running on Workers must be discovered with the `--use-http1.1` CLI flag"; minification breaks the SDK ([docs](https://docs.restate.dev/develop/ts/serving)) | Not verified: no "Cloudflare" in the docs' llms-full.txt | Native |
| Bun | Worker "Experimental"; "Bun versions older than 1.4.0 are no longer supported." ([CHANGELOG](https://github.com/temporalio/sdk-typescript/blob/v1.28.0/CHANGELOG.md?plain=1#L68)) | `inngest/bun` handler | Runtime `bun-1.4` offered | Yes (README) | No statement | n/a |
| Self-host | Server plus a database: "one Temporal Server process, one PostgreSQL database"; "PostgreSQL 12 or later"; "SQLite and `temporal server start-dev` are for development and testing only" ([docs](https://docs.temporal.io/self-hosted-guide/small-deployment)) | "a single binary that includes all Inngest services"; production uses Postgres and Redis; "Inngest's support team does not guarantee direct support for self-hosted instances." ([docs](https://www.inngest.com/docs/self-hosting)) | Containers with Postgres, Redis and ClickHouse; self-host lacks "Warm starts", "Auto-scaling" and "Checkpoints" ([docs](https://trigger.dev/docs/self-hosting/overview)) | "distributed as a single binary"; RocksDB and built-in Raft; no external database ([docs](https://docs.restate.dev/server/overview)) | Your Postgres; "For production use, the Software License requires applications to connect to DBOS Conductor" applies to the Enterprise Extensions ([docs](https://docs.dbos.dev/enterprise-extensions)) | workerd's README lists "Workflows \| Durable multi-step execution \| Experimental" ([README](https://github.com/cloudflare/workerd/blob/v1.20261211.1/README.md?plain=1#L159)); Wrangler runs "an emulated version" locally |
| Size limits | Self-hosted defaults: blob "errors at 2 MB"; history errors at 50 MB or 51,200 events, "leading to a terminated Workflow Execution" ([docs](https://docs.temporal.io/self-hosted-guide/defaults)) | "4 MiB of data returned by one step"; "1,000 steps" per function ([docs](https://www.inngest.com/docs/durable-execution/limits)) | Payload "Must not exceed 3MB"; outputs 10 MB ([docs](https://trigger.dev/docs/limits)) | `networking.message-size-limit` "32 MiB" | Postgres row sizes | See [Job queues](#cloudflare-queues-and-workflows) |
| Changing running code | Patching, "a three-step process", or Worker Versioning ([docs](https://docs.temporal.io/develop/typescript/workflows/versioning)) | "Change a step's ID \| Inngest treats it as a new step"; "the change can repeat a payment, email, or resource creation" ([docs](https://www.inngest.com/docs/durable-execution/guides-and-advanced/versioning)) | "When a task run starts it is locked to the latest version of the code" ([docs](https://trigger.dev/docs/versioning)) | Immutable deployments; "Avoid long-running handlers (days or months)" ([docs](https://docs.restate.dev/services/versioning)) | "patching and versioning" | "Step names act as the "cache key"" ([rules](https://developers.cloudflare.com/workflows/build/rules-of-workflows/)) |

### Others

- **Vercel Workflow** (npm `workflow` 5.10.1, Apache-2.0): backends are "Worlds" (local, postgres, vercel). `@workflow/world-cloudflare` is `"private": true` and "**Experimental**": "Not on npm yet"; "Each workflow run is one Durable Object" ([README](https://github.com/vercel/workflow/blob/workflow@5.10.1/packages/world-cloudflare/README.md?plain=1#L3-L14)).
- **Hatchet** (MIT): server v0.124.3 (2026-12-09); TS SDK 1.50.1 (`node >= 22`); Go `sdks/go`. `@hatchet-dev/serverless` 0.2.1: "This version serves non-durable and durable tasks on Cloudflare Workers, Vercel …" ([README](https://github.com/hatchet-dev/hatchet/blob/v0.124.6/sdks/typescript-serverless/README.md?plain=1#L8-L10)). OSV lists 14 entries for the Go module in 2026 (7 GHSA advisories, each with a Go vulndb twin), mostly cross-tenant disclosure, and one HIGH: [GHSA-phg3-3g28-wq9v](https://github.com/advisories/GHSA-phg3-3g28-wq9v) (OAuth state CSRF); none affects v0.124.6.
- Go SDK `go` directives: Temporal 1.26.0, inngestgo 1.25.9, Restate 1.25.0, DBOS 1.26.0, Hatchet 1.26.10.

## 7. Event schemas and wire formats

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `@bufbuild/protobuf` | 2.17.0 (2026-11-05) | (Apache-2.0 AND BSD-3-Clause) | 48,580,368 | 9 (9) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `@confluentinc/schemaregistry` | 1.11.0 (2026-10-07) | MIT | 129,189 | 15 (7) | CJS only | bundled | — | 0 / 0 (0) / 0 |
| `cloudevents` | 10.0.0 (2025-06-10) | Apache-2.0 | 4,561,856 | 0 (0) | CJS only | bundled | `>=20 <=24` | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [bufbuild/protobuf-es](https://github.com/bufbuild/protobuf-es) | 1,696 | Apache-2.0 | 152 | 17 | 53% | 1 | 9 |
| [confluentinc/schema-registry](https://github.com/confluentinc/schema-registry) | 2,470 | NOASSERTION | 1,519 | 45 | 56% | 1 | 0 |

- `cloudevents` 10.0.0 was published 2025-06-10 and its `engines.node` excludes Node 26.

### Schema registries

| Registry | Owner, license | Latest | Facts |
| --- | --- | --- | --- |
| Confluent Schema Registry | Confluent; "licensed under the Confluent Community License, except some modules such as the client-* and avro-* libs, which are licensed under the Apache 2.0 license" ([LICENSE](https://github.com/confluentinc/schema-registry/blob/v8.4.1/LICENSE#L1-L3)). The Community License excludes "making available any software-as-a-service … that competes with Confluent products" ([LICENSE-ConfluentCommunity](https://github.com/confluentinc/schema-registry/blob/v8.4.1/LICENSE-ConfluentCommunity#L24-L28)) | v8.4.1 (2026-11-02) | Formats "Avro, Protobuf, or JSON Schema". Wire format: "each message starts with a version byte, a 4-byte schema ID, and, for Protobuf, message indexes, followed by the data"; since Confluent Platform 8.1.1 a 16-byte schema GUID can go in a header instead ([docs](https://docs.confluent.io/platform/current/schema-registry/fundamentals/serdes-develop/index.html)). Compatibility modes BACKWARD (default), BACKWARD_TRANSITIVE, FORWARD, FORWARD_TRANSITIVE, FULL, FULL_TRANSITIVE, NONE; "best practice for Protobuf is to use BACKWARD_TRANSITIVE" ([docs](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html)) |
| Apicurio Registry | "Copyright Apicurio Registry a Series of LF Projects, LLC.", Apache-2.0 ([README](https://github.com/Apicurio/apicurio-registry/blob/3.4.0/README.md?plain=1#L141)) | 3.4.0 (2026-12-10) | A "CNCF Sandbox project" that "implements the Confluent Schema Registry API (v7 and v8)" at `/apis/ccompat/` ([apicur.io](https://www.apicur.io/registry/)) |
| Karapace | Aiven-Open, Apache-2.0 | 6.2.4 (2026-10-02) | "Supports Avro, JSON Schema, and Protobuf"; "compatible with Schema Registry 6.1.1 on API level" ([README](https://github.com/Aiven-Open/karapace/blob/6.2.4/README.rst?plain=1#L32-L46)) |
| Redpanda built-in | Redpanda; covered by the binary license in [Messaging](#5-messaging-brokers-and-clients) | 26.3.2 | "The Schema Registry is built directly into the Redpanda binary"; same magic byte and 4-byte ID; 26.3 can also use a 16-byte GUID ([docs](https://docs.redpanda.com/streaming/current/manage/schema-reg/schema-reg-overview/)) |
| Buf Schema Registry | Buf; hosted, with on-prem on the Enterprise plan | n/a | "a Protobuf-aware registry for Buf modules" ([docs](https://buf.build/docs/bsr/)). Pricing: Community free (1 private repository); Teams $0.50 per type per month; Pro $5 per type per month with a $3,000 monthly minimum ([pricing](https://buf.build/pricing)). The BSR's Confluent Schema Registry API page (`/docs/bsr/csr/overview/`) now redirects to `/docs/bsr/`, and the pricing table has no such row. "CoreWeave has acquired Bufstream, our Apache Kafka-compatible streaming platform, from Buf" (2026-05-08); "Buf will continue to operate independently, focused on the Buf Schema Registry" ([blog](https://buf.build/blog/coreweave-acquires-bufstream)) |

`buf` CLI v1.76.0 (2026-12-03, Apache-2.0): `buf breaking` "compares the current version of your Protobuf schema against a past version and reports any changes that would break clients", with categories FILE (default), PACKAGE, WIRE_JSON and WIRE ([docs](https://buf.build/docs/breaking/)); `buf lint` applies `STANDARD` by default ([docs](https://buf.build/docs/lint/)).

### Formats

| Format | Facts |
| --- | --- |
| Protobuf | Field numbers "cannot be changed once your message type is in use" ([proto3 guide](https://protobuf.dev/programming-guides/proto3/)). "For data that exceeds a few megabytes, consider a different solution"; "Protobuf is not a formal standard of any organization." ([overview](https://protobuf.dev/overview/)). TypeScript: `@bufbuild/protobuf` (protobuf-es) 2.17.0: "First-class TypeScript support … 100% conformance" ([README](https://github.com/bufbuild/protobuf-es/blob/v2.17.0/README.md?plain=1#L11-L13)); npm license "(Apache-2.0 AND BSD-3-Clause)". The Go kit picks `connectrpc.com/connect/v2` ([picks.yaml](../../kits/go/picks.yaml)). |
| JSON Schema | "The current version is 2020-12! The previous version was 2019-09." ([specification](https://json-schema.org/specification)). Zod 4's `z.toJSONSchema()` targets draft-04, draft-07, draft-2020-12 (default) and openapi-3.0 (TypeScript atlas `data-and-validation.md`, branch `atlas/typescript`). |
| CloudEvents (envelope) | CNCF project, "moved to the Graduated maturity level on January 25, 2024" ([cncf.io](https://www.cncf.io/projects/cloudevents/)). Spec "Version 1.0.2" ([spec](https://github.com/cloudevents/spec/blob/ce@v1.0.2/cloudevents/spec.md?plain=1#L1)); main reads "1.0.3-wip". JSON format "MUST use the media type `application/cloudevents+json`" ([json-format](https://github.com/cloudevents/spec/blob/ce@v1.0.2/cloudevents/formats/json-format.md?plain=1#L118)); a Protobuf format uses `application/cloudevents+protobuf` ([protobuf-format](https://github.com/cloudevents/spec/blob/ce@v1.0.2/cloudevents/formats/protobuf-format.md?plain=1#L133)). |

## 8. Object storage

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `@aws-sdk/client-s3` | 3.1189.0 (2026-12-10) | Apache-2.0 | 84,199,000 | 223 (223) | ESM + CJS | bundled | `>=20.0.0` | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/aws/aws-sdk-go-v2/service/s3` | v1.118.1 (2026-12-10) | 6,357 | 2 / 2 (0) / 0 |
| `github.com/minio/minio-go/v7` | v7.4.1 (2026-10-12) | 3,544 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [aws/aws-sdk-js-v3](https://github.com/aws/aws-sdk-js-v3) | 3,689 | Apache-2.0 | 450 | 25 | 56% | 1 | 100+ |
| [aws/aws-sdk-go-v2](https://github.com/aws/aws-sdk-go-v2) | 3,696 | Apache-2.0 | 223 | 24 | 41% | 2 | 100+ |
| [minio/minio-go](https://github.com/minio/minio-go) | 3,024 | Apache-2.0 | 110 | 21 | 27% | 3 | 6 |
| [minio/minio](https://github.com/minio/minio) (archived) | 61,209 | AGPL-3.0 | 2 | 1 | 100% | 1 | 0 |

- aws-sdk-go-v2 `service/s3`: two 2026 advisories, [GHSA-xmrv-pmrh-hhx2](https://github.com/advisories/GHSA-xmrv-pmrh-hhx2) (MODERATE, "Denial of Service due to Panic in AWS SDK for Go v2 SDK EventStream Decoder") and GO-2026-5764 ("DoS due to Panic in AWS SDK for Go v2 SDK EventStream Decoder in github.com/aws/aws-sdk-go"); neither affects v1.118.1.
- `@aws-sdk/client-s3` has no `exports` map; `main` is the CJS build and `module` the ESM build.

### Clients

| Fact | `@aws-sdk/client-s3` 3.1189.0 | aws-sdk-go-v2 `service/s3` v1.118.1 | `minio-go/v7` v7.4.1 |
| --- | --- | --- | --- |
| Owner, license | AWS, Apache-2.0 | AWS, Apache-2.0 | MinIO, Apache-2.0 ([README](https://github.com/minio/minio-go/blob/v7.4.1/README.md?plain=1#L326)) |
| Runtime policy | "v3.968.0 and higher requires Node.js >= 20"; "We will drop support for the EOL Node.js LTS versions after 8 months of it going EOL" ([README L605-L618](https://github.com/aws/aws-sdk-js-v3/blob/v3.1189.0/README.md?plain=1#L605-L618)). Browser supported; the browser XML parser needs `DOMParser`. | "The v2 SDK requires a minimum version of `Go 1.24`"; "follows the upstream release policy with an additional six months of support for the most recently deprecated language version" ([README](https://github.com/aws/aws-sdk-go-v2/blob/release-2026-12-10/README.md?plain=1#L26-L33)) | `go 1.26.0` ([go.mod](https://github.com/minio/minio-go/blob/v7.4.1/go.mod#L3)) |
| Workers | "AWS does not guarantee support for third-party offerings like Cloudflare Workers." ([#4765](https://github.com/aws/aws-sdk-js-v3/issues/4765#issuecomment-2394560440)). Cloudflare: it "works in Workers with the `nodejs_compat` compatibility flag enabled", but ListObjectsV2, CopyObject, DeleteObjects and multipart "can fail with `ReferenceError: DOMParser is not defined`"; the workaround aliases `@aws-sdk/xml-builder` to its CJS build. The page points to the R2 binding or `aws4fetch` as lighter options ([R2 docs](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/)). | n/a | n/a |
| Checksum default | Since v3.729.0 (2025-01-15): "clients default to enabling an additional checksum on all Put calls and enabling validation on Get calls" ([#6810](https://github.com/aws/aws-sdk-js-v3/issues/6810)); `WHEN_SUPPORTED` and CRC32 in [constants.ts](https://github.com/aws/aws-sdk-js-v3/blob/v3.1189.0/packages-internal/checksums/src/submodules/flexible-checksums/constants.ts#L31). "Some third-party S3-compatible services currently do not support these checksums" ([MD5_FALLBACK.md](https://github.com/aws/aws-sdk-js-v3/blob/v3.1189.0/supplemental-docs/MD5_FALLBACK.md?plain=1#L5-L10)). | Since v1.73.0 (2025-01-15): "always calculate a checksum by default … The checksum algorithm used by default now becomes CRC32" ([CHANGELOG](https://github.com/aws/aws-sdk-go-v2/blob/service/s3/v1.118.1/service/s3/CHANGELOG.md?plain=1#L581-L584)); "This may result in compatibility issues with 3rd-party S3 emulators whose versions of these APIs were written to expect MD5" ([discussion #2960](https://github.com/aws/aws-sdk-go-v2/discussions/2960)) | n/a |
| Predecessor | JS v2 "has reached end-of-support on **September 8, 2025**" ([README](https://github.com/aws/aws-sdk-js/blob/v2.1693.0/README.md?plain=1#L5-L9)); repository archived | aws-sdk-go v1: "as of 7/31/2025, **the SDK has entered end-of-support**" ([README](https://github.com/aws/aws-sdk-go/blob/v1.55.8/README.md?plain=1#L5-L11)); archived | n/a |

The R2 documentation pages for the S3 API, aws-sdk-js-v3, aws-sdk-go and troubleshooting do not mention `requestChecksumCalculation`, `WHEN_SUPPORTED` or `WHEN_REQUIRED`. Its compatibility page lists checksum types: CRC64NVME is full-object only; CRC32, CRC32C, SHA1 and SHA256 are composite only ([S3 API](https://developers.cloudflare.com/r2/api/s3/api/)).

### Cloudflare R2

- **Binding** ([Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)): `head`, `get`, `put`, `delete`, `list`, `createMultipartUpload`, `resumeMultipartUpload`. A streamed `put`: "its length must be known". `delete`: "Up to 1000 keys may be deleted per call." `list`: "Returns up to 1000 entries, but may return less in order to minimize memory pressure"; loop on `truncated`. Multipart: "Each part must be uniform in size with an exception for the final part"; "Uncompleted multipart uploads will be automatically aborted after 7 days." `resumeMultipartUpload` "does not perform any checks to ensure the validity of the uploadId".
- **S3 API** ([compatibility](https://developers.cloudflare.com/r2/api/s3/api/)): region `auto`. Object tagging is not implemented, and 47 bucket operations are listed as unimplemented (among them ACL, policy, versioning, notification, replication, website, tagging, encryption, object lock, public access block and logging). No SSE-KMS; SSE-C is supported. "Uploading to the same part number replaces the previous part. If a subsequent upload to the same part fails, the original part is lost".
- **Presigned URLs** ([docs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)): GET, PUT, HEAD, DELETE; "Timeout from 1 second to 7 days (604,800 seconds)"; "`POST` (multipart form uploads via HTML forms) is not currently supported"; they "cannot be used with custom domains"; "The R2 Workers API binding … cannot generate presigned URLs, so you must sign them with an S3 client."
- **Consistency** ([docs](https://developers.cloudflare.com/r2/reference/consistency/)): read-after-write, metadata, delete and list are "Strongly consistent"; concurrent writers: "last writer to complete 'wins'"; `If-None-Match: *` is evaluated atomically; custom-domain caching relaxes this, but "The cache does not affect access via Worker API bindings or the S3 API".
- **Limits** ([docs](https://developers.cloudflare.com/r2/platform/limits/)): "5 TiB per object" (4.995 TiB); single-part upload 5 GiB; 10,000 parts of 5 MiB to 5 GiB; key 1,024 bytes; metadata 8,192 bytes; "1 per second" concurrent writes to the same key.

### MinIO server

| Date | Event | Source |
| --- | --- | --- |
| 2021-04-23 | License changed from Apache-2.0 to AGPL-3.0 | [commit](https://github.com/minio/minio/commit/069432566fcfac1f1053677cc925ddafd750730a) |
| 2025-05-24 | "Embedded UI Console is now deprecated and moved to object-browser"; "External IDP logins via LDAP/OIDC are removed as well; these are now available as part of the AiStor Product." | [release notes](https://github.com/minio/minio/releases/tag/RELEASE.2025-05-24T17-08-30Z) |
| 2025-10-15 | "The MinIO community edition is now distributed as source code only. We will no longer provide pre-compiled binary releases for the community version." Last release RELEASE.2025-10-15T17-29-55Z. | [README](https://github.com/minio/minio/blob/7aac2a2c5b7c882e68c1ce017d8256be2feea27f/README.md?plain=1#L37-L39) |
| 2025-12-03 | "Maintenance Mode … No new features, enhancements, or pull requests will be accepted" | [README](https://github.com/minio/minio/blob/27742d469462e1561c776f88ca7a1f26816d69e2/README.md?plain=1#L1-L8) |
| 2026-02-12 | "**THIS REPOSITORY IS NO LONGER MAINTAINED.**"; alternatives named are "AIStor Free" and "AIStor Enterprise". The repository is archived. | [README](https://github.com/minio/minio/blob/7aac2a2c5b7c882e68c1ce017d8256be2feea27f/README.md?plain=1#L1-L6) |
| 2026-12-14 | Docker Hub API returned 404 for `minio/minio`; quay.io returned 401. No official statement on images was found. | observed |

minio-go itself (Apache-2.0) remains maintained: v7.4.1 on 2026-10-12.

## 9. Document databases

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `mongodb` | 7.10.0 (2026-12-03) | Apache-2.0 | 23,166,283 | 229 (13) | CJS only | bundled | `>=20.19.0` | 5 / 3 (2) / 0 |
| `mongoose` | 9.13.4 (2026-12-09) | MIT | 9,667,719 | 85 (85) | CJS only | bundled | `>=20.19.0` | 18 / 11 (5) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `go.mongodb.org/mongo-driver/v2` | v2.11.0 (2026-12-10) | 1,272 (`mongo`) | 2 / 2 (0) / 0 |
| `go.mongodb.org/mongo-driver` | v1.17.10 (2026-09-10) | 21,954 (`mongo`) | 4 / 2 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [mongodb/node-mongodb-native](https://github.com/mongodb/node-mongodb-native) | 10,176 | Apache-2.0 | 205 | 9 | 33% | 2 | 13 |
| [Automattic/mongoose](https://github.com/Automattic/mongoose) | 27,446 | MIT | 4,067 | 65 | 70% | 1 | 77 |
| [mongodb/mongo-go-driver](https://github.com/mongodb/mongo-go-driver) | 8,551 | Apache-2.0 | 325 | 14 | 33% | 2 | 23 |

- `mongodb` advisories published in December 2026, with the fixed version from OSV: [GHSA-qmhq-mh7j-xr7c](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) (CRITICAL, "MongoDB Node.js driver SRV validation can redirect database traffic outside the expected domain", fixed in 7.8.0), [GHSA-77w5-j825-v4qm](https://github.com/advisories/GHSA-77w5-j825-v4qm) (HIGH, "MongoDB Node.js driver timeout can expose other users’ database replies", fixed in 6.22.0 and 7.8.0) and [GHSA-c5cf-gf4q-92vj](https://github.com/advisories/GHSA-c5cf-gf4q-92vj) (MODERATE, "OIDC ENVIRONMENT confusion bypasses ALLOWED_HOSTS and leaks human-callback bearer tokens", fixed in 7.9.0). OSV lists none for 7.9.1 or 7.10.0.
- `mongoose`: 11 advisories published in 2026, 5 HIGH or CRITICAL, most about `sanitizeFilter` and `sanitizeProjection` bypasses and prototype pollution (for example [GHSA-pcrw-h46h-c93h](https://github.com/advisories/GHSA-pcrw-h46h-c93h), CRITICAL, "sanitizeFilter not applied on countDocuments"); none affects 9.13.4.
- mongo-go-driver: [GHSA-cp6g-7hqx-qxhp](https://github.com/advisories/GHSA-cp6g-7hqx-qxhp) (MODERATE, 2026-02-10, "Heap Out-of-Bounds Read in GSSAPI Error Handling"); it affects neither v2.11.0 nor v1.17.10.

### MongoDB server

- License: SSPL v1. "Versions released prior to October 16, 2018 are published under the AGPL. All versions released after October 16, 2018, including patch fixes for prior versions, are published under the Server Side Public License (SSPL) v1" ([README L88-L95](https://github.com/mongodb/mongo/blob/r9.0.9/README.md?plain=1#L88-L95); [commit](https://github.com/mongodb/mongo/commit/5851c894963c)). MongoDB's FAQ: "The SSPL has not been approved by the OSI." ([FAQ](https://www.mongodb.com/legal/licensing/server-side-public-license/faq))
- Versions: 9.0 is the current stable series (9.0.0 on 2026-09-28, 9.0.9 on 2026-12-08); 8.3.18 and 8.0.40 also shipped on 2026-12-08 ([release notes](https://www.mongodb.com/docs/manual/release-notes/)). "After a new minor release becomes available, MongoDB stops patching the previous minor release"; "Each MongoDB major version is supported for five years"; minor releases "are not available to Atlas clusters on Manual Upgrades or to self-managed deployments" ([versioning](https://www.mongodb.com/docs/mongodb-versions/)).
- Known issue SERVER-89953 on 9.0: "In Mongoose, this issue causes the `syncIndexes()` method to drop and rebuild otherwise unchanged indexes each time it runs." Fixed in Mongoose 9.10.4 and 8.24.5 ([9.0 notes](https://www.mongodb.com/docs/manual/release-notes/9.0/)).

### Clients

| Fact | `mongodb` 7.10.0 | `mongoose` 9.13.4 | `go.mongodb.org/mongo-driver/v2` v2.11.0 |
| --- | --- | --- | --- |
| Owner, license | MongoDB, Apache-2.0 | Owner of the Automattic/mongoose repository, MIT | MongoDB, Apache-2.0 |
| Node / Go | `engines` >= 20.19.0. MongoDB's compatibility table ticks Node 20, 22 and 24 for 7.0 to 7.10 and has no Node 26 column ([compatibility](https://www.mongodb.com/docs/drivers/compatibility/?driver-language=javascript&javascript-driver-framework=nodejs)). "The driver currently supports 4.4+ servers." | `engines` >= 20.19.0; depends on `"mongodb": "~7.9"`, so not 7.10 ([package.json L25](https://github.com/Automattic/mongoose/blob/9.13.4/package.json#L25)). Its compatibility table has no MongoDB 9.x row. | `go 1.25.0`; "The Go Driver supports the last two Go minor versions" ([README](https://github.com/mongodb/mongo-go-driver/blob/v2.11.0/README.md?plain=1#L22-L26)). v1: "Bug fixes and critical updates to this version will be made available until early 2026" ([v1 README](https://github.com/mongodb/mongo-go-driver/blob/v1.17.10/README.md?plain=1#L1-L5)); v1.17.10 was published 2026-09-10. |
| Module format, types | CJS only (no `exports`), types bundled; needs `@types/node` | `"type": "commonjs"`, types bundled | n/a |
| Transport | `net`, `tls` and `dns` ([connect.ts](https://github.com/mongodb/node-mongodb-native/blob/v7.10.0/src/cmap/connect.ts#L1-L4)). "Auth mechanism `SCRAM-SHA-1` has a hard dependency on Node.js." ([README](https://github.com/mongodb/node-mongodb-native/blob/v7.10.0/README.md?plain=1#L110-L119)) | Uses `mongodb` | Native wire protocol |
| Workers | No MongoDB docs page. Cloudflare: "The MongoDB driver uses the `node:net` and `node:tls` modules, which are available in Workers when `nodejs_compat` is enabled with a compatibility date of `2025-03-20` or later"; "Hyperdrive does not support MongoDB"; "Each Worker invocation creates a new TCP and TLS connection", about 300 ms, or about 35 ms on warm requests through a Durable Object ([Cloudflare](https://developers.cloudflare.com/workers/databases/third-party-integrations/mongodb/)). A top-level import failure on Workers (NODE-7667) was fixed in bson 7.3.2; 7.10.0 depends on `bson ^7.3.4`. | Cloudflare: "Mongoose version 9 and later works on Workers with Node.js compatibility enabled. Earlier versions loaded the browser bundle" (same page) | n/a |
| Bun | "MongoDB and Mongoose work with Bun with no extra configuration." ([Bun](https://bun.com/docs/guides/ecosystem/mongoose)) | Same | n/a |
| Browser | No (TCP) | Browser build moved to `@mongoosejs/browser` | n/a |

### MongoDB-compatible alternatives

| Product | License, owner | Latest | Facts |
| --- | --- | --- | --- |
| FerretDB | Apache-2.0 | v2.7.0 (2025-11-10); no later tag; last main commit 2026-02-07 | "a proxy that converts MongoDB 5.0+ wire protocol queries to SQL and uses PostgreSQL with DocumentDB extension as a database engine" ([README](https://github.com/FerretDB/FerretDB/blob/v2.7.0/README.md?plain=1#L20-L22)). `abortTransaction` and `commitTransaction`: "❌ Not implemented yet"; `bulkWrite` is not implemented ([compatibility](https://github.com/FerretDB/FerretDB/blob/v2.7.0/website/docs/migration/compatibility.md?plain=1#L135-L138)). |
| DocumentDB (Postgres extension) | MIT; joined the Linux Foundation on 2025-08-25 ([press release](https://www.linuxfoundation.org/press/linux-foundation-welcomes-documentdb-to-advance-open-developer-first-nosql-innovation)) | v1.2-0 (2026-11-12), "1.2.0, on PostgreSQL 18" | "open-sourced under the most permissive MIT license" ([README](https://github.com/documentdb/documentdb/blob/v1.2-0/README.md?plain=1#L17)) |
| Amazon DocumentDB | AWS, proprietary service | n/a | "supports MongoDB compatibility including MongoDB 4.0, MongoDB 5.0, and MongoDB 8.0"; in 8.0, Views, Collation and `$merge` are "compatible only with Planner v3" ([docs](https://docs.aws.amazon.com/documentdb/latest/developerguide/compatibility.html)) |

### Drizzle and MongoDB

Drizzle `1.0.0-rc.6` has no MongoDB entry point: its driver subpaths cover PostgreSQL, MySQL, SQLite, SingleStore, CockroachDB and MSSQL, a case-insensitive search for "mongo" over the rc.6 tarball matches 0 files, and the Drizzle docs source (676 files at commit c42c074) has no "mongo" string. Drizzle's llms.txt says "It supports every PostgreSQL, MySQL, SQLite and SingleStore database". No Drizzle source was found that states MongoDB is unsupported.

## 10. Embedded and edge SQL (SQLite family)

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `better-sqlite3` | 13.2.0 (2026-11-14) | MIT | 18,528,527 | 13 (13) | CJS only | not bundled | `>=22` | 0 / 0 (0) / 0 |
| `@libsql/client` | 0.18.0 (2026-09-02) | MIT | 6,301,114 | 8 (6) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `@tursodatabase/database` | 0.8.4 (2026-11-20) | MIT | 124,183 | 133 (19) | ESM only | bundled | — | 0 / 0 (0) / 0 |
| `@tursodatabase/serverless` | 1.4.1 (2026-10-06) | MIT | 65,969 | 25 (19) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `modernc.org/sqlite` | v1.64.0 (2026-12-01) | 10,072 | 0 / 0 (0) / 0 |
| `github.com/mattn/go-sqlite3` | v1.14.55 (2026-12-13) | 22,593 | 0 / 0 (0) / 0 |
| `github.com/ncruces/go-sqlite3` | v0.39.0 (2026-12-09) | 145 | 0 / 0 (0) / 0 |
| `github.com/tursodatabase/go-libsql` | v0.0.0-20260424063416-3051e37e6e04 (2026-04-24) | 84 | 0 / 0 (0) / 0 |
| `github.com/tursodatabase/libsql-client-go` | v0.0.0-20260528064733-9d5d30a29a60 (2026-05-28) | 265 (`libsql`) | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [WiseLibs/better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | 7,566 | MIT | 81 | 11 | 38% | 2 | 21 |
| [tursodatabase/libsql-client-ts](https://github.com/tursodatabase/libsql-client-ts) | 579 | MIT | 23 | 4 | 82% | 1 | 0 |
| [tursodatabase/turso](https://github.com/tursodatabase/turso) | 25,552 | MIT | 15,578 | 263 | 18% | 3 | 100+ |
| [mattn/go-sqlite3](https://github.com/mattn/go-sqlite3) | 9,287 | MIT | 139 | 21 | 72% | 1 | 8 |
| [ncruces/go-sqlite3](https://github.com/ncruces/go-sqlite3) | 1,159 | MIT | 123 | 5 | 96% | 1 | 24 |

- modernc.org/sqlite is hosted on GitLab (cznic/sqlite), so it has no GitHub row.
- `better-sqlite3` ships no types; `@types/better-sqlite3` is 9.6.0.

### Engines and services

| Option | Facts |
| --- | --- |
| Node 26 `node:sqlite` | Node v26.15.0: "Stability: 1.2 - Release candidate"; release candidate since v25.7.0; no flag since v23.4.0 and v22.13.0 ([sqlite.md L5-L18](https://github.com/nodejs/node/blob/v26.15.0/doc/api/sqlite.md?plain=1#L5-L18)). Classes `Database`, `Statement`, `Session`, `SQLTagStore`; "`DatabaseSync` is a deprecated alias for `Database`" (DEP0210, documentation-only, v26.11.0); "All APIs exposed by this class execute synchronously" ([L184-L189](https://github.com/nodejs/node/blob/v26.15.0/doc/api/sqlite.md?plain=1#L184-L189)). Node main marks it "Stability: 2 - Stable" for v27. Workers: a "non-functional stub" ([Cloudflare](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)). Bun: "Fully implemented" ([Bun](https://bun.com/docs/runtime/nodejs-compat)). |
| `better-sqlite3` 13.2.0 | MIT, WiseLibs. Since v13.0.0 (2026-07-21) "the first version of `better-sqlite3` to run on the N-API", with prebuilt binaries inside the package for linux, linuxmusl, darwin and win32 on x64 and arm64 ([release](https://github.com/WiseLibs/better-sqlite3/releases/tag/v13.0.0)); `engines` >= 22; bundles SQLite 3.54.1. v13.1.0 was marked "NOT A VIABLE RELEASE". No Bun, Workers or browser statement. |
| libSQL and Turso | `@libsql/client` 0.18.0 (MIT): its `exports` route `workerd`, `browser` and `edge-light` to a web build; "The `@libsql/client/web` does not support local file URLs." Turso's docs: "Starting a new project? Use `@tursodatabase/database` … Connecting to a remote libSQL database, or using an ORM? Use `@libsql/client`" ([TS reference](https://docs.turso.tech/sdk/ts/reference)). `@tursodatabase/database` 0.8.4 is ESM only and "has not yet reached 1.0" ([README](https://github.com/tursodatabase/turso/blob/v0.8.4/bindings/javascript/packages/native/README.md?plain=1#L19-L26)). `@tursodatabase/serverless` uses "only `fetch()` … such as Cloudflare Workers and Vercel". libSQL README: "Turso database and libSQL are two different projects from the same team"; libSQL "inherits SQLite's fundamental limitations such as the single-writer model" ([README](https://github.com/tursodatabase/libsql/blob/bb96e508ea6b/README.md?plain=1#L37-L41)). Turso, a Rust rewrite (MIT, v0.8.4), "replaces libSQL as our intended direction"; Turso's feature-status page says "Turso Database is production ready" while Cloud and concurrent writes are beta ([feature status](https://docs.turso.tech/feature-status)). |
| Cloudflare D1 | GA 2024-04-01 ([release notes](https://developers.cloudflare.com/d1/platform/release-notes/)). "Each individual D1 database is backed by a single Durable Object." Max database 10 GB on Paid ("cannot be further increased"), 500 MB on Free; "inherently single-threaded, and processes queries one at a time" ([limits](https://developers.cloudflare.com/d1/platform/limits/)). Read replicas need the Sessions API: "otherwise all queries will continue to be executed only by the primary" ([read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/)); public beta since 2025-04-10, no GA entry found. "It rejects SQL transaction control statements such as `BEGIN`, `COMMIT` … use `batch()`". |
| SQLite in Durable Objects | GA and on the Free plan from 2025-04-07 ([changelog](https://developers.cloudflare.com/durable-objects/platform/changelog/)). "10 GB on Workers Paid, or 1 GB on the Free plan" per object ([limits](https://developers.cloudflare.com/durable-objects/platform/limits/)). `ctx.storage.sql.exec()` "cannot execute transaction-related statements like `BEGIN TRANSACTION`"; "fully consume cursors synchronously before the next `await`" ([API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)). |

### Go drivers

| Module | Facts |
| --- | --- |
| `modernc.org/sqlite` v1.64.0 | BSD-3-Clause; "Pure-Go SQLite, no cgo"; `go 1.26.0`; SQLite 3.54.1; "The transpiled SQLite core runs slower than the same C compiled natively", measured at 1.3x to 2.0x CPU per query ([doc.go](https://gitlab.com/cznic/sqlite/-/blob/v1.64.0/doc.go#L99-L114)) |
| `github.com/mattn/go-sqlite3` v1.14.55 | MIT; "you are required to set the environment variable `CGO_ENABLED=1` and have a `gcc` compiler present" ([README](https://github.com/mattn/go-sqlite3/blob/v1.14.55/README.md?plain=1#L80-L83)); "Latest stable version is v1.14 or later, not v2"; CI covers Go 1.24 to 1.26; SQLite 3.55.0 |
| `github.com/ncruces/go-sqlite3` v0.39.0 | MIT; "Go bindings to SQLite using wasm2go", "cgo-free" ([README](https://github.com/ncruces/go-sqlite3/blob/v0.39.0/README.md?plain=1#L1-L12)). v0.32.0 was "likely the last version of this package to depend on wazero"; for early wasm2go versions "you may prefer to stick to previous versions, if you value stability" ([v0.33.2](https://github.com/ncruces/go-sqlite3/releases/tag/v0.33.2)). "memory usage will be higher than alternatives". |
| libSQL / Turso for Go | `go-libsql` has no tags, uses cgo, and supports only linux and darwin on amd64 and arm64. `libsql-client-go`: "This repository is deprecated" ([README](https://github.com/tursodatabase/libsql-client-go/blob/9d5d30a29a60/README.md?plain=1#L1-L5)), though Turso's Go quickstart still names it for remote libSQL. `tursogo` v0.8.4 "uses purego for FFI — no CGO required" ([quickstart](https://docs.turso.tech/sdk/go/quickstart)). |

### Drizzle 1.0 rc.6 SQLite entry points

`better-sqlite3`, `bun-sqlite`, `bun-sql/sqlite`, `node-sqlite` (added in beta.17), `libsql` (plus `http`, `node`, `sqlite3`, `wasm`, `web`, `ws`), `d1`, `durable-sqlite`, `sql-js`, `expo-sqlite`, `op-sqlite`, `sqlite-cloud`, `sqlite-proxy`, `tursodatabase/database`, `tursodatabase/wasm`, `tursodatabase-serverless`, `tursodatabase-sync` (the last two added in rc.4) and Effect variants for D1, libSQL and SQLite (package `exports` of drizzle-orm 1.0.0-rc.6).

## 11. Analytics: ClickHouse clients

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `@clickhouse/client` | 1.26.0 (2026-12-10) | Apache-2.0 | 6,082,754 | 86 (20) | CJS only | bundled | `>=22` | 0 / 0 (0) / 0 |
| `@clickhouse/client-web` | 1.26.0 (2026-12-10) | Apache-2.0 | 595,857 | 86 (19) | CJS only | bundled | — | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/ClickHouse/clickhouse-go/v2` | v2.52.0 (2026-12-01) | 1,119 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [ClickHouse/clickhouse-js](https://github.com/ClickHouse/clickhouse-js) | 334 | Apache-2.0 | 441 | 33 | 52% | 1 | 30 |
| [ClickHouse/clickhouse-go](https://github.com/ClickHouse/clickhouse-go) | 3,364 | Apache-2.0 | 417 | 27 | 62% | 1 | 10 |

### Facts

| Fact | `@clickhouse/client` 1.26.0 | `@clickhouse/client-web` 1.26.0 | `clickhouse-go/v2` v2.52.0 |
| --- | --- | --- | --- |
| Owner, license | ClickHouse, Apache-2.0 | ClickHouse, Apache-2.0 | ClickHouse, Apache-2.0 |
| Design | "designed for Node.js platform only … built on top of HTTP and Stream APIs" ([README L38-L42](https://github.com/ClickHouse/clickhouse-js/blob/client-1.26.0/README.md?plain=1#L38-L42)); zero dependencies | "built on top of Fetch and Web Streams APIs … Compatible with Chrome/Firefox browsers and Cloudflare workers" (same lines) | "Supports both native ClickHouse TCP and HTTP client-server protocols"; both `clickhouse.Open` and `database/sql` "support TCP and HTTP transport" ([README](https://github.com/ClickHouse/clickhouse-go/blob/v2.52.0/README.md?plain=1#L13-L28)). "TCP is faster and is the default" ([docs](https://clickhouse.com/docs/integrations/language-clients/go)). |
| Runtime | README lists Node 26, 24 and 22; `engines` >= 22; CI matrix 22, 24, 26. The docs page still lists 24, 22, 20 and 18. Bun: CI runs the Node unit tests under Bun; no support statement. | Workers named in the README and docs; the repository's CI runs Chromium and Firefox only, nothing on workerd | `go 1.26.0`; ">= 2.50 \| 1.26, 1.27" ([README](https://github.com/ClickHouse/clickhouse-go/blob/v2.52.0/README.md?plain=1#L63-L74)) |
| Server | "1.12.0+ \| 24.8+"; older versions "best-effort support and is not guaranteed" ([README](https://github.com/ClickHouse/clickhouse-js/blob/client-1.26.0/README.md?plain=1#L78-L84)) | Same | "tested against the currently supported versions of ClickHouse"; ClickHouse's SECURITY.md lists 26.11, 26.10, 26.9, 26.8 and 26.3 as supported |
| Module format | CJS dist, types bundled | CJS dist with an `exports` map, types bundled | n/a |
| Footguns ([docs](https://clickhouse.com/docs/integrations/language-clients/js)) | `idle_socket_ttl` defaults to 2500 ms and must stay "**always lower**" than the server or load balancer keep-alive, or requests fail with "`socket hang up`" | Inserts "only work with `Array<T>` and `JSON*` formats. Inserting streams isn't supported in the web version"; `ping` uses `SELECT 1` because "/ping endpoint doesn't support CORS" | The arbitrary-format API (CSV, JSONEachRow, Parquet) is "experimental, HTTP protocol only" |

- `@clickhouse/client-common` is deprecated on npm: "import from @clickhouse/client or @clickhouse/client-web instead."
- ClickHouse server: Apache-2.0, "Copyright 2016-2026 ClickHouse, Inc." ([LICENSE](https://github.com/ClickHouse/ClickHouse/blob/v26.11.19.9-stable/LICENSE#L1-L3)); latest stable tag v26.11.19.9-stable (2026-12-13).

## 12. Search engines

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `meilisearch` | 0.64.0 (2026-12-10) | MIT | 1,011,699 | 9 (9) | ESM only | bundled (`dist/index.d.ts` beside the entry; no `types` field) | `^20.19.0 \|\| >=22.12.0` | 0 / 0 (0) / 0 |
| `typesense` | 3.3.0 (2026-11-25) | Apache-2.0 | 1,397,893 | 12 (10) | CJS only | bundled | — | 0 / 0 (0) / 0 |
| `@opensearch-project/opensearch` | 3.10.0 (2026-11-10) | Apache-2.0 | 3,305,884 | 8 (8) | ESM + CJS | bundled | `>=14` | 2 / 2 (1) / 0 |
| `@elastic/elasticsearch` | 9.6.1 (2026-12-10) | Apache-2.0 | 3,256,452 | 81 (15) | ESM + CJS | bundled | `>=22` | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/meilisearch/meilisearch-go` | v0.37.0 (2026-11-10) | 244 | 0 / 0 (0) / 0 |
| `github.com/typesense/typesense-go/v3` | v3.2.0 (2025-03-27) | 9 (`typesense`) | 0 / 0 (0) / 0 |
| `github.com/typesense/typesense-go/v4` | v4.0.0-rc.1 (2026-11-30) | 2 (`typesense`) | 0 / 0 (0) / 0 |
| `github.com/opensearch-project/opensearch-go/v5` | v5.2.3 (2026-12-04) | 6 | 0 / 0 (0) / 0 |
| `github.com/opensearch-project/opensearch-go/v4` | v4.8.3 (2026-12-02) | 93 | 0 / 0 (0) / 0 |
| `github.com/elastic/go-elasticsearch/v9` | v9.6.0 (2026-12-07) | 113 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [meilisearch/meilisearch-js](https://github.com/meilisearch/meilisearch-js) | 873 | MIT | 190 | 22 | 48% | 2 | 10 |
| [meilisearch/meilisearch-go](https://github.com/meilisearch/meilisearch-go) | 683 | MIT | 146 | 21 | 30% | 3 | 6 |
| [typesense/typesense-js](https://github.com/typesense/typesense-js) | 574 | Apache-2.0 | 83 | 10 | 78% | 1 | 13 |
| [typesense/typesense-go](https://github.com/typesense/typesense-go) | 325 | Apache-2.0 | 37 | 7 | 81% | 1 | 1 |
| [opensearch-project/opensearch-js](https://github.com/opensearch-project/opensearch-js) | 237 | Apache-2.0 | 33 | 14 | 27% | 3 | 4 |
| [opensearch-project/opensearch-go](https://github.com/opensearch-project/opensearch-go) | 323 | Apache-2.0 | 331 | 32 | 40% | 2 | 20 |
| [elastic/elasticsearch-js](https://github.com/elastic/elasticsearch-js) | 5,285 | Apache-2.0 | 159 | 16 | 32% | 2 | 16 |
| [elastic/go-elasticsearch](https://github.com/elastic/go-elasticsearch) | 6,066 | Apache-2.0 | 145 | 21 | 68% | 1 | 29 |

- `@opensearch-project/opensearch`: [GHSA-27f5-xjrr-q9ff](https://github.com/advisories/GHSA-27f5-xjrr-q9ff) (CRITICAL, 2026-05-19), "Malware in @opensearch-project/opensearch": "an external actor gaining force-push permissions within the project's CI infrastructure to embed malicious packages into four release versions". The affected versions are 3.5.3, 3.6.2, 3.7.0 and 3.8.0 (also MAL-2026-3434); 3.10.0 is not listed.
- typesense-go v4 exists only as v4.0.0-rc.1 (2026-11-30); the stable module is v3 (v3.2.0, 2025-03-27).

### Servers and licenses

| Engine | Owner | License now | License history | Latest |
| --- | --- | --- | --- | --- |
| Meilisearch | Meili SAS | Community Edition MIT; Enterprise Edition files under BUSL-1.1: "You may use, modify, and distribute the Licensed Work for non-production purposes only"; "Change License: MIT"; "Change Date: Four years from the date the Licensed Work is published" ([LICENSE-EE](https://github.com/meilisearch/meilisearch/blob/v1.60.1/LICENSE-EE#L8-L17)). EE (sharding, S3-streaming snapshots, search rule previews) is "Not allowed in production without a commercial agreement with Meilisearch" ([README](https://github.com/meilisearch/meilisearch/blob/v1.60.1/README.md?plain=1#L207-L221)). | MIT with Commons Clause before November 2019; MIT from 2019-11-12 ([commit](https://github.com/meilisearch/meilisearch/commit/cee8d6a8d91a49f6236da83d84080bbbef24e9d6)); EE license added 2025-07-29 ([commit](https://github.com/meilisearch/meilisearch/commit/8b18adee95b860f17e9e3b6f02a331ba4b8d1f7a)), first released in v1.19.0 (2025-08-25): "Sharding is an advanced feature available exclusively in **Meilisearch Enterprise Edition (EE)**." | v1.60.1 (2026-12-10) |
| Typesense | typesense | GPL-3.0 ([LICENSE.txt](https://github.com/typesense/typesense/blob/v30.2/LICENSE.txt#L1-L2)); "we’ve opted to not use AGPL for Typesense"; client libraries "use Apache license" ([README](https://github.com/typesense/typesense/blob/v30.2/README.md?plain=1#L342-L352)) | GPLv2 from 2018-01-28; GPLv3 from 2020-03-30 ([commit](https://github.com/typesense/typesense/commit/30ec332e89d85269aec6d15b2158c5535186154b)) | v30.2 (2026-04-19); default branch `v31`, untagged |
| OpenSearch | OpenSearch Software Foundation (Linux Foundation): "AWS has transitioned OpenSearch under the Linux Foundation" (2024-09-16, [press release](https://www.linuxfoundation.org/press/linux-foundation-announces-opensearch-software-foundation-to-foster-open-collaboration-in-search-and-analytics)) | Apache-2.0 ([LICENSE.txt](https://github.com/opensearch-project/OpenSearch/blob/3.10.1/LICENSE.txt)) | "OpenSearch (derived from Elasticsearch 7.10.2)" (2021-04-12, [AWS blog](https://aws.amazon.com/blogs/opensource/introducing-opensearch/)) | 3.10.1 and 2.19.8 (2026-11-24) |
| Elasticsearch | Elastic | Triple: "GNU Affero General Public License v3.0 only", "the Server Side Public License, v 1" and "Elastic License 2.0" ([LICENSE.txt @v9.6.0](https://github.com/elastic/elasticsearch/blob/v9.6.0/LICENSE.txt#L1-L9)). FAQ: "Our client libraries remain licensed under Apache 2.0." ([FAQ](https://www.elastic.co/pricing/faq/licensing)) | Apache-2.0 through 7.10.2. 2021-01-14: "Starting with the upcoming Elastic 7.11 release, we will be moving the Apache 2.0-licensed code of Elasticsearch and Kibana to be dual licensed under SSPL and the Elastic License" ([blog](https://www.elastic.co/blog/licensing-change)); 7.11.0 dual SSPL and ELv2. 2024-08-29: "we will be adding AGPL as another license option next to ELv2 and SSPL in the coming weeks" ([blog](https://www.elastic.co/blog/elasticsearch-is-open-source-again)); first triple-licensed tag v8.16.0 (2024-11-12) ([LICENSE.txt](https://github.com/elastic/elasticsearch/blob/v8.16.0/LICENSE.txt#L1-L9)) | v9.6.0 (2026-12-07) |

### Clients

| Fact | `meilisearch` 0.64.0 | `typesense` 3.3.0 | `@opensearch-project/opensearch` 3.10.0 | `@elastic/elasticsearch` 9.6.1 |
| --- | --- | --- | --- | --- |
| License | MIT | Apache-2.0 | Apache-2.0 | Apache-2.0 |
| Transport | Global `fetch` ([http-requests.ts L269](https://github.com/meilisearch/meilisearch-js/blob/v0.64.0/src/http-requests.ts#L269)); token signing with `crypto.subtle`; no `node:` imports in dist | axios, plus Node `http`, `https` and `crypto` ([ApiCall.ts](https://github.com/typesense/typesense-js/blob/v3.3.0/src/Typesense/ApiCall.ts#L7-L9)); `axiosAdapter` lets a `fetch` client be used "in order for the library to work on the edge" | Node `http` and `https` ([Connection.js](https://github.com/opensearch-project/opensearch-js/blob/3.10.0/lib/Connection.js#L35-L36)); "a community-driven, open source fork of elasticsearch-js" | `undici` by default, or `node:http`/`node:https` ([client.ts](https://github.com/elastic/elasticsearch-js/blob/v9.6.1/src/client.ts#L285)) |
| Module format | ESM only; the README still shows a `require` example | CJS only, plus a browserified bundle | CJS with an `index.mjs` wrapper | ESM + CJS |
| Node | `engines` `^20.19.0 \|\| >=22.12.0`; "Other runtimes, like Deno and Bun, aren't tested" | No `engines` | `engines` >= 14 | `engines` >= 22, while the README says "The minimum supported version of Node.js is `v20`" |
| Workers | No statement | PR #257 fixed the Axios adapter on Workers (2025-01-17); open issue [#369](https://github.com/typesense/typesense-js/issues/369) (2026-09-15): "Cloudflare Workers (workerd) to throw TypeError: Unsupported cache mode: default" | No statement | Issue [#2032](https://github.com/elastic/elasticsearch-js/issues/2032#issuecomment-2474088237) closed as not planned (2024-11-13): "We determined in … #2341 to not pursue this in the short term." |
| Browser | Documented (CDN module import) | "can be used both on the server-side and on the client-side" | The README advises against "using OpenSearch from the browser" | "There is no official support for the browser environment." |
| Server compatibility | "guarantees compatibility with version v1.x of Meilisearch, but some features may not be present" | Server >= v30.0 maps to client >= v3.0.0 | [COMPATIBILITY.md](https://github.com/opensearch-project/opensearch-js/blob/3.10.0/COMPATIBILITY.md?plain=1#L5-L10) lists only 1.x and 2.x; "If your Server Version is higher than those listed …, you should use the newest client." | "clients support communicating with greater or equal minor versions of Elasticsearch" |

- OpenSearch docs: "For OpenSearch 2.0 and later, no Elasticsearch clients are fully compatible with OpenSearch." ([clients](https://docs.opensearch.org/latest/clients/))
- `@elastic/elasticsearch-serverless` is deprecated: "This package is deprecated. Please use @elastic/elasticsearch instead."
- Go: meilisearch-go v0.37.0 (`go 1.21`); typesense-go v3.2.0 (`go 1.22`), and v4.0.0-rc.1 "supports Typesense Server 30.2"; opensearch-go v5.2.3 maps to OpenSearch 2.19 to 3.x, and v4 "remains the supported path for OpenSearch lines that the OpenSearch project no longer patches (1.3.x through 2.18.x)" ([COMPATIBILITY.md](https://github.com/opensearch-project/opensearch-go/blob/v5.2.3/COMPATIBILITY.md?plain=1#L8-L19)); go-elasticsearch v9.6.0 (`go 1.25.0`) "follows the Go language's release policy".
- PostgreSQL-native full-text search (ParadeDB `pg_search`) is covered under [Vector search](#13-vector-search).

## 13. Vector search

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `pgvector` | 0.3.1 (2026-11-04) | MIT | 1,031,043 | 2 (2) | ESM only | bundled | `>=22` | 0 / 0 (0) / 0 |
| `@paradedb/drizzle-paradedb` | 0.10.0 (2026-12-08) | MIT | 1,487 | 12 (12) | ESM only | bundled | `>=22.12.0` | 0 / 0 (0) / 0 |
| `@qdrant/js-client-rest` | 1.20.0 (2026-10-22) | Apache-2.0 | 987,699 | 4 (4) | ESM + CJS | bundled | `>=22.0.0` | 0 / 0 (0) / 0 |
| `@qdrant/js-client-grpc` | 1.20.0 (2026-10-22) | Apache-2.0 | 48,944 | 4 (4) | ESM + CJS | bundled | `>=22.0.0` | 0 / 0 (0) / 0 |
| `@weaviate/node` | 3.16.0 (2026-12-07) | BSD-3-Clause | 1,672 | 10 (7) | ESM + CJS | bundled | `>=22.0.0` | 0 / 0 (0) / 0 |
| `@weaviate/web` | 3.16.0 (2026-12-07) | BSD-3-Clause | 501 | 10 (7) | ESM only | bundled | `>=22.0.0` | 0 / 0 (0) / 0 |
| `weaviate-client` | 3.15.4 (2026-12-08) | BSD-3-Clause | 487,791 | 15 (11) | ESM + CJS | bundled | `>=22.0.0` | 0 / 0 (0) / 0 |
| `@zilliz/milvus2-sdk-node` | 3.0.11 (2026-11-23) | Apache-2.0 | 329,098 | 21 (20) | CJS only | bundled | — | 0 / 0 (0) / 0 |
| `chromadb` | 3.5.0 (2026-06-30) | Apache-2.0 | 288,949 | 11 (11) | ESM + CJS | bundled | `>=20` | 0 / 0 (0) / 0 |
| `@lancedb/lancedb` | 0.42.1 (2026-11-30) | Apache-2.0 | 550,155 | 149 (16) | CJS only | bundled | `>= 22` | 0 / 0 (0) / 0 |
| `@pinecone-database/pinecone` | 10.0.0 (2026-12-11) | Apache-2.0 | 1,155,389 | 12 (11) | CJS only | bundled | `>=22.0.0` | 0 / 0 (0) / 0 |
| `@turbopuffer/turbopuffer` | 2.14.0 (2026-10-29) | MIT | 1,711,168 | 42 (35) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/pgvector/pgvector-go` | v0.4.1 (2026-07-30) | 344 | 0 / 0 (0) / 0 |
| `github.com/qdrant/go-client` | v1.20.5 (2026-12-13) | 195 (`qdrant`) | 0 / 0 (0) / 0 |
| `github.com/weaviate/weaviate-go-client/v6` | v6.0.1 (2026-11-18) | — (`weaviate`) | 0 / 0 (0) / 0 |
| `github.com/weaviate/weaviate-go-client/v5` | v5.7.5 (2026-11-27) | 56 (`weaviate`) | 0 / 0 (0) / 0 |
| `github.com/milvus-io/milvus/client/v3` | v3.0.1 (2026-11-18) | — (`milvusclient`) | 0 / 0 (0) / 0 |
| `github.com/milvus-io/milvus/client/v2` | v2.6.5 (2026-05-25) | 51 (`milvusclient`) | 0 / 0 (0) / 0 |
| `github.com/pinecone-io/go-pinecone/v8` | v8.0.0 (2026-12-10) | 0 (`pinecone`) | 0 / 0 (0) / 0 |
| `github.com/pinecone-io/go-pinecone/v5` | v5.4.1 (2026-03-04) | 7 (`pinecone`) | 0 / 0 (0) / 0 |
| `github.com/turbopuffer/turbopuffer-go/v2` | v2.10.0 (2026-10-21) | — | 0 / 0 (0) / 0 |
| `github.com/turbopuffer/turbopuffer-go` | v1.21.0 (2026-04-07) | 5 | 0 / 0 (0) / 0 |
| `github.com/lancedb/lancedb-go` | v0.2.0 (2026-11-30) | — | 0 / 0 (0) / 0 |
| `github.com/amikos-tech/chroma-go` | v0.4.1 (2026-04-08) | 61 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [pgvector/pgvector](https://github.com/pgvector/pgvector) | 24,019 | NOASSERTION | 442 | 19 | 93% | 1 | 0 |
| [pgvector/pgvector-node](https://github.com/pgvector/pgvector-node) | 447 | MIT | 115 | 3 | 98% | 1 | 0 |
| [pgvector/pgvector-go](https://github.com/pgvector/pgvector-go) | 361 | MIT | 45 | 3 | 95% | 1 | 0 |
| [timescale/pgvectorscale](https://github.com/timescale/pgvectorscale) | 3,181 | PostgreSQL | 21 | 4 | 42% | 2 | 1 |
| [paradedb/paradedb](https://github.com/paradedb/paradedb) | 9,606 | AGPL-3.0 | 2,103 | 71 | 27% | 3 | 72 |
| [qdrant/qdrant](https://github.com/qdrant/qdrant) | 36,021 | Apache-2.0 | 2,994 | 57 | 23% | 3 | 13 |
| [qdrant/qdrant-js](https://github.com/qdrant/qdrant-js) | 474 | Apache-2.0 | 24 | 7 | 29% | 2 | 4 |
| [weaviate/weaviate](https://github.com/weaviate/weaviate) | 16,995 | NOASSERTION | 12,338 | 54 | 19% | 4 | 100+ |
| [weaviate/typescript-client](https://github.com/weaviate/typescript-client) | 103 | BSD-3-Clause | 278 | 18 | 34% | 2 | 10 |
| [milvus-io/milvus](https://github.com/milvus-io/milvus) | 46,866 | Apache-2.0 | 3,670 | 133 | 21% | 8 | 39 |
| [milvus-io/milvus-sdk-node](https://github.com/milvus-io/milvus-sdk-node) | 198 | Apache-2.0 | 285 | 13 | 75% | 1 | 21 |
| [chroma-core/chroma](https://github.com/chroma-core/chroma) | 29,874 | Apache-2.0 | 867 | 26 | 31% | 3 | 17 |
| [lancedb/lancedb](https://github.com/lancedb/lancedb) | 12,079 | Apache-2.0 | 1,754 | 75 | 21% | 4 | 100+ |
| [pinecone-io/pinecone-ts-client](https://github.com/pinecone-io/pinecone-ts-client) | 278 | Apache-2.0 | 334 | 8 | 78% | 1 | 11 |
| [pinecone-io/go-pinecone](https://github.com/pinecone-io/go-pinecone) | 69 | Apache-2.0 | 186 | 9 | 73% | 1 | 9 |
| [turbopuffer/turbopuffer-typescript](https://github.com/turbopuffer/turbopuffer-typescript) | 93 | MIT | 64 | 14 | 45% | 2 | 50 |
| [valkey-io/valkey-search](https://github.com/valkey-io/valkey-search) | 149 | BSD-3-Clause | 694 | 48 | 22% | 5 | 10 |

- "—" in the importers column means pkg.go.dev showed no count. New majors appeared recently: `go-pinecone/v8` v8.0.0 (2026-12-10) and `turbopuffer-go/v2` v2.10.0 have no importers counted yet; `weaviate-go-client/v6` v6.0.1 and `milvus/client/v3` v3.0.1 show none either.
- `weaviate-client` is deprecated in Weaviate's docs but not on npm: "`weaviate-client` is the previous package name. It is deprecated and does not get new features. To get new versions, switch to `@weaviate/node` for Node.js or `@weaviate/web` for browsers and edge runtimes" ([docs](https://docs.weaviate.io/weaviate/client-libraries/typescript)). It still has about 290 times the downloads of `@weaviate/node`.
- Chroma has no first-party Go client: "Chroma currently maintains first party clients for Python, Typescript, and Rust" ([docs](https://docs.trychroma.com/reference/overview)); `amikos-tech/chroma-go` (MIT) is a community client.

### PostgreSQL-native: pgvector, pgvectorscale, ParadeDB

| Fact | pgvector v1.0.0 | pgvectorscale 0.9.1 | ParadeDB `pg_search` v0.28.0 |
| --- | --- | --- | --- |
| Owner, license | pgvector org; META.json "PostgreSQL" ([META.json](https://github.com/pgvector/pgvector/blob/v1.0.0/META.json#L9-L11)) | Tiger Data (timescale org); PostgreSQL License since 2024-05-31 ([LICENSE](https://github.com/timescale/pgvectorscale/blob/0.9.1/LICENSE#L1)) | "ParadeDB Community is licensed under the GNU Affero General Public License v3.0"; "ParadeDB Enterprise is commercially licensed" ([README](https://github.com/paradedb/paradedb/blob/v0.28.0/README.md?plain=1#L112-L116)). Changed from Elastic License 2.0 to AGPL on 2023-10-04 ([commit](https://github.com/paradedb/paradedb/commit/18eb809987d7ad0bca2c2f617e5d8c6876c700ff)) |
| Released | 2026-12-08 (tags only); 1.0 "Enabled iterative index scans by default for HNSW", "Changed default probes to `sqrt(lists)` for IVFFlat", "Dropped support for Postgres 13 and 14" ([CHANGELOG](https://github.com/pgvector/pgvector/blob/v1.0.0/CHANGELOG.md?plain=1#L1-L27)) | 2026-09-04 | 2026-12-08; v0.27.2 on 2026-12-10 |
| Index | HNSW (`m` 16, `ef_construction` 64, `hnsw.ef_search` 40) and IVFFlat; exact search without an index. HNSW indexes "vector - up to 2,000 dimensions", "halfvec - up to 4,000 dimensions", "bit - up to 64,000 dimensions", "sparsevec - up to 1,000 non-zero elements" ([README](https://github.com/pgvector/pgvector/blob/v1.0.0/README.md?plain=1#L252-L262)); storage holds up to 16,000 dimensions | StreamingDiskANN, "inspired by the DiskANN algorithm", with Statistical Binary Quantization by default ([README](https://github.com/timescale/pgvectorscale/blob/0.9.1/README.md?plain=1#L13-L15)) | Tantivy-based index for "full-text and vector search, BM25 scoring"; vectors are clustered; "Vector search works best on mostly static datasets while we develop incremental index maintenance" ([docs](https://www.paradedb.com/docs/concepts/vector/overview)) |
| Filtering | Index scan first, then `WHERE`; since 1.0 HNSW keeps scanning until enough rows pass ("this can cause a performance regression for queries with a distance filter"; opt out with `hnsw.iterative_scan = off`) ([README](https://github.com/pgvector/pgvector/blob/v1.0.0/README.md?plain=1#L1247-L1268)) | Label filtering inside the index on a `smallint[]` column; "Arbitrary WHERE clause filtering: This uses post-filtering after the vector search" ([README](https://github.com/timescale/pgvectorscale/blob/0.9.1/README.md?plain=1#L188-L218)) | Text, vectors and filters in one index |
| Hybrid | None built in: "Use together with Postgres full-text search for hybrid search" ([README](https://github.com/pgvector/pgvector/blob/v1.0.0/README.md?plain=1#L577-L586)) | None documented | BM25 plus vectors; RRF written as SQL CTEs with k=60 ([docs](https://www.paradedb.com/docs/reference/hybrid/rrf)) |
| Drizzle | `vector(n)` and `halfvec(n)` map to `number[]`, `sparsevec(n)` and `bit(n)` to `string`; distance helpers `l2Distance`, `l1Distance`, `innerProduct`, `cosineDistance`, `hammingDistance`, `jaccardDistance`; `hnsw` and `ivfflat` index methods and opclasses are typed ([indexes.ts L92-L101](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/indexes.ts#L92-L101)). "There is no specific code to create an extension inside the Drizzle schema." rc.6: `effect-postgres` cannot decode `vector`, `halfvec` or `sparsevec`. | Uses pgvector's `vector` type | `@paradedb/drizzle-paradedb`, "The official Drizzle integration for ParadeDB" (MIT). pgvector `vector(N)` columns can be indexed; "halfvec, sparsevec, bit are not yet supported" |
| Hosting | Any PostgreSQL that ships the extension | Self-host; Tiger Data cloud | "ParadeDB Community … supports single-node deployments"; Enterprise adds "physical replication for ParadeDB indexes"; ParadeDB Cloud is "currently available in private preview" |

### Dedicated engines and services

| Fact | Cloudflare Vectorize | Qdrant v1.20.3 | Weaviate v1.41.3 | Milvus v3.0.7 | Chroma 1.5.9 | LanceDB v0.42.1 | Pinecone | Turbopuffer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| License, hosting | Managed only, GA 2024-09-26; "There is no current local simulation for Vectorize." | Apache-2.0; self-host or Qdrant Cloud ("Cloud Inference" is cloud-only) | BSD-3-Clause up to v1.39.x; from v1.40.0 (2026-10-07) "variously licensed under the BSD-3-Clause License, or the Weaviate License", with `wl` features "enabled via license key" ([LICENSE](https://github.com/weaviate/weaviate/blob/v1.41.3/LICENSE#L1-L16)) | Apache-2.0, LF AI & Data, "with Zilliz as its major contributor"; managed Zilliz Cloud | Apache-2.0; self-host or Chroma Cloud | Apache-2.0 embedded library; Enterprise is separate | Managed only ("runs as a managed service on AWS, GCP, and Azure"); BYOC data plane | Managed or BYOC; no open-source server |
| TS client on Workers | Native binding | REST client "relies on the native fetch API" and has a `browser` export; no Qdrant statement on Workers. gRPC client: "no JavaScript runtime other than Node / Deno are supported" | `@weaviate/web`: "Use it in browsers and edge runtimes such as Cloudflare Workers and Vercel" (gRPC-Web, served by default from v1.38.3) | `HttpClient` "for Milvus REST v2 in HTTP-only environments" uses `fetch`; the package root also loads `@grpc/grpc-js`; no statement | `globalThis.fetch` but imports `node:process`; no statement | Native napi-rs binaries; no statement | "✅ Edge runtimes (Vercel Edge Functions, Cloudflare Workers)" ([FAQ](https://github.com/pinecone-io/pinecone-ts-client/blob/v10.0.0/guides/faq.md?plain=1#L44)) | README lists "Cloudflare Workers." ([README](https://github.com/turbopuffer/turbopuffer-typescript/blob/v2.14.0/README.md?plain=1#L423-L436)) |
| Go client | n/a | gRPC client (Apache-2.0) | `weaviate-go-client/v6` | `milvus/client/v3` (gRPC) | Community only | `lancedb-go` loads a C shared library, `CGO_ENABLED=0`; "Intel macOS is not supported" | `go-pinecone/v8` | `turbopuffer-go/v2` (MIT) |
| Index | IVF plus product quantization with a refinement pass ([blog](https://blog.cloudflare.com/building-vectorize-a-distributed-vector-database-on-cloudflare-developer-platform/)) | "Qdrant currently only uses HNSW as a dense vector index"; quantization TurboQuant, scalar, binary, product | HNSW (default), flat, dynamic ("experimental"), HFresh; "Self-hosted Weaviate applies no vector compression by default." | FLAT, IVF variants, HNSW variants, DISKANN, SCANN, GPU indexes and more ([docs](https://milvus.io/docs/index-explained.md)) | HNSW on a single node; SPANN in Chroma Cloud | IVF_PQ, IVF_RQ, IVF_HNSW_*; "HNSW is not exposed as a top-level vector index" | Not named in the docs | SPFresh-based centroid index on object storage |
| Filtering | Pre-filter: "`filter` is applied first, and the `topK` results are taken from the filtered set"; 10 metadata indexes; vectors upserted before a metadata index exists are not in it ([docs](https://developers.cloudflare.com/vectorize/reference/metadata-filtering/)) | Payload filters inside HNSW traversal; ACORN since v1.16 | Allow-list pre-filtering; ACORN default since v1.34 | Scalar filtering | Metadata and `$contains`/`$regex` document filters | Prefilter by default | Metadata filters (40 KB) | Exact filter indexes |
| Hybrid | None in Vectorize; Cloudflare AI Search does vector plus BM25 with RRF by default | `rrf` or `dbsf` fusion in the Query API; BM25 on a text payload index since v1.20.0 | BM25 plus vector, `alpha` 0.75, `relativeScoreFusion` default | BM25 function to sparse vectors; RRFRanker or WeightedRanker | "Search API is available in Chroma Cloud only" | BM25 full-text plus vectors, RRF reranker by default | Document indexes: BM25 plus dense and sparse | BM25 plus vectors, "server-side rank fusion via RRF" |
| Limits | 1,536 dimensions; 20,000,000 vectors per index; topK 50 with values or metadata, 100 without ([limits](https://developers.cloudflare.com/vectorize/platform/limits/)) | 65,536 dimensions | n/a | 32,768 dimensions; topk 16,384 | Cloud: 4,096 dimensions, 5,000,000 records per collection | n/a | 20,000 dense dimensions; top_k 10,000; writes eventually consistent | 10,752 dimensions; "Vector search recall@10 \| 90-100%" |

### Valkey Search and Redis 8

- **Valkey Search** 1.3.0 (2026-11-18), "Valkey-Search (BSD-3-Clause)", "the general availability release of Valkey Search 1.3"; needs Valkey 9.1.0+. HNSW and FLAT vectors, BM25 text, and `FT.HYBRID` with `RRF` or `LINEAR` fusion ([README](https://github.com/valkey-io/valkey-search/blob/1.3.0/README.md?plain=1#L3-L24)). It "aims to enable applications currently built against the Redisearch module to run against Valkey Search with little or no application-side change", for "Redisearch Dialect 2" only ([COMPATIBILITY.md](https://github.com/valkey-io/valkey-search/blob/1.3.0/COMPATIBILITY.md?plain=1#L5-L31)).
- **Redis 8** bundles the Query Engine under its tri-license: FLAT and HNSW (SQ8 compression from 8.12), SVS-VAMANA from 8.2 ("Intel's proprietary LVQ and LeanVec optimizations are not available in Redis Open Source"), and `FT.HYBRID` "since 8.4.0" ([docs](https://redis.io/docs/latest/develop/ai/search-and-query/vectors/)). Vector sets (`VADD`, `VSIM`) are still marked "Vector set (beta)" ([README](https://github.com/redis/redis/blob/8.12.2/README.md?plain=1#L173)).
- **Clients**: node-redis 6.4.0 has `@redis/search` with `FT.HYBRID` and vector-set commands; ioredis 6.1.1 and iovalkey 0.4.0 have no `FT.*` command builders and reach them through generic `call()`; go-redis v9.24.1 has `FTHybrid`, `VAdd` and `VSim`; valkey-go v1.0.80 has `FtSearch`, `Vadd` and `Vsim` but no `FtHybrid` builder.

### Published benchmark claims

| Claim | Who ran it | Date | Setup |
| --- | --- | --- | --- |
| pgvectorscale: "28x lower p95 latency and 16x higher query throughput compared to Pinecone's storage optimized (s1) index … at 99% recall, all at 75% less cost when self-hosted on AWS EC2" ([README](https://github.com/timescale/pgvectorscale/blob/0.9.1/README.md?plain=1#L17-L21)) | Timescale (vendor) | Blog 2024-06-11, updated 2026-02-24 ([blog](https://www.tigerdata.com/blog/pgvector-vs-pinecone)) | 50M Cohere 768-dimension vectors; ANN-Benchmarks fork; PostgreSQL on r6id.4xlarge vs Pinecone pod indexes; Pinecone serverless not tested "as queries were rate-limited" |
| Qdrant: "Qdrant achieves highest RPS and lowest latencies in almost all the scenarios" ([benchmarks](https://qdrant.tech/benchmarks/)) | Qdrant (vendor) | "Updated: January/June 2024" | Qdrant, Elasticsearch, Milvus, Redis, Weaviate in Docker with a 25 GB memory cap |
| Weaviate: DBPedia OpenAI 1M (1,536 dimensions): Recall@10 97.24%, 5,639 QPS, p99 4.43 ms ([benchmarks](https://docs.weaviate.io/weaviate/benchmarks/ann)) | Weaviate (vendor) | Not stated | The page names an n4-highmem-16 machine and also a "30-core machine" |
| VectorDBBench leaderboard, "Vector Search Latency and QPS at $1,000 Monthly Cost", 1M Cohere 768-dimension vectors: Zilliz Cloud 13,316 QPS at p99 2 ms; Milvus 16c64g 9,576 QPS; OpenSearch 3,055; Elastic Cloud 2,354; Qdrant Cloud 1,242; Pinecone p2 1,147 ([leaderboard](https://zilliz.com/vdbbench-leaderboard)) | Zilliz (vendor): "VDBBench is sponsored by Zilliz" ([README](https://github.com/zilliztech/VectorDBBench/blob/v2.0.0/README.md?plain=1#L25-L31)) | Table undated; tool v2.0.0 on 2026-09-10 | Recall in the table ranges from 0.9066 to 0.9474, so rows are not at equal recall |
| Turbopuffer: 100B vectors p50 46 ms, p99 185 ms; 10M 768-dimension f16 docs warm p50 14 ms, cold p50 874 ms ([docs](https://turbopuffer.com/docs/index.md)) | Turbopuffer (vendor) | Undated | Object-storage engine; cold means not cached on NVMe or memory |
| ann-benchmarks: "as of April 2025, running all benchmarks on a r6i.16xlarge machine on AWS … All benchmarks are single-CPU" ([README](https://github.com/erikbern/ann-benchmarks/blob/2e081ad32c1eccab72dcb739ad886c310b90f715/README.md?plain=1#L85)) | ann-benchmarks maintainers (independent of vendors) | April 2025 | Adapters include pgvector, pgvectorscale, qdrant, milvus, weaviate and redisearch; no per-engine numbers were read for this atlas |

## 14. Graph databases

Query languages: GQL is the ISO standard ISO/IEC 39075:2024, published on 12 April 2024 (per [Wikipedia](https://en.wikipedia.org/wiki/Graph_Query_Language); the iso.org page could not be read). openCypher is the open specification of Neo4j's Cypher.

### Numbers

| Package | Latest (published) | License | Downloads/week | Releases in 2026 (stable) | Module format | Types | `engines.node` | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| `neo4j-driver` | 6.3.2 (2026-11-11) | Apache-2.0 | 1,302,984 | 6 (6) | CJS only | bundled | `>=18.0.0` | 0 / 0 (0) / 0 |
| `neo4j-driver-lite` | 6.3.2 (2026-11-11) | Apache-2.0 | 4,653 | 6 (6) | CJS only | bundled | `>=18.0.0` | 0 / 0 (0) / 0 |
| `falkordb` | 7.1.1 (2026-11-27) | MIT | 71,925 | 16 (15) | CJS only | bundled | `>=22` | 0 / 0 (0) / 0 |
| `arangojs` | 10.7.0 (2026-11-26) | Apache-2.0 | 44,538 | 9 (9) | ESM + CJS | bundled | `>=20` | 0 / 0 (0) / 0 |
| `surrealdb` | 2.2.2 (2026-11-04) | Apache-2.0 | 63,845 | 22 (16) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `dgraph-js` | 24.2.0 (2025-04-04) | Apache-2.0 | 8,315 | 0 (0) | CJS only | bundled | — | 0 / 0 (0) / 0 |
| `dgraph-js-http` | 23.0.0-rc1 (2023-07-05) | Apache-2.0 | 1,675 | 0 (0) | CJS only | bundled | — | 0 / 0 (0) / 0 |
| `kuzu` | 0.11.3 (2025-10-10) (deprecated on npm) | MIT | 4,842 | 0 (0) | ESM + CJS | bundled | — | 0 / 0 (0) / 0 |
| `@aws-sdk/client-neptunedata` | 3.1189.0 (2026-12-10) | Apache-2.0 | 28,138 | 223 (223) | ESM + CJS | bundled | `>=20.0.0` | 0 / 0 (0) / 0 |

| Module | Latest (published) | Importers (pkg.go.dev) | OSV: all / 2026 (HIGH+) / affecting latest |
| --- | --- | --- | --- |
| `github.com/neo4j/neo4j-go-driver/v6` | v6.4.0 (2026-10-29) | 27 (`neo4j`) | 0 / 0 (0) / 0 |
| `github.com/neo4j/neo4j-go-driver/v5` | v5.28.7 (2026-12-07) | 381 (`neo4j`) | 0 / 0 (0) / 0 |
| `github.com/FalkorDB/falkordb-go` | v0.1.0 (2024-06-03) | 1 | 0 / 0 (0) / 0 |
| `github.com/apache/age/drivers/golang` | v0.0.0-20261123163018-2c8be68f4559 (2026-11-23) | 4 (`age`) | 2 / 0 (0) / 2 |
| `github.com/arangodb/go-driver/v2` | v2.4.2 (2026-11-26) | 31 (`arangodb`) | 0 / 0 (0) / 0 |
| `github.com/kuzudb/go-kuzu` | v0.11.3 (2025-10-10) | 4 | 0 / 0 (0) / 0 |
| `github.com/surrealdb/surrealdb.go` | v1.8.0 (2026-11-02) | 80 | 0 / 0 (0) / 0 |
| `github.com/dgraph-io/dgo/v250` | v250.0.0 (2025-10-01) | 9 | 0 / 0 (0) / 0 |
| `github.com/aws/aws-sdk-go-v2/service/neptunedata` | v1.28.0 (2026-12-09) | 4 | 0 / 0 (0) / 0 |

| Repository | Stars | License (GitHub) | Commits, 52 weeks | Authors | Top author share | Authors to 50% | GitHub releases in 2026 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| [neo4j/neo4j](https://github.com/neo4j/neo4j) | 17,551 | GPL-3.0 | 2,748 | 103 | 6% | 15 | 0 |
| [neo4j/neo4j-javascript-driver](https://github.com/neo4j/neo4j-javascript-driver) | 918 | Apache-2.0 | 53 | 3 | 94% | 1 | 5 |
| [neo4j/neo4j-go-driver](https://github.com/neo4j/neo4j-go-driver) | 556 | Apache-2.0 | 28 | 2 | 75% | 1 | 7 |
| [memgraph/memgraph](https://github.com/memgraph/memgraph) | 4,698 | NOASSERTION | 1,049 | 25 | 21% | 3 | 11 |
| [FalkorDB/FalkorDB](https://github.com/FalkorDB/FalkorDB) | 10,591 | NOASSERTION | 1,012 | 18 | 28% | 2 | 45 |
| [apache/age](https://github.com/apache/age) | 4,972 | Apache-2.0 | 143 | 29 | 34% | 2 | 4 |
| [arangodb/arangodb](https://github.com/arangodb/arangodb) | 14,312 | NOASSERTION | 4,159 | 30 | 15% | 5 | 0 |
| [arangodb/arangojs](https://github.com/arangodb/arangojs) | 608 | Apache-2.0 | 6 | 6 | 16% | 3 | 9 |
| [kuzudb/kuzu](https://github.com/kuzudb/kuzu) (archived) | 4,026 | MIT | 0 | 0 | — | — | 0 |
| [surrealdb/surrealdb](https://github.com/surrealdb/surrealdb) | 33,418 | NOASSERTION | 1,984 | 43 | 35% | 2 | 52 |
| [surrealdb/surrealdb.js](https://github.com/surrealdb/surrealdb.js) | 357 | Apache-2.0 | 205 | 19 | 34% | 2 | 22 |
| [dgraph-io/dgraph](https://github.com/dgraph-io/dgraph) | 21,860 | Apache-2.0 | 169 | 12 | 40% | 2 | 21 |
| [dgraph-io/dgraph-js](https://github.com/dgraph-io/dgraph-js) | 334 | Apache-2.0 | 1 | 1 | 100% | 1 | 0 |

- The Apache AGE Go driver has no tagged release (pseudo-version from 2026-11-23). OSV lists [GO-2024-2587](https://pkg.go.dev/vuln/GO-2024-2587) ("SQL injection in github.com/apache/age/drivers/golang", alias CVE-2022-45786 and GHSA-6p5q-h963-pwwf, HIGH) with no fixed version, so it matches the latest pseudo-version.
- kuzudb/kuzu is archived, so it has no commits in the window.

### Servers

| Database | Query language | License, owner | Latest | Status and facts |
| --- | --- | --- | --- | --- |
| Neo4j | Cypher; "Cypher supports the majority of mandatory GQL features" ([GQL conformance](https://neo4j.com/docs/cypher-manual/current/appendix/gql-conformance/)) | Neo4j, Inc. "Neo4j Community Edition (GPL v3)"; Enterprise Edition is commercial ([legal terms](https://neo4j.com/legal-terms/)) | 2026.11.0 | HTTP Query API "Introduced in 5.19"; "This API supersedes the deprecated HTTP API" ([Query API](https://neo4j.com/docs/query-api/current/)) |
| Memgraph | Cypher (openCypher) | Memgraph Ltd. "variously licensed under the Business Source License 1.1 (BSL), the Memgraph Enterprise License (MEL)" ([LICENSE](https://github.com/memgraph/memgraph/blob/v3.15.0/LICENSE)). The BSL text is dated "January 1, 2026"; its grant excludes offering it "as a standalone solution or service" to third parties and any work which "competes (or might reasonably be expected to compete) with the Licensed Work"; its change date reads "2030-21-10" as written ([BSL.txt](https://github.com/memgraph/memgraph/blob/v3.15.0/licenses/BSL.txt#L1-L24)) | v3.14.0 release (2026-10-21); tag v3.15.0 | 11 GitHub releases in 2026 |
| FalkorDB | openCypher | FalkorDB. "dual-licensed under either: … (SSPL-1.0) … (AGPL-3.0-only)" ([LICENSE](https://github.com/FalkorDB/FalkorDB/blob/v6.2.1/LICENSE)) | v6.2.1 (2026-11-24) | Runs as a Redis module. Its predecessor RedisGraph: "Redis is phasing out RedisGraph"; "End of support is scheduled for January 31, 2025." ([Redis blog, 2023-07-05](https://redis.io/blog/redisgraph-eol/)) |
| Apache AGE | openCypher inside SQL | Apache Software Foundation, Apache-2.0 | PG18/v1.8.0-rc0 (2026-07-09); releases are per PostgreSQL major | PostgreSQL extension: "for now AGE supports Postgres 11, 12, 13, 14, 15, 16, 17 & 18" ([README](https://github.com/apache/age/blob/master/README.md?plain=1#L128)) |
| ArangoDB | AQL | ArangoDB, Inc. BSL 1.1 at v3.12.14: "you may not use the Licensed Work" to let third parties "access, create or manage databases"; change to Apache-2.0 on the "4 year anniversary of the Release Date" ([LICENSE](https://github.com/arangodb/arangodb/blob/v3.12.14/LICENSE#L6-L17)). 3.12 notes: "The Apache 2.0 license is replaced by the source-available Business Source License 1.1"; Community binaries limit "a 100 GiB on dataset size in production and you cannot use it for any commercial purposes, only internal business purposes" ([3.12 notes](https://docs.arango.ai/arangodb/3.12/release-notes/version-3.12/incompatible-changes-in-3-12/)) | v3.12.14; tag v4.0.0-beta.1 | arangojs 10.7.0 runs in "Node.js or a browser" |
| Kuzu | Cypher | MIT | v0.11.3 (2025-10-10), last | Archived. README: "Kuzu is working on something new! We are archiving the KuzuDB project" ([README](https://github.com/kuzudb/kuzu/blob/v0.11.3/README.md?plain=1#L1-L5)). npm `kuzu` is deprecated: "Package no longer supported". AppleInsider (2026-02-11), citing the EU list of acquisitions: "Apple has bought Kuzu, Inc." ([AppleInsider](https://appleinsider.com/articles/26/02/11/faster-more-flexible-databases-could-be-coming-to-filemaker-or-iwork)) |
| Amazon Neptune | Gremlin, openCypher, SPARQL: "supports open graph APIs for both property graphs (Gremlin and openCypher) and RDF graphs (SPARQL)" ([docs](https://docs.aws.amazon.com/neptune/latest/userguide/intro.html)) | AWS, managed | n/a | Data API clients: `@aws-sdk/client-neptunedata`, Go `service/neptunedata` |
| SurrealDB | SurrealQL | SurrealDB Ltd. BSL 1.1, "Licensed Work: SurrealDB 4.0"; "you may not use the Licensed Work as a Database Service"; "Change Date: 2030-11-03"; "Change License: Apache License, Version 2.0" ([LICENSE](https://github.com/surrealdb/surrealdb/blob/v4.0.2/LICENSE#L5-L22)) | v4.0.2 (2026-12-04) | JS SDK `surrealdb` 2.2.2 over WebSocket or HTTP; no Workers statement found |
| Dgraph | DQL and GraphQL | Apache-2.0 ([LICENSE.txt](https://github.com/dgraph-io/dgraph/blob/v25.5.1/LICENSE.txt)) | v25.5.1 (2026-10-22) | "Istari Digital today announced the acquisition of Dgraph … from Hypermode, Inc." (2025-10-23); "Istari will continue supporting Dgraph’s vibrant open-source community" ([citybiz](https://www.citybiz.co/article/763255/istari-digital-acquires-dgraph/)). `dgraph-js` last published 2025-04-04; `dgraph-js-http` latest is a 2023 release candidate. |

### Clients

- **neo4j-driver** 6.3.2 (Apache-2.0): "We build a special browser version of the driver, which supports connecting to Neo4j over WebSockets" ([README](https://github.com/neo4j/neo4j-javascript-driver/blob/6.3.2/README.md?plain=1#L54-L56)). Issue [#1315](https://github.com/neo4j/neo4j-javascript-driver/issues/1315) (closed) reports `verifyAuthentication()` crashing "in a Cloudflare Workers environment that re-uses a WebSocket opened in a previous request". No Neo4j statement on Workers support was found.
- **Neo4j Go driver**: v6.4.0 (27 importers) and v5.28.7 (381 importers) are both maintained; "The Go driver only works with actively maintained Go versions."
- **falkordb** (npm) 7.1.1 is MIT; **falkordb-go** v0.1.0 dates from 2024-06-03 and has 1 importer.
- **ArangoDB Go driver** `go-driver/v2` v2.4.2.
- Graph clients for Workers: none of these vendors documents Cloudflare Workers support.

## Method

- **Snapshot**: 2026-12-14. Docs and blog pages count as read on that date.
- **npm**: `registry.npmjs.org/<package>` for `dist-tags.latest`, `time`, license and the `deprecated` field. Module format comes from the latest version's `package.json` (`type`, `main`, `module`, `exports` conditions); "bundled" types means a `types` field, a `types` export condition, or a `.d.ts` beside the entry. "Releases in 2026" counts versions published in 2026, with stable versions (no prerelease suffix) in brackets.
- **Downloads**: `api.npmjs.org/downloads/point/last-week`; the week returned was 2026-12-06 to 2026-12-12.
- **Go**: `proxy.golang.org/<module>/@latest` for the version and its time (module paths case-encoded). Importers are pkg.go.dev's "Imported by: N modules" for the module root or, where marked, the named package.
- **OSV**: `POST api.osv.dev/v1/query`, queried 2026-12-14, once by package and once by package and latest version. The OSV cell reads: all entries / entries published in 2026 (of which HIGH or CRITICAL) / entries that match the latest version. GHSA advisories and their Go vulndb (GO-) twins count separately.
- **GitHub repositories**: `stats/contributors` for the default branch, weeks starting on or after 2025-12-14, excluding logins that end in `[bot]` or `-bot` and the dependabot, renovate and github-actions accounts. AI coding-agent accounts without a bot suffix are counted as authors. "Top author share" is the largest single author's share of those commits; "Authors to 50%" is how many authors, largest first, cover half. Releases are the GitHub releases published in 2026 among the first 100 returned ("100+" when all 100 fall in 2026). No personal account names are printed.
- **Drizzle**: counted on the `v1.0.0-rc.6` tag through the commits API, since the default branch is not where 1.0 is built: 1,031 commits since 2025-12-14 by 17 authors; the top author made 40%, and 2 authors cover half.
- **Quotes** are verbatim from the linked file or page. GitHub links are pinned to a tag or commit unless they point to an issue, release or advisory.
- **Delegated research**: facts gathered by helper agents were read from the same kinds of pinned sources and are cited the same way; their downloaded packages were read, never run.

## Coverage limits

- No client was run on Cloudflare Workers, Bun or Deno. "Runs on Workers" rows report what a vendor or Cloudflare states, or the transport a package imports.
- Commit counts cover the default branch only; work on release branches is not counted.
- OSV matches by package name and version. Malware and advisory entries for renamed or forked packages, and Go pseudo-versions, can be over- or under-matched.
- Download counts are one week and include CI and mirrors. Go importer counts include only public modules known to pkg.go.dev.
- The ISO page for ISO/IEC 39075 could not be read; its publication date comes from Wikipedia.
- Not verified: whether the BSR's Confluent Schema Registry API still exists; the MinIO archive date and whether its images were withdrawn on purpose; D1 read replication GA; Bun support for `@aws-sdk/client-s3`, `kafkajs`, `@platformatic/kafka`, `amqplib`, `better-sqlite3` and `@libsql/client`; DBOS on Workers; Trigger.dev's general `tasks.trigger` on Workers; mongodb on Node 26 (MongoDB's table has no Node 26 column); Restate licensing before 2023-08-03; Temporal Cloud-only features; Kuzu community forks.
- Benchmark figures in the vector section are each vendor's or author's own claims, with who ran them and when; none was reproduced.
