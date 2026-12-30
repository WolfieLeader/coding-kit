import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");

/** One report of `messageId` for each piece of code. */
const reported = (messageId: string, codes: readonly string[]) =>
  codes.map((code) => ({ code, errors: [{ messageId }] }));

const nodeCrypto = (names: string, code: string): string => `import { ${names} } from "node:crypto"; ${code}`;
const jose = (code: string): string => `import { createRemoteJWKSet, decodeJwt, jwtVerify } from "jose"; ${code}`;

const open = 'const decipher = createDecipheriv("aes-256-gcm", key, iv);';

tester.run("no-dropped-check (a cipher that never says whether the text was changed)", getRule("no-dropped-check"), {
  invalid: reported("unfinished", [
    nodeCrypto("createDecipheriv", `${open} decipher.setAuthTag(tag); return decipher.update(text, "base64", "utf8");`),
    nodeCrypto(
      "createDecipheriv",
      'const read = (text) => { const d = createDecipheriv("aes-128-gcm", key, iv); d.setAuthTag(tag); const out = d.update(text); return out.toString("utf8"); };',
    ),
    nodeCrypto(
      "createDecipheriv",
      'const out = createDecipheriv("aes-256-gcm", key, iv).setAuthTag(tag).update(text);',
    ),
    nodeCrypto(
      "createDecipheriv",
      'const d = createDecipheriv("chacha20-poly1305", key, iv, { authTagLength: 16 }).setAuthTag(tag); show(d.update(text));',
    ),
    nodeCrypto("createDecipheriv", 'let d; d = createDecipheriv("aes-256-gcm", key, iv); show(d!.update(text));'),
    nodeCrypto(
      "createDecipheriv",
      'const ALGORITHM = "aes-256-gcm"; show(createDecipheriv(ALGORITHM, key, iv).update(text));',
    ),
    'import crypto from "node:crypto"; const d = crypto.createDecipheriv("aes-256-gcm", key, iv); show(d.update(text));',
    'const { createDecipheriv } = require("crypto"); const d = createDecipheriv("id-aes256-GCM", key, iv); show(d.update(text));',
  ]),
  valid: [
    nodeCrypto(
      "createDecipheriv",
      `${open} decipher.setAuthTag(tag); show(decipher.update(text, "hex", "utf8") + decipher.final("utf8"));`,
    ),
    nodeCrypto("createDecipheriv", `${open} const parts = [decipher.update(text)]; parts.push(decipher.final());`),
    // Another function can end it.
    nodeCrypto("createDecipheriv", `${open} decipher.setAuthTag(tag); return finish(decipher, decipher.update(text));`),
    nodeCrypto("createDecipheriv", `${open} decipher.update(head); return decipher;`),
    // A stream ends the cipher itself, and gives an error on a changed text.
    nodeCrypto("createDecipheriv", `${open} decipher.setAuthTag(tag); await pipeline(source, decipher, target);`),
    nodeCrypto("createDecipheriv", `${open} source.pipe(decipher).pipe(target);`),
    nodeCrypto("createDecipheriv", `${open} decipher.write(text); decipher.end();`),
    nodeCrypto(
      "createDecipheriv",
      "this.decipher = createDecipheriv('aes-256-gcm', key, iv); this.decipher.update(text);",
    ),
    // Nothing was read with it.
    nodeCrypto("createDecipheriv", `${open} decipher.setAuthTag(tag);`),
    // This mode has no tag to check, and `algorithm` can be any.
    nodeCrypto("createDecipheriv", 'const d = createDecipheriv("aes-256-ctr", key, iv); show(d.update(text));'),
    nodeCrypto("createDecipheriv", "const d = createDecipheriv(algorithm, key, iv); show(d.update(text));"),
    'import { createDecipheriv } from "./cipher.ts"; const d = createDecipheriv("aes-256-gcm", key, iv); show(d.update(text));',
    nodeCrypto("createCipheriv", 'const c = createCipheriv("aes-256-gcm", key, iv); show(c.update(text));'),
  ],
});

tester.run("require-token-checks (a real signature, from anyone)", getRule("require-token-checks"), {
  invalid: reported("unbound", [
    jose("const { payload } = await jwtVerify(token, key);"),
    jose("const { payload } = await jwtVerify(token, key, {});"),
    jose('const { payload } = await jwtVerify(token, key, { requiredClaims: ["exp"], clockTolerance: 5 });'),
    jose("const options = { clockTolerance: 5 }; const { payload } = await jwtVerify(token, key, options);"),
    'import * as jose from "jose"; const { payload } = await jose.jwtVerify(token, key);',
    // The provider signs tokens for other apps with the same keys.
    jose('const { payload } = await jwtVerify(token, createRemoteJWKSet(url), { algorithms: ["RS256"] });'),
    jose(
      'const jwks = createRemoteJWKSet(url); const { payload } = await jwtVerify(token, jwks, { algorithms: ["RS256"] });',
    ),
    // A reset link that this app signed would open a session.
    `import { jwtVerify, SignJWT } from "jose"; const session = (id) => new SignJWT({ id }).setProtectedHeader(HEADER).setExpirationTime("1h").sign(key); const reset = (id) => new SignJWT({ id }).setProtectedHeader(HEADER).setExpirationTime("1h").sign(key); const { payload } = await jwtVerify(token, key);`,
    // `sub` says who the token is about, and not who made it.
    jose("const { payload } = await jwtVerify(token, key); if (payload.sub !== user.id) return deny();"),
    // What a comment says, no code does.
    jose("// Another service calls new SignJWT(claims).\nconst { payload } = await jwtVerify(token, key);"),
    jose("/* new SignJWT */ const { payload } = await jwtVerify(token, key);"),
    // The type of something else, and a type that nobody compares.
    jose('const { payload } = await jwtVerify(token, key); if (event.type !== "message") return;'),
    jose("const { payload } = await jwtVerify(token, key); return { type: payload.type };"),
    jose(
      "const Claims = z.object({ iss: z.string() }); const claims = Claims.parse((await jwtVerify(token, key)).payload);",
    ),
    // Every app of the provider can have an `access` token.
    jose(
      'const { payload } = await jwtVerify(token, createRemoteJWKSet(url)); if (payload.type !== "access") return deny();',
    ),
    ...[
      "class Auth { jwks = createRemoteJWKSet(url); read(token) { return jwtVerify(token, this.jwks, RS256); } }",
      "class Auth { #jwks = createRemoteJWKSet(url); read(token) { return jwtVerify(token, this.#jwks, RS256); } }",
      "class Auth { constructor(url) { this.jwks = createRemoteJWKSet(url); } read(token) { return jwtVerify(token, this.jwks, RS256); } }",
      "class Auth { get jwks() { return createRemoteJWKSet(url); } read(token) { return jwtVerify(token, this.jwks, RS256); } }",
      "class Auth { get jwks() { this.kept ??= createRemoteJWKSet(url); return this.kept; } read(token) { return jwtVerify(token, this.jwks, RS256); } }",
      "class Auth { getKeys() { return createRemoteJWKSet(url); } read(token) { return jwtVerify(token, this.getKeys(), RS256); } }",
      "let kept; function getKeys() { kept ??= createRemoteJWKSet(url); return kept; } const read = (token) => jwtVerify(token, getKeys(), RS256);",
      "const auth = { get jwks() { return createRemoteJWKSet(url); } }; const read = (token) => jwtVerify(token, auth.jwks, RS256);",
      "const auth = { jwks: createRemoteJWKSet(url) }; const read = (token) => jwtVerify(token, auth.jwks, RS256);",
    ].map((code) => jose(`const RS256 = { algorithms: ["RS256"] }; ${code}`)),
  ]),
  valid: [
    jose("await jwtVerify(token, key, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['RS256'] });"),
    jose("await jwtVerify(token, key, { issuer: ISSUER });"),
    jose("await jwtVerify(token, createRemoteJWKSet(url), { audience: clientId });"),
    // The app's own key: only this app signs with it.
    jose('await jwtVerify(token, key, { algorithms: ["HS256"] });'),
    // The file makes these tokens itself, and no other kind.
    `import { jwtVerify, SignJWT } from "jose"; const make = (id) => new SignJWT({ id }).setProtectedHeader(HEADER).setExpirationTime("1h").sign(key); const read = (token) => jwtVerify(token, key);`,
    // Another part of the code can name them.
    jose("await jwtVerify(token, key, options);"),
    jose("await jwtVerify(token, key, { ...defaults, clockTolerance: 5 });"),
    jose("const options = {}; options.issuer = ISSUER; await jwtVerify(token, key, options);"),
    // Compared by hand.
    jose("const { payload } = await jwtVerify(token, key); if (payload.iss !== ISSUER) return deny();"),
    jose("const { payload: { aud } } = await jwtVerify(token, key); if (aud !== AUDIENCE) return deny();"),
    // One kind of token is no other: a reset link opens no session.
    jose('const { payload } = await jwtVerify(token, key); if (payload.type !== "access") return deny();'),
    jose('const { payload } = await jwtVerify(token, key); if ("access" !== payload["type"]) return deny();'),
    jose(
      'const { payload } = await jwtVerify(token, key); const { type } = payload; if (type !== "access") return deny();',
    ),
    jose('const { payload: { purpose } } = await jwtVerify(token, key); if (purpose !== "reset") return deny();'),
    jose('const claims = (await jwtVerify(token, key)).payload; if (claims.token_use !== "access") return deny();'),
    // The schema compares it.
    ...[
      'const Claims = z.object({ iss: z.literal("https://auth.example.com"), sub: z.string() }); const read = async (token) => Claims.parse((await jwtVerify(token, key)).payload);',
      "const Claims = z.object({ iss: z.literal(ISSUER) }); const read = async (token) => { const { payload } = await jwtVerify(token, createRemoteJWKSet(url)); return Claims.safeParse(payload); };",
      'const Claims = z.object({ type: z.literal("access") }); const read = async (token) => Claims.parse((await jwtVerify(token, key)).payload);',
      "const Claims = v.object({ aud: v.literal(AUDIENCE) }); const read = async (token) => v.parse(Claims, (await jwtVerify(token, key)).payload);",
    ].map((code) => jose(code)),
    // The app's own keys, wherever they are kept.
    jose(
      'class Auth { keys = importKey(secret); read(token) { return jwtVerify(token, this.keys, { algorithms: ["HS256"] }); } }',
    ),
    jose(
      "class Auth { jwks = createRemoteJWKSet(url); read(token) { return jwtVerify(token, this.jwks, { issuer: ISSUER }); } }",
    ),
    // Reads which key to check with.
    'import { decodeProtectedHeader, jwtVerify } from "jose"; const { kid } = decodeProtectedHeader(token); await jwtVerify(token, keys.get(kid), { issuer: ISSUER });',
    jose("const { iss } = decodeJwt(token); await jwtVerify(token, keyOf(iss));"),
    'import { jwtVerify } from "./tokens.ts"; await jwtVerify(token, key);',
  ],
});

tester.run("require-token-checks (a check that only a comment has)", getRule("require-token-checks"), {
  invalid: [
    ...reported("openCallback", [
      '// TODO: compare the state.\nbody.set("grant_type", "authorization_code");',
      '/* no code_verifier yet */ const body = new URLSearchParams({ grant_type: "authorization_code", code });',
    ]),
    ...reported("unverified", [
      jose("// The page keeps it in window.name, and not in localStorage.token.\nconst { sub } = decodeJwt(token);"),
    ]),
  ],
  valid: [
    'if (state !== kept) return deny(); body.set("grant_type", "authorization_code");',
    jose("const { sub } = decodeJwt(localStorage.token);"),
  ],
});

tester.run("safe-redirect (a Location among the headers of an answer)", getRule("safe-redirect"), {
  invalid: reported("unsafeRedirect", [
    'app.get("/go", (c) => { const next = c.req.query("next"); return c.body(null, 302, { Location: next }); });',
    'app.get("/go", (c) => c.newResponse(null, 302, { Location: c.req.query("next") ?? "/" }));',
    'app.get("/go", (c) => c.newResponse(null, 307, { location: c.req.query("next") }));',
    'app.get("/go", (c) => c.text("Moved", 303, { "LOCATION": c.req.query("next") }));',
    'app.get("/go", (c) => { const headers = { Location: c.req.query("next") }; return c.body(null, 302, headers); });',
    'app.get("/go", (ctx) => ctx.body(null, status, { Location: ctx.req.query("next") }));',
  ]),
  valid: [
    'app.get("/go", (c) => c.body(null, 302, { Location: "/home" }));',
    'app.get("/go", (c) => c.body(null, 302, { Location: `/orders/${c.req.param("id")}` }));',
    'app.get("/go", (c) => { const next = c.req.query("next"); if (!ALLOWED.has(next)) return c.notFound(); return c.body(null, 302, { Location: next }); });',
    // Not a redirect: a 201 says where the new record is, and no browser goes there.
    'app.post("/orders", (c) => c.body(null, 201, { Location: c.req.query("next") }));',
    'app.get("/go", (c) => c.body(null, 302, { "X-Next": c.req.query("next") }));',
    'app.get("/go", (c) => c.body(null, 302, headers));',
    'app.get("/go", (c) => c.body(null, 302));',
    "sheet.text(label, 302, { Location: next });",
  ],
});

const hono = (code: string): string => `import { Hono } from "hono"; const app = new Hono(); ${code}`;
const files = (code: string): string =>
  `import { Hono } from "hono"; import { serveStatic } from "@hono/node-server/serve-static"; const app = new Hono(); ${code}`;

/** A Hono step that sends `value` as the allowed origin, with credentials. */
const cors = (value: string, before = ""): string =>
  `app.use(async (c, next) => { ${before} c.header("Access-Control-Allow-Origin", ${value}); c.header("Access-Control-Allow-Credentials", "true"); await next(); });`;
/** The same on `node:http`, with both headers between `open` and `close`. */
const node = (value: string, before = "", open = "", close = ""): string =>
  `createServer((req, res) => { ${before} ${open} res.setHeader("Access-Control-Allow-Origin", ${value}); res.setHeader("Access-Control-Allow-Credentials", "true"); ${close} });`;

tester.run("hono-security-and-rpc (CORS headers written by hand)", getRule("hono-security-and-rpc"), {
  invalid: reported("echoedCorsOrigin", [
    hono(
      'app.use(async (c, next) => { c.header("Access-Control-Allow-Origin", c.req.header("Origin")); c.header("Access-Control-Allow-Credentials", "true"); await next(); });',
    ),
    hono(
      'app.use(async (c, next) => { const origin = c.req.header("origin") ?? "*"; await next(); c.res.headers.set("access-control-allow-credentials", "true"); c.res.headers.set("access-control-allow-origin", origin); });',
    ),
    // That there is an origin says nothing about whose it is.
    hono(
      'app.use(async (c, next) => { const origin = c.req.header("Origin"); if (origin) { c.header("Access-Control-Allow-Origin", origin); c.header("Access-Control-Allow-Credentials", "true"); } await next(); });',
    ),
    'export const corsOf = (request) => ({ "Access-Control-Allow-Origin": request.headers.get("Origin") ?? "", "Access-Control-Allow-Credentials": "true" });',
    'createServer((req, res) => { res.setHeader("Access-Control-Allow-Origin", req.headers.origin); res.setHeader("Access-Control-Allow-Credentials", true); });',
    'createServer((req, res) => { res.setHeader("Access-Control-Allow-Origin", req.headers["origin"] || "*"); res.setHeader("Access-Control-Allow-Credentials", "true"); });',
    hono(cors('c.req.raw.headers.get("Origin")')),
    hono(cors("origin", 'const origin = c.req.raw.headers.get("Origin");')),
    hono(cors('origin ? origin : "*"', 'const origin = c.req.header("Origin");')),
    hono(cors('origin === undefined ? "*" : origin', 'const origin = c.req.header("Origin");')),
    hono(cors("allowed", 'const origin = c.req.header("Origin"); const allowed = origin ? origin : "*";')),
    ...[
      "const { origin } = req.headers;",
      "const { origin: sent } = req.headers; const origin = sent;",
      'const { origin = "*" } = req.headers;',
      "const { headers: { origin } } = req;",
      "const { headers } = req; const { origin } = headers;",
      // Each of them asks whether there is one.
      "const { origin } = req.headers; if (!origin) return;",
      "const { origin } = req.headers; if (origin === undefined || origin.length === 0) return;",
      'const { origin } = req.headers; if (typeof origin !== "string") return;',
      // One refused site leaves every other one.
      'const { origin } = req.headers; if (origin === "https://evil.example") return;',
      // It asks, and goes on.
      "const { origin } = req.headers; if (!ALLOWED.has(origin)) console.warn(origin);",
      "const { origin } = req.headers; if (!ALLOWED.has(req.url)) return;",
      // This `origin` is a part of something else.
      "const { origin } = req.headers; if (isOpen(settings.origin)) return;",
      "const { origin } = req.headers; if (!isOpen({ origin: 1 })) return;",
      'const { origin } = req.headers; switch (req.method) { case "GET": break; default: return; }',
    ].map((before) => node("origin", before)),
    node(
      "origin",
      "const { origin } = req.headers;",
      'switch (origin) { case "https://a.example": break; default: ',
      "}",
    ),
  ]),
  valid: [
    hono(
      'app.use(async (c, next) => { const origin = c.req.header("Origin"); if (ALLOWED.has(origin)) { c.header("Access-Control-Allow-Origin", origin); c.header("Access-Control-Allow-Credentials", "true"); } await next(); });',
    ),
    hono(
      'app.use(async (c, next) => { const origin = c.req.header("Origin"); if (!ALLOWED.includes(origin)) return next(); c.header("Access-Control-Allow-Origin", origin); c.header("Access-Control-Allow-Credentials", "true"); await next(); });',
    ),
    'const allowed = (request) => { const origin = request.headers.get("origin"); return LIST.includes(origin) ? origin : null; }; export const corsOf = (request) => ({ "Access-Control-Allow-Origin": allowed(request), "Access-Control-Allow-Credentials": "true" });',
    // Any question about the text of it is a list, or a pattern.
    ...[
      "if (!ALLOWED.some((site) => site === origin)) return;",
      "if (!ALLOWED.find((site) => site === origin)) return;",
      "if (ALLOWED.indexOf(origin) === -1) return;",
      "if (ALLOWED.indexOf(origin) < 0) return;",
      "if (!/^https:\\/\\/[a-z]+\\.example\\.com$/.test(origin)) return;",
      'if (!origin.endsWith(".example.com")) return;',
      'if (!origin || !new URL(origin).hostname.endsWith(".example.com")) return;',
      "if (!(origin in SITES)) return;",
      "if (!SITES[origin]) return;",
      "if (!isTrusted(origin)) return;",
      "const isKnown = ALLOWED.some((site) => origin.startsWith(site)); if (!isKnown) return;",
      'if (origin !== "https://app.example.com") return;',
      'switch (origin) { case "https://a.example": case "https://b.example": break; default: return; }',
      "assertAllowed(origin);",
    ].map((check) => node("origin", `const origin = req.headers.origin; ${check}`)),
    ...[
      ["if (ALLOWED.some((site) => site === origin)) {", "}"],
      ["for (const site of ALLOWED) if (site === origin) {", "}"],
      ['switch (origin) { case "https://a.example": case "https://b.example":', "}"],
      ["if (origin === undefined || ALLOWED.some((site) => site === origin)) {", "}"],
    ].map(([open = "", close]) => node("origin", "const origin = req.headers.origin;", open, close)),
    hono(cors('ALLOWED.some((site) => site === origin) ? origin : ""', 'const origin = c.req.header("Origin");')),
    hono(cors('PATTERN.test(c.req.raw.headers.get("Origin")) ? c.req.raw.headers.get("Origin") : ""')),
    // Every site can read what is open, and only a listed one what is not.
    'createServer((req, res) => { const { origin } = req.headers; res.setHeader("Access-Control-Allow-Origin", origin); if (ALLOWED.some((site) => site === origin)) res.setHeader("Access-Control-Allow-Credentials", "true"); });',
    // The origin of something else.
    node("origin", "const { origin } = settings;"),
    node("headers.origin", 'const headers = { origin: "https://app.example.com" };'),
    node('cache.get("origin")'),
    // Without credentials it shows what anyone can load anyway.
    'createServer((req, res) => { res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*"); });',
    'createServer((req, res) => { res.setHeader("Access-Control-Allow-Origin", req.headers.origin); res.setHeader("Access-Control-Allow-Credentials", "false"); });',
    'createServer((req, res) => { res.setHeader("Access-Control-Allow-Origin", "https://app.example.com"); res.setHeader("Access-Control-Allow-Credentials", "true"); });',
    // Two handlers: only one of them sends credentials.
    'const open = (req, res) => { res.setHeader("Access-Control-Allow-Origin", req.headers.origin); }; const own = (req, res) => { res.setHeader("Access-Control-Allow-Credentials", "true"); };',
  ],
});

tester.run("hono-security-and-rpc (every file of the project)", getRule("hono-security-and-rpc"), {
  invalid: [
    // Its import is an old one too.
    {
      code: 'import { serveStatic } from "hono/bun"; app.use("/*", serveStatic({ root: "./" }));',
      errors: [{ messageId: "legacyAdapterImport" }, { messageId: "servesProject" }],
    },
    ...reported("servesProject", [
      files('app.use(serveStatic({ root: "." }));'),
      files('app.use("*", serveStatic({ root: "./" }));'),
      files('app.get("/*", serveStatic({ root: "" }));'),
      files("app.use(serveStatic({}));"),
      files("app.use(serveStatic());"),
      files('const ROOT = "."; const assets = serveStatic({ root: ROOT }); app.use("/*", assets);'),
      files('app.get("/:file", serveStatic({ root: ".." }));'),
      // The rewrite takes away the folder that kept it in one place.
      files(
        'app.use("/static/*", serveStatic({ root: "./", rewriteRequestPath: (path) => path.replace(/^\\/static/, "") }));',
      ),
      'import { serveStatic } from "@hono/bun"; app.use("/*", serveStatic({ root: "./" }));',
    ]),
  ],
  valid: [
    files('app.use("/*", serveStatic({ root: "./public" }));'),
    files('app.use("/*", serveStatic({ root: publicRoot }));'),
    // Hono's own example: the route keeps it in `./static`.
    files('app.use("/static/*", serveStatic({ root: "./" }));'),
    files(
      'app.use("/static/*", serveStatic({ root: "./", rewriteRequestPath: (path) => path.replace(/^\\/static/, "/statics") }));',
    ),
    files('app.get("/*", serveStatic({ root: "./", rewriteRequestPath: (path) => `/public${path}` }));'),
    files('app.get("/favicon.ico", serveStatic({ path: "./favicon.ico" }));'),
    files('app.get("*", serveStatic({ root: ".", path: "./dist/index.html" }));'),
    files("app.use(serveStatic({ ...options }));"),
    files("app.use(serveStatic(options));"),
    // Workers read from the uploaded assets, and have no project around them.
    'import { serveStatic } from "@hono/cloudflare-workers"; app.use("/*", serveStatic({ root: "./" }));',
    'import { serveStatic } from "./files.ts"; app.use(serveStatic({ root: "." }));',
  ],
});

const serialize = (code: string): string => `import { serialize } from "cookie"; ${code}`;

tester.run(
  "require-secure-cookie-flags (flags that come from somewhere else)",
  getRule("require-secure-cookie-flags"),
  {
    invalid: reported("missingFlags", [
      'const base = { path: "/" }; setCookie(c, "session", id, { ...base });',
      'const base = { httpOnly: true, path: "/" }; setCookie(c, "session", id, { ...base, maxAge: 3600 });',
      'const path = { path: "/" }; const base = { ...path, httpOnly: true, secure: true }; setCookie(c, "session", id, { ...base });',
      'const base = { httpOnly: true, secure: false, sameSite: "Lax" }; setCookie(c, "session", id, { ...base });',
      'import { serialize } from "cookie"; c.header("Set-Cookie", serialize("session", id));',
      'import { serialize } from "hono/utils/cookie"; c.header("Set-Cookie", serialize("session", id, { httpOnly: true }));',
      serialize('c.header("Set-Cookie", serialize("session", id, { path: "/", secure: true }));'),
      'import { serialize as write } from "cookie"; c.header("Set-Cookie", write("session", id, { path: "/" }));',
      'const { serialize } = require("cookie"); c.header("Set-Cookie", serialize("session", id, { path: "/" }));',
      'import cookie from "cookie"; c.header("Set-Cookie", cookie.serialize("session", id, { path: "/" }));',
      'import * as cookie from "cookie"; res.setHeader("Set-Cookie", [cookie.serialize("session", id, { path: "/" })]);',
      'import { generateCookie } from "hono/cookie"; const value = generateCookie("session", id, { path: "/" }); c.header("Set-Cookie", value);',
      serialize('return new Response(null, { headers: { "Set-Cookie": serialize("session", id, { path: "/" }) } });'),
      'import { stringifySetCookie } from "cookie"; c.header("Set-Cookie", stringifySetCookie({ name: "session", value: id }));',
      // It is copied from here, and stays as it is.
      'const base = { path: "/" }; const all = Object.assign({}, base); setCookie(c, "session", id, { ...base });',
      'const base = { path: "/" }; Object.freeze(base); setCookie(c, "session", id, { ...base });',
      'const base = { path: "/" }; log(base); setCookie(c, "session", id, base);',
    ]),
    valid: [
      'const base = { httpOnly: true, secure: true, sameSite: "Lax" }; setCookie(c, "session", id, { ...base, maxAge: 3600 });',
      'const base = { path: "/" }; setCookie(c, "session", id, { ...base, httpOnly: true, secure: true, sameSite: "Lax" });',
      // The last one counts.
      'const base = { httpOnly: true, secure: false, sameSite: "Lax" }; setCookie(c, "session", id, { ...base, secure: true });',
      // What is in these, only another file or the running app knows.
      'import { base } from "./cookies.ts"; setCookie(c, "session", id, { ...base });',
      'setCookie(c, "session", id, { path: "/", ...(isProd ? strict : loose) });',
      'const base = { path: "/" }; base.httpOnly = true; setCookie(c, "session", id, { ...base });',
      'const base = { path: "/", ...given }; setCookie(c, "session", id, { ...base });',
      'const base = { path: "/" }; Object.assign(base, flags); setCookie(c, "session", id, { ...base });',
      'const base = { path: "/" }; Object.assign(base, flags); setCookie(c, "session", id, base);',
      'const base = { path: "/" }; base.httpOnly = true; base.secure = true; base.sameSite = "Lax"; setCookie(c, "session", id, base);',
      'const base = { path: "/" }; Object.defineProperty(base, "httpOnly", FLAG); setCookie(c, "session", id, { ...base });',
      'const base = { path: "/" }; merge(base, flags); setCookie(c, "session", id, { ...base });',
      serialize('c.header("Set-Cookie", serialize("session", id, { httpOnly: true, secure: true, sameSite: "Lax" }));'),
      serialize('c.header("Set-Cookie", serialize("session", id, options));'),
      serialize('c.header("Set-Cookie", serialize("session", "", { maxAge: 0 }));'),
      serialize('c.header("Set-Cookie", serialize("theme", theme));'),
      // Another library's own cookie, which has its flags in it, and a helper that sets them.
      'import { lucia } from "./auth.ts"; c.header("Set-Cookie", lucia.createSessionCookie(id).serialize());',
      'c.header("Set-Cookie", lucia.createSessionCookie(session.id).serialize());',
      'import { Cookies } from "effect/http"; res.setHeader("Set-Cookie", Cookies.serializeCookie(cookie));',
      'import { serialize } from "./cookies.ts"; c.header("Set-Cookie", serialize("session", id));',
      'import { serializeCookie } from "../lib/cookies.ts"; c.header("Set-Cookie", serializeCookie("session", id, { path: "/" }));',
      'const serialize = (name, value) => `${name}=${value}; HttpOnly; Secure; SameSite=Lax`; c.header("Set-Cookie", serialize("session", id));',
      serialize('c.header("X-Text", serialize("session", id));'),
      'c.header("Set-Cookie", makeCookie("session", id));',
    ],
  },
);

tester.run("no-weak-crypto (a signature without HMAC)", getRule("no-weak-crypto"), {
  invalid: reported("keyedHash", [
    nodeCrypto("createHash", 'const signature = createHash("sha256").update(secret + body).digest("hex");'),
    nodeCrypto("createHash", 'const sum = createHash("sha256").update(secret).update(body).digest("hex");'),
    nodeCrypto(
      "createHash",
      'const sign = (text) => createHash("sha512").update(`${process.env.WEBHOOK_SECRET}${text}`).digest("hex");',
    ),
    nodeCrypto("createHash", 'const mac = createHash("sha256").update(Buffer.concat([signingKey, bytes])).digest();'),
    nodeCrypto(
      "createHash",
      'const data = secret + JSON.stringify(payload); const sum = createHash("sha256").update(data).digest("hex");',
    ),
    nodeCrypto("hash", 'const signature = hash("sha256", secret + orderId);'),
    "const signature = sha256(secret + body);",
    'import { sha256 } from "js-sha256"; if (sha256(body + webhookSecret) !== sent) return deny();',
    nodeCrypto(
      "createHash",
      'const sha256 = (text) => createHash("sha256").update(text).digest("hex"); const signature = sha256(secret + body);',
    ),
    'const signature = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret + body));',
    'const signature = new Bun.CryptoHasher("sha256").update(secret + body).digest("hex");',
    nodeCrypto(
      "createHash",
      'const signature = createHash(isNew ? "sha3-256" : "sha256").update(secret + body).digest();',
    ),
  ]),
  valid: [
    nodeCrypto("createHmac", 'const signature = createHmac("sha256", secret).update(body).digest("hex");'),
    // To store a secret, or to find it again.
    nodeCrypto("createHash", 'const stored = createHash("sha256").update(secret).digest("hex");'),
    nodeCrypto("createHash", 'const stored = createHash("sha256").update(salt + apiKey).digest("hex");'),
    nodeCrypto("createHash", 'const stored = createHash("sha256").update(token + serverSecret).digest("hex");'),
    // A key made from a key, for one use.
    nodeCrypto("createHash", 'const signingKey = createHash("sha256").update(secret + "cookies").digest();'),
    nodeCrypto(
      "createHash",
      'const cacheKey = createHash("sha256").update(`${userId}:${clientSecret}`).digest("hex");',
    ),
    nodeCrypto("createHash", 'const etag = createHash("sha256").update(head + body).digest("hex");'),
    "const signature = sha256(body);",
    "const signature = sha256(head + body);",
    // Nobody can add to a SHA-3: it keeps part of its state to itself.
    nodeCrypto("createHash", 'const signature = createHash("sha3-256").update(secret + body).digest("hex");'),
    nodeCrypto("createHash", 'const signature = createHash("SHA3-512").update(secret).update(body).digest("hex");'),
    nodeCrypto("hash", 'const signature = hash("sha3-256", secret + body);'),
    'const signature = new Bun.CryptoHasher("sha3-256").update(secret + body).digest("hex");',
    'const signature = await crypto.subtle.digest("SHA3-256", new TextEncoder().encode(secret + body));',
  ],
});

tester.run("no-weak-crypto (a salt written in the code)", getRule("no-weak-crypto"), {
  invalid: reported("fixedSalt", [
    nodeCrypto("scrypt", 'scrypt(password, "salt", 64, save);'),
    nodeCrypto("scryptSync", 'const SALT = "orders-v1"; const hash = scryptSync(password, SALT, 64);'),
    nodeCrypto(
      "scryptSync",
      'export function hashPassword(input) { return scryptSync(input, "salt", 64).toString("hex"); }',
    ),
    nodeCrypto("pbkdf2Sync", 'pbkdf2Sync(password, Buffer.from("orders"), 600000, 32, "sha256");'),
    nodeCrypto("pbkdf2", 'pbkdf2(password, new Uint8Array(16), 600000, 32, "sha256", save);'),
    nodeCrypto(
      "argon2Sync",
      'argon2Sync("argon2id", { message: password, nonce: "0123456789abcdef", parallelism: 1, tagLength: 64, memory: 65536, passes: 3 });',
    ),
    'import argon2 from "argon2"; const hash = await argon2.hash(password, { salt: Buffer.from("0123456789abcdef") });',
    nodeCrypto("scryptSync", 'const { password } = await c.req.json(); const hash = scryptSync(password, "salt", 64);'),
    'import { hash } from "@node-rs/argon2"; const made = await hash(password, { salt: new TextEncoder().encode("0123456789abcdef") });',
    'const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]); const key = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode("orders"), iterations: 600000, hash: "SHA-256" }, base, 256);',
    'const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]); const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: new Uint8Array(16), iterations: 600000, hash: "SHA-256" }, base, aes, false, ["encrypt"]);',
  ]),
  valid: [
    nodeCrypto("scrypt", "scrypt(password, salt, 64, save);"),
    nodeCrypto("randomBytes, scryptSync", "const salt = randomBytes(16); const hash = scryptSync(password, salt, 64);"),
    nodeCrypto(
      "scryptSync",
      'const salt = Buffer.from(user.salt, "hex"); const hash = scryptSync(password, salt, 64);',
    ),
    nodeCrypto(
      "scryptSync",
      "const salt = new Uint8Array(16); crypto.getRandomValues(salt); const hash = scryptSync(password, salt, 64);",
    ),
    // One long random key of the app: nobody can try them all, with or without a salt.
    nodeCrypto("scryptSync", 'const key = scryptSync(process.env.APP_KEY ?? "", "salt", 32);'),
    nodeCrypto(
      "scryptSync",
      'const { ENCRYPTION_PASSWORD } = process.env; const key = scryptSync(ENCRYPTION_PASSWORD, "salt", 32);',
    ),
    nodeCrypto(
      "scryptSync",
      'const { ENCRYPTION_PASSWORD: password = "" } = process.env; const key = scryptSync(password, "salt", 32);',
    ),
    'import argon2 from "argon2"; const hash = await argon2.hash(password);',
    'import argon2 from "argon2"; const hash = await argon2.hash(password, { salt });',
    // A code for ten minutes, that both sides stretch in the same way.
    nodeCrypto("pbkdf2Sync", 'const codeKey = pbkdf2Sync(code, "pairing|code", 100000, 32, "sha256");'),
    // HKDF may have a fixed salt, or none: RFC 5869, 3.1.
    'const key = await crypto.subtle.deriveBits({ name: "HKDF", salt: new Uint8Array(32), info, hash: "SHA-256" }, base, 256);',
    'import { hash } from "./hash.ts"; hash(password, { salt: "a" });',
  ],
});

tester.run("no-weak-crypto (a token that is too short)", getRule("no-weak-crypto"), {
  invalid: [
    ...reported("shortRandom", [
      nodeCrypto("randomBytes", 'const token = randomBytes(8).toString("hex");'),
      nodeCrypto("randomBytes", 'export function createResetToken() { return randomBytes(4).toString("base64url"); }'),
      nodeCrypto("randomBytes", 'const makeSecret = () => randomBytes(10).toString("hex");'),
      nodeCrypto("randomBytes", 'const LENGTH = 8; const sessionId = `s_${randomBytes(LENGTH).toString("hex")}`;'),
      nodeCrypto("randomBytes", 'await save({ apiKey: "key_" + randomBytes(12).toString("hex") });'),
      nodeCrypto("randomBytes", 'user.resetToken = randomBytes(8).toString("hex");'),
      nodeCrypto("randomBytes", 'const unlockToken = randomBytes(8).toString("hex");'),
      nodeCrypto("randomBytes", 'const syncSecret = randomBytes(8).toString("hex");'),
      nodeCrypto("randomBytes", "const secret = Buffer.from(randomBytes(8));"),
      "const token = crypto.getRandomValues(new Uint8Array(8)).toHex();",
    ]),
    {
      code: 'import crypto from "node:crypto"; const csrfToken = crypto.randomBytes(8).toString("hex");',
      errors: [{ messageId: "shortRandom", data: { bytes: "8" } }],
    },
  ],
  valid: [
    nodeCrypto("randomBytes", 'const token = randomBytes(16).toString("hex");'),
    nodeCrypto("randomBytes", 'const token = randomBytes(length).toString("hex");'),
    // They open nothing.
    nodeCrypto("randomBytes", 'const requestId = randomBytes(8).toString("hex");'),
    nodeCrypto("randomBytes", "const iv = randomBytes(12);"),
    nodeCrypto("randomBytes", 'const nextPageToken = randomBytes(8).toString("hex");'),
    nodeCrypto("randomBytes", 'const file = `${name}.${randomBytes(4).toString("hex")}.tmp`;'),
    nodeCrypto("randomBytes", 'const tokenId = randomBytes(8).toString("hex");'),
    // They tell two workers apart.
    nodeCrypto("randomBytes", 'const lockToken = randomBytes(8).toString("hex");'),
    nodeCrypto("randomBytes", 'const syncToken = randomBytes(8).toString("hex");'),
    nodeCrypto("randomBytes", 'await redis.set(key, { lease_token: randomBytes(8).toString("hex") });'),
    // Part of a longer text, or what another function takes for its own use.
    nodeCrypto("randomBytes", "const token = seal(secret, randomBytes(12));"),
    nodeCrypto("randomBytes", 'const password = randomBytes(12).toString("hex");'),
    nodeCrypto("randomBytes", "send({ type: PING, token: randomBytes(8) });"),
    nodeCrypto("randomBytes", 'const token = `${randomUUID()}.${randomBytes(4).toString("hex")}`;'),
    // The token of a test opens nothing.
    {
      code: nodeCrypto("randomBytes", 'const token = randomBytes(8).toString("hex");'),
      filename: "src/session.test.ts",
    },
  ],
});

tester.run("no-tls-verify-off (a branch that turns the check off)", getRule("no-tls-verify-off"), {
  invalid: [
    ...reported("rejectUnauthorizedFalse", [
      "const options = { rejectUnauthorized: isDev ? false : true };",
      "const options = { rejectUnauthorized: isProd ? true : false };",
      "const options = { rejectUnauthorized: isProd ? true : isStaging ? 0 : true };",
      "const check = isProd ? true : !1; const options = { rejectUnauthorized: check };",
      "const options = { rejectUnauthorized: strict ?? false };",
      "const options = { rejectUnauthorized: strict || false };",
      "agent.options.rejectUnauthorized = isDev ? false : true;",
      "const options = { rejectUnauthorized: !isDev };",
      'const options = { rejectUnauthorized: process.env.NODE_ENV === "production" };',
      'const options = { rejectUnauthorized: process.env.NODE_ENV !== "development" };',
      'const options = { rejectUnauthorized: NODE_ENV == "production" };',
      'const isProd = process.env.NODE_ENV === "production"; const options = { rejectUnauthorized: isProd };',
      'const options = { rejectUnauthorized: isProd && process.env.STAGE !== "test" };',
      "agent.options.rejectUnauthorized = !insecure;",
    ]),
    ...reported("tlsEnvDisabled", ['process.env.NODE_TLS_REJECT_UNAUTHORIZED = isDev ? "0" : "1";']),
  ],
  valid: [
    "const options = { rejectUnauthorized: isDev ? true : true };",
    "const options = { rejectUnauthorized: true ? true : false };",
    "const options = { rejectUnauthorized: strict };",
    "const options = { rejectUnauthorized: strict ?? true };",
    "const options = isDev ? { ca } : { rejectUnauthorized: true };",
    // The question that is asked, and not the answer.
    "const options = { rejectUnauthorized: isDev === false ? true : strict };",
    // Always on.
    "const options = { rejectUnauthorized: !false };",
    "const options = { rejectUnauthorized: !!strict };",
    "const options = { rejectUnauthorized: !isDev || true };",
    'const options = isDev ? {} : { rejectUnauthorized: true, servername: host === "a" ? a : b };',
  ],
});

const vite = (define: string, before = ""): string =>
  `import { defineConfig, loadEnv } from "vite"; ${before} export default defineConfig({ define: ${define} });`;

tester.run("no-public-env-secret (a secret that Vite writes into the page)", getRule("no-public-env-secret"), {
  invalid: [
    ...reported("inlinedSecret", [
      vite("{ __API_SECRET__: JSON.stringify(process.env.API_SECRET) }"),
      vite('{ "process.env.API_SECRET": JSON.stringify(process.env["API_SECRET"] ?? "") }'),
      vite('{ __KEY__: `"${process.env.DB_PASSWORD}"` }'),
      vite("{ __KEY__: JSON.stringify(env.STRIPE_SECRET_KEY) }", 'const env = loadEnv("production", ".", "");'),
      vite("{ __KEY__: JSON.stringify(secret) }", "const secret = process.env.API_SECRET;"),
      vite("{ __CONFIG__: JSON.stringify({ url: process.env.API_URL, key: process.env.PRIVATE_KEY }) }"),
      vite("defines", "const defines = { __KEY__: JSON.stringify(process.env.API_SECRET) };"),
      vite("{ __KEY__: JSON.stringify(process.env.API_SECRET.trim()) }"),
      // Every secret at once.
      vite('{ "process.env": process.env }'),
      vite('{ "process.env": JSON.stringify(process.env) }'),
      vite('{ "process.env": loadEnv(mode, process.cwd(), "") }'),
      vite('{ "process.env": env }', 'const env = loadEnv(mode, process.cwd(), "");'),
      vite("{ __ENV__: JSON.stringify(env) }", "const env = loadEnv(mode, process.cwd(), ['VITE_', '']);"),
      vite('{ "process.env": { ...env, MODE: mode } }', 'const PREFIX = ""; const env = loadEnv(mode, ".", PREFIX);'),
      vite(
        "{ ENV: all }",
        "const all = Object.entries(process.env).reduce((all, [name, value]) => ({ ...all, [name]: value }), {});",
      ),
      vite("{ __KEY__: JSON.stringify(SECRET_KEY) }", 'const { SECRET_KEY } = loadEnv(mode, process.cwd(), "");'),
      vite("{ __KEY__: JSON.stringify(key) }", 'const { SECRET_KEY: key = "" } = loadEnv(mode, process.cwd(), "");'),
      vite("{ __KEY__: JSON.stringify(API_SECRET) }", "const { API_SECRET } = process.env;"),
      vite('{ __KEY__: JSON.stringify({ ...process.env, ...loadEnv(mode, ".", "") }.API_SECRET) }'),
      vite("{ __KEY__: JSON.stringify(env.API_SECRET) }", 'const env = { ...process.env, ...loadEnv(mode, ".", "") };'),
      vite("{ __KEY__: JSON.stringify(env.API_SECRET) }", 'const env = { API_SECRET: "", ...process.env };'),
      vite("{ __KEY__: JSON.stringify(env.API_SECRET) }", 'const env = loadEnv(mode, ".", "API_");'),
      vite("{ __KEY__: JSON.stringify(env.API_SECRET) }", 'const env = loadEnv(mode, ".", prefix);'),
      'import { defineConfig } from "vitest/config"; export default defineConfig({ define: { __KEY__: JSON.stringify(process.env.API_SECRET) } });',
      'import { defineConfig } from "astro/config"; export default defineConfig({ vite: { define: { __KEY__: JSON.stringify(process.env.API_SECRET) } } });',
    ]),
    {
      code: "export default { define: { __KEY__: JSON.stringify(process.env.API_SECRET) } };",
      filename: "vite.config.ts",
      errors: [{ messageId: "inlinedSecret", data: { name: "API_SECRET", place: "Vite's `define`" } }],
    },
    // One report, for its prefix.
    { code: vite("{ __KEY__: JSON.stringify(process.env.VITE_API_SECRET) }"), errors: [{ messageId: "publicSecret" }] },
  ],
  valid: [
    vite("{ __VERSION__: JSON.stringify(process.env.npm_package_version) }"),
    vite("{ __URL__: JSON.stringify(process.env.RESET_PASSWORD_URL) }"),
    // Whether there is one, and not which.
    vite("{ __HAS_SECRET__: JSON.stringify(Boolean(process.env.API_SECRET)) }"),
    vite("{ __HAS_SECRET__: !!process.env.API_SECRET }"),
    vite("{ __HAS_SECRET__: process.env.API_SECRET !== undefined }"),
    vite('{ __MODE__: process.env.API_SECRET ? "live" : "demo" }'),
    vite('{ "process.env.API_SECRET": JSON.stringify("") }'),
    // Vite gives only the names that start with `VITE_`, which the page has anyway.
    vite('{ "process.env": loadEnv(mode, process.cwd()) }'),
    vite('{ "process.env": env }', 'const env = loadEnv(mode, process.cwd(), "VITE_");'),
    vite('{ "process.env": env }', 'const env = loadEnv(mode, process.cwd(), ["VITE_", "PUBLIC_"]);'),
    vite('{ "process.env": env }', "const env = loadEnv(mode, process.cwd(), prefix);"),
    vite("{ __KEY__: JSON.stringify(env.API_SECRET) }", "const env = loadEnv(mode, process.cwd());"),
    vite("{ __URL__: JSON.stringify(API_URL) }", 'const { API_URL } = loadEnv(mode, process.cwd(), "");'),
    vite("{ __URL__: JSON.stringify(env.VITE_API_URL) }", 'const env = loadEnv(mode, process.cwd(), "");'),
    vite("{ __KEY__: JSON.stringify(API_SECRET) }", "const { API_SECRET } = settings;"),
    vite('{ __EMPTY__: { API_SECRET: "" } }', "const { API_SECRET } = process.env;"),
    vite("{ __KEY__: JSON.stringify(env.API_SECRET) }", 'const env = { ...process.env, API_SECRET: "" };'),
    // Some of them, by a list or a pattern.
    vite(
      "{ __ENV__: Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('APP_'))) }",
      'const env = loadEnv(mode, process.cwd(), "");',
    ),
    vite(
      "{ __ENV__: Object.entries(env).reduce((all, [name, value]) => (name.startsWith('APP_') ? { ...all, [name]: value } : all), {}) }",
      'const env = loadEnv(mode, process.cwd(), "");',
    ),
    vite("{ __NAMES__: JSON.stringify(Object.keys(env)) }", 'const env = loadEnv(mode, process.cwd(), "");'),
    // Only the server reads it.
    'import { defineConfig } from "vite"; const secret = process.env.API_SECRET; export default defineConfig({ server: { headers: { authorization: secret } } });',
    // Another tool's `define`: this one builds a server.
    'import { defineConfig } from "tsdown"; export default defineConfig({ define: { KEY: JSON.stringify(process.env.API_SECRET) } });',
    "const schema = { define: { key: process.env.API_SECRET } };",
  ],
});
