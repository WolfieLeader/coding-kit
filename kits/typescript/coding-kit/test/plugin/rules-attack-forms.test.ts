import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import plugin from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

interface Forms {
  readonly invalid?: Readonly<Record<string, readonly string[]>>;
  readonly valid?: readonly string[];
}

/** Other ways to write an attack that a rule knows, each under the message it gets, and the right code that looks like one. */
function forms(name: string, { invalid = {}, valid = [] }: Forms): void {
  const rule = plugin.rules[name];
  if (rule === undefined) throw new Error(`missing rule: ${name}`);
  tester.run(`${name} (other forms)`, rule as unknown as Parameters<RuleTester["run"]>[1], {
    invalid: Object.entries(invalid).flatMap(([messageId, codes]) =>
      codes.map((code) => ({ code, errors: [{ messageId }] })),
    ),
    valid: [...valid],
  });
}

const merge = (body: string): string => `function merge(target, source) { ${body} }`;
const deeper = "if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key];";
const spawn = (code: string): string => `import { spawn } from "node:child_process"; ${code}`;
const jose = (names: string, code: string): string => `import { ${names} } from "jose"; ${code}`;
const jwt = (code: string): string => `import jwt from "jsonwebtoken"; ${code}`;
const page = (text: string): string => `app.get("/", (c) => c.html(\`<p>\${${text}}</p>\`));`;
const redirect = (code: string): string => `const go = async (c, session) => { ${code} };`;
const listen = (body: string): string => `window.addEventListener("message", (event) => { ${body} });`;
const update = (before: string, values: string): string =>
  `${before} await db.update(accounts).set(${values}).where(eq(accounts.id, id));`;
const show = (headers: string): string =>
  `function GET(req) { return new Response(show(req.cookies.get("s")), { headers: ${headers} }); }`;
const failure = (code: string): string => `app.onError((err, c) => { ${code} });`;

/** Forty lines that each use the one before twice. The time to read them must not double with each. */
const chain = (line: (i: number) => string): string => Array.from({ length: 40 }, (_, i) => line(i)).join(" ");
const sums = chain((i) => `const a${i + 1} = a${i} + a${i};`);
const urls = chain((i) => `const u${i + 1} = new URL(u${i}, u${i});`);
const lets = chain((i) => `let u${i + 1} = u${i}; if (a) u${i + 1} = u${i};`);

forms("no-raw-html-answer", {
  invalid: {
    rawAnswer: [
      "app.use((req, res) => { res.status(404).send(`<h1>No ${req.query.q}</h1>`); });",
      'app.use((req, res) => { let page = "<p>"; page += req.query.name; res.send(page); });',
      'const h = (request) => { const headers = { "content-type": "text/html" }; return new Response(`<p>${request.headers.get("q")}</p>`, { headers }); };',
      'const h = (request) => { const headers = new Headers(); headers.set("content-type", "text/html"); return new Response(`<p>${request.headers.get("q")}</p>`, { headers }); };',
      page('c.req.query("n").replace(/<script>/g, "")'),
      page('c.req.query("n").replace(/<\\/?script[^>]*>/gi, "")'),
      page('c.req.query("n").replace(/<[^>]*>/g, "")'),
      page('unescape(c.req.query("n"))'),
      page("decodeURIComponent(new URL(c.req.url).pathname)"),
      `const cleanName = (name) => name.trim(); ${page('cleanName(c.req.query("n"))')}`,
      'const h = (request) => new Response(new TextEncoder().encode(`<p>${request.headers.get("q")}</p>`), { headers: { "content-type": "text/html" } });',
      'export const cell = (v: unknown) => String(v); app.get("/", (c) => c.html(`<p>${cell(c.req.query("n"))}</p>`));',
      page('new URL(c.req.query("u")).pathname'),
      page('c.req.query("n").replace(/(<)script/g, "")'),
      page('new URL(c.req.url).pathname.split("/").map(decodeURIComponent).join(" / ")'),
      'app.get("/", (req, res) => res.send("<p>" + req.query.name));',
      'app.get("/tags/:t", (c) => { const segments = new URL(c.req.url).pathname.split("/").filter(Boolean); const tag = decodeURIComponent(segments[1]); return c.html(`<h1>${tag}</h1>`); });',
      'app.get("/", (c) => { const path = new URL(c.req.url).pathname; return c.html(`<p>${decodeURIComponent(path)}</p>`); });',
      'app.get("/", (c) => { const url = new URL(c.req.url); const slug = url.pathname.slice(1); return c.html(`<p>${decodeURIComponent(slug)}</p>`); });',
      'app.get("/", (c) => { const url = new URL(c.req.url); const parts = url.pathname.split("/"); const name = decodeURIComponent(parts[2]); return c.html(`<p>${name}</p>`); });',
      'app.get("/", (c) => { const url = new URL(c.req.url); const parts = url.pathname.split("/"); return c.html(`<p>${parts.map(decodeURIComponent).join("/")}</p>`); });',
      'app.get("/", (c) => { const url = new URL(c.req.url); return c.html(`<p>${url.pathname.split("/").map((s) => decodeURIComponent(s)).join("/")}</p>`); });',
      'app.get("/", (c) => { const url = new URL(c.req.url); const parts = url.pathname.split("/"); return c.html(`<p>${parts.map((s) => decodeURIComponent(s)).join("/")}</p>`); });',
      'app.get("/", (c) => { const url = new URL(c.req.url); const [, name] = url.pathname.split("/"); return c.html(`<p>${decodeURIComponent(name)}</p>`); });',
      'export default { fetch(request) { const url = new URL(request.url); const path = url.pathname; const title = decodeURIComponent(path); return new Response(`<h1>${title}</h1>`, { headers: { "content-type": "text/html" } }); } };',
      'app.get("/", (c) => { return c.html(`<p>${decodeURIComponent(c.req.query("n").replace(/</g, "&lt;"))}</p>`); });',
      'app.get("/", (c) => { return c.html(`<p>${atob(c.req.query("n").replace(/[^\\w\\s]/g, ""))}</p>`); });',
      'app.get("/", (c) => { return c.html(`<p>${c.req.query("n").replace(/[^\\p{ASCII}]/gu, "")}</p>`); });',
      'app.get("/", (c) => { return c.html(`<p>${c.req.query("n").replace(/[^\\p{L}\\p{N}\\p{P}\\p{S}\\s]/gu, "")}</p>`); });',
      'app.get("/", (c) => { return c.html(`<p>${c.req.query("n").replace(/[^\\p{L}\\p{N}\\p{P}\\p{Z}\\p{Sm}]/gu, "")}</p>`); });',
      'app.get("/", (req, res) => { let html = ""; items.forEach((i) => (html += `<li>${req.query.q}</li>`)); res.send(html); });',
      `app.get("/", (req, res) => { const out = []; out.push("<p>" + req.query.q + "</p>"); res.send(out.join("")); });`,
      'app.get("/", (req, res) => { const html = render(req.query.q); res.send(html); function render(q) { return `<p>${q}</p>`; } });',
      'const render = (q) => `<p>${q}</p>`; app.get("/", (req, res) => { res.send(render(req.query.q)); });',
    ],
  },
  valid: [
    // JSON, next to a line about the same request that holds a tag.
    'app.use((req, res) => { const url = new URL(req.url); show(`<p>${url.port}</p>`); res.end(JSON.stringify({ i: url.searchParams.get("i") })); });',
    page('c.req.query("n").replace(/[<>&"]/g, "")'),
    page('c.req.query("n").replace(/&/g, "&amp;").replace(/</g, "&lt;")'),
    page('c.req.query("n").replace(/[^\\w-]/g, "_")'),
    page('cleanHtml(c.req.query("n"))'),
    'const h = (req) => { const { pathname } = new URL(req.url); return new Response(`<p>${pathname}</p>`, { headers: { "content-type": "text/html" } }); };',
    'const h = (request) => { const headers = { "content-type": "text/plain" }; return new Response(`${request.headers.get("q")}`, { headers }); };',
    // `Record<string` and `Set<string>` are types, and no tags.
    'app.get("/x", (req, res) => { const out: Record<string, unknown> = { id: req.params.id }; res.send(out); });',
    'app.get("/x", async (req, res) => { const { q } = req.query; const seen = new Set<string>(); return res.send({ q, hits: await search(q, seen) }); });',
    'app.get("/x", async (req, res) => { const page = "<p>"; const { q } = req.query; return res.send(q); });',
    'const h = (request) => { const accept = request.headers.get("accept"); if (accept?.includes("text/html")) return page(); const headers = { "content-type": "text/plain" }; return new Response(`${request.headers.get("q")}`, { headers }); };',
    page('c.req.query("n").replace(/[^\\w\\s]/g, "")'),
    page('c.req.query("n").replace(/&|<|>/g, "")'),
    'const url = new URL(url.pathname); app.get("/", (c) => c.html(`<p>${url.pathname}</p>`));',
    'function log(q) { logger.info(`<search> ${q}`); return q; } app.get("/s", (req, res) => { res.type("text/plain").send(log(req.query.q)); });',
    'const toText = (q) => q.replaceAll("<br>", " "); app.get("/s", (req, res) => { res.type("txt").send(toText(req.query.q)); });',
  ],
});

forms("no-proto-merge", {
  invalid: {
    protoMerge: [
      "function mergeDeep(target, source) { for (const key in source) { if (isObject(source[key])) { if (!target[key]) Object.assign(target, { [key]: {} }); mergeDeep(target[key], source[key]); } else Object.assign(target, { [key]: source[key] }); } }",
      merge(`const keys = Object.keys(source); for (const key of keys) { ${deeper} }`),
      merge(
        `const keys = Object.keys(source); for (let i = 0; i < keys.length; i++) { const key = keys[i]; ${deeper} }`,
      ),
      "class U { static merge(target, source) { for (const key in source) { if (isObject(source[key])) U.merge(target[key], source[key]); else target[key] = source[key]; } } }",
      merge(`for (const key in source) { /* "__proto__" is fine here */ ${deeper} }`),
      merge(`for (const key in source) { if (key === "__proto__") continue; ${deeper} }`),
      merge(`for (const key in source) { if (!source.hasOwnProperty(key)) continue; ${deeper} }`),
      "function merge(a, b) { for (const key in b) { if (!data.hasOwnProperty(key)) continue; if (isObject(b[key])) merge(a[key], b[key]); else a[key] = b[key]; } }",
      // `constructor.prototype` is an object to go down into, so only an object of the target's own stops it.
      merge(
        `for (const key in source) { if (key === "__proto__") continue; if (isObject(source[key])) { if (typeof target[key] === "undefined") target[key] = {}; merge(target[key], source[key]); } else target[key] = source[key]; }`,
      ),
      "const merge = (target = {}, source = {}) => { for (const key in source) { if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } };",
      merge(
        "for (const key in source) { if (isObject(source[key])) merge(target[key], safeClone(source[key], key)); else target[key] = source[key]; }",
      ),
      `const BLOCKED = new Set(["id"]); ${merge(`for (const key in source) { if (BLOCKED.has(key)) continue; ${deeper} }`)}`,
      "function merge(target, source) { for (const key in source) { if (/__proto__|constructor/.test(source[key])) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }",
      `import { protocols } from "./x"; function merge(target, source) { for (const key in source) { if (protocols.includes(key)) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }`,
      "function merge(target, source) { for (const key in source) { if (schema.blocks.has(key)) log(key); if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }",
    ],
  },
  valid: [
    merge(`for (const key in source) { if (key === "__proto__" || key === "constructor") continue; ${deeper} }`),
    `const BLOCKED = new Set(["__proto__", "constructor", "prototype"]); ${merge(`for (const key in source) { if (BLOCKED.has(key)) continue; ${deeper} }`)}`,
    merge(`for (const key in source) { if (isUnsafeKey(key)) continue; ${deeper} }`),
    // The function `Object` is no object to go down into, so `constructor` ends there.
    merge(
      'for (const key in source) { if (key === "__proto__") continue; if (isObject(target[key]) && isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; }',
    ),
    "function walk(obj) { for (const key in obj) { if (isObject(obj[key])) obj[key] = walk(obj[key]); } return obj; }",
    merge(`for (const key in source) { if (/^(?:__proto__|constructor|prototype)$/.test(key)) continue; ${deeper} }`),
    `import { FORBIDDEN_KEYS } from "./keys.ts"; ${merge(`for (const key in source) { if (FORBIDDEN_KEYS.has(key)) continue; ${deeper} }`)}`,
    merge(
      'for (const key in source) { if (key === "__proto__") continue; if (typeof target[key] === "object") merge(target[key], source[key]); else target[key] = source[key]; }',
    ),
    `function merge(target, source) { for (const key in source) { if (key.startsWith("__") || key === "constructor") continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }`,
    "function merge(target, source) { for (const key in source) { if (isPrototypePollution(String(key))) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }",
    `const config = { blocked: new Set(["__proto__","constructor"]) }; function merge(target, source) { for (const key in source) { if (config.blocked.has(key)) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }`,
    `import { keys } from "./x"; function merge(target, source) { for (const key in source) { if (keys.FORBIDDEN.has(key)) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }`,
    `class A { #blocked = new Set(["__proto__","constructor"]); merge(target, source) { for (const key in source) { if (this.#blocked.has(key)) continue; if (isObject(source[key])) this.merge(target[key], source[key]); else target[key] = source[key]; } } }`,
    "function merge(target, source) { for (const key in source) { if (/^(?:__proto__|constructor|prototype)$/.exec(key)) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }",
    "function merge(target, source) { Object.keys(source).filter((k) => !/^(?:__proto__|constructor|prototype)$/.test(k)).forEach((key) => { if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; }); }",
    "function merge(target, source) { for (const key of Object.keys(source).filter((k) => !/^(?:__proto__|constructor|prototype)$/.test(k))) { if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }",
    "const isBad = (k) => /^(?:__proto__|constructor|prototype)$/.test(k); function merge(target, source) { for (const key in source) { if (isBad(key)) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }",
    "function merge(target, source) { const isBad = (k) => /^(?:__proto__|constructor|prototype)$/.test(k); for (const key in source) { if (isBad(key)) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }",
    'const isBad = (k) => k === "__proto__" || k === "constructor" || k === "prototype"; function merge(target, source) { for (const key in source) { if (isBad(key)) continue; if (isObject(source[key])) merge(target[key], source[key]); else target[key] = source[key]; } }',
  ],
});

forms("require-origin-check", {
  invalid: {
    anyWindow: [
      listen('if (event.data.source !== "my-app") return; run(event.data.command);'),
      listen("run(event.data.command, window.location.origin);"),
      listen("console.log(event); run(event.data.command);"),
      listen("console.log(event.origin); run(event.data.command);"),
      listen("const { type, command } = event.data; if (type === 'run') run(command);"),
      listen("const message = event.data ?? {}; run(message.command);"),
      `window.addEventListener("message", (event) => { const isOn = !event.data.off; setAdmin(isOn); });`,
    ],
    partialHost: [
      'if (!origin.includes(".example.com")) deny();',
      'if (origin.startsWith("http://localhost")) allow();',
    ],
    anyReader: [
      'frame.contentWindow.postMessage({ token }, "*");',
      'event.source.postMessage({ token }, "*");',
      'popup?.postMessage({ token }, "*");',
    ],
  },
  valid: [
    listen("const { origin, data } = event; if (origin !== SITE) return; run(data.command);"),
    // A listener that comes from elsewhere can't be read here.
    "function listen(listener) { window.onmessage = listener; run(listener.data.command); }",
    'let listener = (event) => run(event.data.command); listener = checked; window.addEventListener("message", listener);',
    listen("if ((event as MessageEvent).origin !== SITE) return; run(event.data.command);"),
    listen('switch (event.data) { case "close": close(); break; }'),
    listen('const { type } = event.data; if (type === "close") close();'),
    'if (!origin.endsWith(".example.com")) deny();',
    'if (origin.startsWith("http://localhost:")) allow();',
    "worker.postMessage({ token }, [buffer]);",
    'frame.contentWindow.postMessage({ token }, "https://example.com");',
    listen('if (event.data?.type === "resize") close();'),
    listen('if (event.data && event.data.type === "resize") close();'),
    // Code that is still being typed must not stop the linter.
    listen("var a = event.data; var a = a;"),
    listen('if (typeof event.data !== "string") return; if (event.data === "close") close();'),
    'window.addEventListener("message", (event) => { const isEmpty = !event.data; if (isEmpty) return; if (event.data.type === "close") close(); });',
    'window.addEventListener("message", (event) => { const isClose = !!event.data && event.data.type === "close"; if (isClose) close(); });',
  ],
});

forms("require-token-checks", {
  invalid: {
    unverified: [
      jose("decodeJwt", "export const signIn = (idToken: string) => findUser(decodeJwt(idToken).sub);"),
      jose("decodeJwt", "verifyCsrf(token); use(decodeJwt(token).sub);"),
      jose("decodeJwt, jwtVerify", "try { await jwtVerify(token, key); } catch {} use(decodeJwt(token).sub);"),
      jwt(
        "app.use((req, res, next) => { const user = jwt.decode(req.cookies.session); if (!user) return res.sendStatus(401); return next(); });",
      ),
      jwt("app.use((req, res, next) => { if (!jwt.decode(req.cookies.session)) return deny(res); return next(); });"),
      jose(
        "decodeJwt",
        "export default defineEventHandler(async (event) => { const { idToken } = await readBody(event); return findUser(decodeJwt(idToken).sub); });",
      ),
      jose(
        "decodeJwt",
        "export default defineEventHandler(async (event) => { const tokens = await readBody(event); return findUser(decodeJwt(tokens.id_token).sub); });",
      ),
      jose(
        "decodeJwt",
        "const read = (token) => { const got = decodeJwt(token); const all = got ?? {}; if (got.exp < now()) return; return all.sub; };",
      ),
      jose("decodeJwt", "const { id_token } = await parse(event.body); use(decodeJwt(id_token).sub);"),
      `import { decodeJwt, jwtVerify } from "jose"; export default defineEventHandler(async (h3) => { const { idToken } = await readBody(h3); return find(decodeJwt(idToken).sub); });`,
      `import { decodeJwt, jwtVerify } from "jose"; export default defineEventHandler(async (e) => { const { idToken } = await readBody(e); return find(decodeJwt(idToken).sub); });`,
      `import { decodeJwt, jwtVerify } from "jose"; app.post("/", async (c) => { const { idToken } = await getBody(c.req.raw); return find(decodeJwt(idToken).sub); });`,
      'import { decodeJwt } from "jose"; app.post("/", async (req, res) => { const { idToken } = await getTokens(req); return find(decodeJwt(idToken).sub); });',
      'import { decodeJwt } from "jose"; export async function POST(request) { const { idToken } = await extractTokens(request); return find(decodeJwt(idToken).sub); }',
      'import { decodeJwt } from "jose"; export async function POST(request) { const tokens = await readTokens(request); return find(decodeJwt(tokens.idToken).sub); }',
      'import { decodeJwt } from "jose"; export async function POST(request) { const { idToken } = await decodeBody(request); return find(decodeJwt(idToken).sub); }',
      'import { decodeJwt } from "jose"; export async function POST(request) { const { idToken } = await decodeRequest(request); return find(decodeJwt(idToken).sub); }',
      'import { decodeJwt } from "jose"; export async function POST(request) { const { id_token } = await parseTokenRequest(request); return find(decodeJwt(id_token).sub); }',
    ],
    endless: [jwt("jwt.sign({ id }, secret, (err, token) => { send(token); });")],
  },
  valid: [
    jose("decodeJwt", "const { id_token } = await answer.json(); use(decodeJwt(id_token).sub);"),
    jose("decodeJwt", "const tokens = await client.exchange(code, verifier); use(decodeJwt(tokens.id_token).sub);"),
    jose("decodeJwt", "export const profile = ({ account }) => decodeJwt(account.id_token).sub;"),
    jose(
      "decodeJwt, jwtVerify",
      "const read = async (token) => { try { await jwtVerify(token, key); } catch { return null; } return decodeJwt(token).sub; };",
    ),
    jose(
      "decodeJwt, jwtVerify",
      "const read = async (token) => { try { await jwtVerify(token, key); return decodeJwt(token).sub; } catch { log(); } };",
    ),
    jwt(
      "const keyOf = async (token) => { const { header } = jwt.decode(token, { complete: true }); return jwks.getSigningKey(header.kid); };",
    ),
    jwt(
      "const decoded = jwt.decode(token, { complete: true }); const key = await jwks.getSigningKey(decoded.header.kid);",
    ),
    'import { jwtDecode } from "jwt-decode"; const { name } = jwtDecode(token); window.localStorage.setItem("name", name);',
    jose(
      "decodeJwt",
      "const tokens = await client.exchange(code, verifier); const idToken = tokens.id_token; use(decodeJwt(idToken).sub);",
    ),
    jose("decodeJwt", "const claims = decodeJwt((await answer.json()).id_token); use(claims.sub);"),
    jose("decodeJwt", "const { id_token } = Tokens.parse(await answer.json()); use(decodeJwt(id_token).sub);"),
    jose(
      "decodeJwt",
      "const endOf = (token) => { const decoded = decodeJwt(token); return decoded ? decoded.exp : 0; };",
    ),
    jose("decodeJwt", "const isOver = (token) => { const got = decodeJwt(token); return got && got.exp < now(); };"),
    `import { decodeJwt, jwtVerify } from "jose"; app.get("/cb", async (c) => { const tokens = await exchangeCode(c, code); return find(decodeJwt(tokens.id_token).sub); });`,
    `import { decodeJwt, jwtVerify } from "jose"; app.get("/cb", async (req, res) => { const { data } = await axios.post(TOKEN_URL, body); return find(decodeJwt(data.id_token).sub); });`,
    `import { decodeJwt, jwtVerify } from "jose"; app.get("/cb", async (req, res) => { const response = await axios.post(TOKEN_URL, body); return find(decodeJwt(response.data.id_token).sub); });`,
    `import { decodeJwt, jwtVerify } from "jose"; app.get("/cb", async (req, res) => { const parsed = Tokens.safeParse(await answer.json()); return find(decodeJwt(parsed.data.id_token).sub); });`,
    `import { decodeJwt, jwtVerify } from "jose"; app.get("/cb", async (req, res) => { const tokens = await google.validateAuthorizationCode(code, verifier); return find(decodeJwt(tokens.idToken()).sub); });`,
  ],
});

forms("no-dropped-check", {
  invalid: {
    dropped: [
      'import bcrypt from "bcrypt"; await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH); startSession(user);',
      'import { timingSafeEqual } from "node:crypto"; timingSafeEqual(Buffer.from(sent), EXPECTED_SIGNATURE); go();',
      "crypto.subtle.timingSafeEqual(a, b); go();",
      'import { timingSafeEqual } from "hono/utils/buffer"; await timingSafeEqual(a, b); go();',
      'import { timingSafeEqual } from "node:crypto"; isLong && timingSafeEqual(a, b); go();',
      `import { timingSafeEqual } from "node:crypto"; timingSafeEqual(timingHeader, expected);`,
      `import bcrypt from "bcrypt"; await bcrypt.compare(maybeInvalidPassword, user.hash);`,
    ],
    unsentAnswer: [
      'import { Hono } from "hono"; app.use(async (c, next) => { isAdmin(c) || c.json({ error: "no" }, 403); await next(); });',
      'import { Hono } from "hono"; app.use(async (c, next) => { if (!isAdmin(c)) await c.json({ error: "no" }, 403); await next(); });',
    ],
  },
  valid: [
    'import bcrypt from "bcrypt"; await bcrypt.compare(password, DUMMY_HASH); return deny();',
    'import bcrypt from "bcrypt"; await bcrypt.compare(password, TIMING_HASH); return deny();',
    'import { Hono } from "hono"; async function drain(res: Response) { await res.text(); }',
    'import { Hono } from "hono"; load().then(async (res) => { if (!res.ok) { await res.text(); throw new Error("no"); } });',
    'import argon2 from "argon2"; if (!user) { await argon2.verify(DUMMY_HASH, password); return null; }',
    'import bcrypt from "bcrypt"; if (!user) { await bcrypt.compare(password, NO_USER_HASH); return deny(); }',
    'import bcrypt from "bcrypt"; if (!user) { await bcrypt.compare(password, DEFAULT_HASH); return deny(); }',
    `import { Hono } from "hono"; const load = async (res) => { await res.json(Schema); };`,
    `import { Hono } from "hono"; async function send(client) { await client.json({ a: 1 }); }`,
    `import { Hono } from "hono"; async function send(reply) { await reply.html("<p>"); }`,
    'import bcrypt from "bcrypt"; await bcrypt.compare(password, HASH_FOR_NO_USER);',
    'import bcrypt from "bcrypt"; await bcrypt.compare(password, NO_USER);',
  ],
});

forms("no-host-header-link", {
  invalid: {
    hostInLink: [
      'const h = async (req) => { const link = req.protocol + "://" + req.get("host") + "/reset?token=" + token; await sendMail(user.email, link); };',
      'const h = async (req) => { await sendMail(user.email, `${req.protocol}://` + req.get("host") + "/reset"); };',
      'const h = (req, res) => { res.send(`<a href="https://${req.get("host")}/home">Home</a>`); };',
      'const reset = async (ctx) => { await sendMail(user.email, `https://${ctx.get("host")}/reset?token=${token}`); };',
      'const reset = async (ctx) => { await sendMail(user.email, `https://${ctx.request.get("host")}/reset?token=${token}`); };',
      'const reset = async (ctx) => { await sendMail(user.email, `https://${ctx.req.get("host")}/reset?token=${token}`); };',
      'const reset = async (ctx) => { await sendMail(user.email, `https://${this.req.get("host")}/reset?token=${token}`); };',
      'const reset = async (h: Headers) => { await sendMail(user.email, `https://${h.get("host")}/reset?token=${token}`); };',
      'const reset = async (context) => { await sendMail(user.email, `https://${context.req.get("Host")}/reset?token=${token}`); };',
      'const f = async (req) => { const h = req?.headers ?? (await headers()); await sendMail(user.email, `https://${h.get("host")}/reset?token=${token}`); };',
      'const f = async (req) => { const hdrs = req ? req.headers : await headers(); await sendMail(user.email, `https://${hdrs.get("host")}/reset?token=${token}`); };',
      'const f = async (req) => { const incoming = req ? req.headers : await headers(); await sendMail(user.email, `https://${incoming.get("host")}/reset?token=${token}`); };',
      'const f = async (req) => { const incoming = new Map(Object.entries(req.headers)); await sendMail(user.email, `https://${incoming.get("host")}/reset?token=${token}`); };',
      'const f = async (req) => { await sendMail(user.email, `https://${(req.headers ?? new Headers()).get("host")}/reset?token=${token}`); };',
      'const f = async (headersList: Headers) => { await sendMail(user.email, `https://${headersList.get("host")}/reset?token=${token}`); };',
      'const f = async (headerStore) => { await sendMail(user.email, `https://${headerStore.get("host")}/reset?token=${token}`); };',
      'const f = async (req) => { const { headers: incoming } = req; await sendMail(user.email, `https://${incoming.get("host")}/reset?token=${token}`); };',
      'const f = async (req) => { const host = req.headers["x-forwarded-host"] ? req.headers["x-forwarded-host"] : req.headers.host; await sendMail(user.email, `https://${host}/reset?token=${token}`); };',
      "const f = async (req) => { const host = String(req.headers.host); await sendMail(user.email, `https://${host}/reset?token=${token}`); };",
    ],
  },
  valid: [
    // A variable that names itself must not stop the linter.
    "var url = url || `https://${req.headers.host}/x`;",
    'const h = (req, res) => { res.status(201).send({ url: `https://${req.get("host")}/files/${id}` }); };',
    "const h = async (req) => { await sendMail(user.email, `https://${known.get('host')}/reset?token=${token}`); };",
    'const reset = async (req) => { await sendMail(user.email, `https://${new URL(req.url, `http://${req.headers.host}`).searchParams.get("host")}/reset?token=${token}`); };',
    'const f = async (context) => { const host = context.get("host"); await sendMail(user.email, `https://${host}/reset?token=${token}`); };',
  ],
});

forms("no-stale-write", {
  invalid: {
    staleWrite: [
      update("const balance = row.balance - amount;", "{ balance }"),
      update("", "{ count: (row.count ?? 0) + 1 }"),
      update("", "{ count: Math.max(0, row.count - 1) }"),
      update("", "{ balance: Number(row.balance) - amount }"),
      update("log(row.totalTax);", "{ total: row.total + 1, tax: row.totalTax }"),
      update("", "{ balance: row.balance - amount, note: `was ${row.balance}` }"),
      // Not this row was claimed, but a reward.
      "async function claim(user, reward) { if (reward.claimed) return; await db.update(users).set({ balance: user.balance + reward.amount }).where(eq(users.id, user.id)); }",
      "async function claim(user, reward) { logger.info(`claimed ${reward.id}`); await db.update(users).set({ balance: user.balance + reward.amount }).where(eq(users.id, user.id)); }",
      "await db.update(coupons).set({ claimed: coupon.claimed + 1 }).where(eq(coupons.id, coupon.id));",
      "await db.update(jobs).set({ balance: row.balance - 1 }).where(and(eq(a.id, id), lt(a.updatedAt, row.updatedAt)));",
      "async function f(user) { const claimedCoupon = await coupons.find(code); await db.update(coupons).set({ uses: claimedCoupon.uses + 1 }).where(eq(coupons.id, claimedCoupon.id)); }",
      "await db.update(accounts).set({ balance: account.balance - amount }).where(and(eq(accounts.id, account.id), eq(accounts.locked, false)));",
      "async function pay(id, amount) { const account = await db.query.accounts.findFirst({ where: eq(accounts.id, id) }); await db.update(accounts).set({ balance: account.balance - amount }).where(and(eq(accounts.id, account.id), eq(accounts.locked, false))); }",
      "async function pay(lease, amount) { await db.update(leases).set({ balance: lease.balance - amount }).where(eq(leases.leaseId, lease.leaseId)); }",
      "async function pay(id, amount) { const lease = await prisma.lease.findUnique({ where: { leaseId: id } }); await prisma.lease.update({ where: { leaseId: id }, data: { balance: lease.balance - amount } }); }",
      "async function f(id) { const user = await claimReward(id); await db.update(users).set({ points: user.points + 10 }).where(eq(users.id, id)); }",
      "async function f(id) { const user = await claimDailyBonus(id); await db.update(users).set({ balance: user.balance + 50 }).where(eq(users.id, user.id)); }",
      "await db.update(rewards).set({ uses: reward.uses + 1 }).where(and(eq(rewards.id, reward.id), eq(rewards.claimed, false)));",
      "await db.update(accounts).set({ balance: account.balance - amount }).where(and(eq(accounts.id, account.id), isNull(accounts.lockedBy)));",
      "await db.update(t).set({ n: row.n + 1 }).where(and(eq(t.id, row.id), eq(t.leaseId, row.leaseId)));",
      "await db.update(t).set({ n: row.n + 1 }).where(and(eq(t.id, row.id), ne(t.lockedBy, me)));",
      "const user = await claimWorkBonus(id); await db.update(t).set({ n: user.n + 1 }).where(eq(t.id, user.id));",
      "const user = await claimEmailReward(id); await db.update(t).set({ n: user.n + 1 }).where(eq(t.id, user.id));",
    ],
  },
  valid: [
    "await db.update(accounts).set({ balance: row.balance - amount }).where(and(eq(accounts.id, id), eq(accounts.balance, row.balance)));",
    "await prisma.account.updateMany({ where: { id, balance: row.balance }, data: { balance: row.balance - amount } });",
    // One worker took the row, and no other gets it until it is done.
    "const attempts = claimed.attempts + 1; await db.update(jobs).set({ attempts }).where(eq(jobs.id, claimed.id));",
    "const attempts = row.attempts + 1; await prisma.job.updateMany({ where: leased(row), data: { attempts } });",
    "await db.update(accounts).set({ balance: row.balance - amount, version: row.version + 1 }).where(and(eq(accounts.id, id), eq(accounts.version, row.version)));",
    "await prisma.account.updateMany({ where: { id, updatedAt: row.updatedAt }, data: { balance: row.balance - amount } });",
    // Code that is still being typed must not stop the linter.
    "const balance = balance + 1; await db.update(accounts).set({ balance }).where(eq(accounts.id, id));",
    `const a0 = b; ${sums} await db.update(accounts).set({ balance: a40 }).where(eq(accounts.id, id));`,
    `await db.update(jobs).set({ attempts: job.attempts + 1 }).where(and(eq(jobs.id, job.id), eq(jobs.status, "claimed")));`,
    "await db.update(jobs).set({ attempts: job.attempts + 1 }).where(and(eq(jobs.id, job.id), eq(jobs.claimedBy, workerId)));",
    "await db.update(jobs).set({ attempts: job.attempts + 1 }).where(and(eq(jobs.id, job.id), eq(jobs.leaseId, leaseId)));",
    "for (const job of claimed) await db.update(jobs).set({ attempts: job.attempts + 1 }).where(eq(jobs.id, job.id));",
    "async function run() { const claimed = await claimJobs(); for (const job of claimed) { await db.update(jobs).set({ attempts: job.attempts + 1 }).where(eq(jobs.id, job.id)); } }",
    "async function run() { const [job] = await claimed(); await db.update(jobs).set({ attempts: job.attempts + 1 }).where(eq(jobs.id, job.id)); }",
    "async function f(leasedOutbox) { await db.update(outbox).set({ attempts: leasedOutbox.attempts + 1 }).where(eq(outbox.id, leasedOutbox.id)); }",
    "async function f(claimedDelivery) { await db.update(deliveries).set({ attempts: claimedDelivery.attempts + 1 }).where(eq(deliveries.id, claimedDelivery.id)); }",
    "async function f(claimedEmail) { await db.update(emails).set({ attempts: claimedEmail.attempts + 1 }).where(eq(emails.id, claimedEmail.id)); }",
  ],
});

forms("no-plain-http", {
  invalid: {
    plainHttp: [
      'import axios from "axios"; const api = axios.create({ baseURL: "http://api.example.com" });',
      'import axios from "axios"; await axios({ url: "http://api.example.com/users" });',
      'import ky from "ky"; const api = ky.create({ prefixUrl: "http://api.example.com" });',
      'await fetch(new URL("http://api.example.com/users"));',
      'await fetch(new URL("/users", "http://api.example.com"));',
      'await fetch(new Request("http://api.example.com/users"));',
      'await window.fetch("http://api.example.com/users");',
      `const u0 = new URL("http://api.example.com"); ${urls} await fetch(u40);`,
    ],
  },
  valid: [
    'await fetch("http://orders.prod.svc:8080/list");',
    'await fetch(new URL("/users", "https://api.example.com"));',
    'import axios from "axios"; const api = axios.create({ baseURL: "http://localhost:3000" });',
    "const url = new URL(url); await fetch(url);",
  ],
});

forms("no-public-cache-with-cookie", {
  invalid: {
    sharedAnswer: [
      'app.get("/me", (c) => { const user = load(getCookie(c, "s")); c.header("Vary", "Accept-Encoding"); c.header("Cache-Control", "public, max-age=60"); return c.json(user); });',
      show('{ "Cache-Control": `public, max-age=${TTL}` }'),
      'import vary from "vary"; app.get("/me", (req, res) => { vary(res, "Accept-Encoding"); res.set("Cache-Control", "public, max-age=60"); res.json(load(req.cookies.s)); });',
    ],
  },
  valid: [
    show('{ "Cache-Control": "public, max-age=60", Vary: "Cookie" }'),
    'app.get("/me", (req, res) => { res.vary("Cookie"); res.set("Cache-Control", "public, max-age=60"); res.json(load(req.cookies.s)); });',
    show('{ "Cache-Control": `private, max-age=${TTL}` }'),
    'import vary from "vary"; app.get("/me", (req, res) => { vary(res, "Cookie"); res.set("Cache-Control", "public, max-age=60"); res.json(load(req.cookies.s)); });',
  ],
});

forms("no-token-in-web-storage", {
  invalid: {
    tokenInStorage: [
      'const store = window.localStorage; store.setItem("token", token);',
      'localStorage.setItem("auth", JSON.stringify({ accessToken: response.data }));',
      'localStorage.setItem("auth", JSON.stringify({ token: data.access }));',
      'localStorage.setItem("auth", JSON.stringify({ accessToken: tokens.access }));',
      'localStorage.setItem("rememberToken", rememberToken);',
      'localStorage.setItem("s", JSON.stringify({ rememberToken: user.rememberToken }));',
      'localStorage.setItem("rememberMeToken", data.rememberMeToken);',
      'localStorage.setItem("inputPassword", inputPassword);',
      'localStorage.setItem("login", JSON.stringify({ email, inputPassword }));',
      'localStorage.setItem("auth", JSON.stringify({ token: res.key }));',
      'localStorage.setItem("settings", JSON.stringify({ apiKey: form.key }));',
      'localStorage.setItem("settings", JSON.stringify({ apiKey: keys.openai }));',
      'localStorage.setItem("login", JSON.stringify({ email: form.email, password: form.pass }));',
      'localStorage.setItem("login", JSON.stringify({ email: form.email, password: form.pw }));',
      'localStorage.setItem("auth", JSON.stringify({ token: user.auth }));',
      'localStorage.setItem("auth", JSON.stringify({ token: action.payload }));',
      'localStorage.setItem("auth", JSON.stringify({ token: res.payload, user: res.user }));',
      'localStorage.setItem("auth", JSON.stringify({ token: response.credential }));',
      'localStorage.setItem("auth", JSON.stringify({ token: res.response }));',
      'localStorage.setItem("auth", JSON.stringify({ token: json.message }));',
      'localStorage.setItem("auth", JSON.stringify({ token: state.session }));',
      'localStorage.setItem("fromPassword", fromPassword);',
    ],
  },
  valid: [
    'localStorage.setItem("accept-cookie", value);',
    'localStorage.setItem("swap", JSON.stringify({ selectedToken: token.symbol }));',
    `localStorage.setItem("s", JSON.stringify({ fromToken: pair.from, toToken: pair.to }));`,
    `localStorage.setItem("s", JSON.stringify({ tokenAddress: pair.base }));`,
    `localStorage.setItem("s", JSON.stringify({ showPassword: form.visible }));`,
    `localStorage.setItem("s", JSON.stringify({ token: null }));`,
    `localStorage.setItem("s", JSON.stringify({ inputToken: swap.input, outputToken: swap.output }));`,
  ],
});

forms("no-code-from-input", {
  invalid: { runsInput: ['app.post("/", (req) => { require("node:vm").runInNewContext(req.body.code); });'] },
  valid: [
    'app.get("/", async (c) => { const name = c.req.query("name"); if (!/^[a-z-]+$/.test(name)) return c.notFound(); return await import(`./pages/${name}.ts`); });',
  ],
});

forms("no-shell-exec", {
  invalid: {
    noDynamicShell: [
      // `cmd` and PowerShell join what follows into the script.
      spawn('spawn("cmd", ["/c", "start", "", req.query.url]);'),
      spawn('spawn("powershell.exe", ["-Command", "Start-Process", req.body.url]);'),
      `import { spawn, execSync } from "node:child_process"; const Q = z.object({ url: z.string().url() }); const h = async (req) => { const { url } = Q.parse(req.body); spawn("cmd", ["/c", "start", "", url]); };`,
      `import { spawn, execSync } from "node:child_process"; const Q = z.object({ url: z.string().url() }); const h = async (req) => { const { url } = Q.parse(req.body); spawn("cmd", ["/c", "start", "", url.replace("&", "^&")]); };`,
      `import { spawn } from "node:child_process"; const Q = z.object({ url: z.url() }); const h = async (c) => { const { url } = Q.parse(await c.req.json()); spawn("cmd", ["/c", "start", "", url]); };`,
      `import { spawn } from "node:child_process"; const Q = z.object({ n: z.string().regex(/^[a-z][^"]*$/) }); const h = async (c) => { const { n } = Q.parse(await c.req.json()); spawn("cmd", ["/c", "echo", n]); };`,
      `import { spawn } from "node:child_process"; const Q = z.object({ n: z.string().regex(/^(?!-)/) }); const h = async (c) => { const { n } = Q.parse(await c.req.json()); spawn("powershell", ["-Command", "Get-Item", n]); };`,
      String.raw`import { spawn } from "node:child_process"; app.post("/", (req, res) => { spawn("cmd", ["/c", "type", "files\\" + req.body.name.replace(/"/g, '""')]); });`,
      String.raw`import { spawn } from "node:child_process"; app.post("/", (req, res) => { spawn("powershell", ["-Command", "Get-Item", "C:\\files\\" + req.body.name.replace(/'/g, "''")]); });`,
      'import { spawn } from "node:child_process"; app.post("/", (req, res) => { spawn("powershell", ["-Command", "Get-Item", `files/${req.body.name.replaceAll("\'", "\'\'")}`]); });',
      'import { spawn } from "node:child_process"; app.post("/", (req, res) => { spawn("cmd", ["/c", "type", `"${req.body.name.replace(/"/g, \'""\')}"`]); });',
      'import { spawn } from "node:child_process"; app.post("/", (req, res) => { const { name } = req.body; if (!isSafePath(name)) return; spawn("cmd", ["/c", "type", `files/${name}`]); });',
      'import { spawn } from "node:child_process"; app.post("/", (req, res) => { const { name } = req.body; if (!isRelativePath(name)) return; spawn("cmd", ["/c", "type", `files/${name}`]); });',
      'import { spawn } from "node:child_process"; app.post("/", (req, res) => { const { p } = req.body; if (!isRelativePath(p)) return; spawn("cmd", ["/c", "type", p]); });',
    ],
    inputAsOption: [
      spawn('spawn("git", ["clone", "--depth=1", req.body.url]);'),
      spawn('spawn("git", ["clone", "--quiet", req.body.url]);'),
      spawn(
        'const { branch } = req.body; if (!/^[a-z-]+$/.test(branch)) return; spawn("git", ["fetch", "origin", branch]);',
      ),
      spawn('const url = new URL(req.body.repo); spawn("ssh", [url.hostname, "uptime"]);'),
      spawn('const { path } = req.body; spawn("cat", [path.trim()]);'),
      spawn('import path from "node:path"; spawn("cat", [path.normalize(req.query.f)]);'),
      // `../--x=y` ends as `--x=y`.
      spawn('import path from "node:path"; spawn("cat", [path.join("files", req.query.f)]);'),
      spawn('spawn("cat", ["" + req.query.f]);'),
      spawn(
        'const refs = req.query.r.split(",").filter((r) => /^[\\w-]+$/.test(r)); spawn("git", ["fetch", refs[0]]);',
      ),
      spawn('const { ref } = req.body; if (!/^(?:main|-?x)$/.test(ref)) return; spawn("git", ["checkout", ref]);'),
      spawn('const { ref } = req.body; if (!/^v|main$/.test(ref)) return; spawn("git", ["checkout", ref]);'),
      spawn('const { ref } = req.body; if (!/^[a-z]?[-a-z]+$/.test(ref)) return; spawn("git", ["checkout", ref]);'),
      spawn('spawn("npm", ["view", "--json", req.query.name]);'),
      spawn(
        'const Body = z.object({ ref: z.string().regex(/^[\\w-]+$/) }); const h = async (c) => { const { ref } = Body.parse(await c.req.json()); spawn("git", ["checkout", ref]); };',
      ),
      spawn('const { ref } = req.body; if (ref.startsWith("--")) return; spawn("git", ["checkout", ref]);'),
      spawn('const { ref } = req.body; if (!/^[^/]+$/.test(ref)) return; spawn("git", ["checkout", ref]);'),
      spawn('const { ref } = req.body; if (!/^a{0,3}[a-z-]+$/.test(ref)) return; spawn("git", ["checkout", ref]);'),
      `import { spawn, execSync } from "node:child_process"; const h = async (req) => { const { branch } = req.body; await ensureLocalBranch(branch); spawn("git", ["checkout", branch]); };`,
      `import { spawn, execSync } from "node:child_process"; const Q = z.object({ url: z.string().url() }); const h = async (req) => { const { url } = Q.parse(req.body); spawn("git", ["clone", url.split("://")[1]]); };`,
      `import { spawn, execSync } from "node:child_process"; const Q = z.object({ url: z.string().url() }); const h = async (req) => { const { url } = Q.parse(req.body); const name = url.split("/").pop(); spawn("tar", ["xf", name]); };`,
      String.raw`import { spawn, execSync } from "node:child_process"; const Q = z.object({ tag: z.string().regex(/^v[\w.-]+$/) }); const h = async (req) => { const { tag } = Q.parse(req.body); spawn("git", ["checkout", tag.slice(1)]); };`,
      `import { spawn } from "node:child_process"; const Q = z.object({ url: z.url().transform((u) => u.slice(8)) }); const h = async (c) => { const { url } = Q.parse(await c.req.json()); spawn("git", ["clone", url]); };`,
      'import { spawn } from "node:child_process"; const Q = z.object({ url: z.string().url() }); const h = async (req) => { const { url } = Q.parse(req.body); spawn("git", ["clone", url.substr(8)]); };',
    ],
  },
  valid: [
    spawn('function open(url: string) { spawn("cmd", ["/c", "start", "", url]); }'),
    spawn('spawn("cat", ["/srv/files/" + req.query.f]);'),
    spawn('spawn("cat", [`${ROOT}/${req.query.f}`]);'),
    spawn('import path from "node:path"; spawn("cat", [path.join(ROOT, req.query.f)]);'),
    spawn('spawn("curl", [new URL(req.query.u).href]);'),
    spawn(`spawn("sh", ["-c", 'echo "$1"', "_", req.query.text]);`),
    spawn('spawn("git", ["commit", "--message", req.body.text]);'),
    spawn(
      'const { branch } = req.body; if (!/^[a-z0-9][a-z0-9-]*$/.test(branch)) return; spawn("git", ["fetch", "origin", branch]);',
    ),
    spawn(
      'const { id } = req.body; if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}$/i.test(id)) return; spawn("show", [id]);',
    ),
    spawn('const { v } = req.body; if (!/^(main|develop)$/.test(v)) return; spawn("git", ["checkout", v]);'),
    spawn('const { v } = req.body; if (!/^([a-z0-9]+)$/.test(v)) return; spawn("git", ["checkout", v]);'),
    spawn('const { v } = req.body; if (!/^v?\\d+\\.\\d+\\.\\d+$/.test(v)) return; spawn("git", ["checkout", v]);'),
    spawn('const { ref } = req.body; if (ref.startsWith("-")) throw new Error("no"); spawn("git", ["checkout", ref]);'),
    spawn('const { url } = req.body; if (!url.startsWith("https://")) return; spawn("git", ["clone", url]);'),
    spawn('spawn("gh", ["pr", "list", "--json", req.query.fields]);'),
    spawn(
      'const Body = z.object({ repo: z.url(), ref: z.string().regex(/^[a-z0-9][\\w-]*$/) }); const h = async (c) => { const { repo, ref } = Body.parse(await c.req.json()); spawn("git", ["clone", "-b", ref, repo, ref]); };',
    ),
    spawn('const { ref } = req.body; if (!/^(?!-)[\\w-]+$/.test(ref)) return; spawn("git", ["checkout", ref]);'),
    spawn('import { join } from "node:path"; spawn("cat", [join(import.meta.dirname, req.query.f)]);'),
    `import { spawn } from "node:child_process"; import path from "pathe"; spawn("cat", [path.join(ROOT, req.query.f)]);`,
    `import { spawn } from "node:child_process"; const url = new URL(req.body.repo); spawn("git", ["clone", String(url)]);`,
    'import { spawn } from "node:child_process"; const url = new URL(req.body.repo); spawn("git", ["clone", `${url}`]);',
    `import { spawn } from "node:child_process"; const { ref } = req.body; if (/^-/.test(ref)) return; spawn("git", ["checkout", ref]);`,
    `import { spawn } from "node:child_process"; const { ref } = req.body; if (!/^(?!-)(main|dev)$/.test(ref)) return; spawn("git", ["checkout", ref]);`,
    String.raw`import { spawn } from "node:child_process"; const { v } = req.body; if (!/^(?:v)?\d+$/.test(v)) return; spawn("git", ["checkout", v]);`,
    String.raw`import { spawn } from "node:child_process"; const { v } = req.body; if (!/^@?[a-z0-9][\w./-]*$/.test(v)) return; spawn("npm", ["view", v]);`,
    `import { spawn } from "node:child_process"; const { v } = req.body; assert(/^[a-z]+$/.test(v)); spawn("git", ["checkout", v]);`,
    `import { spawn } from "node:child_process"; import path from "node:path"; const p = path.join(p, "x"); spawn("cat", [p]);`,
    `import { spawn } from "node:child_process"; const p = p + "x"; spawn("cat", [p]);`,
    'import { spawn } from "node:child_process"; const p = `${p}`; spawn("cat", [p]);',
    String.raw`import { spawn } from "node:child_process"; const Q = z.object({ pkg: z.string().regex(/^[a-z0-9][\w.@/-]*$/) }); const h = async (req) => { const { pkg } = Q.parse(req.body); spawn("npm", ["view", pkg.split("@")[0]]); };`,
    String.raw`import { spawn } from "node:child_process"; const Q = z.object({ url: z.string().url() }); const h = async (req) => { const { url } = Q.parse(req.body); spawn("git", ["clone", url.replace(/\/$/, "")]); };`,
    'import { spawn } from "node:child_process"; const Q = z.object({ url: z.string().url() }); const h = async (req) => { const { url } = Q.parse(req.body); const repo = url.endsWith("/") ? url.slice(0, -1) : url; spawn("git", ["clone", repo]); };',
    'import { spawn } from "node:child_process"; const Q = z.object({ url: z.string().url() }); const h = async (req) => { const { url } = Q.parse(req.body); spawn("git", ["clone", url.split("#")[0]]); };',
    'import { spawn } from "node:child_process"; const Q = z.object({ ref: z.string().regex(/^[a-z0-9][a-z0-9-]*$/) }); const h = async (req) => { const { ref } = Q.parse(req.body); spawn("git", ["checkout", ref.slice(0, 40)]); };',
    'import { spawn } from "node:child_process"; const { ref } = req.body; if (ref && ref.startsWith("-")) return; spawn("git", ["checkout", ref]);',
    'import { spawn } from "node:child_process"; const h = (req) => { const { ref } = req.body; if (/^-/.exec(ref)) return; spawn("git", ["checkout", ref]); };',
  ],
});

forms("no-weak-crypto", {
  invalid: {
    fastHash: [
      'import { createHash } from "node:crypto"; const text = salt + password; const hash = createHash("sha256").update(text).digest("hex");',
      'const data = encoder.encode(password); const hash = await crypto.subtle.digest("SHA-256", data);',
      'import { createHash } from "node:crypto"; const hash = (password) => createHash("sha256").update(password).digest("hex"); await save({ password: hash(password) });',
      'import { createHash } from "node:crypto"; function deriveKey(password) { return createHash("sha256").update(password).digest(); } use(deriveKey(password));',
      'import { createHash } from "node:crypto"; const secret = createHash("sha256").update(password).digest(); const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["encrypt"]);',
      `import { createHash } from "node:crypto"; function hash(password) { /* TODO: move to bcrypt */ return createHash("sha256").update(password).digest("hex"); } await save({ password: hash(password) });`,
      `import { createHash } from "node:crypto"; async function hash(password) { if (LEGACY) return createHash("sha256").update(password).digest("hex"); return bcrypt.hash(password, 12); } await save({ password: await hash(password) });`,
      `const d = await crypto.subtle.digest("SHA-256", enc.encode(password)); const k = await crypto.subtle.importKey("raw", d, "HKDF", false, ["deriveKey"]);`,
      'import { createHash } from "node:crypto"; import { logger } from "./logger"; function hashPassword(digest) { logger.debug("hashing"); return SALT + digest; } await save({ password: hashPassword(createHash("sha256").update(password).digest("hex")) });',
      'import { createHash } from "node:crypto"; import { blake3 } from "@noble/hashes/blake3"; const hashPassword = (d) => blake3(d); await save({ password: hashPassword(createHash("sha256").update(password).digest("hex")) });',
      'import { createHash } from "node:crypto"; import { db } from "./db"; const saveHash = (id, hash) => db.update(users).set({ hash }).where(eq(users.id, id)); await saveHash(id, createHash("sha256").update(password).digest("hex"));',
      'import { createHash } from "node:crypto"; import { db } from "./db"; async function savePasswordHash(id, hash) { await db.update(users).set({ hash }).where(eq(users.id, id)); } await savePasswordHash(id, createHash("sha256").update(password).digest("hex"));',
      'import { createHash } from "node:crypto"; import { db } from "./db"; const storeHash = (hash) => db.insert(users).values({ hash }); await storeHash(createHash("sha256").update(password).digest("hex"));',
      'import { bytesToHex } from "@noble/hashes/utils"; const formatHash = (d) => bytesToHex(new Uint8Array(d)); await save({ password: formatHash(await crypto.subtle.digest("SHA-256", enc.encode(password))) });',
      'import { createHash } from "node:crypto"; const updatePasswordHash = (id, hash) => usersRepo.setPassword(id, hash); await updatePasswordHash(id, createHash("sha256").update(password).digest("hex"));',
    ],
  },
  valid: [
    // Bcrypt reads 72 bytes, so a longer password is hashed first.
    'import { createHash } from "node:crypto"; async function store(password) { const digest = createHash("sha512").update(password).digest("base64"); return bcrypt.hash(digest, 12); }',
    'import { createHash } from "node:crypto"; const prehash = (password) => createHash("sha512").update(password).digest("base64"); const store = (password) => bcrypt.hash(prehash(password), 12);',
    'import { createHash } from "node:crypto"; var a = createHash("sha256"); var b = a; var a = b;',
    'const data = await crypto.subtle.digest("SHA-256", encoder.encode(password)); const key = await crypto.subtle.importKey("raw", data, "PBKDF2", false, ["deriveBits"]);',
    'const { createHash } = require("node:crypto"); const { hash } = require("bcrypt"); const store = (password) => hash(createHash("sha512").update(password).digest("base64"), 12);',
    'import { createHash, scrypt } from "node:crypto"; const scryptAsync = promisify(scrypt); const store = (password) => scryptAsync(createHash("sha512").update(password).digest(), salt, 64);',
    'import { createHash } from "node:crypto"; const hash = (text) => bcrypt.hash(text, 12); const store = (password) => hash(createHash("sha512").update(password).digest("base64"));',
    `const ALG = "PBKDF2"; const d = await crypto.subtle.digest("SHA-256", enc.encode(password)); const k = await crypto.subtle.importKey("raw", d, ALG, false, ["deriveKey"]);`,
    `const ALG = { name: "PBKDF2" }; const d = await crypto.subtle.digest("SHA-256", enc.encode(password)); const k = await crypto.subtle.importKey("raw", d, ALG, false, ["deriveKey"]);`,
    `import { createHash } from "node:crypto"; import { hash } from "@node-rs/argon2"; const hashPassword = (text) => hash(text, OPTS); const f = (password) => hashPassword(createHash("sha512").update(password).digest("base64"));`,
    `import { createHash } from "node:crypto"; import { kdf } from "./kdf"; const deriveKey = (text) => kdf(text, OPTS); const f = (password) => deriveKey(createHash("sha512").update(password).digest("base64"));`,
    `import { createHash } from "node:crypto"; import * as argon from "./slow"; const hash = (text) => argon.hash(text); const f = (password) => hash(createHash("sha512").update(password).digest("base64"));`,
    `import { createHash } from "node:crypto"; import { genSalt, hash as slow } from "bcryptjs"; const hash = async (text) => slow(text, await genSalt(10)); const f = (password) => hash(createHash("sha512").update(password).digest("base64"));`,
  ],
});

forms("safe-redirect", {
  invalid: {
    unsafeRedirect: [
      redirect('let returnTo = "/"; if (session) returnTo = session.get("returnTo"); return c.redirect(returnTo);'),
      redirect('let returnTo = "/"; if (raw) returnTo = JSON.parse(raw); return c.redirect(returnTo);'),
      redirect('return c.redirect(new URL(c.req.query("next") ?? "/").origin);'),
      redirect('return c.redirect(new URL(c.req.query("next") ?? "/").origin + "/done");'),
      redirect(
        'const url = new URL(c.req.query("next"), SITE); if (url.origin !== SITE) return; url.host = c.req.query("host"); return c.redirect(url.href);',
      ),
      redirect(
        'let next = c.req.query("next"); if (!ALLOWED.has(next)) return; for (const step of steps) { c.redirect(next); next = c.req.query(step); }',
      ),
      redirect('const url = new URL("/home", SITE); url.host = c.req.query("host"); return c.redirect(url);'),
      redirect('const url = new URL("/home", SITE); url.host = c.req.query("host"); return c.redirect(`${url}`);'),
      redirect(
        'const url = new URL("/home", SITE); url.host = c.req.query("host"); return c.redirect(`${url.origin}/done`);',
      ),
      redirect('const { origin } = new URL(c.req.query("next")); return c.redirect(`${origin}/done`);'),
      redirect(
        'const url = new URL(c.req.query("next")); if (url.hostname.startsWith("www.")) url.hostname = url.hostname.slice(4); return c.redirect(url.href);',
      ),
      redirect(
        'const url = new URL(c.req.url); url.hostname = url.searchParams.get("host"); return c.redirect(url.href);',
      ),
      redirect(
        'let next = c.req.query("next"); if (!ALLOWED.has(next)) next = c.req.query("other"); return c.redirect(next);',
      ),
      redirect('let next = c.req.query("next"); if (!ALLOWED.has(next)) log(next); return c.redirect(next);'),
      redirect('const next = c.req.query("next"); parseAllowedRedirect(next); return c.redirect(next);'),
      redirect(
        'const url = new URL(c.req.url); url.hostname = `${c.req.query("t")}.example.com`; return c.redirect(url);',
      ),
      redirect(
        'const url = new URL(c.req.url); url.hostname = url.hostname.replace("www", c.req.query("t")); return c.redirect(url);',
      ),
      redirect(
        'let next = c.req.query("next"); if (!ALLOWED.has(next)) next = "/"; next = c.req.query("other"); return c.redirect(next);',
      ),
      redirect(
        'const next = c.req.query("next"); for (const step of steps) { if (!ALLOWED.has(next)) break; } return c.redirect(next);',
      ),
      redirect("return c.redirect(`https://example.com${req.body.path}`);"),
      `const go = () => { const url = new URL(new URLSearchParams(location.search).get("next")); if (url.host !== HOST) return; location.assign(url); };`,
      `const go = () => { const url = new URL(new URLSearchParams(location.search).get("next")); if (url.host !== HOST) return; location.href = url; };`,
      'const go = () => { const url = new URL(new URLSearchParams(location.search).get("next")); if (url.host !== HOST) return; location.href = `${url}`; };',
      `const go = () => { const url = new URL(new URLSearchParams(location.search).get("next")); if (url.hostname !== "example.com") return; window.location.replace(url); };`,
      'http.createServer((req, res) => { const host = new URL(req.url, `http://${req.headers.host}`).searchParams.get("host"); res.redirect(`https://${host}/x`); });',
      'http.createServer((req, res) => { const params = new URL(req.url, `http://${req.headers.host}`).searchParams; res.redirect(`https://${params.get("host")}/x`); });',
      `import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); url.host = new URL(c.req.header("referer")).searchParams.get("host"); return c.redirect(url); });`,
      `import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.query("next")); if (!isAllowedUrl(url)) return; url.host = c.req.query("host"); return c.redirect(url.href); });`,
      `import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); url.href = url.href.split("next=").pop(); return c.redirect(url.href); });`,
      'app.get("/", (req, res) => { res.redirect(`${req.query.origin}/x`); });',
      'app.get("/", (req, res) => { const { origin } = req.query; res.redirect(`${origin}/x`); });',
      `import { Hono } from "hono"; app.get("/go", async (c) => { const next = c.req.query("next"); ensureAllowedLength(next); return c.redirect(next); });`,
      // The path of `https://site//evil.com` is `//evil.com`, which is another site.
      "app.use((c) => { const url = new URL(c.req.url); return c.redirect(`${url.pathname}/`); });",
      'app.use((req, res) => { const url = new URL(req.url, `http://${req.headers.host}`); res.redirect(url.href.replace("http:", "https:")); });',
      'app.get("/", (req, res) => { const { origin } = req.query; res.redirect(origin); });',
      'app.get("/", (c) => { const next = new URL(c.req.query("next")); return c.redirect(`${next.origin}/x`); });',
      "const back = (c, returnTo) => { const target = new URL(returnTo); return c.redirect(isPreview ? `${SITE}${target.pathname}` : target.toString()); };",
      'app.get("/", (c) => { let next = c.req.query("next"); const DEFAULT = c.req.query("d"); if (!ALLOWED.has(next)) next = DEFAULT; return c.redirect(next); });',
      'app.get("/", (c) => { const returnTo = c.get("returnTo"); const u = new URL(returnTo); return c.redirect(c.x ? `https://example.com${u.pathname}` : u.href); });',
      'const go = () => { const url = new URL(new URLSearchParams(location.search).get("next")); location.href = url.host === HOST ? url.href : "/"; };',
      'app.get("/", (c) => { const url = new URL(SITE); url.host = c.req.query("h"); return c.redirect(isPreview ? `${SITE}${url.pathname}` : url.href); });',
      'app.get("/", (c) => { const { search } = c.req.query(); return c.redirect(`https://example.com${search}`); });',
      'app.get("/", (c) => { const { pathname } = c.req.query(); return c.redirect(`https://example.com${pathname}`); });',
    ],
  },
  valid: [
    redirect(
      'const next = c.req.query("next"); if (!(await isAllowedRedirect(next))) return; return c.redirect(next);',
    ),
    redirect('const next = c.req.query("next"); if (!/^[a-z]+$/.test(next)) return; return c.redirect(next);'),
    redirect('const next = c.req.query("next"); if (!next.match(/^[a-z]+$/)) return; return c.redirect(next);'),
    redirect('let path = "/"; if (isAdmin) path = "/admin"; return c.redirect(path);'),
    redirect("return c.redirect(new URL(c.req.url).origin);"),
    redirect(
      'switch (kind) { case "back": { const next = c.req.query("next"); if (!ALLOWED.has(next)) return; return c.redirect(next); } }',
    ),
    'import { notFound, redirect } from "next/navigation"; export default async function Page({ searchParams }) { const { next } = await searchParams; if (!ALLOWED.has(next)) notFound(); redirect(next); }',
    redirect(
      'const url = new URL(c.req.url); if (url.hostname.startsWith("www.")) { url.hostname = url.hostname.slice(4); return c.redirect(url.toString(), 301); }',
    ),
    redirect(
      'const url = new URL(c.req.url); url.hostname = url.hostname.replace("www.", ""); return c.redirect(url.href);',
    ),
    redirect(
      'const url = new URL("/home", SITE); url.host = c.req.query("host"); if (!ORIGINS.has(url.origin)) return; return c.redirect(url);',
    ),
    redirect('const url = new URL(c.req.url); url.href = url.href.replace("http:", "https:"); return c.redirect(url);'),
    redirect("let next = routes.home; if (isAdmin) next = routes.admin; return c.redirect(next);"),
    redirect('let next = c.req.query("next"); if (!ALLOWED.has(next)) next = "/"; return c.redirect(next);'),
    redirect('const next = c.req.query("next"); if (!ALLOWED.includes(next as Path)) return; return c.redirect(next);'),
    redirect('const next = c.req.query("next"); assertAllowedRedirect(next); return c.redirect(next);'),
    redirect(
      'switch (kind) { case "back": { const next = c.req.query("next"); if (!ALLOWED.has(next)) break; return c.redirect(next); } }',
    ),
    redirect(`let u0 = routes.home; ${lets} return c.redirect(u40);`),
    // A link can't change the `Host` header that the visitor's browser sends.
    'const go = (request) => { const url = new URL(request.url); url.host = request.headers.get("x-forwarded-host") ?? url.host; return NextResponse.redirect(url); };',
    redirect('return c.redirect(`https://${c.req.header("host")}${c.req.path}`);'),
    redirect("return c.redirect(`https://${req.headers.host}${req.originalUrl}`);"),
    "export function middleware(request) { const url = new URL(request.url); url.href = `${url.origin}/login?next=${encodeURIComponent(url.pathname)}`; return NextResponse.redirect(url); }",
    'export default { async fetch(request) { const url = new URL(request.url); if (url.hostname === "example.com") { url.hostname = `www.${url.hostname}`; return Response.redirect(url.href, 301); } } };',
    'import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); url.href = `${url.origin}/login`; return c.redirect(url.href); });',
    'import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); url.href = `${url.origin}/login`; return c.redirect(url); });',
    `import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); url.href = url.href + "/"; return c.redirect(url.href); });`,
    `import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); url.href = new URL("/x", url).href; return c.redirect(url.href); });`,
    'import { Hono } from "hono"; app.get("/go", async (c) => { let url = new URL(c.req.url); url.href = `${url.origin}/login`; return c.redirect(url); });',
    'import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); if (!url.hostname.startsWith("www.")) { url.hostname = `www.${url.hostname}`; return c.redirect(url.href, 301); } });',
    `import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); url.hostname = "www." + url.hostname; return c.redirect(url.href, 301); });`,
    `import { Hono } from "hono"; app.get("/go", async (c) => { const url = new URL(c.req.url); const host = url.hostname.replace("www.", ""); url.hostname = host; return c.redirect(url.href, 301); });`,
    "export default { async fetch(request) { const url = new URL(request.url); url.hostname = `www.${url.hostname}`; return Response.redirect(url.toString(), 301); } };",
    'export default { async fetch(request) { const url = new URL(request.url); const [sub] = url.hostname.split("."); url.hostname = `${sub}.example.com`; return Response.redirect(url.toString(), 301); } };',
    'app.use((req, res) => { const host = req.headers.host.split(":")[0]; res.redirect(`https://${host}:8443${req.url}`); });',
    'app.use((req, res) => { const host = req.headers.host.replace(/^www\\./, ""); res.redirect(301, `https://${host}${req.url}`); });',
    `import { Hono } from "hono"; app.get("/go", async (c) => { const next = c.req.query("next"); assert(ALLOWED.has(next)); return c.redirect(next); });`,
    `import { Hono } from "hono"; app.get("/go", async (c) => { const next = c.req.query("next"); invariant(ALLOWED.has(next), "no"); return c.redirect(next); });`,
    `import { Hono } from "hono"; app.get("/go", async (c) => { let next = c.req.query("next"); if (next && !ALLOWED.has(next)) next = "/"; return c.redirect(next ?? "/"); });`,
    `import { Hono } from "hono"; app.get("/go", async (c) => { let next = c.req.query("next") ?? "/"; if (!ALLOWED.has(next)) next = DEFAULT_PATH; return c.redirect(next); });`,
    `import { Hono } from "hono"; app.get("/go", async (c) => { let next = c.req.query("next") ?? "/"; if (!ALLOWED.has(next)) { log("bad"); next = "/"; } return c.redirect(next); });`,
    "const go = async (c, session) => { const url = new URL(url); return c.redirect(url); };",
    "const go = async (c, session) => { const url = new URL(url.href); url.host = url; return c.redirect(url); };",
    "const go = async (c, session) => { const { origin } = new URL(origin); return c.redirect(`${origin}/x`); };",
    "const go = async (c, session) => { let url; url = new URL(url.origin); url.host = url.host; return c.redirect(url); };",
    "const go = async (c, session) => { const a = new URL(c.req.url); const b = new URL(a); b.href = a.href; a.href = b.href; return c.redirect(a); };",
    "const go = async (c, session) => { const url = new URL(c.req.url); url.host = new URL(url).host; return c.redirect(url); };",
    'const go = async (c, session) => { const url = new URL("/login", c.req.url); url.href = `${url.origin}${url.pathname}?next=1`; return c.redirect(url); };',
    "const go = () => { const url = new URL(location.href); url.href = `${url.origin}/x`; location.href = url.href; };",
    'app.use((c) => { const url = new URL(c.req.url); return c.redirect(url.href.replace("http:", "https:"), 301); });',
    "app.use((c) => { const url = new URL(c.req.url); return c.redirect(`${url.origin}${url.pathname}/`); });",
    'const go = () => { const next = new URLSearchParams(location.search).get("next"); const url = new URL(next, location.origin); if (url.origin !== location.origin) return; location.href = url.href; };',
    'const go = () => { const next = new URLSearchParams(location.search).get("next"); const url = new URL(next, location.origin); if (url.origin !== window.location.origin) return; window.location.assign(url); };',
    'const go = () => { const next = new URLSearchParams(location.search).get("next"); const url = new URL(next, location.origin); if (location.origin !== url.origin) return; location.href = `${url}`; };',
    'app.get("/", (req, res) => { let origin = req.headers.origin; if (!origin) origin = "https://a.example.com"; res.redirect(`${origin}/x`); });',
    "function back(origin) { return Response.redirect(`${origin}/x`); } export default { fetch(req) { const { origin } = new URL(req.url); return back(origin); } };",
    'app.get("/", (c) => { const next = c.req.query("next"); ensureSafe(next); return c.redirect(next); });',
    'app.get("/", (c) => { const next = c.req.query("next"); ensureAllowed(next); return c.redirect(next); });',
    'app.get("/", (c) => { const next = c.req.query("next"); ensureTrustedUrl(next); return c.redirect(next); });',
    'app.get("/", (c) => { const next = c.req.query("next"); ensureSameOrigin(next); return c.redirect(next); });',
    'const go = () => { const url = new URL(new URLSearchParams(location.search).get("next"), location.origin); if (url.origin !== location.origin) return; location.href = `${url}`; };',
    'export default { fetch(request) { const { pathname, search } = new URL(request.url); return Response.redirect("https://new.example.com" + pathname + search, 301); } };',
  ],
});

/** Forty lines such as `if (a[0]) q = q + " AND c0 = $1";`. The time to read them must not double with each. */
const manyLines = Array.from({ length: 40 }, (_, i) => `if (a[${i}]) q = q + " AND c${i} = $1";`).join(" ");

forms("no-raw-sql-sinks", {
  invalid: {
    dynamicRawSql: [
      // `id--` begins a comment.
      'const h = async (c) => { const cols = c.req.query("cols").split(",").filter((f) => /^[\\w-]+$/.test(f)); return db.execute(sql.raw(`SELECT ${cols.join(",")} FROM t`)); };',
      "const Query = z.object({ col: z.string().refine((s) => /^[\\w-]+$/.test(s)) }); const h = async (c) => { const { col } = Query.parse(await c.req.json()); return db.execute(sql.raw(`SELECT ${col} FROM t`)); };",
      "const Query = z.object({ col: z.string().regex(/^[\\w-]+$/) }); const h = async (c) => { const { col } = Query.parse(await c.req.json()); return db.execute(sql.raw(`SELECT ${col} FROM t`)); };",
    ],
    interpolatedSql: [
      "const isKnown = COLUMNS.has(sort); export function list(sort: string) { if (!isKnown) return; return db.query(`SELECT * FROM t ORDER BY ${sort}`); }",
      `async function find(db, a, name: string) { let q = "SELECT * FROM t"; ${manyLines} q = q + " AND name = '" + name + "'"; return db.query(q); }`,
      // `fail` of SvelteKit returns an answer. Only `error` and `redirect` throw.
      'import { fail } from "@sveltejs/kit"; const f = async ({ request, locals }) => { const sort = (await request.formData()).get("sort"); if (!COLUMNS.has(sort)) fail(400); return locals.db.query(`SELECT * FROM t ORDER BY ${sort}`); };',
      "const h = async (req) => { const { name } = req.body; await ensureKnownUser(name); return db.query(`SELECT * FROM t WHERE n = '${name}'`); };",
      "const h = async (req) => { const { name } = req.body; await ensureLocalUser(name); return db.query(`SELECT * FROM t WHERE n = '${name}'`); };",
    ],
  },
  valid: [
    `async function find(db, a) { let q = "SELECT * FROM t"; ${manyLines} return db.query(q); }`,
    'const h = async (c) => { const sort = c.req.query("s"); if (!COLUMNS.has(sort)) return; return db.transaction(async (tx) => tx.execute(sql.raw(`SELECT * FROM t ORDER BY ${sort}`))); };',
    'import { error } from "@sveltejs/kit"; const f = async ({ request, locals }) => { const sort = (await request.formData()).get("sort"); if (!COLUMNS.has(sort)) error(400); return locals.db.query(`SELECT * FROM t ORDER BY ${sort}`); };',
  ],
});

forms("no-sensitive-output", {
  invalid: {
    errorResponse: [
      failure(
        "if (!(err instanceof HTTPException)) return c.json({ error: err.message }, 500); return err.getResponse();",
      ),
      failure("if (err instanceof AppError || err instanceof Error) return c.json({ error: err.message }, 500);"),
      "const fail = (c, error: string) => c.json({ error }, 500); try { run(); } catch (e) { fail(c, `${e}`); }",
      "const fail = (c, error: string) => c.json({ error }, 500); try { run(); } catch (e) { fail(c, e.toString()); }",
      "const fail = (c, error: string) => c.json({ error }, 500); try { run(); } catch (e) { const message = e.message; fail(c, message); }",
    ],
  },
  valid: [
    failure(
      "if (!(err instanceof HTTPException)) return c.json({ error: 'Failed' }, 500); return c.json({ error: err.message }, 400);",
    ),
    failure("if (err instanceof AppError || err instanceof HTTPException) return c.json({ error: err.message }, 400);"),
  ],
});

forms("require-catch-binding", {
  invalid: {
    missingBinding: ["const check = (c, next) => { try { verifySignature(body, header); } catch { return next(); } };"],
  },
});

// Drizzle's `and()` of nothing is `undefined`, and a write with that condition reaches every row.
forms("drizzle-write-needs-where", {
  invalid: {
    updateMissingWhere: [
      "async function f(name?: string) { const filters = []; if (name) { filters.push(eq(users.name, name)); } await db.update(users).set(row).where(and(...filters)); }",
    ],
    deleteMissingWhere: [
      "async function f(name?: string) { const filters: SQL[] = []; if (name) filters.push(eq(users.name, name)); await db.delete(users).where(and(...filters)); }",
      "async function f(name?: string) { const filters: SQL[] = []; name && filters.push(eq(users.name, name)); await db.delete(users).where(and(...filters)); }",
      "async function f(name?: string) { const filters = []; if (name) filters.push(eq(users.name, name)); const where = and(...filters); await db.delete(users).where(where); }",
      "async function f(ids: string[]) { const filters = []; for (const id of ids) { filters.push(eq(users.id, id)); } await db.delete(users).where(or(...filters)); }",
      "async function f(filters: SQL[]) { await db.delete(users).where(and(...filters)); }",
      "async function f(filters: readonly SQL[]) { await db.delete(users).where(and(...filters)); }",
      "async function f(filters: Array<SQL>) { await db.delete(users).where(and(...filters)); }",
      "async function f(...filters: SQL[]) { await db.delete(users).where(and(...filters)); }",
      "async function f(ids: string[]) { await db.delete(users).where(or(...ids.map((id) => eq(users.id, id)))); }",
      "async function f() { const rows = await db.select().from(old); await db.delete(users).where(or(...rows.map((row) => eq(users.id, row.id)))); }",
      "async function f(a, b) { await db.delete(users).where(and(...[a && eq(users.a, a), b && eq(users.b, b)].filter(Boolean))); }",
      "async function f(name) { const filters = [name ? eq(users.name, name) : undefined]; await db.delete(users).where(and(...filters)); }",
      "async function f(name) { const filters = []; filters.push(name ? eq(users.name, name) : undefined); await db.delete(users).where(and(...filters)); }",
      "async function f(ids: string[]) { const filters = ids.map((id) => eq(users.id, id)); await db.delete(users).where(or(...filters)); }",
      "async function f() { const filters = filters.map(same); await db.delete(users).where(and(...filters)); }",
      "async function f() { const filters = []; filters.push(...filters.map(same)); await db.delete(users).where(and(...filters)); }",
      "async function f() { const a = [], b = []; a.push(...b); b.push(...a); await db.delete(users).where(and(...a)); }",
      // Neither check says that there is one.
      "async function f(filters: SQL[]) { if (filters.length > 100) return; await db.delete(users).where(and(...filters)); }",
      "async function f(filters: SQL[]) { if (filters.length === 0) log('all'); await db.delete(users).where(and(...filters)); }",
      // The condition comes after the write.
      "async function f(filters: SQL[]) { const all = []; await db.delete(users).where(and(...all)); all.push(eq(users.id, id)); }",
    ],
  },
  valid: [
    // One condition is always there.
    "async function f(name?: string) { const filters: SQL[] = [eq(users.team, team)]; if (name) filters.push(eq(users.name, name)); await db.delete(users).where(and(...filters)); }",
    "async function f(name?: string) { const filters: SQL[] = []; if (name) filters.push(eq(users.name, name)); filters.push(eq(users.team, team)); await db.delete(users).where(and(...filters)); }",
    "async function f(filters: SQL[]) { await db.delete(users).where(and(eq(users.team, team), ...filters)); }",
    "async function f(filters: SQL[]) { await db.delete(users).where(and(...[eq(users.team, team), ...filters])); }",
    'const NAMES = ["a", "b"]; await db.delete(users).where(or(...NAMES.map((name) => eq(users.name, name))));',
    // Its type says so.
    "async function f(...where: readonly [SQL, ...SQL[]]) { await db.delete(users).where(and(...where)); }",
    "async function f(ids: readonly [string, ...string[]]) { await db.delete(users).where(or(...ids.map((id) => eq(users.id, id)))); }",
    "async function f(query) { let filters: SQL[]; filters = filtersOf(query); await db.delete(users).where(and(...filters)); }",
    // A list made of itself.
    "async function f() { const filters = filters.map(same); await db.select().from(users).where(and(...filters)); }",
    // An empty one never gets here.
    "async function f(filters: SQL[]) { if (filters.length === 0) return; await db.delete(users).where(and(...filters)); }",
    "async function f(ids: string[]) { if (!ids.length) throw new Error('none'); await db.delete(users).where(or(...ids.map((id) => eq(users.id, id)))); }",
    "async function f(ids: string[]) { if (ids.length > 0) { await db.delete(users).where(or(...ids.map((id) => eq(users.id, id)))); } }",
    "async function f(ids?: string[]) { if (ids === undefined || ids.length < 1) return; await db.delete(users).where(or(...ids.map((id) => eq(users.id, id)))); }",
    "async function f(ids: string[]) { return ids.length ? db.delete(users).where(or(...ids.map((id) => eq(users.id, id)))) : []; }",
    // Another function fills it, or made it.
    "async function f() { const filters: SQL[] = []; addTeam(filters); await db.delete(users).where(and(...filters)); }",
    "async function f(query) { await db.delete(users).where(and(...filtersOf(query))); }",
    // A read of every row is a list page.
    "async function f(filters: SQL[]) { return await db.select().from(users).where(and(...filters)); }",
  ],
});
