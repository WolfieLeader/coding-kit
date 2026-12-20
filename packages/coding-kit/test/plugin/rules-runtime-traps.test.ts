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

// Without a hook, these validators answer a failed check with a 400 that carries the request back.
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
  ],
  invalid: [
    {
      code: 'import { sValidator } from "@hono/standard-validator"; app.post("/", sValidator("json", schema), handler);',
      errors: [{ messageId: "validatorEchoesInput", data: { name: "sValidator" } }],
    },
    {
      code: 'import { vValidator } from "@hono/valibot-validator"; app.post("/", vValidator("json", schema), handler);',
      errors: [{ messageId: "validatorEchoesInput", data: { name: "vValidator" } }],
    },
    {
      // An aliased import is still the same validator.
      code: 'import { arktypeValidator as check } from "@hono/arktype-validator"; app.get("/", check("header", schema), handler);',
      errors: [{ messageId: "validatorEchoesInput", data: { name: "arktypeValidator" } }],
    },
    {
      // hono-openapi's `validator` wraps `sValidator`.
      code: 'import { validator } from "hono-openapi"; app.post("/", validator("json", schema), handler);',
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
  ],
  invalid: [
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
