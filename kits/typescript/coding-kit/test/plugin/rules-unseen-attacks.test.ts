import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");

/** Each attack of the application security atlas. The code next to it looks like it, and is right. */
const attack = ([code = "", messageId = ""]: readonly string[]) => ({ code, errors: [{ messageId }] });

const jose = (names: string, code: string): string => `import { ${names} } from "jose"; ${code}`;
const jwt = (code: string): string => `import jwt from "jsonwebtoken"; ${code}`;

tester.run("require-token-checks", getRule("require-token-checks"), {
  invalid: [
    [jose("decodeJwt", "export const userId = (token: string) => decodeJwt(token).sub;"), "unverified"],
    [jose("UnsecuredJWT", "const { payload } = UnsecuredJWT.decode(token);"), "unverified"],
    [jwt("const user = jwt.decode(token);"), "unverified"],
    [`import { decode } from "hono/jwt"; const { payload } = decode(token); use(payload.sub);`, "unverified"],
    [
      `import { jwtDecode } from "jwt-decode"; export const role = (token: string) => jwtDecode(token).role;`,
      "unverified",
    ],
    // Checked for one token, and read from another.
    [jose("decodeJwt, jwtVerify", "await jwtVerify(a, key, { issuer }); use(decodeJwt(b).sub);"), "unverified"],
    [jose("SignJWT", 'await new SignJWT({ sub: user.id }).setProtectedHeader({ alg: "HS256" }).sign(key);'), "endless"],
    [jose("SignJWT", 'await new SignJWT().setProtectedHeader({ alg: "HS256" }).setSubject(id).sign(key);'), "endless"],
    [jwt("const token = jwt.sign({ id: user.id }, secret);"), "endless"],
    [jwt('const claims = { id: user.id }; const token = jwt.sign(claims, secret, { algorithm: "HS256" });'), "endless"],
    [`import { sign } from "hono/jwt"; const token = await sign({ sub: user.id }, c.env.SECRET);`, "endless"],
    [
      `const body = new URLSearchParams({ grant_type: "authorization_code", code: c.req.query("code") ?? "" }); await fetch(url, { method: "POST", body });`,
      "openCallback",
    ],
    [
      `await fetch(url, { method: "POST", body: JSON.stringify({ grant_type: "authorization_code", code }) });`,
      "openCallback",
    ],
  ].map(attack),
  valid: [
    jose("jwtVerify", "const { payload } = await jwtVerify(token, key, { issuer });"),
    jose(
      "SignJWT",
      'await new SignJWT({ sub: id }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("15m").sign(key);',
    ),
    jose("SignJWT", 'await new SignJWT({ sub: id, exp }).setProtectedHeader({ alg: "HS256" }).sign(key);'),
    // Another part of the code can add the end.
    jose("SignJWT", 'await new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).sign(key);'),
    jose("SignJWT", 'await new SignJWT({ ...claims, id }).setProtectedHeader({ alg: "HS256" }).sign(key);'),
    jose("SignJWT", "const builder = new SignJWT({ sub: id }); addEnd(builder);"),
    jwt('const token = jwt.sign({ id }, secret, { expiresIn: "15m" });'),
    jwt("const token = jwt.sign({ id, exp: now + 900 }, secret);"),
    jwt("const token = jwt.sign({ id }, secret, options);"),
    jwt(
      "const options: SignOptions = {}; if (days) options.expiresIn = `${days}d`; const token = jwt.sign({ id }, secret, options);",
    ),
    `import { sign } from "hono/jwt"; const token = await sign({ sub: user.id, exp: now + 900 }, c.env.SECRET);`,
    `import { sign } from "./signer"; const mark = sign({ id: user.id }, secret);`,
    // The code made this token itself.
    jwt('const token = jwt.sign({ id }, secret, { expiresIn: "15m" }); const { jti } = jwt.decode(token);'),
    jose("decodeJwt", "const decoded = decodeJwt(token); if (!decoded) return; if ((decoded.exp || 0) > now) return;"),
    // Reads which key to check with, and checks the same token.
    jose(
      "decodeJwt, jwtVerify",
      'const { iss } = decodeJwt(token); await jwtVerify(token, keyOf(iss), { requiredClaims: ["exp"] });',
    ),
    jose("decodeProtectedHeader", "const { kid } = decodeProtectedHeader(token);"),
    // The time to fetch a new one. A wrong time opens nothing.
    jose("decodeJwt", "const { exp } = decodeJwt(token); refreshAt(exp);"),
    jose("decodeJwt", "export const isOld = (token: string) => (decodeJwt(token).exp ?? 0) * 1000 < Date.now();"),
    `import { jwtDecode } from "jwt-decode"; const decoded = jwtDecode(token); if (decoded.exp < now) refresh();`,
    // A browser has no key to check with, and the server checks again.
    `"use client"; import { jwtDecode } from "jwt-decode"; const name = jwtDecode(token).name;`,
    // Another `decode`.
    `import { decode } from "./base64"; decode(token);`,
    `new TextDecoder().decode(token);`,
    `const body = new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier });`,
    `if (c.req.query("state") !== getCookie(c, "state")) return deny(c); const body = new URLSearchParams({ grant_type: "authorization_code", code });`,
    `const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: token });`,
    `const metadata = { grant_type: "authorization_code" };`,
  ],
});

tester.run("require-origin-check", getRule("require-origin-check"), {
  invalid: [
    [`export const isAllowed = (origin: string) => origin.endsWith("example.com");`, "partialHost"],
    [`if (new URL(url).hostname.endsWith("example.com")) allow();`, "partialHost"],
    [`if (origin.includes("example.com")) allow();`, "partialHost"],
    [`if (req.headers.origin?.startsWith("https://example.com")) allow();`, "partialHost"],
    [`const SITE = "example.com"; if (request.headers.get("origin")?.endsWith(SITE)) allow();`, "partialHost"],
    [`if (referer.indexOf("example.com") !== -1) allow();`, "partialHost"],
    [`window.addEventListener("message", (event) => { run(event.data.command); });`, "anyWindow"],
    [`window.onmessage = (event) => { run(event.data); };`, "anyWindow"],
    [
      `function onMessage(event: MessageEvent) { run(event.data); } window.addEventListener("message", onMessage);`,
      "anyWindow",
    ],
    [`window.addEventListener("message", ({ data }) => { run(data); });`, "anyWindow"],
    [
      `window.addEventListener("message", (event) => { if (isDone(event.data)) fail(event.data.error); });`,
      "anyWindow",
    ],
    [
      `const onDone = (event: MessageEvent) => { if (isDone(event.data)) { fail(event.data.error); } }; window.addEventListener("message", onDone); channel.onmessage = onDone;`,
      "anyWindow",
    ],
    [`window.opener.postMessage({ accessToken }, "*");`, "anyReader"],
    [`window.parent.postMessage({ type: "login", token: session.token }, "*");`, "anyReader"],
    [`window.parent.postMessage({ type: "login", token }, { targetOrigin: "*" });`, "anyReader"],
  ].map(attack),
  valid: [
    `const isAllowed = (origin: string) => new URL(origin).hostname === "example.com";`,
    `if (hostname === "example.com" || hostname.endsWith(".example.com")) allow();`,
    `if (origin.startsWith("https://example.com/")) allow();`,
    // Its port follows, so the name has ended.
    `if (origin.startsWith("http://localhost:")) allow();`,
    `if (host.startsWith("localhost") || host.startsWith("127.0.0.1")) useHttp();`,
    // Recognizes a site, and lets nobody in.
    `if (new URL(url).hostname.includes("youtube.com")) showPlayer(url);`,
    // A list holds whole names.
    `const ORIGINS = ["https://example.com"]; if (ORIGINS.includes(origin)) allow();`,
    `const allowedOrigins = new Set(list); if (allowedOrigins.has(origin)) allow();`,
    `const origins = ["https://example.com"]; if (origins.includes("https://example.com")) allow();`,
    `if (file.endsWith("example.com")) skip();`,
    `if (email.endsWith("@example.com")) allow();`,
    `if (origin.endsWith("/")) trim();`,
    `window.addEventListener("message", (event) => { if (event.origin !== "https://example.com") return; run(event.data); });`,
    `window.addEventListener("message", (event) => { if (event.source !== frame.contentWindow) return; run(event.data); });`,
    `window.addEventListener("message", ({ data, origin }) => { if (origin === SITE) run(data); });`,
    // The check is in the function it calls.
    `window.addEventListener("message", (event) => { if (!isTrusted(event)) return; run(event.data); });`,
    // Another file has the function.
    `window.addEventListener("message", onMessage);`,
    // These come from the program's own worker, socket or stream.
    `worker.addEventListener("message", (event) => { run(event.data); });`,
    `socket.addEventListener("message", (event) => { run(event.data); });`,
    `self.addEventListener("message", (event) => { run(event.data); });`,
    `window.addEventListener("resize", () => { draw(); });`,
    // Another window can only say which of the code's own steps comes next.
    `window.addEventListener("message", (event) => { if (event.data === "signed-in") refetch(); });`,
    `window.addEventListener("message", (event) => { if (isDone(event.data) && event.data.type === "done") refetch(); });`,
    `window.parent.postMessage({ type: "height", height }, "*");`,
    `window.parent.postMessage({ accessToken }, "https://example.com");`,
    `worker.postMessage({ token });`,
  ],
});

tester.run("no-dropped-check", getRule("no-dropped-check"), {
  invalid: [
    [`import { timingSafeEqual } from "node:crypto"; timingSafeEqual(given, want); run();`, "dropped"],
    [`import crypto from "node:crypto"; crypto.timingSafeEqual(given, want); run();`, "dropped"],
    [`import { verify } from "node:crypto"; verify("sha256", data, key, signature); run();`, "dropped"],
    [
      `import { createVerify } from "node:crypto"; createVerify("sha256").update(data).verify(key, signature); run();`,
      "dropped",
    ],
    [`await crypto.subtle.verify("Ed25519", key, signature, data); run();`, "dropped"],
    [`import bcrypt from "bcrypt"; await bcrypt.compare(password, hash); signIn();`, "dropped"],
    [`import { verify } from "@node-rs/argon2"; await verify(hash, password); signIn();`, "dropped"],
    [`await Bun.password.verify(password, hash); signIn();`, "dropped"],
    [`import { z } from "zod"; const Body = z.object({ id: z.string() }); Body.safeParse(body); run(body);`, "dropped"],
    [
      `import { createMiddleware } from "hono/factory"; const adminOnly = createMiddleware(async (c, next) => { if (!isAdmin(c)) c.json({ error: "forbidden" }, 403); await next(); });`,
      "unsentAnswer",
    ],
    [
      `import { Hono } from "hono"; app.get("/", (c) => { if (!c.get("user")) { c.redirect("/login"); } return c.text("secret"); });`,
      "unsentAnswer",
    ],
    [
      `export async function GET(request: Request) { if (!(await isSignedIn(request))) Response.json({ error: "no" }, { status: 401 }); return Response.json(await load()); }`,
      "unsentAnswer",
    ],
    [
      `import { NextResponse } from "next/server"; export function middleware(request) { if (!request.cookies.get("s")) { NextResponse.redirect(url); } return NextResponse.next(); }`,
      "unsentAnswer",
    ],
  ].map(attack),
  valid: [
    `import { timingSafeEqual } from "node:crypto"; if (!timingSafeEqual(given, want)) throw new Error();`,
    `import { timingSafeEqual } from "node:crypto"; export const same = (a, b) => timingSafeEqual(a, b);`,
    `import { verify } from "node:crypto"; verify("sha256", data, key, signature, (error, isValid) => { done(error, isValid); });`,
    // For a user who isn't there, so that the answer takes as long as for one who is.
    `import bcrypt from "bcrypt"; if (!user) { await bcrypt.compare(password, DUMMY_HASH); return deny(); }`,
    `import bcrypt from "bcrypt"; if (!user) { await bcrypt.compare(password, dummyHash); return deny(); }`,
    // They throw when the check fails.
    `import jwt from "jsonwebtoken"; jwt.verify(token, key); run();`,
    `import { jwtVerify } from "jose"; await jwtVerify(token, key, options); run();`,
    `Body.parse(body);`,
    `assertSignature(body);`,
    `import bcrypt from "bcrypt"; bcrypt.compare(password, hash, (error, isSame) => { done(error, isSame); });`,
    `import { Hono } from "hono"; app.get("/", (c) => { if (!c.get("user")) return c.json({}, 401); return c.text("secret"); });`,
    `import { Hono } from "hono"; app.get("/", (c) => c.json({}));`,
    // They set something, and make no answer.
    `import { Hono } from "hono"; app.use(async (c, next) => { c.header("x-a", "b"); c.status(201); c.set("a", 1); await next(); });`,
    // Express sends the answer itself.
    `app.get("/", (req, res) => { res.status(403).json({ error: "forbidden" }); });`,
    `import { Hono } from "hono"; ctx.canvas.text("a");`,
  ],
});

tester.run("no-code-from-input", getRule("no-code-from-input"), {
  invalid: [
    [
      `import vm from "node:vm"; app.get("/sum", (c) => c.json(vm.runInNewContext(c.req.query("expr") ?? "")));`,
      "runsInput",
    ],
    [`import { Script } from "node:vm"; new Script(req.body.source).runInThisContext();`, "runsInput"],
    [`import { Worker } from "node:worker_threads"; new Worker(req.body.code, { eval: true });`, "runsInput"],
    [`const loaded = await import(\`./plugins/\${c.req.query("name")}\`);`, "loadsInput"],
    [`const { name } = req.body; const plugin = require(name);`, "loadsInput"],
    [
      `import { deserialize } from "node:v8"; const state = deserialize(Buffer.from(await c.req.arrayBuffer()));`,
      "trustsSender",
    ],
    [`import { parseXml } from "libxmljs2"; parseXml(body, { noent: true });`, "followsEntities"],
    [`import { createServer } from "node:http"; createServer({ insecureHTTPParser: true }, handler);`, "lenientHttp"],
  ].map(attack),
  valid: [
    `import vm from "node:vm"; vm.runInNewContext("1 + 1");`,
    `import { readFileSync } from "node:fs"; import vm from "node:vm"; const SOURCE = "export default 1"; new vm.Script(SOURCE);`,
    `import { Worker } from "node:worker_threads"; new Worker(new URL("./job.js", import.meta.url));`,
    `import { Worker } from "node:worker_threads"; new Worker("parentPort.close()", { eval: true });`,
    // Runs what the program itself hands over, as a tool for scripts does.
    `import { runInContext } from "vm"; export const run = (code: string) => runInContext(code, context);`,
    // Its own function of that name.
    `function require(body, key) { return body[key]; } const id = require(await c.req.json(), "client_id");`,
    `const loaded = await import("./plugins/a.ts");`,
    // The program's own list, and a path that the program was started with.
    `for (const file of files) await import(file);`,
    `export const loadConfig = async (path: string) => await import(path);`,
    `const PLUGINS = { a: () => import("./a.ts") }; const load = PLUGINS[c.req.query("name")];`,
    `const name = c.req.query("name"); if (!NAMES.includes(name)) return deny(); await import(\`./plugins/\${name}\`);`,
    `import { deserialize } from "node:v8"; deserialize(await readFile("cache.bin"));`,
    `import { deserialize } from "./codec"; deserialize(req.body);`,
    `parseXml(body, { noent: false });`,
    `createServer({ insecureHTTPParser: false }, handler);`,
  ],
});

tester.run("no-token-in-web-storage", getRule("no-token-in-web-storage"), {
  invalid: [
    [`export function keep(token: string) { localStorage.setItem("session_token", token); }`, "tokenInStorage"],
    [`window.localStorage.setItem("auth", accessToken);`, "tokenInStorage"],
    [`sessionStorage.setItem("jwt", data.jwt);`, "tokenInStorage"],
    [`localStorage.refreshToken = data.refresh;`, "tokenInStorage"],
    [`localStorage["access_token"] = value;`, "tokenInStorage"],
    [`const TOKEN_KEY = "app.accessToken"; localStorage.setItem(TOKEN_KEY, value);`, "tokenInStorage"],
    [`localStorage.setItem("auth", JSON.stringify({ user, accessToken }));`, "tokenInStorage"],
    [`const text = isNew ? accessToken : ""; localStorage.setItem("auth", text);`, "tokenInStorage"],
    [`const text = "Bearer " + accessToken; localStorage.setItem("auth", text);`, "tokenInStorage"],
  ].map(attack),
  valid: [
    `localStorage.setItem("theme", theme);`,
    `localStorage.setItem("next_page_token", cursor);`,
    `localStorage.setItem("token_count", String(count));`,
    `localStorage.removeItem("session_token");`,
    `localStorage.setItem("session_token", "");`,
    `const token = localStorage.getItem("token");`,
    `cache.setItem("session_token", token);`,
    `localStorage.setItem("cookie-consent", "yes");`,
    // Whether there is a token, and not which.
    `const isLoggedIn = token !== null; localStorage.setItem("loggedIn", String(isLoggedIn));`,
    `const isLoggedIn = !!token; localStorage.setItem("loggedIn", String(isLoggedIn));`,
    `const kind = typeof token; localStorage.setItem("kind", kind);`,
    `const state = token ? "in" : "out"; localStorage.setItem("state", state);`,
  ],
});

tester.run("no-host-header-link", getRule("no-host-header-link"), {
  invalid: [
    [`await mail(\`https://\${c.req.header("host")}/reset?token=\${token()}\`);`, "hostInLink"],
    [
      `const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host"); const link = \`https://\${host}/reset\`; await send(link);`,
      "hostInLink",
    ],
    [`const link = "https://" + req.headers.host + "/reset"; await send(link);`, "hostInLink"],
    [`const link = \`\${req.protocol}://\${req.get("host")}/reset\`; await send(link);`, "hostInLink"],
    [`const { host } = req.headers; await send(\`https://\${host}/reset\`);`, "hostInLink"],
    [
      `html\`<script src="https://\${c.req.header("x-forwarded-host") ?? "app.example.com"}/app.js"></script>\`;`,
      "hostInLink",
    ],
    [`const base = \`https://\${(await headers()).get("host")}\`; await send(base + "/reset");`, "hostInLink"],
  ].map(attack),
  valid: [
    `await mail(\`\${env.APP_URL}/reset?token=\${token()}\`);`,
    // Only parses: the path and the query are read from it.
    `const url = new URL(req.url, \`http://\${req.headers.host}\`);`,
    `const { pathname } = new URL(\`http://\${req.headers.host}\${req.url}\`);`,
    `const host = req.headers.host; const url = new URL(req.url, \`http://\${host}\`);`,
    // Asks a server that the program chose.
    `await fetch(\`https://\${config.host}/health\`);`,
    `const host = c.req.header("host"); if (!HOSTS.has(host)) return deny(); await mail(\`https://\${host}/reset\`);`,
    `log.info(\`request for \${req.headers.host}\`);`,
    // Goes back to the visitor who sent the header.
    `return c.redirect(\`https://\${c.req.header("host")}/home\`);`,
    `const host = (await headers()).get("host"); return { rules, sitemap: \`https://\${host}/sitemap.xml\` };`,
    `return { trustedOrigins: [\`https://\${request.headers.get("host")}\`] };`,
  ],
});

tester.run("no-stale-write", getRule("no-stale-write"), {
  invalid: [
    [
      `const [row] = await db.select({ balance: accounts.balance }).from(accounts); await db.update(accounts).set({ balance: row.balance - amount }).where(eq(accounts.id, id));`,
      "staleWrite",
    ],
    [
      `await tx.update(products).set({ stock: product.stock - 1, updatedAt: now }).where(eq(products.id, id));`,
      "staleWrite",
    ],
    [
      `const post = await prisma.post.findUnique({ where: { id } }); await prisma.post.update({ where: { id }, data: { views: post.views + 1 } });`,
      "staleWrite",
    ],
  ].map(attack),
  valid: [
    `await db.update(accounts).set({ balance: sql\`\${accounts.balance} - \${amount}\` }).where(and(eq(accounts.id, id), gte(accounts.balance, amount)));`,
    `await prisma.post.update({ where: { id }, data: { views: { increment: 1 } } });`,
    // The row is locked until the transaction ends.
    `await db.transaction(async (tx) => { const [row] = await tx.select().from(accounts).where(eq(accounts.id, id)).for("update"); await tx.update(accounts).set({ balance: row.balance - amount }).where(eq(accounts.id, id)); });`,
    // Writes only when the row still holds what was read.
    `await db.update(accounts).set({ balance: row.balance - amount }).where(and(eq(accounts.id, id), eq(accounts.balance, row.balance)));`,
    `await db.update(docs).set({ version: doc.version + 1 }).where(and(eq(docs.id, id), eq(docs.version, doc.version)));`,
    `await db.update(accounts).set({ total: a.price + b.price }).where(eq(accounts.id, id));`,
    // Compared before the write, with the row locked by the function that found it.
    `await db.transaction(async (tx) => { const found = await findFlow(tx, id, true); if (sent !== found.revision) throw conflict(); await tx.update(flows).set({ draft, revision: found.revision + 1 }).where(eq(flows.id, id)); });`,
    `store.set({ count: state.count + 1 });`,
    `setState({ count: state.count + 1 });`,
  ],
});

tester.run("no-plain-http", getRule("no-plain-http"), {
  invalid: [
    [`await fetch("http://payments.example.com/charge", { method: "POST", body: card });`, "plainHttp"],
    [`const API = "http://api.example.com"; await fetch(\`\${API}/charge\`);`, "plainHttp"],
    [`import ky from "ky"; await ky.post("http://payments.example.com/charge", { json });`, "plainHttp"],
    [`import axios from "axios"; await axios.get("http://payments.example.com/list");`, "plainHttp"],
    [`new WebSocket("ws://chat.example.com/room");`, "plainHttp"],
    [`import { fetch } from "expo/fetch"; await fetch("http://payments.example.com/list");`, "plainHttp"],
  ].map(attack),
  valid: [
    `await fetch("https://payments.example.com/charge");`,
    `await fetch("http://localhost:3000/health");`,
    `await fetch("http://127.0.0.1:3000/health");`,
    `await fetch("http://[::1]:3000/health");`,
    `await fetch(\`http://localhost:\${port}/health\`);`,
    // Names inside one network: a container, a cluster, a cloud's own metadata.
    `await fetch("http://api:3000/health");`,
    `await fetch("http://api.default.svc.cluster.local/health");`,
    `await fetch("http://metadata.google.internal/computeMetadata/v1/");`,
    `await fetch("http://169.254.169.254/latest/api/token");`,
    `await fetch("http://192.168.1.20/state");`,
    // A Worker's binding never leaves the machine.
    `await env.API.fetch("http://internal.example.com/a");`,
    `await fetch(url);`,
    `const NAMESPACE = "http://www.w3.org/2000/svg"; document.createElementNS(NAMESPACE, "svg");`,
    `new WebSocket("ws://localhost:3000");`,
    `new WebSocket(\`ws://\${location.host}/room\`);`,
  ],
});

tester.run("no-public-cache-with-cookie", getRule("no-public-cache-with-cookie"), {
  invalid: [
    [
      `app.get("/me", async (c) => { c.header("cache-control", "public, max-age=300"); return c.json(await load(getCookie(c, "session") ?? "")); });`,
      "sharedAnswer",
    ],
    [
      `export async function GET(request: Request) { const user = await userOf(request.headers.get("authorization")); return Response.json(user, { headers: { "Cache-Control": "s-maxage=60" } }); }`,
      "sharedAnswer",
    ],
    [
      `export async function GET() { const session = (await cookies()).get("session"); return new Response(await load(session), { headers: { "cache-control": "public, max-age=60" } }); }`,
      "sharedAnswer",
    ],
    [
      `app.get("/", (c) => { c.header("cache-control", "public, max-age=300"); return c.html(page(c.req.header("x-forwarded-host"))); });`,
      "sharedAnswer",
    ],
    [
      `app.get("/me", (req, res) => { res.setHeader("Cache-Control", "public, max-age=60"); res.json(find(req.cookies.session)); });`,
      "sharedAnswer",
    ],
  ].map(attack),
  valid: [
    `app.get("/me", async (c) => { c.header("cache-control", "private, max-age=300"); return c.json(await load(getCookie(c, "session") ?? "")); });`,
    `app.get("/posts", async (c) => { c.header("cache-control", "public, max-age=300"); return c.json(await posts()); });`,
    `app.get("/me", async (c) => { c.header("cache-control", "no-store"); return c.json(await load(getCookie(c, "session") ?? "")); });`,
    // Only a visitor with no session gets the shared answer.
    `app.get("/", async (c) => { const session = getCookie(c, "session"); if (session === undefined) c.header("cache-control", "public, max-age=300"); return c.json(await load(session)); });`,
    `app.get("/", (c) => { c.header("cache-control", "public, max-age=300"); c.header("vary", "x-forwarded-host"); return c.html(page(c.req.header("x-forwarded-host"))); });`,
    // The two routes are two functions.
    `app.get("/a", (c) => { c.header("cache-control", "public, max-age=300"); return c.json(posts); }); app.get("/b", (c) => c.json(load(getCookie(c, "session"))));`,
  ],
});

tester.run("no-proto-merge", getRule("no-proto-merge"), {
  invalid: [
    [
      `export function merge(into: Tree, from: Tree) { for (const key of Object.keys(from)) { const [a, b] = [into[key], from[key]]; if (isObject(a) && isObject(b)) merge(a, b); else into[key] = b; } }`,
      "protoMerge",
    ],
    [
      `const deepMerge = (target, source) => { for (const key in source) { if (typeof source[key] === "object") { target[key] = deepMerge(target[key] ?? {}, source[key]); } else { target[key] = source[key]; } } return target; };`,
      "protoMerge",
    ],
    [
      `function merge(a, b) { Object.entries(b).forEach(([key, value]) => { a[key] = isObject(value) ? merge(a[key], value) : value; }); return a; }`,
      "protoMerge",
    ],
  ].map(attack),
  valid: [
    `export function merge(into: Tree, from: Tree) { for (const key of Object.keys(from)) { if (key === "__proto__") continue; const [a, b] = [into[key], from[key]]; if (isObject(a) && isObject(b)) merge(a, b); else into[key] = b; } }`,
    // It writes to an object of its own, so no shared one changes.
    `const merge = (a, b) => { const out = { ...a }; for (const key of Object.keys(b)) { out[key] = isObject(b[key]) ? merge(a[key], b[key]) : b[key]; } return out; };`,
    `const merge = (into, from) => { for (const key of Object.keys(from)) { if (!Object.hasOwn(into, key)) { into[key] = from[key]; continue; } merge(into[key], from[key]); } };`,
    // One level deep.
    `const assign = (into, from) => { for (const key of Object.keys(from)) into[key] = from[key]; };`,
    `function walk(node) { for (const child of node.children) { index[child.id] = child; walk(child); } }`,
    `function fill(rows, i) { rows[i] = i; if (i > 0) fill(rows, i - 1); }`,
  ],
});

tester.run("no-weak-crypto (attacks)", getRule("no-weak-crypto"), {
  invalid: [
    [
      `import { createHash } from "node:crypto"; export const hashPassword = (password: string) => createHash("sha256").update(password).digest("hex");`,
      "fastHash",
    ],
    [
      `import { createHash } from "node:crypto"; const digest = createHash("sha512").update(salt + user.password).digest("hex");`,
      "fastHash",
    ],
    [`import { createHmac } from "node:crypto"; createHmac("sha256", key).update(body.password).digest();`, "fastHash"],
    [`import { hash } from "node:crypto"; hash("sha256", passphrase);`, "fastHash"],
    [`await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));`, "fastHash"],
  ].map(attack),
  valid: [
    `import { createHash } from "node:crypto"; createHash("sha256").update(file).digest("hex");`,
    // A random token can't be guessed, however fast the hash is.
    `import { createHash } from "node:crypto"; createHash("sha256").update(token).digest("hex");`,
    `import { createHash } from "node:crypto"; createHash("sha256").update(apiKey).digest("hex");`,
    `import { scrypt } from "node:crypto"; scrypt(password, salt, 64, done);`,
    `import { createHash } from "node:crypto"; createHash("sha256").update(passwordResetToken).digest("hex");`,
    `import { createHash } from "node:crypto"; createHash("sha256").update(user.passwordHash).digest("hex");`,
  ],
});

tester.run("no-raw-html-answer", getRule("no-raw-html-answer"), {
  invalid: [
    [`import { Hono } from "hono"; app.get("/hello", (c) => c.html(\`<p>\${c.req.query("name")}</p>\`));`, "rawAnswer"],
    [
      `import { html, raw } from "hono/html"; app.get("/hello", (c) => c.html(html\`<p>\${raw(c.req.query("name") ?? "")}</p>\`));`,
      "rawAnswer",
    ],
    [
      `export const GET = (request) => new Response(\`<p>\${new URL(request.url).searchParams.get("q")}</p>\`, { headers: { "content-type": "text/html" } });`,
      "rawAnswer",
    ],
    [`app.get("/", (req, res) => { res.send(\`<p>\${req.query.name}</p>\`); });`, "rawAnswer"],
    [`app.get("/", (req, res) => { res.send("<p>" + req.query.name + "</p>"); });`, "rawAnswer"],
    // Escaped for SQL, and not for a page.
    [
      `app.get("/", (req, res) => { res.send("<p>" + escapeSql(req.query.name) + "</p>"); });  const escapeSql = (text) => text.replaceAll("'", "''");`,
      "rawAnswer",
    ],
  ].map(attack),
  valid: [
    `import { html } from "hono/html"; app.get("/hello", (c) => c.html(html\`<p>\${c.req.query("name")}</p>\`));`,
    `import { raw } from "hono/html"; raw("<hr>"); raw(icon);`,
    `app.get("/hello", (c) => c.html(page));`,
    `app.get("/hello", (c) => c.html(\`<p>\${escapeHtml(c.req.query("name"))}</p>\`));`,
    `app.get("/hello", (c) => c.html(\`<p>\${VERSION}</p>\`));`,
    // The file's own function, by its name and by what it does.
    `const escapeHtml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;"); app.get("/hello", (c) => c.html(\`<p>\${escapeHtml(c.req.query("name"))}</p>\`));`,
    `const safe = (text) => text.replace(/[&<>"']/g, (char) => CODES[char]); app.get("/hello", (c) => c.html(\`<p>\${safe(c.req.query("name"))}</p>\`));`,
    // A URL's path holds `%22` and `%3C`.
    `app.get("/hello", (c) => c.html(\`<base href="\${new URL(c.req.url).pathname}">\`));`,
    `app.get("/hello", (c) => { const name = c.req.query("name"); if (!/^[a-z]+$/.test(name)) return deny(); return c.html(\`<p>\${name}</p>\`); });`,
    `app.get("/", (req, res) => { res.send({ name: req.query.name }); });`,
    `new Response(\`<p>\${q}</p>\`, { headers: { "content-type": "text/plain" } });`,
  ],
});

tester.run("no-raw-sql-sinks (attacks)", getRule("no-raw-sql-sinks"), {
  invalid: [
    [
      `export async function find(db, name?: string) { let text = "SELECT id FROM users WHERE active"; if (name !== undefined) text += \` AND name = '\${name}'\`; return await db.query(text); }`,
      "interpolatedSql",
    ],
    [
      `export async function find(db, id: string) { let text = "SELECT id FROM users"; text += " WHERE id = " + id; return await db.query(text); }`,
      "interpolatedSql",
    ],
    [
      `export async function find(db, id: string) { let text = "SELECT id FROM users"; text = text + " WHERE id = " + id; return await db.query(text); }`,
      "interpolatedSql",
    ],
  ].map(attack),
  valid: [
    `export async function find(db, name?: string) { let text = "SELECT id FROM users WHERE active"; const values = []; if (name !== undefined) { values.push(name); text += " AND name = $1"; } return await db.query(text, values); }`,
    'export async function find(db, name?: string) { let text = "SELECT id FROM users WHERE active"; const values = []; if (name !== undefined) { values.push(name); text += ` AND name = $${values.length}`; } return await db.query(text, values); }',
    `let text = "SELECT id FROM users"; for (const part of parts) text += part; log(text);`,
  ],
});

tester.run("no-shell-exec (attacks)", getRule("no-shell-exec"), {
  invalid: [
    [
      `import { execFile } from "node:child_process"; app.post("/fetch", (c) => { execFile("git", ["fetch", "origin", c.req.query("branch") ?? ""], done); });`,
      "inputAsOption",
    ],
    [
      `import { execFile } from "node:child_process"; import { promisify } from "node:util"; app.post("/fetch", async (c) => { await promisify(execFile)("git", ["fetch", "origin", c.req.query("branch") ?? ""], { timeout: 5000 }); });`,
      "inputAsOption",
    ],
    [
      `import { spawn } from "node:child_process"; const { file } = req.body; spawn("tar", ["-xf", "a.tar", file]);`,
      "inputAsOption",
    ],
  ].map(attack),
  valid: [
    `import { execFile } from "node:child_process"; app.post("/fetch", (c) => { execFile("git", ["fetch", "origin", "--", c.req.query("branch") ?? ""], done); });`,
    `import { spawnSync } from "node:child_process"; const run = (...parts) => spawnSync("git", ["log", ...parts]); run(location.href);`,
    // The text before it, or the option it belongs to, says what it is.
    `import { execFile } from "node:child_process"; execFile("git", ["fetch", "origin", \`refs/heads/\${c.req.query("branch")}\`], done);`,
    `import { execFile } from "node:child_process"; execFile("git", ["log", \`--author=\${c.req.query("author")}\`], done);`,
    `import { execFile } from "node:child_process"; const branch = c.req.query("branch"); if (!/^[a-z]+$/.test(branch)) return deny(); execFile("git", ["fetch", "origin", branch], done);`,
    `import { execFile } from "node:child_process"; export const fetchBranch = (branch: string) => execFile("git", ["fetch", "origin", branch], done);`,
  ],
});
