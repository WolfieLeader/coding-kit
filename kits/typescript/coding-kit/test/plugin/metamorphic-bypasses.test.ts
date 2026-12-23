import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tsTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      lang: "tsx",
    },
  },
});

function getRule(name: string) {
  const rule = codingKitRules[name];
  if (rule === undefined) {
    throw new Error(`Missing coding-kit rule: ${name}`);
  }
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

// 1. no-invisible-characters: ZWNJ/ZWJ/Variation Selectors in identifiers
tsTester.run("no-invisible-characters (identifier bypasses)", getRule("no-invisible-characters"), {
  valid: ['const emoji = "👩\u200D🔬";', "const normalName = 1;"],
  invalid: [
    {
      code: "const is\u200CAdmin = false;",
      errors: [{ messageId: "invisibleInIdentifier" }],
    },
    {
      code: "const is\u200DAdmin = false;",
      errors: [{ messageId: "invisibleInIdentifier" }],
    },
  ],
});

// 2. no-confusable-identifiers: IPA / Latin-extended look-alikes
tsTester.run("no-confusable-identifiers (IPA & Latin-extended)", getRule("no-confusable-identifiers"), {
  valid: ["const getUser = 1;", "const adminId = 2;"],
  invalid: [
    {
      code: "const \u0261etUser = 1;",
      errors: [{ messageId: "confusable" }],
    },
    {
      code: "const adm\u0131n = true;",
      errors: [{ messageId: "confusable" }],
    },
  ],
});

// 3. no-plain-secret-compare: Bearer templates, concat, header getters
tsTester.run("no-plain-secret-compare (template & header bypasses)", getRule("no-plain-secret-compare"), {
  valid: [
    "const ok = timingSafeEqual(a, b);",
    "const hasToken = token !== undefined;",
    "const same = Buffer.from(name).equals(Buffer.from(other));",
    "const data = Buffer.from(payload); const same = data.equals(other);",
    'const same = Buffer.from(name).toString("hex") === other;',
    "const same = Buffer.from(name).compare(other) === 0;",
    "const order = list.compare(token);",
  ],
  invalid: [
    {
      code: "const ok = Buffer.from(token).compare(Buffer.from(expected)) === 0;",
      errors: [{ messageId: "plainCompare", data: { name: "token", operator: ".compare()" } }],
    },
    {
      code: "const sig = Buffer.from(signature); const ok = sig.compare(received) === 0;",
      errors: [{ messageId: "plainCompare", data: { name: "signature", operator: ".compare()" } }],
    },
    {
      code: 'const ok = Buffer.from(token).toString("base64") === expected;',
      errors: [{ messageId: "plainCompare", data: { name: "token", operator: "===" } }],
    },
    {
      code: 'const bytes = new TextEncoder().encode(apiKey); const ok = expected !== Buffer.from(bytes).toString("hex");',
      errors: [{ messageId: "plainCompare", data: { name: "apiKey", operator: "!==" } }],
    },
    {
      code: "const ok = Buffer.from(token).equals(Buffer.from(expected));",
      errors: [{ messageId: "plainCompare", data: { name: "token", operator: ".equals()" } }],
    },
    {
      code: "const a = Buffer.from(token); const ok = a.equals(Buffer.from(expected));",
      errors: [{ messageId: "plainCompare", data: { name: "token", operator: ".equals()" } }],
    },
    {
      code: "const ok = Buffer.compare(new TextEncoder().encode(signature), received) === 0;",
      errors: [{ messageId: "plainCompare", data: { name: "signature", operator: "Buffer.compare()" } }],
    },
    {
      code: "const encoder = new TextEncoder(); const ok = Buffer.from(expected).equals(encoder.encode(apiKey));",
      errors: [{ messageId: "plainCompare", data: { name: "apiKey", operator: ".equals()" } }],
    },
    {
      code: "const ok = authHeader === `Bearer ${expectedSecret}`;",
      errors: [{ messageId: "plainCompare" }],
    },
    {
      code: 'const ok = req.headers.get("authorization") === "Bearer " + apiKey;',
      errors: [{ messageId: "plainCompare" }],
    },
    {
      code: 'const ok = c.req.header("x-api-key") === expected;',
      errors: [{ messageId: "plainCompare" }],
    },
  ],
});

// 4. safe-redirect: TanStack bare redirect({ href }), untrusted URL base, const-folded URL
tsTester.run("safe-redirect (TanStack & const-folded bypasses)", getRule("safe-redirect"), {
  valid: [
    'import { redirect } from "@tanstack/react-router"; throw redirect({ to: "/home" });',
    "function go(req: Request, path: string) { return Response.redirect(new URL('/ok', req.url)); }",
  ],
  invalid: [
    {
      code: 'import { redirect } from "@tanstack/react-router"; function f(next: string) { throw redirect({ href: next }); }',
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "function f(next: string) { const target = next; return Response.redirect(target); }",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "function f(request: Request) { return Response.redirect(new URL('/path', request.headers.get('origin'))); }",
      errors: [{ messageId: "unsafeRedirect" }],
    },
  ],
});

// 5. no-raw-sql-sinks: + concat, .concat(), const-held SQL, non-sql tagged template, aliased sink
tsTester.run("no-raw-sql-sinks (concat, dedent & alias bypasses)", getRule("no-raw-sql-sinks"), {
  valid: [
    'import { sql } from "drizzle-orm"; db.execute(sql`SELECT * FROM users WHERE id = ${id}`);',
    'env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(id);',
  ],
  invalid: [
    {
      code: 'env.DB.prepare("SELECT * FROM users WHERE id = " + id);',
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: 'const q = "SELECT * FROM users WHERE id = ".concat(id); env.DB.prepare(q);',
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "const q = dedent`SELECT * FROM users WHERE id = ${id}`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: 'const exec = db.execute; exec("DELETE FROM sessions WHERE id = " + id);',
      errors: [{ messageId: "interpolatedSql" }],
    },
  ],
});

// 6. no-shell-exec: destructuring, member alias, indirect call, const opts/argv, env sh -c, createRequire, import =
tsTester.run("no-shell-exec (metamorphic alias & const bypasses)", getRule("no-shell-exec"), {
  valid: [
    'import { execFileSync } from "node:child_process"; execFileSync("git", ["status"]);',
    'import { spawn } from "node:child_process"; const opts = { shell: false }; spawn("git", ["status"], opts);',
  ],
  invalid: [
    {
      code: 'import * as cp from "node:child_process"; const { exec } = cp; exec(cmd);',
      errors: [{ messageId: "noExec" }],
    },
    {
      code: 'import * as cp from "node:child_process"; const run = cp.execSync; run(cmd);',
      errors: [{ messageId: "noExec" }],
    },
    {
      code: 'import * as cp from "node:child_process"; (0, cp.exec)(cmd);',
      errors: [{ messageId: "noExec" }],
    },
    {
      code: 'import { exec } from "node:child_process"; exec.call(null, cmd);',
      errors: [{ messageId: "noExec" }],
    },
    {
      code: 'import { spawnSync } from "node:child_process"; const opts = { shell: true }; spawnSync("ls", [], opts);',
      errors: [{ messageId: "noShellOption" }],
    },
    {
      code: 'import { spawnSync } from "node:child_process"; const argv = ["-c", userCmd]; spawnSync("sh", argv);',
      errors: [{ messageId: "noDynamicShell" }],
    },
    {
      code: 'import { spawnSync } from "node:child_process"; spawnSync("/usr/bin/env", ["sh", "-c", userCmd]);',
      errors: [{ messageId: "noDynamicShell" }],
    },
    {
      code: 'import { createRequire } from "node:module"; const req = createRequire(import.meta.url); const cp = req("node:child_process"); cp.execSync(cmd);',
      errors: [{ messageId: "noExec" }],
    },
  ],
});

// 7. require-secure-cookie-flags: res.cookie, cookies().set, Set-Cookie object property, const options
tsTester.run(
  "require-secure-cookie-flags (Express, cookies().set & header object)",
  getRule("require-secure-cookie-flags"),
  {
    valid: [
      'res.cookie("sid", val, { httpOnly: true, secure: true, sameSite: "lax" });',
      'const sid = c.req.cookie("sid");',
      'const opts = { httpOnly: true, secure: true, sameSite: "strict" }; cookies().set("sid", val, opts);',
      'return new Response("ok", { headers: { "Set-Cookie": "sid=1; HttpOnly; Secure; SameSite=Lax" } });',
    ],
    invalid: [
      {
        code: 'res.cookie("sid", val, { httpOnly: true });',
        errors: [{ messageId: "missingFlags" }],
      },
      {
        code: 'const off = false; setCookie(c, "sid", val, { httpOnly: off, secure: !1, sameSite: "Lax" });',
        errors: [{ messageId: "missingFlags" }],
      },
      {
        code: 'cookies().set("sid", val);',
        errors: [{ messageId: "missingFlags" }],
      },
      {
        code: 'const opts = { secure: true }; setCookie(c, "sid", val, opts);',
        errors: [{ messageId: "missingFlags" }],
      },
      {
        code: 'return new Response("ok", { headers: { "Set-Cookie": "sid=1; Path=/" } });',
        errors: [{ messageId: "missingFlags" }],
      },
    ],
  },
);

// 8. no-weak-crypto: subtle.encrypt static IV, pbkdf2 sha1, createSign RSA-SHA1, const algo/IV, alias
tsTester.run("no-weak-crypto (subtle IV, pbkdf2, createSign & const folding)", getRule("no-weak-crypto"), {
  valid: [
    'import { createHash } from "node:crypto"; const etag = createHash("md5").update(html).digest("hex");',
    'import { createHash } from "node:crypto"; createHash("sha256").update(data).digest("hex");',
    'crypto.subtle.encrypt({ name: "AES-GCM", iv: crypto.getRandomValues(new Uint8Array(12)) }, key, data);',
  ],
  invalid: [
    {
      code: 'import { createHash } from "node:crypto"; const algo = "md5"; const signature = createHash(algo);',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import { createHash } from "node:crypto"; const signature = createHash("md" + "5");',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import { createHash } from "node:crypto"; let alg = "sha1"; const signature = createHash(alg);',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import { createHash } from "node:crypto"; let alg; alg = "md5"; const signature = createHash(alg);',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import { createHash } from "node:crypto"; const signature = createHash(flag ? "md5" : "sha256");',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import * as crypto from "node:crypto"; const signature = Reflect.apply(crypto.createHash, null, ["sha" + "1"]);',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import * as crypto from "node:crypto"; const { pbkdf2Sync } = crypto; pbkdf2Sync(pw, salt, 100000, 32, "sha1");',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import { createSign } from "node:crypto"; createSign("RSA-SHA1");',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'const iv = new Uint8Array(12); crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);',
      errors: [{ messageId: "staticIv" }],
    },
  ],
});

// 9. no-tls-verify-off: const false, !1, 0, const no-op checkServerIdentity
tsTester.run("no-tls-verify-off (const-folded & !1 bypasses)", getRule("no-tls-verify-off"), {
  valid: ["const opts = { rejectUnauthorized: true };", 'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "1";'],
  invalid: [
    {
      code: "const off = false; const opts = { rejectUnauthorized: off };",
      errors: [{ messageId: "rejectUnauthorizedFalse" }],
    },
    {
      code: "const opts = { rejectUnauthorized: !1 };",
      errors: [{ messageId: "rejectUnauthorizedFalse" }],
    },
    {
      code: 'const zero = "0"; process.env.NODE_TLS_REJECT_UNAUTHORIZED = zero;',
      errors: [{ messageId: "tlsEnvDisabled" }],
    },
    {
      code: "const noop = () => undefined; const opts = { checkServerIdentity: noop };",
      errors: [{ messageId: "noopServerIdentity" }],
    },
  ],
});

// 10. disable-needs-reason: placeholder & repeat reasons
tsTester.run("disable-needs-reason (placeholder reasons)", getRule("disable-needs-reason"), {
  valid: ["// oxlint-disable-next-line no-console -- CLI startup banner writes to stdout\nconsole.log('hi');"],
  invalid: [
    {
      code: "// oxlint-disable-next-line no-console -- aaaaaa\nconsole.log('hi');",
      errors: [{ messageId: "missingReason" }],
    },
    {
      code: "// oxlint-disable-next-line no-console -- TODO: fix later\nconsole.log('hi');",
      errors: [{ messageId: "missingReason" }],
    },
  ],
});

// 11. env-only-in-config: node:process env, cloudflare:workers env, destructured process, c.env.*_SECRET
tsTester.run("env-only-in-config (import & Workers secret reads)", getRule("env-only-in-config"), {
  valid: ["const name = c.env.APP_NAME;", "const cfg = loadConfig();"],
  invalid: [
    {
      code: 'import { env } from "node:process"; import { z } from "zod"; const key = env.API_KEY; void z;',
      errors: [{ messageId: "envAccess" }],
    },
    {
      code: 'import proc from "node:process"; const key = proc.env.API_KEY;',
      errors: [{ messageId: "envAccess" }],
    },
    {
      code: 'const { env } = require("node:process"); const key = env.API_KEY;',
      errors: [{ messageId: "envAccess" }],
    },
    {
      code: 'import { env } from "cloudflare:workers"; const key = env.STRIPE_SECRET;',
      errors: [{ messageId: "envAccess" }],
    },
    {
      code: "const { env } = process; const key = env.DB_URL;",
      errors: [{ messageId: "envAccess" }],
    },
    {
      code: "function handler(c: Context) { return c.env.STRIPE_SECRET; }",
      errors: [{ messageId: "envAccess" }],
    },
  ],
});

// 12. no-sensitive-output: catch (e), String(e), request.headers, Console.log, HttpServerResponse.json, pagination tokens
tsTester.run("no-sensitive-output (catch binding, headers & pagination FPs)", getRule("no-sensitive-output"), {
  valid: [
    "function ok(c: Context, nextPageToken: string) { return c.json({ nextPageToken, cursorToken: nextPageToken }); }",
    "function ok(req: Request) { console.info({ method: req.method }); }",
  ],
  invalid: [
    {
      code: "try { run(); } catch (e) { c.json({ error: e.message }); }",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: "try { run(); } catch (e) { c.json({ error: String(e) }); }",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: "function h(req: Request) { console.log(req.headers); }",
      errors: [{ messageId: "wholeRequest" }],
    },
    {
      code: "function h(apiKey: string) { Console.log(apiKey); }",
      errors: [{ messageId: "sensitiveValue" }],
    },
    {
      code: "try { run(); } catch (e) { HttpServerResponse.json({ msg: e.message }); }",
      errors: [{ messageId: "errorResponse" }],
    },
  ],
});

// 13. drizzle-write-needs-where: .where(undefined), .where(null), const-held update builder
tsTester.run("drizzle-write-needs-where (nullish where & const builder)", getRule("drizzle-write-needs-where"), {
  valid: ["db.update(users).set({ name }).where(eq(users.id, id));"],
  invalid: [
    {
      code: "db.update(users).set({ name }).where(undefined);",
      errors: [{ messageId: "updateMissingWhere" }],
    },
    {
      code: "const cond = null; db.delete(users).where(cond);",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
    {
      code: "const q = db.update(users); q.set({ name });",
      errors: [{ messageId: "updateMissingWhere" }],
    },
  ],
});

// 14. drizzle-no-outer-db-in-tx: run/all/with & helper arg passing outer db
tsTester.run("drizzle-no-outer-db-in-tx (widened methods & helper arg)", getRule("drizzle-no-outer-db-in-tx"), {
  valid: ["db.transaction(async (tx) => { await insertAudit(tx, row); await tx.run(q); });"],
  invalid: [
    {
      code: "db.transaction(async (tx) => { await db.run(q); });",
      errors: [{ messageId: "outerDbInTx" }],
    },
    {
      code: "db.transaction(async (tx) => { await db.all(q); });",
      errors: [{ messageId: "outerDbInTx" }],
    },
    {
      code: "db.transaction(async (tx) => { await insertAudit(db, row); });",
      errors: [{ messageId: "outerDbInTx" }],
    },
    {
      code: "db.transaction(async (tx) => { await insertAudit({ db, row }); });",
      errors: [{ messageId: "outerDbInTx" }],
    },
  ],
});

// 15. require-select-columns: db.query.users.findMany / findFirst & bare .returning()
tsTester.run("require-select-columns (relational query API & bare returning)", getRule("require-select-columns"), {
  valid: [
    "db.query.users.findMany({ columns: { id: true, name: true } });",
    "db.insert(users).values(row).returning({ id: users.id });",
    // The caller gets the whole row, so another file decides which columns it needs.
    "export const create = (row) => db.insert(users).values(row).returning();",
    "export const list = () => db.query.users.findMany();",
  ],
  invalid: [
    ...[
      "db.insert(users).values(row).returning();",
      "db.update(users).set({ active: false }).where(eq(users.id, id)).returning();",
      "db.delete(users).where(eq(users.id, id)).returning();",
      "db.query.users.findMany();",
      "db.query.users.findFirst({ where: eq(users.id, id) });",
    ].map((code) => ({ code, errors: [{ messageId: "noColumns" }] })),
  ],
});

// 16. bounded-decompress: DecompressionStream, fflate, const empty opts
tsTester.run("bounded-decompress (web streams, fflate & const opts)", getRule("bounded-decompress"), {
  valid: [
    'import { gunzipSync } from "node:zlib"; const opts = { maxOutputLength: 1024 }; gunzipSync(buf, opts);',
    'stream.pipeThrough(new DecompressionStream("gzip")).pipeThrough(limitBytes(1024));',
    'import { gunzipSync } from "fflate"; gunzipSync(buf, { out: new Uint8Array(1024) });',
  ],
  invalid: [
    {
      code: 'import { gunzipSync } from "node:zlib"; const opts = {}; gunzipSync(buf, opts);',
      errors: [{ messageId: "unboundedDecompress" }],
    },
    {
      code: 'new Response(body.pipeThrough(new DecompressionStream("gzip"))).text();',
      errors: [{ messageId: "unboundedWebStream" }],
    },
    {
      code: 'import { gunzipSync } from "fflate"; gunzipSync(buf);',
      errors: [{ messageId: "unboundedFflate" }],
    },
  ],
});

// 17. require-fetch-deadline: const init object (FP fix + bypass close) & fetch alias
tsTester.run("require-fetch-deadline (const init & fetch alias)", getRule("require-fetch-deadline"), {
  valid: [
    "const init = { signal: AbortSignal.timeout(5000) }; fetch(url, init);",
    {
      code: 'const init = { signal: AbortSignal.timeout(5000), redirect: "manual" }; fetch(url, init);',
      options: [{ requireManualRedirect: true }],
    },
  ],
  invalid: [
    {
      code: 'const init = { method: "POST" }; fetch(url, init);',
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: "const f = fetch; f(url);",
      errors: [{ messageId: "missingSignal" }],
    },
  ],
});

// 18. fetch-body-consumed: direct (await fetch(u)).status & const HEAD init
tsTester.run("fetch-body-consumed (inline .status & const HEAD)", getRule("fetch-body-consumed"), {
  valid: ['const init = { method: "HEAD" }; const res = await fetch(u, init); res.status;'],
  invalid: [
    {
      code: "const s = (await fetch(u)).status;",
      errors: [{ messageId: "unread" }],
    },
  ],
});

// 19. Effect 4 checks: Metric.withAttributes, Redacted.wipeUnsafe / Schema.encodeSync(Schema.Redacted), try-holds-only-io, Effect.ignore & cursor loop
tsTester.run("safe-telemetry-keys (Effect 4 Metric.withAttributes)", getRule("safe-telemetry-keys"), {
  valid: ['Metric.withAttributes({ route: "/health" });'],
  invalid: [
    {
      code: "Metric.withAttributes({ user_id: id });",
      errors: [{ messageId: "highCardinalityKey" }],
    },
  ],
});

tsTester.run("no-redacted-value (Effect 4 wipeUnsafe & Schema encode)", getRule("no-redacted-value"), {
  valid: ['import { Redacted } from "effect"; Redacted.wipeUnsafe(secret);'],
  invalid: [
    {
      code: 'import { Schema } from "effect"; Schema.encodeSync(Schema.RedactedFromValue(Schema.String))(secret);',
      errors: [{ messageId: "reveal" }],
    },
  ],
});

tsTester.run("try-holds-only-io (Effect 4 Schema.decodeUnknownSync & alias)", getRule("try-holds-only-io"), {
  valid: [
    'import { Effect as E } from "effect"; E.tryPromise({ try: () => fetch(u), catch: (c) => new NetError({ c }) });',
  ],
  invalid: [
    {
      code: 'import { Effect as E } from "effect"; E.tryPromise({ try: async () => Schema.decodeUnknownSync(User)(await res.json()), catch: (c) => new NetError({ c }) });',
      errors: [{ messageId: "parsedInTry" }],
    },
  ],
});

tsTester.run("effect-error-channel (Effect.ignore, DB promise & cursor pagination)", getRule("effect-error-channel"), {
  valid: [
    'import { Effect } from "effect"; export const prog = Effect.gen(function* () { let cursor: string | undefined = "a"; while (cursor !== undefined) { const page = yield* fetchPage(cursor); cursor = page.next; } });',
    // `ignore` is the written way to say that a failure here doesn't matter.
    'import { Effect } from "effect"; export const prog = Effect.ignore(eff);',
    'import { Effect } from "effect"; export const prog = eff.pipe(Effect.ignore);',
    'import { Effect } from "effect"; it.effect("runs effect natively", () => Effect.succeed(1));',
    'import { Effect } from "effect"; it.live("runs live effect", () => Effect.gen(function* () { return 1; }));',
  ],
  invalid: [
    {
      // It hides defects too: a bug in `eff` leaves no trace.
      code: 'import { Effect } from "effect"; export const prog = eff.pipe(Effect.ignoreCause);',
      errors: [{ messageId: "swallowedError" }],
    },
    {
      code: 'import { Effect } from "effect"; export const prog = Effect.promise(() => db.select().from(users));',
      errors: [{ messageId: "rejectingPromise" }],
    },
  ],
});

// 20. Resolver extensions: inline createRequire, Reflect.apply, .call, .bind, single-assigned let, concat
tsTester.run("no-shell-exec (inline createRequire, Reflect.apply, call/bind & let)", getRule("no-shell-exec"), {
  valid: ['import { spawn } from "node:child_process"; let bin = "git"; bin = "ls"; spawn(bin, ["-la"]);'],
  invalid: [
    {
      code: 'import { createRequire } from "node:module"; createRequire(import.meta.url)("node:child_process").exec(cmd);',
      errors: [{ messageId: "noExec" }],
    },
    {
      code: 'import * as cp from "node:child_process"; Reflect.apply(cp.execSync, null, [cmd]);',
      errors: [{ messageId: "noExec" }],
    },
    {
      code: 'import * as cp from "node:child_process"; cp.execSync.call(null, cmd);',
      errors: [{ messageId: "noExec" }],
    },
    {
      code: 'import * as cp from "node:child_process"; const run = cp.exec.bind(null); run(cmd);',
      errors: [{ messageId: "noExec" }],
    },
    {
      code: 'import { spawn } from "node:child_process"; let sh = "s" + "h"; const flag = "-" + "c"; spawn(sh, [flag, cmd]);',
      errors: [{ messageId: "noDynamicShell" }],
    },
  ],
});
