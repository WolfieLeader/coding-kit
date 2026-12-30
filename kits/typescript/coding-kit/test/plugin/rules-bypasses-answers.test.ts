import { createTester, getRule, type Cases } from "./rule-tester.ts";

const ts = createTester("ts");

const reported = (messageId: string, codes: readonly string[], options?: readonly unknown[]): Cases["invalid"] =>
  codes.map((code) => ({
    code,
    errors: [{ messageId }],
    ...(options === undefined ? {} : { options: options as never }),
  }));

ts.run("safe-redirect: other routers, names and places", getRule("safe-redirect"), {
  valid: [
    `import { redirect } from "@tanstack/react-router"; throw redirect({ to: "/login", search: { redirect: location.href } });`,
    `import { redirect } from "@tanstack/react-router"; throw redirect({ to: "/posts/$id", params: { id } });`,
    `import { NextResponse as Res } from "next/server"; export const GET = () => Res.redirect("https://docs.example.com/start");`,
    `export const GET = ({ redirect, url }) => redirect("/login");`,
    // Not the one of Astro, and not of a web framework.
    `const { redirect } = shell; redirect(req.query.next);`,
    `location.host = "docs.example.com";`,
    `location.protocol = "https:";`,
    `const loc = window.location; loc.href = "/home";`,
    `const h = new Map(); h.set("Location", req.query.next);`,
    "export const GET = (req) => Response.redirect(`https://app.example.com/${req.query.next}`);",
    "export const go = (next) => Response.redirect(`https://app.example.com/${next}`);",
    // The helper does what its name says.
    `function safeRedirect(to: string) { const url = new URL(to, "https://own.example"); return url.origin === "https://own.example" ? url.href : "/"; }
     export const GET = (req) => Response.redirect(safeRedirect(req.query.next));`,
    `const PAGES = new Set(["/home", "/account"]);
     function safeRedirect(to: string) { const page = to.trimEnd().toLowerCase(); return PAGES.has(page) ? page : "/"; }
     export const GET = (req) => Response.redirect(safeRedirect(req.query.next));`,
    // Another file has the helper.
    `import { safeRedirect } from "./urls"; export const GET = (req) => Response.redirect(safeRedirect(req.query.next));`,
  ],
  invalid: reported("unsafeRedirect", [
    `import { redirect } from "@tanstack/react-router"; throw redirect({ to: req.query.next });`,
    `import { NextResponse as Res } from "next/server"; export const GET = (req) => Res.redirect(req.nextUrl.searchParams.get("next"));`,
    `export const onRequest = ({ redirect, url }) => redirect(url.searchParams.get("next"));`,
    `const { redirect } = Astro; redirect(Astro.url.searchParams.get("next"));`,
    `const next = new URLSearchParams(location.search).get("next"); location.host = next;`,
    `const next = new URLSearchParams(location.search).get("next"); window.location.hostname = next;`,
    `const next = new URLSearchParams(location.search).get("next"); location.protocol = next;`,
    `const next = new URLSearchParams(location.search).get("next"); const loc = window.location; loc.href = next;`,
    `const next = new URLSearchParams(location.search).get("next"); const loc = window.location; loc.assign(next);`,
    `export const GET = (req) => { const h = new Headers(); h.set("Location", req.query.next); return new Response(null, { status: 302, headers: h }); };`,
    "export const go = (next: string) => Response.redirect(`https://app.example.com${next}`);",
    // What the helper lets through.
    ...[
      `return to.trimStart().startsWith("/") ? to : "/";`,
      `return to.startsWith("//") || to.startsWith("http") || to.includes("\\t") || to.includes("\\n") || to.includes("\\r") || to.startsWith("/\\\\") || to.startsWith(".") ? "/" : to;`,
      `return to.toUpperCase().startsWith("HTTPS://OWN.EXAMPLE") ? "/" : to;`,
      `return URL.canParse(to) ? "/" : to;`,
      // Nobody can tell what \`clean\` does, so the name of the helper is no proof.
      `return clean(to) ? to : to;`,
    ].map(
      (body) =>
        `function safeRedirect(to: string) { ${body} } export const GET = (req) => Response.redirect(safeRedirect(req.query.next));`,
    ),
    // A page runs these, and the check looks for \`javascript:\` in lower case only.
    `function safeRedirect(to: string) { return to.startsWith("javascript:") || to.startsWith("data:") || to.includes("evil") || to.includes("//") ? "/" : to; }
     location.href = safeRedirect(new URLSearchParams(location.search).get("next"));`,
  ]),
});

ts.run("no-raw-html-answer: other types and other servers", getRule("no-raw-html-answer"), {
  valid: [
    `new Response(req.query.q, { headers: { "content-type": "text/plain" } });`,
    `export const GET = (c) => c.body(c.req.query("q"), 200, { "content-type": "text/plain" });`,
    `app.get("/", (request, reply) => { reply.type("text/plain").send(request.query.q); });`,
    `app.get("/", (request, reply) => { reply.send(request.query.q); });`,
    `app.post("/", (req, res) => { res.send(req.body); });`,
    `app.get("/", (req, res) => { res.type("txt"); res.send(req.query.q); });`,
    `app.get("/", (req, res) => { res.setHeader("content-type", "text/plain"); res.send(req.query.q); });`,
    `app.get("/", (req, res) => { res.send({ q: req.query.q }); });`,
  ],
  invalid: reported("rawAnswer", [
    'new Response(`<svg><text>${req.query.q}</text></svg>`, { headers: { "content-type": "image/svg+xml" } });',
    'new Response(`<p>${req.query.q}</p>`, { headers: { "Content-Type": "application/xhtml+xml" } });',
    'import { NextResponse } from "next/server"; new NextResponse(`<p>${req.query.q}</p>`, { headers: { "content-type": "text/html" } });',
    'export const GET = (c) => c.body(`<p>${c.req.query("q")}</p>`, 200, { "content-type": "text/html" });',
    'export const GET = (c) => c.newResponse(`<p>${c.req.query("q")}</p>`, 200, { "content-type": "text/html" });',
    `app.get("/", (request, reply) => { reply.type("text/html").send(request.query.q); });`,
    `app.get("/", (request, reply) => { reply.header("content-type", "text/html").send(request.query.q); });`,
    `app.get("/", (req, res) => { res.send(req.query.q); });`,
    'app.get("/", (req, res) => { res.send(`No page ${req.params.name}`); });',
  ]),
});

ts.run("no-raw-html-sinks: HTML reads names in any case", getRule("no-raw-html-sinks"), {
  valid: [
    `el.setAttribute("SRCDOC", "<p></p>");`,
    `const frame = document.createElement("iframe"); frame.setAttribute("sandbox", "ALLOW-FORMS"); frame.srcdoc = html;`,
  ],
  invalid: reported("rawHtml", [
    `el.setAttribute("SRCDOC", html);`,
    `const frame = document.createElement("iframe"); frame.setAttribute("sandbox", "ALLOW-SCRIPTS ALLOW-SAME-ORIGIN"); frame.srcdoc = html;`,
  ]),
});

const CRYPTO = `import crypto from "node:crypto";\n`;

ts.run("no-weak-crypto: fixed IVs, Web Crypto hashes and old names", getRule("no-weak-crypto"), {
  valid: [
    `${CRYPTO}crypto.createCipheriv("aes-256-gcm", key, new Uint8Array(12).fill(counter));`,
    `${CRYPTO}crypto.createCipheriv("aes-256-gcm", key, Uint8Array.of(...counter));`,
    `await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);`,
    `await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" }, key, 256);`,
    // SHA-1 is still sound inside OAEP, and old keys need it.
    `await crypto.subtle.importKey("spki", key, { name: "RSA-OAEP", hash: "SHA-1" }, false, ["encrypt"]);`,
    `${CRYPTO}crypto.createCipheriv("aes-256-gcm", key, crypto.randomBytes(12));`,
  ],
  invalid: [
    ...reported("staticIv", [
      `${CRYPTO}crypto.createCipheriv("aes-256-gcm", key, new Uint8Array(12).fill(0));`,
      `${CRYPTO}crypto.createCipheriv("aes-256-gcm", key, Buffer.alloc(12).fill(0));`,
      `${CRYPTO}crypto.createCipheriv("aes-256-gcm", key, Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12));`,
      `await crypto.subtle.encrypt({ name: "AES-GCM", iv: new Uint8Array(12).fill(7) }, key, data);`,
    ]),
    ...reported("weakHash", [
      `await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);`,
      `await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: { name: "SHA-1" } }, false, ["sign"]);`,
      `await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-1" }, true, ["sign"]);`,
      `await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-1" }, key, 256);`,
      `await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-1" }, key, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);`,
    ]),
    ...reported("weakCipher", [
      `${CRYPTO}crypto.createCipheriv("des3", key, iv);`,
      `${CRYPTO}crypto.createCipheriv("desx", key, iv);`,
      `${CRYPTO}crypto.createCipheriv("DES3", key, iv);`,
    ]),
  ],
});

const JWT = `import jwt from "jsonwebtoken";\n`;
const JOSE = `import { createRemoteJWKSet, jwtVerify } from "jose"; const keys = createRemoteJWKSet(new URL(JWKS));\n`;

ts.run("require-token-checks: algorithms, claims that only get read, and Hono", getRule("require-token-checks"), {
  valid: [
    `${JWT}jwt.verify(token, publicKey, { issuer, audience, algorithms: ["RS256"] });`,
    `${JWT}jwt.verify(token, publicKey, options);`,
    // With a secret, only the HMAC algorithms pass.
    `${JWT}jwt.verify(token, process.env.JWT_SECRET, { issuer });`,
    `${JOSE}async function read(token) { const { payload } = await jwtVerify(token, keys); if (payload.iss !== ISSUER) throw new Error("no"); return payload; }`,
    `${JOSE}async function read(token) { const { payload } = await jwtVerify(token, keys); if (!ISSUERS.has(payload.iss)) throw new Error("no"); return payload; }`,
    `${JOSE}async function read(token) { const { payload: { iss } } = await jwtVerify(token, keys); if (iss !== ISSUER) throw new Error("no"); }`,
    `${JOSE}async function read(token) { const { payload } = await jwtVerify(token, keys); assertIssuer(payload.iss); return payload; }`,
    `import { verify } from "hono/jwt"; await verify(token, secret, { alg: "HS256", iss: ISSUER });`,
    `import { sign, verify } from "hono/jwt"; await sign({ sub, exp }, secret); await verify(token, secret, "HS256");`,
    `import { verify } from "hono/jwt"; const claims = await verify(token, secret, "HS256"); if (claims.type !== "session") throw new Error("no");`,
  ],
  invalid: [
    ...reported("openAlgorithm", [
      `${JWT}jwt.verify(token, publicKey, { issuer, audience });`,
      `${JWT}jwt.verify(token, publicKey);`,
      `import { verify } from "jsonwebtoken"; verify(token, getKey, { issuer }, done);`,
    ]),
    ...reported("unbound", [
      `${JOSE}async function read(token) { const { payload } = await jwtVerify(token, keys); console.log(payload.iss); return payload; }`,
      `${JOSE}async function read(token) { const { payload } = await jwtVerify(token, keys); logger.info({ iss: payload.iss }, "read"); return payload; }`,
      `import { verify } from "hono/jwt"; await verify(token, secret, "HS256");`,
      `import { verify } from "hono/jwt"; await verify(token, secret, { alg: "HS256" });`,
    ]),
  ],
});

const WS = `import { WebSocketServer } from "ws";\n`;
const PING = `setInterval(() => { for (const ws of wss.clients) ws.ping(); }, 30_000);`;

ts.run("websocket-server-security: an origin that nothing compares", getRule("websocket-server-security"), {
  valid: [
    `${WS}const wss = new WebSocketServer({ server, maxPayload: 1024, verifyClient: ({ origin }) => origin === SITE }); ${PING}`,
    `${WS}const wss = new WebSocketServer({ server, maxPayload: 1024 }); wss.on("connection", (ws, req) => { if (!ORIGINS.has(req.headers.origin)) ws.close(); }); ${PING}`,
    `${WS}const wss = new WebSocketServer({ server, maxPayload: 1024 }); wss.on("connection", (ws, req) => { const origin = req.headers.origin ?? ""; if (!origin.endsWith(".example.com")) ws.close(); }); ${PING}`,
    `${WS}const wss = new WebSocketServer({ server, maxPayload: 1024 }); wss.on("connection", (ws, req) => { if (new URL(req.headers.origin).host !== HOST) ws.close(); }); ${PING}`,
    `${WS}const wss = new WebSocketServer({ server, maxPayload: 1024 }); wss.on("connection", (ws, req) => { if (!isAllowed(req.headers.origin)) ws.close(); }); ${PING}`,
  ],
  invalid: [
    ...reported("originNotChecked", [
      `${WS}const wss = new WebSocketServer({ server, maxPayload: 1024 }); wss.on("connection", (ws, req) => { console.log(req.headers.origin); }); ${PING}`,
      `${WS}const wss = new WebSocketServer({ server, maxPayload: 1024 }); wss.on("connection", (ws, req) => { const { origin } = req.headers; logger.info({ origin }, "opened"); }); ${PING}`,
      `${WS}const wss = new WebSocketServer({ server, maxPayload: 1024 }); fetch(cfg.origin); if (cfg.origin === "x") start(); ${PING}`,
    ]),
    {
      code: `${WS}const wss = new WebSocketServer(); ${PING}`,
      errors: [{ messageId: "unboundedPayload" }, { messageId: "originNotChecked" }],
    },
  ],
});

ts.run("no-dynamic-regexp: other texts, other names, and loops", getRule("no-dynamic-regexp"), {
  valid: [
    `"abc".match(/b/); "abc".match(PATTERN);`,
    `"abc".match(isLong ? /b/ : /c/);`,
    `function find(text: string, req) { return text.match(new RegExp(RegExp.escape(req.query.p))); }`,
    `router.match(req.params.p);`,
    `const R = RegExp; new R("^a$");`,
    `const LINE = new RegExp("^foo\\\\d+$"); for (const line of lines) LINE.test(line);`,
    // Each round has another pattern, or needs its own \`lastIndex\`.
    `for (const word of WORDS) found.push(new RegExp(RegExp.escape(word)));`,
    `for (const line of lines) { const at = new RegExp("a", "g"); at.exec(line); }`,
    `for (const line of lines) later.push(() => new RegExp("^foo$"));`,
    `for (const name of ["a", "b"]) { const line = new RegExp(\`^\${name}$\`); use(line); }`,
  ],
  invalid: [
    ...reported("dynamicStringPattern", [
      `"abc".match(c.req.query("p") ?? "");`,
      `"abc".match(req.params.p);`,
      `"abc".search(req.query.p);`,
      `"abc".match(req.query.p ? req.query.p : "a");`,
    ]),
    ...reported("dynamic", [
      `const R = RegExp; new R(req.query.p);`,
      `Reflect.construct(RegExp, [req.query.p]);`,
      `new globalThis.RegExp(req.query.p);`,
    ]),
    ...reported("inLoop", [
      `for (const line of lines) if (new RegExp("^foo\\\\d+$").test(line)) count += 1;`,
      `while (hasMore()) { const line = new RegExp("^foo$", "i"); read(line); }`,
      `const WORD = "foo"; for (const line of lines) new RegExp(\`^\${WORD}$\`).test(line);`,
    ]),
  ],
});

ts.run("bounded-decompress: Bun, stream classes, and what limits nothing", getRule("bounded-decompress"), {
  valid: [
    `Bun.gzipSync(data);`,
    `import zlib from "node:zlib"; pipeline(src, new zlib.Gunzip(), limitBytes(1024), dst);`,
    `import { Gunzip } from "fflate"; const gunzip = new Gunzip((chunk) => { size += chunk.length; if (size > MAX) throw new Error("too large"); });`,
    `body.pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream()).pipeThrough(limitBytes(1024));`,
  ],
  invalid: [
    ...reported("unboundedBun", [
      `Bun.gunzipSync(data);`,
      `Bun.inflateSync(await req.arrayBuffer());`,
      `Bun.zstdDecompressSync(data);`,
      `await Bun.zstdDecompress(data);`,
      `import { gunzipSync } from "bun"; gunzipSync(data);`,
    ]),
    ...reported("unboundedNodeStream", [
      `import zlib from "node:zlib"; src.pipe(new zlib.Gunzip()).pipe(createWriteStream("out"));`,
      `import { Inflate } from "node:zlib"; const inflate = new Inflate(); src.pipe(inflate);`,
    ]),
    ...reported("unboundedFflateStream", [
      `import * as fflate from "fflate"; const gunzip = new fflate.Gunzip((chunk) => { chunks.push(chunk); });`,
      `import { Inflate } from "fflate"; const inflate = new Inflate(); inflate.ondata = (chunk) => chunks.push(chunk);`,
    ]),
    ...reported("unboundedWebStream", [
      `body.pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream());`,
    ]),
  ],
});

ts.run("no-plain-http: IPv6 and Node's own client", getRule("no-plain-http"), {
  valid: [
    `fetch("http://[::1]:3000/api");`,
    `fetch("http://[fd12:3456:789a::1]/api");`,
    `fetch("http://[fe80::1]/api");`,
    `fetch("http://[::ffff:127.0.0.1]/api");`,
    `import http from "node:http"; http.get("http://localhost:3000/health");`,
    `import http from "node:http"; http.createServer(handler).listen(3000);`,
  ],
  invalid: reported("plainHttp", [
    `fetch("http://[2606:4700:4700::1111]/api");`,
    `import http from "node:http"; http.get("http://api.example.com/users", read);`,
    `import { request } from "http"; request("http://api.example.com/users");`,
  ]),
});

ts.run("no-host-header-link: the URL of the request, and a host that is set later", getRule("no-host-header-link"), {
  valid: [
    `export const GET = (req) => Response.redirect(new URL("/login", req.url));`,
    "export const GET = (req) => NextResponse.redirect(new URL(`/verify?token=${token}`, req.url));",
    `const { pathname } = new URL(req.url); await sendMail({ to, text: pathname });`,
    `const url = new URL(target); url.host = req.headers.host; await fetch(url);`,
    "await sendMail({ to, link: new URL(`/reset?token=${t}`, SITE) });",
  ],
  invalid: reported("hostInLink", [
    "await sendMail({ to, link: new URL(`/reset?token=${t}`, req.url).href });",
    "const link = new URL(`/reset?token=${t}`, req.url); await sendMail({ to, text: `Open ${link}` });",
    'const link = new URL("/reset", request.url); link.searchParams.set("token", t); await sendMail({ to, text: link.href });',
    'const u = new URL("/reset", SITE); u.host = req.headers.host; await sendMail({ to, text: u.href });',
  ]),
});

ts.run("no-tls-verify-off: a longer check that checks nothing, and Effect's client", getRule("no-tls-verify-off"), {
  valid: [
    `https.request({ checkServerIdentity: (host, cert) => { if (cert.fingerprint256 !== PIN) return new Error("no"); return undefined; } });`,
    `https.request({ checkServerIdentity: (host, cert) => { if (cert.fingerprint256 !== PIN) throw new Error("no"); } });`,
    `https.request({ checkServerIdentity: (host, cert) => { assertPinned(cert); } });`,
    `https.request({ checkServerIdentity: (host, cert) => { const error = tls.checkServerIdentity(host, cert); return error; } });`,
    {
      code: `import { DrizzlePostgresClient } from "drizzle-orm/postgres/client/effect"; DrizzlePostgresClient.layer({ url, ssl: "verify-full" });`,
      options: [{ drizzleExplicitSsl: true }],
    },
  ],
  invalid: [
    ...reported("noopServerIdentity", [
      `https.request({ checkServerIdentity: (h) => { void h; return undefined; } });`,
      `https.request({ checkServerIdentity: (h) => { console.log(h); } });`,
      `https.request({ checkServerIdentity: (h, cert) => { if (cert) { return; } return undefined; } });`,
    ]),
    ...reported(
      "drizzleSslFromUrl",
      ["make", "layer", "layerConfig"].flatMap((method) => [
        `import { DrizzlePostgresClient } from "drizzle-orm/postgres/client/effect"; DrizzlePostgresClient.${method}({ url });`,
        `import * as DrizzlePostgresClient from "drizzle-orm/postgres/client/effect/node"; DrizzlePostgresClient.${method}({ url });`,
      ]),
      [{ drizzleExplicitSsl: true }],
    ),
  ],
});

ts.run(
  "no-unguarded-throwing-builtin: verified text, and the page's own tab",
  getRule("no-unguarded-throwing-builtin"),
  {
    valid: [
      `const kept = JSON.parse(sessionStorage.getItem("scroll") ?? "null");`,
      `app.post("/hook", async (c) => { const raw = await c.req.text(); validateEvent(raw, headers, secret); return JSON.parse(raw); });`,
      `app.post("/hook", async (req, res) => { const event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret); const whole = JSON.parse(req.body); });`,
      `app.post("/hook", async (c) => {
      const raw = await c.req.text();
      let event;
      try { event = validateEvent(raw, headers, secret); }
      catch (error) {
        if (error instanceof WebhookVerificationError) throw new HTTPException(400);
        event = JSON.parse(raw);
      }
    });`,
    ],
    invalid: reported("unguarded", [
      `const kept = JSON.parse(localStorage.getItem("cart") ?? "null");`,
      // It was parsed first, another text was checked, and a failed check goes on.
      `app.post("/hook", async (c) => { const raw = await c.req.text(); const body = JSON.parse(raw); validateEvent(raw, headers, secret); });`,
      `app.post("/hook", async (c) => { const raw = await c.req.text(); validateEvent(other, headers, secret); return JSON.parse(raw); });`,
      `app.post("/hook", async (c) => { const raw = await c.req.text(); try { validateEvent(raw, headers, secret); } catch (error) { log(error); } return JSON.parse(raw); });`,
      `app.post("/hook", async (c) => { const raw = await c.req.text(); try { validateEvent(raw, headers, secret); } catch (error) { event = JSON.parse(raw); } });`,
    ]),
  },
);
