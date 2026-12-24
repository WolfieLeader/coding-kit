import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

function getRule(name: string) {
  const rule = codingKitRules[name];
  if (rule === undefined) {
    throw new Error(`Missing coding-kit rule: ${name}`);
  }
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

// Without a hook, these validators answer a failed check with a 400 that carries the request back: the password that was
// sent, or the `authorization` header.
tester.run("hono-security-and-rpc", getRule("hono-security-and-rpc"), {
  valid: [
    // A hook decides the 400 body.
    'import { sValidator } from "@hono/standard-validator"; app.post("/", sValidator("json", schema, (r, c) => { if (!r.success) return c.json({ error: "invalid" }, 400); }));',
    // A hook defined elsewhere, or passed through a project wrapper.
    'import { vValidator } from "@hono/valibot-validator"; export const json = (s) => vValidator("json", s, onInvalid);',
    // zod and TypeBox return only their errors, not the input.
    'import { zValidator } from "@hono/zod-validator"; app.post("/", zValidator("json", schema));',
    'import { tbValidator } from "@hono/typebox-validator"; app.post("/", tbValidator("json", schema));',
    // Hono's own `validator` takes the check function itself.
    'import { validator } from "hono/validator"; app.post("/", validator("json", (v, c) => parse(v)));',
    // A local function with the same name.
    'const sValidator = (t, s) => t; sValidator("json", schema);',
    // A spread may carry the hook.
    'import { arktypeValidator } from "@hono/arktype-validator"; arktypeValidator(...args);',
    // The caller gets back what it sent, and none of it is a secret.
    'import { sValidator } from "@hono/standard-validator"; app.post("/", sValidator("json", z.object({ title: z.string() })), handler);',
  ],
  invalid: [
    {
      code: 'import { sValidator } from "@hono/standard-validator"; const schema = z.object({ password: z.string().min(8) }); app.post("/", sValidator("json", schema), handler);',
      errors: [{ messageId: "validatorEchoesInput", data: { name: "sValidator" } }],
    },
    {
      code: 'import { vValidator } from "@hono/valibot-validator"; app.post("/", vValidator("json", schema), (c) => signIn(c.req.valid("json").password));',
      errors: [{ messageId: "validatorEchoesInput", data: { name: "vValidator" } }],
    },
    {
      // An aliased import is still the same validator.
      code: 'import { arktypeValidator as check } from "@hono/arktype-validator"; app.get("/", check("header", schema), handler);',
      errors: [{ messageId: "validatorEchoesInput", data: { name: "arktypeValidator" } }],
    },
    {
      // hono-openapi's `validator` wraps `sValidator`.
      code: 'import { validator } from "hono-openapi"; app.post("/", validator("json", z.object({ apiKey: z.string().min(20) })), handler);',
      errors: [{ messageId: "validatorEchoesInput", data: { name: "validator" } }],
    },
  ],
});

const UPSTASH = 'import { Redis } from "@upstash/redis";\n';

// A plain AbortSignal fires once; every later command then fails or returns null.
tester.run("require-fetch-deadline", getRule("require-fetch-deadline"), {
  valid: [
    `${UPSTASH}export const redis = new Redis({ url, token, signal: () => AbortSignal.timeout(2_000) });`,
    `${UPSTASH}export const redis = Redis.fromEnv({ signal: () => AbortSignal.timeout(2_000) });`,
    // A function reference built elsewhere.
    `${UPSTASH}export const redis = new Redis({ url, token, signal: makeDeadline });`,
    // A client made per request may share that request's signal.
    `${UPSTASH}export default { fetch: (req) => new Redis({ url, token, signal: req.signal }).get("k") };`,
    // Another library's Redis class.
    'import { Redis } from "ioredis"; const redis = new Redis({ signal: AbortSignal.timeout(2_000) });',
    // On Workers, `Redis.fromEnv` takes the options second.
    'import { Redis } from "@upstash/redis/cloudflare";\nexport default { fetch: (req, env) => Redis.fromEnv(env, { signal: () => AbortSignal.timeout(2_000) }).get("k") };',
    // Options built elsewhere, or spread in, may carry the signal.
    `${UPSTASH}export const redis = new Redis(config);`,
    `${UPSTASH}export const redis = new Redis({ ...base, url });`,
  ],
  invalid: [
    // No deadline at all: a stalled command holds its request.
    {
      code: `${UPSTASH}export const redis = new Redis({ url, token });`,
      errors: [{ messageId: "upstashNoDeadline" }],
    },
    {
      code: `${UPSTASH}export const redis = Redis.fromEnv();`,
      errors: [{ messageId: "upstashNoDeadline" }],
    },
    {
      code: `${UPSTASH}export default { fetch: (req) => new Redis({ url, token }).get("k") };`,
      errors: [{ messageId: "upstashNoDeadline" }],
    },
    {
      code: 'import { Redis } from "@upstash/redis/cloudflare";\nexport default { fetch: (req, env) => Redis.fromEnv(env).get("k") };',
      errors: [{ messageId: "upstashNoDeadline" }],
    },
    // `@upstash/redis/node` is the Node entry point.
    {
      code: 'import { Redis } from "@upstash/redis/node";\nexport const redis = new Redis({ url, token, signal: AbortSignal.timeout(2_000) });',
      errors: [{ messageId: "upstashSignalOnce" }],
    },
    {
      code: 'import { Redis } from "@upstash/redis/cloudflare";\nimport { env } from "cloudflare:workers";\nexport const redis = Redis.fromEnv(env, { signal: AbortSignal.timeout(2_000) });',
      errors: [{ messageId: "upstashSignalOnce" }],
    },
    {
      code: `${UPSTASH}export const redis = new Redis({ url, token, signal: AbortSignal.timeout(2_000) });`,
      errors: [{ messageId: "upstashSignalOnce" }],
    },
    {
      code: `${UPSTASH}export const redis = Redis.fromEnv({ signal: controller.signal });`,
      errors: [{ messageId: "upstashSignalOnce" }],
    },
    {
      code: 'import { Redis } from "@upstash/redis/cloudflare";\nconst deadline = AbortSignal.timeout(2_000);\nexport const redis = new Redis({ url, token, signal: deadline });',
      errors: [{ messageId: "upstashSignalOnce" }],
    },
  ],
});

// On Cloudflare Workers, a socket made at module scope serves one request; the next one fails.
const workers = [{ socketClients: true }];

tester.run("no-module-state", getRule("no-module-state"), {
  valid: [
    // Created per request.
    {
      code: 'import { drizzle } from "drizzle-orm/postgres";\nexport default { async fetch(req, env, ctx) { const db = drizzle(env.HYPERDRIVE.connectionString); return handle(db); } };',
      options: workers,
    },
    // A factory at module scope is only a function.
    {
      code: 'import postgres from "postgres";\nexport const connect = (url) => postgres(url, { max: 1 });',
      options: workers,
    },
    // HTTP drivers open no socket.
    {
      code: 'import { drizzle } from "drizzle-orm/neon-http";\nexport const db = drizzle(process.env.DATABASE_URL);',
      options: workers,
    },
    // Off unless the runtime is Workers: a long-lived process keeps one pool.
    'import { drizzle } from "drizzle-orm/postgres";\nexport const db = drizzle(process.env.DATABASE_URL);',
    // Neon over WebSocket, made per request and closed after the response.
    {
      code: 'import { Pool } from "@neondatabase/serverless";\nexport default { async fetch(req, env, ctx) { const pool = new Pool({ connectionString: env.DATABASE_URL }); ctx.waitUntil(pool.end()); return handle(pool); } };',
      options: workers,
    },
    // Neon over HTTP: each query is its own fetch.
    {
      code: 'import { neon } from "@neondatabase/serverless";\nexport const sql = neon(process.env.DATABASE_URL);',
      options: workers,
    },
  ],
  invalid: [
    {
      code: 'import { drizzle } from "drizzle-orm/postgres";\nimport { env } from "cloudflare:workers";\nexport const db = drizzle(env.HYPERDRIVE.connectionString);',
      options: workers,
      errors: [{ messageId: "socketClient", data: { name: "drizzle" } }],
    },
    {
      code: 'import { createPool } from "drizzle-orm/postgres/client";\nconst pool = createPool({ url: process.env.DATABASE_URL });',
      options: workers,
      errors: [{ messageId: "socketClient", data: { name: "createPool" } }],
    },
    {
      code: 'import { createClient } from "redis";\nconst client = await createClient({ url }).connect();',
      options: workers,
      errors: [{ messageId: "socketClient", data: { name: "createClient" } }],
    },
    {
      code: 'import sql from "postgres";\nexport const db = sql(process.env.DATABASE_URL);',
      options: workers,
      errors: [{ messageId: "socketClient", data: { name: "postgres" } }],
    },
    {
      code: 'import * as mysql from "mysql2/promise";\nexport const pool = mysql.createPool(process.env.DATABASE_URL);',
      options: workers,
      errors: [{ messageId: "socketClient", data: { name: "createPool" } }],
    },
    {
      // A default import of a CommonJS module is its namespace.
      code: 'import mysql from "mysql2/promise";\nexport const pool = mysql.createPool(process.env.DATABASE_URL);',
      options: workers,
      errors: [{ messageId: "socketClient", data: { name: "createPool" } }],
    },
    {
      // Neon over WebSocket on workerd: the 2nd request hangs on "Cannot perform I/O on behalf of a different request".
      code: 'import { Pool, Client } from "@neondatabase/serverless";\nexport const pool = new Pool({ connectionString: process.env.DATABASE_URL });\nconst client = new Client(process.env.DATABASE_URL);',
      options: workers,
      errors: [
        { messageId: "socketClient", data: { name: "Pool" } },
        { messageId: "socketClient", data: { name: "Client" } },
      ],
    },
    {
      // The same with Drizzle's Neon client: the 2nd request fails at once.
      code: 'import { createPool } from "drizzle-orm/postgres/client/neon-ws";\nexport const pool = createPool({ url: process.env.DATABASE_URL });',
      options: workers,
      errors: [{ messageId: "socketClient", data: { name: "createPool" } }],
    },
    {
      // Wrapped in another call: the socket is still made at load time.
      code: 'import { drizzle } from "drizzle-orm/node-postgres";\nimport { withReplicas } from "drizzle-orm/pg-core";\nexport const db = withReplicas(drizzle(primaryUrl), [drizzle(replicaUrl)]);',
      options: workers,
      errors: [
        { messageId: "socketClient", data: { name: "drizzle" } },
        { messageId: "socketClient", data: { name: "drizzle" } },
      ],
    },
  ],
});

// drizzle-orm/postgres on Node and Bun maps `ssl: true` and `"require"` to `rejectUnauthorized: false`.
tester.run("no-tls-verify-off", getRule("no-tls-verify-off"), {
  valid: [
    'import { drizzle } from "drizzle-orm/postgres";\nexport const db = drizzle({ connection: { url, ssl: "verify-full" } });',
    'import { createPool } from "drizzle-orm/postgres/client";\nexport const pool = createPool({ url, ssl: { ca } });',
    // Workers' startTls always checks the certificate.
    'import { drizzle } from "drizzle-orm/postgres/cf";\nexport const db = drizzle({ connection: { url, ssl: true } });',
    // node-postgres checks the certificate when `ssl` is true.
    'import { Pool } from "pg";\nexport const pool = new Pool({ ssl: true });',
  ],
  invalid: [
    {
      code: 'import { drizzle } from "drizzle-orm/postgres";\nexport const db = drizzle({ connection: { url, ssl: true } });',
      errors: [{ messageId: "drizzleSslUnverified" }],
    },
    {
      code: 'import { createPool } from "drizzle-orm/postgres/client";\nexport const pool = createPool({ url, ssl: "require" });',
      errors: [{ messageId: "drizzleSslUnverified" }],
    },
    {
      code: 'import type { PoolConfig } from "drizzle-orm/postgres/client/node";\nexport const config: PoolConfig = { url, ssl: isProd ? "require" : false };',
      errors: [{ messageId: "drizzleSslUnverified" }],
    },
    {
      code: 'import { DrizzlePostgresClient } from "drizzle-orm/postgres/client/effect";\nexport const Live = DrizzlePostgresClient.layer({ url, ssl: true });',
      errors: [{ messageId: "drizzleSslUnverified" }],
    },
  ],
});

// On Node and Bun, a drizzle-orm/postgres client with no `ssl` takes its TLS mode from the URL: none means plaintext,
// `sslmode=require` skips the certificate check.
const explicitSsl = [{ drizzleExplicitSsl: true }];

tester.run("no-tls-verify-off", getRule("no-tls-verify-off"), {
  valid: [
    {
      code: 'import { drizzle } from "drizzle-orm/postgres";\nexport const db = drizzle({ connection: { url: process.env.DATABASE_URL, ssl: "verify-full" } });',
      options: explicitSsl,
    },
    {
      code: 'import { createPool } from "drizzle-orm/postgres/client";\nexport const pool = createPool({ url, ssl: isProd ? "verify-full" : false });',
      options: explicitSsl,
    },
    // A pool built elsewhere, or options spread in.
    {
      code: 'import { drizzle } from "drizzle-orm/postgres";\nexport const db = drizzle({ client: pool });',
      options: explicitSsl,
    },
    {
      code: 'import { createPool } from "drizzle-orm/postgres/client";\nexport const pool = createPool({ ...base, url });',
      options: explicitSsl,
    },
    // Off by default: Workers check the certificate in startTls.
    'import { drizzle } from "drizzle-orm/postgres";\nexport const db = drizzle(process.env.DATABASE_URL);',
    {
      code: 'import { drizzle } from "drizzle-orm/postgres/cf";\nexport const db = drizzle(env.HYPERDRIVE.connectionString);',
      options: explicitSsl,
    },
  ],
  invalid: [
    {
      code: 'import { drizzle } from "drizzle-orm/postgres";\nexport const db = drizzle(process.env.DATABASE_URL);',
      options: explicitSsl,
      errors: [{ messageId: "drizzleSslFromUrl" }],
    },
    {
      code: 'import { drizzle } from "drizzle-orm/postgres";\nconst url = process.env["DATABASE_URL"]!;\nexport const db = drizzle({ connection: url });',
      options: explicitSsl,
      errors: [{ messageId: "drizzleSslFromUrl" }],
    },
    {
      code: 'import { drizzle } from "drizzle-orm/postgres";\nexport const db = drizzle({ connection: { url: Bun.env.DATABASE_URL, max: 10 } });',
      options: explicitSsl,
      errors: [{ messageId: "drizzleSslFromUrl" }],
    },
    {
      code: 'import { createPool as pool } from "drizzle-orm/postgres/client/node";\nexport const db = pool("postgres://db.internal:5432/app?sslmode=require");',
      options: explicitSsl,
      errors: [{ messageId: "drizzleSslFromUrl" }],
    },
    {
      code: 'import { connect } from "drizzle-orm/postgres/client";\nexport const conn = await connect({ url: `${base}/app` });',
      options: explicitSsl,
      errors: [{ messageId: "drizzleSslFromUrl" }],
    },
  ],
});

// A Connect transport has no deadline unless one is set: `defaultTimeoutMs` bounds every call through it.
tester.run("require-fetch-deadline (Connect transports)", getRule("require-fetch-deadline"), {
  valid: [
    'import { createConnectTransport } from "@connectrpc/connect-web";\nexport const t = createConnectTransport({ baseUrl, defaultTimeoutMs: 5_000 });',
    'import { createGrpcTransport } from "@connectrpc/connect-node";\nconst options = { baseUrl, defaultTimeoutMs: 5_000 };\nexport const t = createGrpcTransport(options);',
    // Options built elsewhere may carry the deadline.
    'import { createGrpcWebTransport } from "@connectrpc/connect-node";\nexport const t = createGrpcWebTransport({ ...shared, baseUrl });',
    'import { createConnectTransport } from "@connectrpc/connect-node";\nexport const make = (options) => createConnectTransport(options);',
    // Another module's function of the same name.
    'import { createConnectTransport } from "./transport.ts";\nexport const t = createConnectTransport({ baseUrl });',
  ],
  invalid: [
    {
      code: 'import { createConnectTransport } from "@connectrpc/connect-web";\nexport const t = createConnectTransport({ baseUrl });',
      errors: [{ messageId: "connectTransportNoDeadline" }],
    },
    {
      code: 'import { createGrpcTransport as grpc } from "@connectrpc/connect-node";\nexport const t = grpc({ baseUrl, defaultTimeoutMs: undefined });',
      errors: [{ messageId: "connectTransportNoDeadline" }],
    },
    {
      // A timeout of 0 or less turns the deadline off.
      code: 'import * as connect from "@connectrpc/connect-node";\nexport const t = connect.createGrpcWebTransport({ baseUrl, defaultTimeoutMs: 0 });',
      errors: [{ messageId: "connectTransportNoDeadline" }],
    },
    {
      // The last key wins.
      code: 'import { createConnectTransport } from "@connectrpc/connect-node";\nexport const t = createConnectTransport({ defaultTimeoutMs: 5_000, ...overrides, defaultTimeoutMs: null });',
      errors: [{ messageId: "connectTransportNoDeadline" }],
    },
  ],
});

// A Connect server reads up to ~4 GiB per message by default, after gzip or brotli inflation.
tester.run("bounded-decompress (Connect servers)", getRule("bounded-decompress"), {
  valid: [
    'import { connectNodeAdapter } from "@connectrpc/connect-node";\nexport const handler = connectNodeAdapter({ routes, readMaxBytes: 1 << 20 });',
    'import { expressConnectMiddleware } from "@connectrpc/connect-express";\nconst options = { routes, readMaxBytes: 1 << 20 };\napp.use(expressConnectMiddleware(options));',
    'import { fastifyConnectPlugin } from "@connectrpc/connect-fastify";\nawait server.register(fastifyConnectPlugin, { routes, readMaxBytes: 1 << 20 });',
    // Options built elsewhere may carry the limit.
    'import { nextJsApiRouter } from "@connectrpc/connect-next";\nexport const { handler, config } = nextJsApiRouter({ ...limits, routes });',
    'import { createConnectRouter } from "@connectrpc/connect";\nexport const make = (options) => createConnectRouter(options);',
    // Another plugin registered on the same server.
    'import cors from "@fastify/cors";\nawait server.register(cors, { origin: true });',
  ],
  invalid: [
    {
      code: 'import { connectNodeAdapter } from "@connectrpc/connect-node";\nhttp2.createServer(connectNodeAdapter({ routes })).listen(8080);',
      errors: [{ messageId: "unboundedConnectServer", data: { method: "connectNodeAdapter" } }],
    },
    {
      code: 'import { createConnectRouter } from "@connectrpc/connect";\nexport const router = createConnectRouter();',
      errors: [{ messageId: "unboundedConnectServer", data: { method: "createConnectRouter" } }],
    },
    {
      code: 'import { expressConnectMiddleware as connect } from "@connectrpc/connect-express";\napp.use(connect({ routes, readMaxBytes: undefined }));',
      errors: [{ messageId: "unboundedConnectServer", data: { method: "expressConnectMiddleware" } }],
    },
    {
      code: 'import { fastifyConnectPlugin } from "@connectrpc/connect-fastify";\nawait server.register(fastifyConnectPlugin, { routes });',
      errors: [{ messageId: "unboundedConnectServer", data: { method: "fastifyConnectPlugin" } }],
    },
    {
      code: 'import { nextJsApiRouter } from "@connectrpc/connect-next";\nexport const { handler, config } = nextJsApiRouter({ routes });',
      errors: [{ messageId: "unboundedConnectServer", data: { method: "nextJsApiRouter" } }],
    },
  ],
});
