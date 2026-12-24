import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import plugin from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

interface Case {
  readonly code: string;
  readonly filename?: string;
}

/** Each exception of a rule: the code that it is for, and the mistake that looks like it and must not get through. */
function run(rule: string, messageId: string, mistakes: readonly (string | Case)[], fine: readonly (string | Case)[]) {
  const found = plugin.rules[rule];
  if (found === undefined) throw new Error(`missing rule: ${rule}`);
  const asCase = (entry: string | Case): Case => (typeof entry === "string" ? { code: entry } : entry);
  tester.run(`${rule} (exceptions)`, found as unknown as Parameters<RuleTester["run"]>[1], {
    valid: fine.map(asCase),
    invalid: mistakes.map((entry) => ({ ...asCase(entry), errors: [{ messageId }] })),
  });
}

const next = 'const next = c.req.query("next") ?? "/";';

/** A handler that redirects to what `safePath` returns, and one that asks `isSafePath` first. */
const goesTo = (body: string): string =>
  `function safePath(next: string) { ${body} } app.get("/back", (c) => c.redirect(safePath(c.req.query("next") ?? "/")));`;
const asks = (body: string): string =>
  `const isSafePath = (next: string): boolean => ${body}; app.get("/back", (c) => { ${next} if (!isSafePath(next)) return c.text("no", 400); return c.redirect(next); });`;

run(
  "safe-redirect",
  "unsafeRedirect",
  [
    // `a:https://evil.example` has the path `https://evil.example`, and `a:/\evil.example` has `/\evil.example`.
    `const url = new URL(c.req.query("next") ?? "/", "https://example.com"); if (url.pathname.startsWith("//")) return c.redirect("/"); return c.redirect(url.pathname);`,
    `const url = new URL(c.req.query("next") ?? "/", "https://example.com"); return c.redirect(url.pathname.startsWith("//") ? "/" : url.pathname);`,
    `const url = new URL(c.req.query("next") ?? "/", SITE); let path: string | null = null; if (url.origin === SITE) { path = "/home"; } else { path = url.pathname; } return c.redirect(path);`,
    `let next = c.req.query("next") ?? "/"; if (new URL(next, SITE).origin !== SITE) return c.redirect("/"); next = c.req.query("to") ?? "/"; return c.redirect(next);`,
    // `myapp:/\evil.example` too: only the protocols of the web turn `\` into `/`.
    `const url = new URL(c.req.query("next") ?? "/", SITE); if (url.protocol === "javascript:" || url.pathname.startsWith("//")) return c.redirect("/"); return c.redirect(url.pathname);`,
    `const url = new URL(c.req.query("next") ?? "/", SITE); if (url.protocol !== "https:") return c.redirect("/"); return c.redirect(url.pathname);`,
    // The name promises a check, and the body has none.
    `function safeUrl(text: string) { try { return new URL(text).toString(); } catch { return null; } } app.get("/login", (c) => c.redirect(safeUrl(c.req.query("next") ?? "/") ?? "/"));`,
    `const safePath = (text: string) => decodeURIComponent(text); app.get("/login", (c) => c.redirect(safePath(c.req.query("next") ?? "/")));`,
    `function safeUrlDecode(text: string) { try { return decodeURIComponent(text); } catch { return text; } } app.get("/login", (c) => c.redirect(safeUrlDecode(c.req.query("next") ?? "/")));`,
    // Asks whether this user may list, and says nothing about the target.
    `${next} if (!isAllowed({ user: c.get("user"), action: "list", next })) return c.text("no", 403); return c.redirect(next);`,
    `${next} if (!isValidLocale(next)) return c.text("no", 400); return c.redirect(next);`,
    `${next} if (!isValidLocalDate(next)) return c.text("no", 400); return c.redirect(next);`,
    // A browser drops the tab of `/<tab>/evil.example`, and reads `/\evil.example` as `//evil.example`.
    goesTo(`return next.startsWith("/") && !next.startsWith("//") ? next : "/";`),
    goesTo(
      String.raw`if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/"; return next;`,
    ),
    goesTo(String.raw`return /^\/(?![/\\])/.test(next) ? next : "/";`),
    goesTo(
      `if (typeof next !== "string" || next === "" || next[0] !== "/" || next.charAt(1) === "/") return "/"; return next;`,
    ),
    goesTo(
      `const text = decodeURIComponent(next); return text.startsWith("/") && !text.startsWith("//") ? text : "/";`,
    ),
    goesTo(`if (next.includes("://")) return "/"; return next;`),
    `const LOCAL = /^\\/(?!\\/)/; ${goesTo(`return LOCAL.test(next) ? next : "/";`)}`,
    `const isLocal = (text: string) => text.startsWith("/") && !text.startsWith("//"); ${goesTo(`return isLocal(next) ? next : "/";`)}`,
    // `https://app.example.com.evil.example` starts with our address.
    `const SITE = "https://app.example.com"; ${goesTo(`return next.startsWith(SITE) ? next : SITE;`)}`,
    goesTo(
      `try { const url = new URL(next, "https://app.example.com"); return url.protocol === "https:" ? url.href : "/"; } catch { return "/"; }`,
    ),
    `import { redirect } from "react-router"; export async function loader({ request }: { request: Request }) { return redirect(new URL(request.url).searchParams.get("next") ?? "/"); }`,
    `import { redirectDocument } from "@remix-run/node"; export async function action({ request }: { request: Request }) { const form = await request.formData(); return redirectDocument(String(form.get("next"))); }`,
    `import { redirect } from "react-router"; const HOME = "/"; export function safeRedirect(to: FormDataEntryValue | null, home: string = HOME) { if (!to || typeof to !== "string") { return home; } if (!to.startsWith("/") || to.startsWith("//")) { return home; } return to; } export async function action({ request }: { request: Request }) { const form = await request.formData(); const to = safeRedirect(form.get("next"), "/orders"); return redirect(to); }`,
    `export function toPage(next: string) { return next || "/"; } app.get("/back", (c) => c.redirect(toPage(c.req.query("next") ?? "/")));`,
    // `//evil.example/` matches the route `*`, and none that has a part with a name.
    `import { redirect } from "react-router"; export async function loader({ request }: Args) { const url = new URL(request.url); if (url.pathname.endsWith("/")) throw redirect(url.pathname.slice(0, -1)); }`,
    `import { redirect } from "react-router"; export async function loader({ request, params }: Args) { const url = new URL(request.url); if (!(await find(params["*"]))) throw redirect(url.pathname.replace("/old", "/new")); }`,
    asks(`next.startsWith("/") && !next.startsWith("//")`),
    `const isSafeUrl = (url: string) => url.startsWith("/"); export function go(returnTo: string) { if (isSafeUrl(returnTo)) window.location.href = returnTo; }`,
    asks(String.raw`/^\/(?![/\\])/.test(next)`),
    // Only the way that the text goes through the function shows that another site gets out.
    ...[
      // The path of `https://evil.example//evil.example` is `//evil.example`.
      `if (!next.startsWith("https://")) return "/"; return new URL(next).pathname;`,
      `try { return new URL(next).pathname; } catch { return "/"; }`,
      `try { return String(new URL(next).toString()); } catch { return "/"; }`,
      `if (next.length > 200) return "/"; return next;`,
      `if (next.length >= 200) return "/"; return next;`,
      `return next.length < 200 ? next : "/";`,
      `return next.length <= 200 ? next : "/";`,
      `if (next == "") { return "/"; } else { return next; }`,
      `if (next != "") return next; return "/";`,
      `if (typeof next !== "string") throw new Error("no text"); return next;`,
      `let text = next; text = text.trim(); return text;`,
      `return next.split("?")[0] || "/";`,
      `return (!next.includes(":") && next) || "/";`,
      `return "https://app.example.com" + next;`,
      "return `https://app.example.com${next}`;",
      `return next.startsWith("//") ? safePath(next.slice(1)) : next;`,
      `if (next === "/") return "/"; else if (next === "") return "/home"; return next;`,
    ].map(goesTo),
  ],
  [
    `const url = new URL(c.req.query("next") ?? "/", SITE); if (url.origin !== SITE || url.pathname.startsWith("//")) return c.redirect("/"); return c.redirect(url.pathname);`,
    `function safeRedirect(next: string) { const url = new URL(next, SITE); if (url.origin !== SITE || /^\\/\\//.test(url.pathname)) return "/"; return url.pathname; } app.get("/", (c) => c.redirect(safeRedirect(c.req.query("next") ?? "/")));`,
    `const url = new URL(c.req.query("next") ?? "/", SITE); if ((url.protocol === "http:" || url.protocol === "https:") && !url.pathname.startsWith("//")) { return c.redirect(\`\${url.pathname}\${url.search}\`); } return c.redirect("/");`,
    // The page to open waits in a `let` that one branch sets.
    `const url = new URL(c.req.query("next") ?? "/", SITE); let safePath: string | null = null; const isSafe = url.origin === SITE && !url.pathname.startsWith("//"); if (isSafe) { safePath = \`\${url.pathname}\${url.search}\`; } if (safePath) return c.redirect(safePath);`,
    `import { safeUrl } from "./url"; app.get("/login", (c) => c.redirect(safeUrl(c.req.query("next") ?? "/")));`,
    `${next} if (!isSafePath({ path: next, base })) return c.text("no", 400); return c.redirect(next);`,
    `${next} if (!isAllowed({ next })) return c.text("no", 400); return c.redirect(next);`,
    `${next} if (!isLocalPath(next)) return c.text("no", 400); return c.redirect(next);`,
    goesTo(
      `const url = new URL(next, "https://app.example.com"); return url.origin === "https://app.example.com" ? url.href : "/";`,
    ),
    goesTo(String.raw`return /^\/[a-z0-9]/.test(next) ? next : "/";`),
    goesTo(String.raw`return /^\/[\w/-]*$/.test(next) && !next.startsWith("//") ? next : "/";`),
    goesTo(
      String.raw`if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || /[\t\r\n]/.test(next)) return "/"; return next;`,
    ),
    goesTo(String.raw`const text = next.replace(/[\t\r\n]/g, ""); return /^\/(?![/\\])/.test(text) ? text : "/";`),
    goesTo(`return ["/", "/home"].includes(next) ? next : "/";`),
    goesTo(`return next.startsWith("/app/") ? next : "/";`),
    goesTo(`return next.startsWith("https://app.example.com/") ? next : "/";`),
    `const PAGES = new Set(["/", "/home"]); ${goesTo(`return PAGES.has(next) ? next : "/";`)}`,
    // Another file has the list, so this one can't tell.
    `import { PAGES } from "./pages"; ${goesTo(`return PAGES.some((page) => next.startsWith(page)) ? next : "/";`)}`,
    asks(`new URL(next, "https://app.example.com").origin === "https://app.example.com"`),
    `import { redirect } from "react-router"; export async function loader({ request, params }: Args) { const url = new URL(request.url); throw redirect(url.pathname.replace(\`/orders/\${params.id}\`, "/orders")); }`,
    `import { redirect } from "react-router"; export async function loader({ request, params }: Args) { const { id } = params; const url = new URL(request.url); throw redirect(url.pathname.replace(\`/orders/\${id}\`, "/orders")); }`,
    `import { redirect } from "react-router"; export async function loader({ request, params }: Args) { const page = new URL(request.url).searchParams; if (params.id) return redirect(\`/orders/\${params.id}\`); return redirect(\`/login?\${page}\`); }`,
    `import { redirect } from "react-router"; import { safeRedirect } from "./redirects"; export async function loader({ request }: Args) { return redirect(safeRedirect(new URL(request.url).searchParams.get("next"))); }`,
    asks(String.raw`/^\/[a-z0-9]/.test(next)`),
    ...[
      `if (!next.startsWith("/app/")) throw new Error("no page"); return next;`,
      'return next.startsWith("/") ? `https://app.example.com${next}` : "/";',
      `return -next.length === 0 ? next : "/";`,
      `return next === "" ? "/" : safePath(next);`,
      // More than this file, or this reader, can tell. The name says that the function checks.
      `const url = new URL(next, "https://app.example.com"); return url.port === "" && url.host === "app.example.com" ? url.href : "/";`,
      `const url = new URL(next, BASE); return url.origin === BASE ? url.href : "/";`,
      `const [page] = next.split("?"); return PAGES.has(page) ? next : "/";`,
      `log(next); return PAGES[next] ?? "/";`,
      `for (const page of PAGES) if (page === next) return page; return "/";`,
      `return PAGES[Number(next)] ?? "/";`,
      `return new Map([["home", "/home"]]).get(next) ?? "/";`,
      `try { return PAGES.get(next); } catch { return "/"; }`,
      `return next.length * 2 === 0 ? next : "/";`,
      `return next === "" ? "/" : { next };`,
    ].map(goesTo),
  ],
);

run(
  "no-plain-secret-compare",
  "plainCompare",
  [
    `import { WEBHOOK_SIGNATURE } from "./config.ts"; if (req.headers.get("x-signature") !== WEBHOOK_SIGNATURE) return deny();`,
    `const { WEBHOOK_SIGNATURE } = process.env; if (req.headers.get("x-signature") !== WEBHOOK_SIGNATURE) return deny();`,
    `const EXPECTED_SIGNATURE = process.env.X; if (req.headers.get("x-signature") !== EXPECTED_SIGNATURE) return deny();`,
    // One file with a page and the loader of its server.
    `export function isAdmin(token: string) { return token === process.env.ADMIN_TOKEN; } export default function Page() { return <button onClick={() => { window.location.reload(); }}>x</button>; }`,
    `export async function loader({ token }: { token: string }) { const row = await find(); if (row.token !== token) throw deny(); } export default function Page() { return <button onClick={() => { window.location.reload(); }}>x</button>; }`,
    `const title = await page.evaluate(() => document.title); export function isOwner(token: string) { return token === config.ownerToken; }`,
  ],
  [
    `import { LOCAL_FILE_SIGNATURE } from "./format"; const isLocal = (view: DataView) => view.getUint32(0, true) === LOCAL_FILE_SIGNATURE;`,
    `export function Reset({ token }: { token: string }) { const saved = window.localStorage.getItem("token"); return saved === token ? <Done /> : <Form />; }`,
    `const END_SIGNATURE = 0x06054b50; class Reader { constructor(readonly bytes: Uint8Array) {} u32(at: number): number { return new DataView(this.bytes.buffer).getUint32(at, true); } } export const isEnd = (reader: Reader, at: number) => reader.u32(at) === END_SIGNATURE;`,
    `const END_SIGNATURE = 0x06054b50; export function isZip(head: Uint8Array) { const view = new DataView(head.buffer); return view.getUint32(0, true) === END_SIGNATURE; }`,
    `const ZIP_SIGNATURE = 0x04034b50; export const isZip = (request: Request, view: DataView) => view.getUint32(0, true) === ZIP_SIGNATURE;`,
  ],
);

run(
  "no-raw-html-sinks",
  "rawHtml",
  [
    `const SANDBOX = "allow-scripts allow-same-origin"; const frame = document.createElement("iframe"); frame.setAttribute("sandbox", SANDBOX); frame.srcdoc = html;`,
    `const frame = document.createElement("iframe"); frame.setAttribute("sandbox", flags); frame.srcdoc = html;`,
    "const frame = document.createElement('iframe'); frame.setAttribute('sandbox', `allow-same-origin ${extra}`); frame.srcdoc = html;",
    `const frame = document.createElement("iframe"); frame.setAttribute("sandbox", ""); frame.removeAttribute("sandbox"); frame.srcdoc = html;`,
    `const frame = document.createElement("iframe"); frame.sandbox.remove("allow-same-origin"); frame.srcdoc = html;`,
    `const frame = document.createElement("iframe"); if (strict) frame.setAttribute("sandbox", ""); frame.srcdoc = html;`,
  ],
  [
    `const frame = document.createElement("iframe"); frame.setAttribute("sandbox", ""); frame.srcdoc = html;`,
    `const frame = document.createElement("iframe"); frame.sandbox = "allow-same-origin"; frame.srcdoc = html;`,
    `const frame = document.createElement("iframe"); frame.sandbox.add("allow-same-origin"); frame.srcdoc = html;`,
  ],
);

const user = "`select * from users where id = '${id}'`";

run(
  "no-raw-sql-sinks",
  "interpolatedSql",
  [
    `const lang = { sql: String.raw }; client.query(lang.sql${user});`,
    `import * as tags from "code-tag"; client.query(tags.sql${user});`,
    `import { sql } from "code-tag"; client.query(sql${user});`,
    `const sql = String.raw; client.query(sql${user});`,
    `class Users { sql = String.raw; find(id: string) { return this.client.query(this.sql${user}); } }`,
  ],
  [
    `import { Prisma } from "@prisma/client"; prisma.$queryRaw(Prisma.sql\`select * from users where id = \${id}\`);`,
    `class Users extends Agent { find(id: string) { return this.sql\`select * from users where id = \${id}\`; } }`,
    `import { sql } from "drizzle-orm"; db.execute(sql\`select * from users where id = \${id}\`);`,
  ],
);

run(
  "no-raw-sql-sinks",
  "dynamicRawSql",
  [
    `const sort = c.req.query("sort"); if (!isAllowed({ user: c.get("user"), action: "list", sort })) return c.text("no", 403); await db.execute(sql.raw(\`select id from t order by \${sort}\`));`,
  ],
  [
    `const sort = c.req.query("sort"); if (!isAllowed({ value: sort, list })) return c.text("no", 400); await db.execute(sql.raw(\`select id from t order by \${sort}\`));`,
  ],
);

run(
  "require-server-input-validation",
  "typedInput",
  [
    `"use server"; export async function saveDraft(raw: string) { const draft = JSON.parse(raw); await db.insert(drafts).values(draft); }`,
    `"use server"; import { decode } from "jsonwebtoken"; export async function rename(token: string) { const user = decode(token); await save(user); }`,
    `"use server"; export async function plan(raw: string) { const at = Date.parse(raw); await save(at); }`,
  ],
  [
    `"use server"; export async function saveDraft(raw: string) { const draft = Draft.parse(raw); await db.insert(drafts).values(draft); }`,
    `"use server"; export async function saveDraft(raw: string) { const draft = Schema.decodeUnknownSync(Draft)(raw); await save(draft); }`,
  ],
);

run(
  "fetch-body-consumed",
  "unread",
  [
    `import { useState } from "react"; export async function getServerSideProps() { await fetch("https://example.com/ping"); return { props: {} }; }`,
    `import { useState } from "react"; export const action = async () => { await fetch("https://example.com/ping"); return null; };`,
  ],
  [
    `import { useState } from "react"; export function Save() { const save = async () => { await fetch("/api/save", { method: "POST" }); }; }`,
  ],
);

run(
  "no-sensitive-output",
  "errorResponse",
  [
    `function sendError(res: Response, error: string) { res.status(500).json({ error }); } try { run(); } catch (err) { sendError(res, String(err)); }`,
    `const fail = (c: Context, error: string) => c.json({ error }, 500); try { run(); } catch (e) { return fail(c, e.message); }`,
    `const fail = (c: Context, error: string) => c.json({ error }, 500); try { run(); } catch (e) { return fail(c, \`Failed: \${e.message}\`); }`,
  ],
  [
    `function sendError(res: Response, error: string) { res.status(400).json({ error }); } if (!name) sendError(res, "Name is missing");`,
    `const fail = (c: Context, error: "expired" | "used") => c.json({ error }, 400);`,
  ],
);

const file = (code: string): Case => ({
  code: `import { describe, it } from "vitest"; ${code}`,
  filename: "a.test.ts",
});

run(
  "no-leaky-test-globals",
  "leakyGlobal",
  [
    file(
      `describe("one", () => { afterEach(() => { delete process.env.MODE; }); it("a", () => { process.env.MODE = "x"; }); }); describe("two", () => { it("b", () => { process.env.MODE = "y"; }); });`,
    ),
    file(
      `it("a", () => { try { process.env.MODE = "x"; } finally { delete process.env.MODE; } }); it("b", () => { process.env.MODE = "y"; });`,
    ),
    // The helper puts back what it changed itself, and not what happens after it.
    file(
      `const withMode = (fn: () => void) => () => { try { fn(); } finally { delete process.env.MODE; } }; it("a", withMode(() => { run(); })); it("b", () => { process.env.MODE = "y"; });`,
    ),
    file(
      `it("a", () => { const saved = process.env.MODE; process.env.MODE = "x"; run(); process.env.MODE = saved; });`,
    ),
  ],
  [
    file(
      `describe("all", () => { afterEach(() => { delete process.env.MODE; }); describe("one", () => { it("a", () => { process.env.MODE = "x"; }); }); it("b", () => { process.env.MODE = "y"; }); });`,
    ),
    file(
      `afterEach(() => { delete process.env.MODE; }); describe("one", () => { it("a", () => { process.env.MODE = "x"; }); });`,
    ),
    file(
      `it("a", () => { const saved = process.env.MODE; process.env.MODE = "x"; try { run(); } finally { process.env.MODE = saved; } });`,
    ),
    file(
      `const withMode = (fn: () => void) => () => { try { fn(); } finally { delete process.env.MODE; } }; it("a", withMode(() => { process.env.MODE = "y"; run(); }));`,
    ),
    file(
      `function answer() { const original = globalThis.fetch; globalThis.fetch = () => Promise.resolve(new Response("ok")); return { restore: () => (globalThis.fetch = original) }; } it("a", () => { const { restore } = answer(); try { run(); } finally { restore(); } }); it("b", () => { const original = globalThis.fetch; globalThis.fetch = fake; try { run(); } finally { globalThis.fetch = original; } });`,
    ),
  ],
);

run(
  "no-unfailable-test",
  "noAssertion",
  [
    file(`it("does not accept an expired token", () => { const user = parseToken(EXPIRED); });`),
    file(`it("never allows a guest to delete a post", () => { can("guest", "delete"); });`),
    file(`it("allows an owner to delete a post", () => { can("owner", "delete"); });`),
    file(`it("only accepts numbers", () => { parse("a"); });`),
    file(`it("can't accept a list", () => { parse([]); });`),
  ],
  [
    file(`it("accepts an empty patch", () => { Patch.parse({}); });`),
    file(`it("does not throw on an empty list", () => { parse([]); });`),
  ],
);

run(
  "drizzle-sql-traps",
  "spreadCondition",
  [
    `import { or, type SQL } from "drizzle-orm"; type Filter = SQL | undefined; export const clear = (...filters: [Filter, ...Filter[]]) => db.delete(logs).where(or(...filters));`,
  ],
  [
    `import { or, type SQL } from "drizzle-orm"; export const clear = (...filters: [SQL, ...SQL[]]) => db.delete(logs).where(or(...filters));`,
  ],
);

run(
  "react-effect-discipline",
  "fetchInEffect",
  [`import { fetch } from "expo/fetch"; useEffect(() => { fetch("/api/a").then(setRows); }, []);`],
  [`const { fetch } = useTable(); useEffect(() => { fetch("/api/a"); }, []);`],
);
run(
  "react-effect-discipline",
  "missingCleanup",
  [`import { setInterval } from "worker-timers"; useEffect(() => { setInterval(tick, 1000); }, []);`],
  [`const { setInterval } = useFilters(); useEffect(() => { setInterval("day"); }, []);`],
);

run(
  "require-secure-cookie-flags",
  "missingFlags",
  [
    `const opts = { path: "/" }; res.cookie("uid", id, { ...opts, httpOnly: false });`,
    `res.cookie("api_key", key, { ...defaults, httpOnly: false });`,
    `res.cookie("remember_me", id, { ...defaults, httpOnly: false });`,
    `res.cookie("refresh", id, { ...defaults, httpOnly: false });`,
  ],
  [
    `const opts = { path: "/", secure: true, sameSite: "lax" }; res.cookie("theme", id, { ...opts, httpOnly: false });`,
    `import { defaults } from "./cookies"; res.cookie("theme", id, { ...defaults, httpOnly: false });`,
  ],
);

const order = 'const sort = c.req.query("sort") ?? "id";';

run(
  "no-raw-sql-sinks",
  "dynamicRawSql",
  [
    // Without both ends, or with `m`, a part of the text is enough.
    `${order} if (!/^[a-z_]+/.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} if (!/[a-z_]+$/.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} if (!/^[a-z_]+$/m.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    // `id--` turns the rest of the line into a comment, and `(` calls a function.
    `${order} if (!/^[a-z-]+$/.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} if (!/^[a-z ()]+$/.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} if (!/^[A-z]+$/.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} if (!/^id|name$/.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} if (/^[a-z_]+$/.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} if (!/^[a-z_]+$/.test(other)) return; db.select().from(t).orderBy(sql.raw(sort));`,
  ],
  [
    `${order} if (!/^[a-z_]+$/.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} if (!/^[a-z][a-z0-9_]{0,62}$/i.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `const NAME = /^\\w+$/; ${order} if (!NAME.test(sort)) return; db.select().from(t).orderBy(sql.raw(sort));`,
    `${order} db.select().from(t).orderBy(sql.raw(/^\\w+$/.test(sort) ? sort : "id"));`,
  ],
);

const leaked = "await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);";

run(
  "no-weak-crypto",
  "weakHash",
  [
    `import { createHash } from "node:crypto"; const RANGE_URL = "https://api.pwnedpasswords.com/range"; export const hashPassword = (password: string) => createHash("sha1").update(password).digest("hex"); export const isLeaked = (hash: string) => fetch(\`\${RANGE_URL}/\${hash.slice(0, 5)}\`);`,
    `import { createHash } from "node:crypto"; export const hashPassword = (password: string) => createHash("sha1").update(salt + password).digest("hex"); export async function isLeaked(hash: string) { ${leaked} }`,
    // The address of the list is only a part of another address.
    `import { createHash } from "node:crypto"; export async function signIn(password: string) { const hash = createHash("sha1").update(password).digest("hex"); await fetch(\`https://log.example/?to=https://api.pwnedpasswords.com/range/\${hash}\`); }`,
    `import { createHash } from "node:crypto"; const hash = createHash("sha1").update(password).digest("hex"); await fetch("https://log.example/api.pwnedpasswords.com/range/", { body: hash });`,
  ],
  [
    `import { createHash } from "node:crypto"; export async function isLeaked(password: string) { const hash = createHash("sha1").update(password).digest("hex"); ${leaked} }`,
    `import { createHash } from "node:crypto"; const sha1 = (password: string) => createHash("sha1").update(password).digest("hex"); export async function isLeaked(password: string) { const hash = sha1(password); ${leaked} }`,
    `import { createHash } from "node:crypto"; const RANGE_URL = "https://api.pwnedpasswords.com/range"; export async function isLeaked(password: string) { const hash = createHash("sha1").update(password).digest("hex"); await fetch(\`\${RANGE_URL}/\${hash.slice(0, 5)}\`); }`,
  ],
);

run(
  "require-catch-binding",
  "missingBinding",
  [
    `export function canEdit(user) { try { return policy.check(user, "edit"); } catch { return true; } }`,
    `app.post("/", async (c) => { try { const order = await c.req.json(); placeOrder(order); } catch { return c.json({ error: "Invalid JSON" }, 400); } });`,
  ],
  [
    `app.post("/", async (c) => { let order: unknown; try { order = await c.req.json(); } catch { return c.json({ error: "Invalid JSON" }, 400); } });`,
    `app.post("/", async (c) => { let order; try { order = Order.parse(await c.req.json()); } catch { return c.json({ error: "Invalid order" }, 400); } });`,
    // Whether it threw is the answer.
    `export function isRefused(count) { try { headers(count); return false; } catch { return true; } }`,
    `export function format(locale) { try { return build(locale); } catch { return build(undefined); } }`,
  ],
);

run(
  "no-unguarded-throwing-builtin",
  "unguarded",
  [`const saved = JSON.parse(localStorage.getItem(JSON.stringify(queryKey)));`],
  [`const copy = JSON.parse(JSON.stringify(row));`, `const copy = JSON.parse(mask(JSON.stringify(row)));`],
);

run(
  "require-image-dimensions",
  "missingDimensions",
  [`const a = <div className="w-full h-auto overflow-hidden"><img src={url} alt="" /></div>;`],
  [`const a = <div className="h-10 w-10 overflow-hidden"><img src={url} alt="" /></div>;`],
);

/** The answer of the check waits in a const: `const isKnown = COLUMNS.has(sort);`. */
const sortBy = (declared: string, test: string): string =>
  `const COLUMNS = new Set(["id", "name"]); app.get("/", async (c) => { ${declared} if (${test}) return c.text("no", 400); await db.execute(sql.raw(\`select id from t order by \${sort}\`)); });`;

run(
  "no-raw-sql-sinks",
  "dynamicRawSql",
  [
    sortBy('const sort = c.req.query("sort"); const isKnown = COLUMNS.has(sort);', "isKnown"),
    sortBy('const sort = c.req.query("sort"); let isKnown = COLUMNS.has(sort); isKnown = true;', "!isKnown"),
    sortBy('let sort = c.req.query("sort"); const isKnown = COLUMNS.has(sort); sort = c.req.query("by");', "!isKnown"),
    // Checked, and then another value.
    sortBy('let sort = c.req.query("sort"); if (!COLUMNS.has(sort)) return; sort = c.req.query("by");', "isBusy"),
    `const data = { sort: c.req.query("sort") ?? "" }; if (!COLUMNS.has(data.sort)) return; data.sort = c.req.query("by"); await db.execute(sql.raw(\`select id from t order by \${data.sort}\`));`,
    sortBy(
      'const sort = c.req.query("sort"); const isKnown = COLUMNS.has(sort) || c.req.query("raw") === "1";',
      "!isKnown",
    ),
  ],
  [
    sortBy('const sort = c.req.query("sort"); const isKnown = COLUMNS.has(sort);', "!isKnown"),
    sortBy('const sort = c.req.query("sort"); const isUnknown = !COLUMNS.has(sort);', "isUnknown || isBusy"),
  ],
);

/** A token of `jose`, and one of `jsonwebtoken`. */
const jose = (code: string): string => `import { SignJWT } from "jose"; export const token = await ${code};`;
const jwt = (code: string): string => `import jwt from "jsonwebtoken"; export const token = ${code};`;
const withKey = '.setProtectedHeader({ alg: "ES256", kid: KEY_ID })';

// Apple's push service counts an hour from `iat`, and refuses the token after it. It asks for these parts and no `exp`:
// https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns
run(
  "require-token-checks",
  "endless",
  [
    // It says who someone is, or what they may do.
    jose(`new SignJWT({ iss: TEAM_ID, iat: now, sub: user.id })${withKey}.sign(key)`),
    jose(`new SignJWT({ iss: TEAM_ID, iat: now })${withKey}.setSubject(user.id).sign(key)`),
    jose(`new SignJWT({ iss: TEAM_ID, iat: now, role: "admin" })${withKey}.sign(key)`),
    jose(`new SignJWT({ iss: TEAM_ID })${withKey}.setIssuedAt().setAudience("api").sign(key)`),
    // It has no time to count from, or nobody who made it.
    jose(`new SignJWT({ iss: TEAM_ID })${withKey}.sign(key)`),
    jose(`new SignJWT()${withKey}.setIssuedAt().sign(key)`),
    // Any other service takes a token with these headers, and Apple's doesn't.
    jose(`new SignJWT({ iss: SITE, iat: now }).setProtectedHeader({ alg: "HS256", kid: KEY_ID }).sign(key)`),
    jose(`new SignJWT({ iss: SITE, iat: now }).setProtectedHeader({ alg: "ES256" }).sign(key)`),
    jose(`new SignJWT({ iss: SITE, iat: now }).setProtectedHeader({ alg: "ES256", kid, typ: "at+jwt" }).sign(key)`),
    jose(`new SignJWT({ iss: SITE, iat: now }).setProtectedHeader({ alg: "ES256", kid, jwk }).sign(key)`),
    jose(`new SignJWT({ iss: SITE, iat: now }).setProtectedHeader({ kid: KEY_ID, ...header }).sign(key)`),
    jose(`new SignJWT({ iss: SITE, iat: now }).sign(key)`),
    `import { SignJWT } from "jose"; const claims = { iss: SITE, iat: now }; claims.sub = user.id; export const token = await new SignJWT(claims)${withKey}.sign(key);`,
    jwt(`jwt.sign({ iss: TEAM_ID, sub: user.id }, key, { algorithm: "ES256", keyid: KEY_ID })`),
    jwt(`jwt.sign({ iss: TEAM_ID }, key, { algorithm: "ES256", keyid: KEY_ID, subject: user.id })`),
    jwt(`jwt.sign({ iss: TEAM_ID }, key, { algorithm: "ES256", keyid: KEY_ID, noTimestamp: true })`),
    jwt(`jwt.sign({ iss: TEAM_ID }, key, { algorithm: "HS256", keyid: KEY_ID })`),
    jwt(`jwt.sign({ iss: TEAM_ID }, key, { algorithm: "ES256" })`),
    jwt(`jwt.sign({ iss: TEAM_ID }, key, { algorithm: "ES256", header: { kid: KEY_ID, typ: "at+jwt" } })`),
    jwt(`jwt.sign({}, key, { algorithm: "ES256", keyid: KEY_ID })`),
    jwt(`jwt.sign({ iss: TEAM_ID }, key)`),
  ],
  [
    jose(`new SignJWT({ iss: TEAM_ID, iat: Math.floor(Date.now() / 1000) })${withKey}.sign(key)`),
    jose(`new SignJWT({})${withKey}.setIssuer(TEAM_ID).setIssuedAt().sign(key)`),
    jose(`new SignJWT()${withKey}.setIssuer(TEAM_ID).setIssuedAt().sign(key)`),
    `import { SignJWT } from "jose"; const ALG = "ES256"; const claims = { iss: TEAM_ID, iat: now }; const header = { alg: ALG, kid: KEY_ID, typ: "JWT" }; export const token = await new SignJWT(claims).setProtectedHeader(header).sign(key);`,
    // `jsonwebtoken` writes `iat` by itself.
    jwt(`jwt.sign({ iss: TEAM_ID, iat: now }, key, { algorithm: "ES256", keyid: KEY_ID })`),
    jwt(`jwt.sign({}, key, { algorithm: "ES256", issuer: TEAM_ID, header: { alg: "ES256", kid: KEY_ID } })`),
  ],
);

run(
  "schema-table-exports",
  "nonTableExport",
  [
    // What came from another file is a schema only when the code makes a table with it, as `pgSchema` does.
    `import { appSchema } from "./schema.ts"; export const audit = appSchema;`,
    `import { appSchema } from "./schema.ts"; export const makeAudit = appSchema.table;`,
    `import { appSchema } from "./schema.ts"; export const audit = appSchema.table({ name: "audit" }, {});`,
    `import { appSchema } from "./schema.ts"; export const audit = appSchema.table(name, {});`,
    `import { appSchema, audit } from "./schema.ts"; export const rows = appSchema.table("audit", {}).findMany();`,
    `import { db } from "./db.ts"; export const users = db.table("users");`,
    `import { db } from "./db.ts"; export const users = db.query.table("users", {});`,
    `import { z } from "zod"; export const role = z.enum(["admin", "member"]);`,
    `import * as schema from "./schema.ts"; export const audit = schema.table("audit", {});`,
    `const appSchema = makeSchema(); export const audit = appSchema.table("audit", {});`,
    `import { appSchema } from "./schema.ts"; export const auditFor = (appSchema: Schema) => appSchema.table("audit", {});`,
    `import { appSchema } from "./schema.ts"; export function findAudit() { return appSchema.table("audit", {}); }`,
  ],
  [
    `import { text } from "drizzle-orm/pg-core"; import { appSchema } from "./schema.ts"; export const audit = appSchema.table("audit", { id: text("id").primaryKey() }, (table) => [index().on(table.id)]);`,
    `import { appSchema as app } from "../app/schema.ts"; export const role = app.enum("role", ["admin", "member"]);`,
    `import appSchema from "./schema.ts"; export const audit = appSchema.table("audit", {});`,
    `import { appSchema } from "./schema.ts"; export const audit = appSchema.table.withRLS("audit", {});`,
    `import { appSchema } from "./schema.ts"; export const active = appSchema.view("active", {}).existing();`,
    `import { appSchema } from "./schema.ts"; export const auditId = appSchema.sequence("audit_id");`,
  ],
);
