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
    // Reads which key to check with.
    'import { decodeProtectedHeader, jwtVerify } from "jose"; const { kid } = decodeProtectedHeader(token); await jwtVerify(token, keys.get(kid), { issuer: ISSUER });',
    jose("const { iss } = decodeJwt(token); await jwtVerify(token, keyOf(iss));"),
    'import { jwtVerify } from "./tokens.ts"; await jwtVerify(token, key);',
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
  ]),
  valid: [
    hono(
      'app.use(async (c, next) => { const origin = c.req.header("Origin"); if (ALLOWED.has(origin)) { c.header("Access-Control-Allow-Origin", origin); c.header("Access-Control-Allow-Credentials", "true"); } await next(); });',
    ),
    hono(
      'app.use(async (c, next) => { const origin = c.req.header("Origin"); if (!ALLOWED.includes(origin)) return next(); c.header("Access-Control-Allow-Origin", origin); c.header("Access-Control-Allow-Credentials", "true"); await next(); });',
    ),
    'const allowed = (request) => { const origin = request.headers.get("origin"); return LIST.includes(origin) ? origin : null; }; export const corsOf = (request) => ({ "Access-Control-Allow-Origin": allowed(request), "Access-Control-Allow-Credentials": "true" });',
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
      'c.header("Set-Cookie", serialize("session", id, { path: "/", secure: true }));',
      'import * as cookie from "cookie"; res.setHeader("Set-Cookie", [cookie.serialize("session", id, { path: "/" })]);',
      'import { generateCookie } from "hono/cookie"; const value = generateCookie("session", id, { path: "/" }); c.header("Set-Cookie", value);',
      'return new Response(null, { headers: { "Set-Cookie": serialize("session", id, { path: "/" }) } });',
      'import { stringifySetCookie } from "cookie"; c.header("Set-Cookie", stringifySetCookie({ name: "session", value: id }));',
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
      'c.header("Set-Cookie", serialize("session", id, { httpOnly: true, secure: true, sameSite: "Lax" }));',
      'c.header("Set-Cookie", serialize("session", id, options));',
      'c.header("Set-Cookie", serialize("session", "", { maxAge: 0 }));',
      'c.header("Set-Cookie", serialize("theme", theme));',
      'const serialize = (name, value) => `${name}=${value}; HttpOnly; Secure; SameSite=Lax`; c.header("Set-Cookie", serialize("session", id));',
      'c.header("X-Text", serialize("session", id));',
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
      // Every secret at once.
      vite('{ "process.env": process.env }'),
      vite('{ "process.env": JSON.stringify(process.env) }'),
      'import { defineConfig } from "vitest/config"; export default defineConfig({ define: { __KEY__: JSON.stringify(process.env.API_SECRET) } });',
      'import { defineConfig } from "astro/config"; export default defineConfig({ vite: { define: { __KEY__: JSON.stringify(process.env.API_SECRET) } } });',
    ]),
    {
      code: "export default { define: { __KEY__: JSON.stringify(process.env.API_SECRET) } };",
      filename: "vite.config.ts",
      errors: [{ messageId: "inlinedSecret", data: { name: "API_SECRET" } }],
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
    // Only the server reads it.
    'import { defineConfig } from "vite"; const secret = process.env.API_SECRET; export default defineConfig({ server: { headers: { authorization: secret } } });',
    // Another tool's `define`: this one builds a server.
    'import { defineConfig } from "tsdown"; export default defineConfig({ define: { KEY: JSON.stringify(process.env.API_SECRET) } });',
    "const schema = { define: { key: process.env.API_SECRET } };",
  ],
});
