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

tsTester.run("no-sensitive-output (error text by another way)", getRule("no-sensitive-output"), {
  valid: [
    'try { run(); } catch (error) { const code = error instanceof AppError ? error.message : "unknown"; c.json({ code }, 400); }',
    'load().catch((e) => { logger.error({ err: e }, "failed"); return c.json({ error: "failed" }, 500); });',
    "const message = order.message; c.json({ message });",
    'const message = "gone"; c.json({ message }, 404);',
    "items.map((e) => c.json({ text: e.message }));",
  ],
  invalid: [
    'try { run(); } catch (error) { const message = error instanceof Error ? error.message : "unknown"; c.json({ message }, 500); }',
    "try { run(); } catch (e) { const text = String(e); c.text(text, 500); }",
    "try { run(); } catch (e) { const text = `failed: ${e.message}`; c.text(text, 500); }",
    "load().catch((e) => c.json({ error: (e as Error).message }, 500));",
    "load().catch((e: unknown) => { return c.text(String(e), 500); });",
    "app.onError((e, c) => c.json({ error: e.message }, 500));",
  ].map((code) => ({ code, errors: [{ messageId: "errorResponse" }] })),
});

tsTester.run("no-sensitive-output (whole headers and named loggers)", getRule("no-sensitive-output"), {
  valid: [
    'logger.info({ agent: c.req.header("user-agent") }, "request");',
    'logger.info({ agent: Object.fromEntries(agents) }, "request");',
    'c.get("logger").info({ userId }, "signed in");',
    'c.get("cache").info({ token });',
    'const fields = { userId }; logger.info(fields, "signed in");',
    'const log = logger.child({ module: "auth" });',
  ],
  invalid: [
    ...[
      'logger.info({ headers: c.req.header() }, "request");',
      'logger.info({ headers: Object.fromEntries(c.req.raw.headers) }, "request");',
      'logger.info({ headers: Object.fromEntries(request.headers.entries()) }, "request");',
      'logger.info({ request: c.req.raw }, "request");',
    ].map((code) => ({ code, errors: [{ messageId: "wholeRequest" }] })),
    ...[
      'c.get("logger").info({ password }, "signed in");',
      'c.var.logger.info({ password }, "signed in");',
      'const fields = { password }; logger.info(fields, "signed in");',
      "const log = logger.child({ token });",
    ].map((code) => ({ code, errors: [{ messageId: "sensitiveValue" }] })),
  ],
});

tsTester.run("drizzle-write-needs-where (a condition that may be missing)", getRule("drizzle-write-needs-where"), {
  valid: [
    "async function stop(db, where: SQL) { await db.update(users).set(row).where(where); }",
    "async function stop(db, where?: SQL) { if (where === undefined) return; await db.update(users).set(row).where(where); }",
    "async function stop(db, id) { let where: SQL; if (id) { where = eq(users.id, id); } else { where = eq(users.id, me); } await db.delete(users).where(where); }",
  ],
  invalid: [
    "async function stop(db, f) { let where: SQL | undefined; if (f.id) where = eq(users.id, f.id); await db.update(users).set(row).where(where); }",
    "async function stop(db, where?: SQL) { await db.delete(users).where(where); }",
    "async function stop(db, where: SQL | undefined) { await db.delete(users).where(where); }",
  ].map((code) => ({
    code,
    errors: [{ messageId: code.includes("delete") ? "deleteMissingWhere" : "updateMissingWhere" }],
  })),
});

tsTester.run(
  "require-secure-cookie-flags (a session that page scripts can read)",
  getRule("require-secure-cookie-flags"),
  {
    valid: [
      'setCookie(c, "csrf_token", token, { httpOnly: false, secure: true, sameSite: "Lax" });',
      'setCookie(c, "XSRF-TOKEN", token, { httpOnly: false, secure: true, sameSite: "Lax" });',
      'const NAME = "__Host-csrf"; setCookie(c, NAME, token, { httpOnly: false, secure: true, sameSite: "Strict" });',
      // Page scripts read these on purpose.
      'setCookie(c, "theme", theme, { httpOnly: false, secure: true, sameSite: "Lax" });',
    ],
    invalid: [
      'setCookie(c, "session", id, { httpOnly: false, secure: true, sameSite: "Lax" });',
      'setCookie(c, "__Host-sid", id, { httpOnly: false, secure: true, sameSite: "Lax" });',
      'const NAME = "refresh_token"; setCookie(c, NAME, id, { httpOnly: false, secure: true, sameSite: "Lax" });',
      'res.cookie("auth-token", id, { httpOnly: false, secure: true, sameSite: "Lax" });',
    ].map((code) => ({ code, errors: [{ messageId: "missingFlags" }] })),
  },
);

tsTester.run("no-raw-sql-sinks (one quote escaped, and a joined list)", getRule("no-raw-sql-sinks"), {
  valid: [
    "db.query(`SELECT id FROM t WHERE name = '${name.replaceAll(\"'\", \"''\")}'`);",
    "db.query(`SELECT id FROM t WHERE name = '${name.replace(/'/g, \"''\")}'`);",
    'db.query(["SELECT id FROM t", "WHERE id = $1"].join(" "), [id]);',
  ],
  invalid: [
    "db.query(`SELECT id FROM t WHERE name = '${name.replace(\"'\", \"''\")}'`);",
    "db.query(`SELECT id FROM t WHERE name = '${name.replace(/'/, \"''\")}'`);",
    'db.query(["SELECT id FROM t", `WHERE name = \'${name}\'`].join(" "));',
  ].map((code) => ({ code, errors: [{ messageId: "interpolatedSql" }] })),
});

tsTester.run("no-weak-crypto (one random nonce for every message)", getRule("no-weak-crypto"), {
  valid: [
    'import crypto from "node:crypto"; function seal(text) { const iv = crypto.randomBytes(12); return crypto.createCipheriv("aes-256-gcm", key, iv); }',
    // A script that runs once.
    'import crypto from "node:crypto"; const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);',
  ],
  invalid: [
    'import crypto from "node:crypto"; const iv = crypto.randomBytes(12); export function seal(text) { return crypto.createCipheriv("aes-256-gcm", key, iv); }',
    'import { createCipheriv, randomBytes } from "node:crypto"; const iv = randomBytes(12); export const seal = () => createCipheriv("aes-256-gcm", key, iv);',
    "const iv = crypto.getRandomValues(new Uint8Array(12)); export const seal = (key, data) => crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);",
  ].map((code) => ({ code, errors: [{ messageId: "staticIv" }] })),
});

tsTester.run("drizzle-no-outer-db-in-tx (a helper that opens the transaction)", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    "withRetries(async (tx) => { await tx.insert(users).values(row); });",
    // A payment, not a transaction of the database.
    "await Promise.all(payments.map((tx) => db.insert(payments).values({ hash: tx.hash })));",
    "onConfirmed(async (tx) => { await db.insert(payments).values({ hash: tx.hash }); });",
    // The handle is made from the transaction.
    "withClient(async (tx) => { const db = drizzle(tx); await tx.execute(lock); await db.insert(users).values(row); });",
    "withRetries(async (tx) => { await tx.insert(users).values(row); await bind(db, tx).add(row); });",
  ],
  invalid: [
    "withRetries(async (tx) => { await tx.insert(users).values(row); await db.insert(audit).values(row); });",
    "inTransaction(db, async (trx) => { await trx.update(users).set(row).where(mine); await db.select().from(users); });",
    "class Store { add(row) { return this.withTx(async (tx) => { await tx.insert(users).values(row); await this.db.insert(audit).values(row); }); } }",
    "withRetries(async (tx) => { await tx.insert(users).values(row); await addAudit(db, row); });",
  ].map((code) => ({ code, errors: [{ messageId: "outerDbInTx" }] })),
});

const SHELL = 'import { execSync, spawnSync } from "node:child_process";';
tsTester.run("no-shell-exec (what another syntax calls safe)", getRule("no-shell-exec"), {
  valid: [
    `${SHELL} export const kill = (id: string) => execSync(\`kill -9 \${Number(id)}\`);`,
    `${SHELL} export const show = (isShort: boolean) => { const flag = isShort ? "--short" : ""; return execSync(\`git rev-parse \${flag} HEAD\`); };`,
  ],
  invalid: [
    // Each of these leaves `;` and `$(` as they are.
    "export const run = (file: string) => { if (!isRelativePath(file)) return; execSync(`git log -- ${file}`); };",
    'export const run = (word: string) => execSync(`grep ${word.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")} notes.txt`);',
    "export const run = (word: string) => execSync(`grep ${escapeRegExp(word)} notes.txt`);",
    "export const run = (name: string) => execSync(`dropdb ${db.quoteIdent(name)}`);",
    "export const run = (name: string) => execSync(`git show ${name.valueOf()}`);",
    "const DIR = process.env.DIR; export const run = () => execSync(`ls ${DIR}`);",
    "const make = (name: string) => `git show ${escapeId(name)}`; export const run = (name: string) => execSync(make(name));",
    'export const run = (job: string) => { if (jobs.has(job)) spawnSync("sh", ["-c", job]); };',
    'export const run = (job: Job) => { if (jobs.has(job.name)) spawnSync("sh", ["-c", job.name]); };',
  ].map((code) => ({
    code: `${SHELL} ${code}`,
    errors: [{ messageId: code.includes("spawnSync") ? "noDynamicShell" : "noExec" }],
  })),
});

tsTester.run("no-raw-sql-sinks (what another syntax calls safe)", getRule("no-raw-sql-sinks"), {
  valid: [
    ...[
      "escapeLiteral",
      "escapeId",
      "quoteIdent",
      "quote_literal",
      "client.escapeIdentifier",
      "mysql.escape",
      "sqlEscape",
      "quoteTableName",
      "escapeSingleQuotes",
      "escapeSqliteString",
      "escapePgLiteral",
      "escapePostgresIdentifier",
      "escapeStringForSql",
      "mysql_real_escape_string",
      "escapeForSql",
      "quoteAsPgIdentifier",
      "escapeSQLite",
      "quotePostgreSQL",
    ].map(
      (escape) => `export const f = (name: string) => sql.raw(\`SELECT id FROM a WHERE b = '\${${escape}(name)}'\`);`,
    ),
    "import { quoteLiteral } from '@acme/global-db'; export const f = (name: string) => sql.raw(`name = ${quoteLiteral(name)}`);",
    "export const f = (name: string) => sql.raw(`name = '${name.replace(/'/g, \"''\")}'`);",
    // It writes a quote as `\\x27`.
    "export const f = (name: string) => sql.raw(`name ~ '${RegExp.escape(name)}'`);",
    "export const f = (name: string) => sql.raw(`name = '${name.replaceAll(\"'\", \"''\")}'`);",
  ],
  invalid: [
    // Each of these leaves `'` as it is.
    "export const f = (name: string) => sql.raw(`name ~ '${escapeRegExp(name)}'`);",
    "export const f = (name: string) => sql.raw(`name ~ '${_.escapeRegExp(name)}'`);",
    "export const f = (name: string) => sql.raw(`name ~ '${escapeStringRegexp(name)}'`);",
    "export const f = (name: string) => sql.raw(`name ~ '${regexEscape(name)}'`);",
    "export const f = (name: string) => sql.raw(`name = '${shellQuote(name)}'`);",
    ...[
      "escapeLike",
      "escapeGlob",
      "escapeMarkdown",
      "escapeCsv",
      "escapeBash",
      "unescape",
      "unquote",
      "CSS.escape",
      "escapeDoubleQuotes",
      "doubleQuote",
      "quoteFor",
      "quotesFor",
      "escapeAs",
    ].map((escape) => `export const f = (name: string) => sql.raw(\`name = '\${${escape}(name)}'\`);`),
    ...["./cssUtils", "./globUtils", "./globs", "./lib/urls", "urlencode", "postcss-utils", "./HTMLEscape"].map(
      (from) =>
        `import { escape } from '${from}'; export const f = (name: string) => sql.raw(\`name = '\${escape(name)}'\`);`,
    ),
    "import escape from 'escape-string-regexp'; export const f = (name: string) => sql.raw(`name ~ '${escape(name)}'`);",
    "import { quote } from 'shell-quote'; export const f = (name: string) => sql.raw(`name = '${quote([name])}'`);",
    "export const f = (name: string) => sql.raw(`name = '${name.replaceAll(\"x\", \"''\")}'`);",
    // Nobody can see what these replace.
    "export const f = (name: string, from: string, to: string) => sql.raw(`name = '${name.replaceAll(from, to)}'`);",
    "const BAD = ';'; export const f = (name: string) => sql.raw(`name = '${name.replaceAll(BAD, '')}'`);",
    "export const f = (name: string) => sql.raw(`name ~ '${name.replace(/[.*+?^${}()|[\\]\\\\]/g, \"\\\\$&\")}'`);",
  ].map((code) => ({ code, errors: 1 })),
});

tsTester.run("bounded-decompress (a check of the type says nothing about the size)", getRule("bounded-decompress"), {
  valid: [],
  invalid: [
    {
      code: 'import { gunzipSync } from "node:zlib"; export const unpack = (body: Buffer) => { if (!isAllowedType(body)) return; return gunzipSync(body); };',
      errors: [{ messageId: "unboundedDecompress" }],
    },
  ],
});

tsTester.run("no-weak-crypto (a nonce that is filled once)", getRule("no-weak-crypto"), {
  valid: [
    'import { createCipheriv } from "node:crypto"; export function seal(text) { const iv = new Uint8Array(12); crypto.getRandomValues(iv); return createCipheriv("aes-256-gcm", key, iv).update(text); }',
    'import { createCipheriv } from "node:crypto"; export function seal(text) { const iv = new Uint8Array(12); crypto.getRandomValues(iv); return withKey((key) => createCipheriv("aes-256-gcm", key, iv).update(text)); }',
    // The shared array gets new bytes for every message.
    'import { createCipheriv } from "node:crypto"; const iv = new Uint8Array(12); export function seal(text) { crypto.getRandomValues(iv); return createCipheriv("aes-256-gcm", key, iv).update(text); }',
  ],
  invalid: [
    'import { createCipheriv } from "node:crypto"; const iv = new Uint8Array(12); crypto.getRandomValues(iv); export function seal(text) { return createCipheriv("aes-256-gcm", key, iv).update(text); }',
    'import { createCipheriv, randomFillSync } from "node:crypto"; const iv = Buffer.alloc(12); export function start() { randomFillSync(iv); } export function seal(text) { return createCipheriv("aes-256-gcm", key, iv).update(text); }',
  ].map((code) => ({ code, errors: [{ messageId: "staticIv" }] })),
});

tsTester.run("no-raw-sql-sinks (an allow list that the caller sends)", getRule("no-raw-sql-sinks"), {
  valid: [
    'app.get("/", async (c) => { const sort = c.req.query("sort"); if (!COLUMNS.includes(sort)) return; await pool.query(`SELECT id FROM users ORDER BY ${sort}`); });',
    // The list holds what it is asked about, so each of the two leads to the other.
    "const seen = new Set<string>(); export const find = (sort: string) => { if (!seen.has(sort)) return; seen.add(sort); return pool.query(`SELECT id FROM users ORDER BY ${sort}`); };",
    "export const find = (columns: string[], sort: string) => { if (!columns.includes(sort)) return; return pool.query(`SELECT id FROM users ORDER BY ${sort}`); };",
  ],
  invalid: [
    'app.get("/", async (c) => { const fields = c.req.query("fields").split(","); const sort = c.req.query("sort"); if (!fields.includes(sort)) return; await pool.query(`SELECT id FROM users ORDER BY ${sort}`); });',
    'app.get("/", async (c) => { const sort = c.req.query("sort"); if (!new Set(c.req.queries("f")).has(sort)) return; await pool.query(`SELECT id FROM users ORDER BY ${sort}`); });',
    'app.get("/", async (c) => { const sort = c.req.query("sort").valueOf(); await pool.query(`SELECT id FROM users ORDER BY ${sort}`); });',
  ].map((code) => ({ code, errors: [{ messageId: "interpolatedSql" }] })),
});

tsTester.run(
  "no-shell-exec (a value that comes in later, or that a schema let through by a name)",
  getRule("no-shell-exec"),
  {
    valid: [
      `${SHELL} export const run = () => { let ref; ({ ref } = { ref: "HEAD" }); return execSync(\`git show \${ref}\`); };`,
      `${SHELL} export const run = () => { let cmd; for (cmd of ["git status", "git log"]) execSync(cmd); };`,
    ],
    invalid: [
      "export const run = async () => { let ref = 'HEAD'; ({ ref } = await request.json()); execSync(`git show ${ref}`); };",
      "export const run = async () => { let ref = 'HEAD'; ({ from: { ref = 'x' } } = await request.json()); execSync(`git show ${ref}`); };",
      "export const run = () => { let ref = 'HEAD'; [ref] = process.argv.slice(2); execSync(`git show ${ref}`); };",
      "export const run = (list: string[]) => { let cmd = 'ls'; for (cmd of list) execSync(cmd); };",
      'import { z } from "zod"; const S = z.object({ n: z.string().refine((x) => isSafePath(x)) }); export const run = async (r: Request) => { const p = S.parse(await r.json()); execSync(`git log ${p.n}`); };',
    ].map((code) => ({ code: `${SHELL} ${code}`, errors: [{ messageId: "noExec" }] })),
  },
);

tsTester.run("bounded-decompress (a schema that checks by a name)", getRule("bounded-decompress"), {
  valid: [],
  invalid: [
    {
      code: 'import { gunzipSync } from "node:zlib"; import { z } from "zod"; const S = z.object({ data: z.string().refine((v) => isAllowed(v)) }); export const unpack = (body: unknown) => gunzipSync(Buffer.from(S.parse(body).data, "base64"));',
      errors: [{ messageId: "unboundedDecompress" }],
    },
  ],
});

const OPTIONAL =
  "import { eq, type SQL } from 'drizzle-orm'; export async function wipe(f) { let where: SQL | undefined;";
tsTester.run(
  "drizzle-write-needs-where (a condition that is taken away, or that nothing asked for)",
  getRule("drizzle-write-needs-where"),
  {
    valid: [
      "where = eq(users.id, f.id); for (const x of f.list) where = and(where, eq(users.team, x)); await db.delete(users).where(where);",
      "for (const x of f.list) { where = eq(users.id, x); await db.delete(users).where(where); where = undefined; }",
      "switch (f.by) { case 'id': where = eq(users.id, f.id); break; default: throw new Error(); } await db.delete(users).where(where);",
      "where = eq(users.id, f.id); assert.ok(where); await db.delete(users).where(where);",
      ...[
        "assert(where)",
        "assert(where !== undefined)",
        "assert(where != null)",
        "assert(where !== undefined && f.sure)",
        "assert(Boolean(where))",
        "assert(typeof where !== 'undefined')",
        "assert(where instanceof SQL)",
        "assert.ok(where)",
        "assertDefined(where)",
        "assertIsDefined(where)",
        "assertNotNull(where)",
        "assertOk(where)",
      ].map((check) => `if (f.id) where = eq(users.id, f.id); ${check}; await db.delete(users).where(where);`),
      // The `break` leaves the inner loop.
      "if (f.x) { const ids = []; for (const x of f.list) { if (ids.length > 9) break; ids.push(x); } where = inArray(users.id, ids); } else { where = eq(users.id, 2); } await db.delete(users).where(where);",
      "switch (f.by) { case 'id': switch (f.q) { case 1: log(f); break; } where = eq(users.id, f.id); break; default: throw new Error(); } await db.delete(users).where(where);",
      "where = eq(users.id, f.id); ({ where: extra } = f); await db.delete(users).where(where);",
      "where = eq(users.id, f.id); if (f.go) { await db.delete(users).where(where); where = undefined; }",
      "where = eq(users.id, f.id); if (f.all) { where = undefined; log(where); } else { await db.delete(users).where(where); }",
      "where = eq(users.id, f.id); try { await db.delete(users).where(where); where = undefined; } catch { log(f); }",
      "switch (f.by) { case 'none': where = undefined; break; case 'id': where = eq(users.id, f.id); await db.delete(users).where(where); }",
      `${Array.from({ length: 30 }, (_, i) => `let w${i}: SQL | undefined; if (f.a${i}) w${i} = ${i === 0 ? "eq(users.id, 1)" : `w${i - 1}`}; else w${i} = eq(users.id, 2);`).join(" ")} await db.delete(users).where(w29);`,
    ].map((code) => `${OPTIONAL} ${code} }`),
    invalid: [
      "where = eq(users.id, f.id); for (const x of f.list) { await db.delete(users).where(where); where = undefined; }",
      "switch (f.by) { case 'id': if (f.q) break; where = eq(users.id, f.id); break; default: throw new Error(); } await db.delete(users).where(where);",
      "switch (f.by) { case 'id': { if (f.q) break; where = eq(users.id, f.id); break; } default: throw new Error(); } await db.delete(users).where(where);",
      "where = eq(users.id, f.id); ({ where } = f); await db.delete(users).where(where);",
      "where = eq(users.id, f.id); ({ filter: where } = f); await db.delete(users).where(where);",
      "function reset() { where = undefined; } where = eq(users.id, f.id); reset(); await db.delete(users).where(where);",
      ...[
        "try { if (f.all) where = undefined; await go(); } catch { await db.delete(users).where(where); }",
        "try { where = undefined; go(); } finally { await db.delete(users).where(where); }",
        "switch (f.by) { case 'all': where = undefined; await db.delete(users).where(where); }",
        "switch (f.by) { case 'all': where = undefined; case 'some': await db.delete(users).where(where); }",
        "f.all && ((where = undefined), await db.delete(users).where(where));",
      ].map((code) => `where = eq(users.id, f.id); ${code}`),
      "let other: SQL | undefined; where = and(where, other); await db.delete(users).where(where);",
      "let other: SQL | undefined; for (const x of f.list) { where = other; other = where; } await db.delete(users).where(where);",
      // 30 optional filters, and still nothing that is always there.
      `${Array.from({ length: 30 }, (_, i) => `if (f.a${i}) where = and(where, eq(users.id, f.a${i}));`).join(" ")} await db.delete(users).where(where);`,
      ...[
        "assert(!where)",
        "assert(where === undefined)",
        "assert(f || where)",
        "assert(where !== null)",
        "assertType(where)",
        "assert(typeof where === 'undefined')",
      ].map((check) => `if (f.id) where = eq(users.id, f.id); ${check}; await db.delete(users).where(where);`),
      // The first of these filters may be missing, and so the last one.
      `let w0: SQL | undefined; if (f.a) w0 = eq(users.id, 0); ${Array.from({ length: 7 }, (_, i) => `let w${i + 1}: SQL | undefined; if (f.a${i}) w${i + 1} = eq(users.id, ${i}); else w${i + 1} = w${i};`).join(" ")} await db.delete(users).where(w7);`,
    ].map((code) => ({ code: `${OPTIONAL} ${code} }`, errors: [{ messageId: "deleteMissingWhere" }] })),
  },
);

const NONCE = 'import { createCipheriv, randomFill, randomFillSync } from "node:crypto";';
const SEAL = 'return createCipheriv("aes-256-gcm", key, iv).update(text);';
tsTester.run("no-weak-crypto (a nonce that is made and filled for each message)", getRule("no-weak-crypto"), {
  valid: [
    `${NONCE} export async function seal(text) { const iv = Buffer.alloc(12); await new Promise((done) => randomFill(iv, done)); ${SEAL} }`,
    `${NONCE} export function seal(text) { const iv = Buffer.alloc(12); const fill = () => randomFillSync(iv); fill(); ${SEAL} }`,
  ],
  invalid: [
    {
      code: `${NONCE} export function makeSeal() { const iv = Buffer.alloc(12); const fill = () => randomFillSync(iv); fill(); return (text) => { ${SEAL} }; }`,
      errors: 1,
    },
  ],
});
