import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { defineCodingKitConfig } from "../../src/oxlint/index.ts";
import { codingKitRules } from "../../src/plugin/index.ts";

interface OxlintDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly severity: string;
  readonly filename: string;
  readonly labels?: readonly { readonly span: { readonly line: number } }[];
}

interface OxlintJsonOutput {
  readonly diagnostics: readonly OxlintDiagnostic[];
}

const packageRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const oxlintBin = join(packageRoot, "node_modules", ".bin", "oxlint");
const pluginEntry = join(packageRoot, "src", "plugin", "index.ts");

function runOxlint(configPath: string, targetFiles: string | readonly string[], cwd = packageRoot): OxlintJsonOutput {
  const files = typeof targetFiles === "string" ? [targetFiles] : [...targetFiles];
  try {
    const stdout = execFileSync(oxlintBin, ["--config", configPath, "--format", "json", ...files], {
      encoding: "utf8",
      cwd,
    });
    return JSON.parse(stdout) as OxlintJsonOutput;
  } catch (err: unknown) {
    if (
      typeof err === "object" &&
      err !== null &&
      "stdout" in err &&
      typeof (err as { stdout: unknown }).stdout === "string"
    ) {
      return JSON.parse((err as { stdout: string }).stdout) as OxlintJsonOutput;
    }
    throw err;
  }
}

describe("oxlint CLI integration with coding-kit JS plugin", () => {
  let tempDir: string;
  let configPath: string;

  beforeAll(() => {
    tempDir = realpathSync(mkdtempSync(join(tmpdir(), "coding-kit-plugin-e2e-")));
    configPath = join(tempDir, ".oxlintrc.json");

    const rules: Record<string, unknown> = {};
    for (const ruleName of Object.keys(codingKitRules)) {
      if (ruleName === "no-append-only-writes") {
        rules[`coding-kit/${ruleName}`] = ["error", { tables: ["auditEvents"] }];
      } else if (ruleName === "deep-module-boundaries") {
        rules[`coding-kit/${ruleName}`] = ["error", { roots: ["modules"] }];
      } else if (ruleName === "no-restricted-import-names") {
        rules[`coding-kit/${ruleName}`] = [
          "error",
          { paths: [{ name: "effect", importNames: ["ServiceMap"], message: "Use Context.Service." }] },
        ];
      } else if (ruleName === "isolate-names") {
        rules[`coding-kit/${ruleName}`] = ["error", { names: ["customerName"] }];
      } else if (ruleName === "import-boundaries") {
        rules[`coding-kit/${ruleName}`] = [
          "error",
          {
            policies: [
              {
                files: ["**/*.tsx"],
                patterns: [{ regex: "^pg$", message: "Import pg only inside core/." }],
              },
            ],
          },
        ];
      } else {
        rules[`coding-kit/${ruleName}`] = "error";
      }
    }

    writeFileSync(
      configPath,
      JSON.stringify(
        {
          plugins: [],
          jsPlugins: [pluginEntry],
          rules,
        },
        null,
        2,
      ),
      "utf8",
    );
  });

  afterAll(() => {
    if (tempDir !== undefined) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("loads coding-kit plugin in real oxlint and flags all 103 rules with exact IDs", () => {
    const badFile = join(tempDir, "violations.tsx");
    const e2eBadFile = join(tempDir, "e2e", "journey.spec.ts");
    const routeBadFile = join(tempDir, "src", "routes", "orders.ts");
    const junkFile = join(tempDir, "src", "utils.ts");
    const pageBadFile = join(tempDir, "src", "sign-in.ts");
    const componentBadFile = join(tempDir, "src", "Card.svelte");
    const scriptBadFile = join(tempDir, "src", "sort.js");
    mkdirSync(join(tempDir, "e2e"), { recursive: true });
    mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
    writeFileSync(
      e2eBadFile,
      'export async function run(page: any) {\n  await page.route("**/api/orders", (r: any) => r.fulfill({ json: [] }));\n}\n',
      "utf8",
    );
    writeFileSync(routeBadFile, "export const handler = () => true;\n", "utf8");
    writeFileSync(junkFile, "export const half = 0.5, third = 0.33, tenth = 0.1;\n", "utf8");
    // Page code has a file of its own: some rules leave a file with browser calls out.
    writeFileSync(
      pageBadFile,
      'export const keep = (token: string) => {\n  localStorage.setItem("accessToken", token);\n  window.addEventListener("message", (event) => { keep(event.data); });\n};\n',
      "utf8",
    );
    writeFileSync(scriptBadFile, "export const sorted = [1, 2].sort((a, b) => a > b);\n", "utf8");
    writeFileSync(
      componentBadFile,
      '<script lang="ts">\n  export let title: string;\n</script>\n\n<h1>{title}</h1>\n',
      "utf8",
    );
    writeFileSync(
      badFile,
      [
        'import { chmodSync, readFileSync } from "node:fs";',
        'import { Pool } from "pg";',
        'import { exec } from "node:child_process";',
        'import { gunzipSync } from "node:zlib";',
        'import { createHash, scryptSync } from "node:crypto";',
        'import { and } from "drizzle-orm";',
        'import { integer, pgTable } from "drizzle-orm/pg-core";',
        'import { notFound } from "@tanstack/react-router";',
        'import { Redacted, ServiceMap } from "effect";',
        'import { HttpMiddleware } from "effect/http";',
        'import { Html } from "effect/ui/html";',
        'import { OpenAPIHono } from "@hono/zod-openapi";',
        'import { WebSocketServer } from "ws";',
        'import { Effect as Fx } from "effect";',
        'import { NextResponse } from "next/server";',
        'import { handle } from "hono/cloudflare-pages";',
        'import { z } from "zod";',
        'import { config } from "./config.ts";',
        'import { helper } from "./utils/format.ts";',
        'import { secretInternal } from "./modules/billing/internal/calc.ts";',
        "// oxlint-disable-next-line no-console",
        'export const badDate = new Date("2026-01-01T10:00");',
        'export const hiddenChar = "a\u200Bb";',
        "export const sharedClient = new QueryClient();",
        "export const envVal = process.env.SECRET_KEY;",
        "export const publicSecret = process.env.NEXT_PUBLIC_API_SECRET;",
        'async function inlineAction(id: string) { "use server"; return id; }',
        "export const badRe = (pattern: string) => new RegExp(pattern);",
        "export const badJson = (text: string) => JSON.parse(text) as unknown as { ok: boolean };",
        "export function isWidget(x: unknown): x is { id: string } { return Boolean(x); }",
        "export const zItem = z.object({ id: z.string() });",
        'export const badRouteOrder = createFileRoute("/x")({ loader: () => null, beforeLoad: () => null });',
        'export const badServerFn = createServerFn({ method: "POST" }).handler(async ({ data }: any) => data);',
        'export function onRequest(context: any, next: any) { if (context.url.pathname.startsWith("/admin") && !context.locals.user) return context.redirect("/login"); return next(); }',
        "export const currentUser = ref(null);",
        'export const guard = ({ event, resolve }: any) => { if (event.url.pathname === "/admin" && !event.locals.user) return new Response(null, { status: 401 }); return resolve(event); };',
        "const p\u0430ss = 1;",
        "function infiniteLoop(): number { return infiniteLoop(); }",
        "function BadQueryComp() { return new QueryClient(); }",
        "function lookupChain(k: string) {",
        '  switch (k) { case "a": return 1; case "b": return 2; case "c": return 3; case "d": return 4; case "e": return 5; case "f": return 6; default: return 0; }',
        "}",
        "function restate(expect: any) { expect(config.port).toBe(8080); }",
        "async function runBad(db: any, users: any, auditEvents: any, c: any, req: any, sql: any, Effect: any, logger: any, expect: any, test: any, useEffect: any, useQuery: any, setFullName: any, setCookie: any, span: any, map: any, buf: any, schema: any, timestamp: any, app: any, isPending: boolean, dynamicKey: string, secret: string, expected: string, url: string) {",
        "  if (url === 'a') { helper(); } else { helper(); }",
        "  if (zItem.safeParse(url).success) { helper(); }",
        '  expect(buf).toHaveClass("bg-red-500");',
        "  test.slow(true);",
        "  await fetch(url);",
        "  if (secret === expected) { c.redirect(req.query.url); }",
        "  setTimeout(() => {}, 50);",
        "  setInterval(() => {}, 50);",
        '  process.env.LEAKED = "1";',
        '  if (url.toLowerCase() === "HTTPS") { chmodSync("a", 755); }',
        "  void ({ rejectUnauthorized: false });",
        "  exec(command);",
        "  gunzipSync(buf);",
        '  createHash("md5").update(secret);',
        '  scryptSync(url, "salt", 64);',
        '  readFileSync("static/error.html");',
        '  setCookie(c, "sid", url);',
        "  HttpMiddleware.cors({ credentials: true });",
        "  void new WebSocketServer({ port: 8080 });",
        "  NextResponse.next({ headers: buf });",
        '  app.div.prop("innerHTML", url);',
        "  notFound();",
        "  Redacted.value(buf);",
        "  await db.delete(auditEvents).where(and(url));",
        '  timestamp("updated_at").defaultNow();',
        '  app.get("/users", (ctx: any) => ctx.json([]));',
        '  useQuery({ queryKey: ["k"], queryFn: () => { helper(); } });',
        '  process.on("SIGINT", () => {});',
        '  span.setAttribute("email", url);',
        "  const deadList: string[] = []; deadList.push(url);",
        "  map.includes({ id: url });",
        "  JSON.parse(req.body);",
        "  map[dynamicKey] = url;",
        "  app.innerHTML = `<p>${url}</p>`;",
        "  const conds: any[] = [url]; and(...conds);",
        "  await db.select().from(users);",
        "  for (const id of buf) { await db.select({ id: users.id }).from(users).where(helper(id)); }",
        "  await db.update(users).set({ active: false });",
        "  await db.transaction(async (tx: any) => { await db.insert(users).values({ id: 1 }); return tx; });",
        "  sql.raw(url);",
        "  Effect.try(() => JSON.parse(url));",
        "  Effect.tryPromise({ try: async () => schema.parse(url), catch: () => new Error('bad') });",
        '  console.log("debug");',
        "  helper(`שלום ${customerName}`, new Intl.NumberFormat().format(url));",
        "  await db.execute(sql`SET search_path TO orders`);",
        "  logger.info(`user ${url}`);",
        "  logger.info({ accessToken: url });",
        "  try { helper(); } catch { helper(); }",
        "  useEffect(() => { url.addEventListener('resize', setFullName); });",
        '  await import(`./plugins/${c.req.query("name")}`);',
        '  await mail(`https://${c.req.header("host")}/reset?token=${url}`);',
        '  await fetch("http://api.example.com/rates");',
        "  const merge = (into: any, from: any) => { for (const key in from) { into[key] = merge(into[key], from[key]); } return into; };",
        '  app.get("/me", (c: any) => { c.header("Cache-Control", "public"); return c.json(getCookie(c, "session")); });',
        '  c.html(`<p>${c.req.query("name")}</p>`);',
        "  await db.update(users).set({ visits: url.visits + 1 }).where(helper(url.id));",
        '  new URLSearchParams({ grant_type: "authorization_code", code: url });',
        "  void (Pool, pgTable({ n: integer().primaryKey() }), ServiceMap, handle, OpenAPIHono, secretInternal, p\u0430ss, infiniteLoop, BadQueryComp, lookupChain, Html, inlineAction);",
        '  return <div id="fixed-panel" className="h-screen bg-red-500 w-[347px]" style={{ color: "red" }}>{users.length && <img src={url} alt="x" />}<button type="submit" disabled={isPending} />{users.map((user) => <i key={user} id="g" />)}<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" /></div>;',
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    const mobileBadFile = join(tempDir, "src", "screen.tsx");
    writeFileSync(
      mobileBadFile,
      'import { View } from "react-native";\nimport { WebView } from "react-native-webview";\nexport const Screen = ({ uri }: { uri: string }) => <View>Hello<WebView source={{ uri }} originWhitelist={["*"]} /></View>;\n',
      "utf8",
    );

    const files = [
      badFile,
      e2eBadFile,
      routeBadFile,
      junkFile,
      pageBadFile,
      componentBadFile,
      scriptBadFile,
      mobileBadFile,
    ];
    const result = runOxlint(configPath, files, tempDir);
    const counts = new Map<string, number>();
    for (const diag of result.diagnostics) {
      const normalized = diag.code.replace(/^coding-kit\((.+)\)$/, "coding-kit/$1");
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
      expect(diag.message.length, `Diagnostic for ${normalized} must have a non-empty message`).toBeGreaterThan(20);
    }

    const allRuleIds = Object.keys(codingKitRules).map((name) => `coding-kit/${name}`);
    const missing = allRuleIds.filter((id) => !counts.has(id));
    expect(missing, "every coding-kit rule must fire in real oxlint").toEqual([]);
  });

  it("reports zero false positives on clean code using safe patterns for all 103 rules", () => {
    const cleanFile = join(tempDir, "clean.tsx");
    writeFileSync(
      cleanFile,
      [
        'import { chmodSync, readFileSync } from "node:fs";',
        'import { execFileSync } from "node:child_process";',
        'import { gunzipSync } from "node:zlib";',
        'import { createHash, scrypt } from "node:crypto";',
        'import { and } from "drizzle-orm";',
        'import { pgTable, text, timestamp } from "drizzle-orm/pg-core";',
        'import { notFound } from "@tanstack/react-router";',
        'import { Redacted } from "effect";',
        'import { HttpMiddleware } from "effect/http";',
        'import { Html } from "effect/ui/html";',
        'import { createRoute } from "@hono/zod-openapi";',
        'import { WebSocketServer } from "ws";',
        'import { NextResponse } from "next/server";',
        'import { defineMiddleware } from "astro:middleware";',
        'import { formatInvoice } from "./billing/invoice.ts";',
        "",
        "// oxlint-disable-next-line no-bitwise -- protocol header bitmask requires bitwise OR",
        'export const usersTable = pgTable("users", { id: text("id"), at: timestamp("at", { withTimezone: true }) });',
        'const ISO_DATE = "2026-01-01T10:00:00Z";',
        "const DEFAULT_CONFIG = { retries: 3, timeoutMs: 5000 };",
        "const EMPTY_TAGS = [] as const;",
        'const ALLOWED_ROLES = new Set(["admin", "member"]);',
        'const SAFE_RE = new RegExp("^[a-z]+$", "i");',
        'void defineMiddleware((context: any, next: any) => (context.url.pathname === "/" ? context.redirect("/en") : next()));',
        "",
        "async function runClean(db: any, users: any, c: any, sql: any, Effect: any, logger: any, expect: any, useEffect: any, useId: any, useQuery: any, safeRedirectUrl: any, setCookie: any, test: any, span: any, map: any, buf: any, isPending: boolean, nextUrl: string, id: string) {",
        '  if (!ALLOWED_ROLES.has("admin")) throw notFound();',
        '  test.slow(true, "exercises multi-step onboarding flow end to end");',
        "  const tlsOpts = { rejectUnauthorized: true };",
        '  if (nextUrl.toLowerCase().startsWith("https://")) { chmodSync("a", 0o600); }',
        '  execFileSync("git", ["status"]);',
        "  gunzipSync(buf, { maxOutputLength: 1024 * 1024 });",
        '  createHash("sha256");',
        '  scrypt(id, "salt", 64, () => {});',
        '  readFileSync(new URL("./error.html", import.meta.url));',
        '  setCookie(c, "sid", id, { httpOnly: true, secure: true, sameSite: "Lax" });',
        '  const corsMw = HttpMiddleware.cors({ allowedOrigins: ["https://app.example.com"], credentials: true });',
        '  const wss = new WebSocketServer({ port: 8080, maxPayload: 65_536, verifyClient: (info: { origin: string }) => info.origin === "https://app.example.com" });',
        "  for (const client of wss.clients) client.ping();",
        '  const forwarded = NextResponse.next({ request: { headers: new Headers({ "x-request-id": id }) } });',
        '  const view = c.p.attr("title", id).children(id);',
        "  const sorted = [3, 1].toSorted((a, b) => a - b);",
        "  const wrapped = Redacted.make(id);",
        '  createRoute({ method: "post", path: "/ok", request: { body: { required: true, content: {} } }, responses: {} });',
        '  useQuery({ queryKey: ["k"], queryFn: () => sorted });',
        '  process.on("SIGINT", () => {}); process.on("SIGTERM", () => {});',
        '  span.setAttribute("http.route", "/health");',
        "  const kept: string[] = []; kept.push(id);",
        '  buf.innerHTML = "<p>Saved</p>"; buf.textContent = id;',
        "  const lookupKey = kept[0]; map.get(lookupKey);",
        "  expect(formatInvoice(100)).toBe('$1.00');",
        '  const healthRes = await fetch("/api/health", { method: "HEAD", signal: AbortSignal.timeout(5000), redirect: "manual" });',
        "  const maxTokens = 4096;",
        "  if (maxTokens === 4096) { return c.redirect(safeRedirectUrl(nextUrl)); }",
        "  const filter = and(eq(users.id, id), eq(users.active, true));",
        "  await db.select({ id: users.id }).from(users).where(filter);",
        "  for (const name of kept) { await db.insert(users).values({ name }); }",
        "  await db.update(users).set({ active: true }).where(eq(users.id, id));",
        "  await db.delete(users).where(eq(users.id, id));",
        "  await db.transaction(async (tx: any) => { await tx.insert(users).values({ id }); });",
        '  const safeJson: unknown = JSON.parse("{}");',
        "  const q = sql`SELECT * FROM users WHERE id = ${id}`;",
        "  const prog = Effect.succeed(q).pipe(Effect.map(formatInvoice));",
        "  const parsed = Effect.try({ try: () => JSON.parse(nextUrl), catch: (cause) => new ParseError({ cause }) });",
        '  logger.info({ id, forwarded, corsMw, view, Html, prog, parsed, safeJson, tlsOpts, wrapped, ISO_DATE, DEFAULT_CONFIG, EMPTY_TAGS, SAFE_RE, status: healthRes.status }, "request completed");',
        "  try { formatInvoice(1); } catch (err) { throw new Error('failed', { cause: err }); }",
        "  useEffect(() => { const onResize = () => logger.info('resized'); window.addEventListener('resize', onResize); return () => window.removeEventListener('resize', onResize); }, []);",
        "  const panelId = useId();",
        '  return <div id={panelId} className="transition-colors bg-surface w-[var(--w)]" style={{ "--x": "1" }}><button aria-busy={isPending} /><meta name="viewport" content="width=device-width, initial-scale=1" /></div>;',
        "}",
        "",
        'async function saveAction(formData: FormData) { "use server"; return formData.get("id"); }',
        "",
        "void runClean;",
        "void saveAction;",
        "",
      ].join("\n"),
      "utf8",
    );

    const result = runOxlint(configPath, cleanFile);
    expect(result.diagnostics).toEqual([]);
  });

  it("cannot silence coding-kit/disable-needs-reason via an inline disable-line directive", () => {
    const bypassFile = join(tempDir, "self-suppress.ts");
    writeFileSync(
      bypassFile,
      [
        "export const first = 1;",
        "export const second = 2; // oxlint-disable-line coding-kit/disable-needs-reason -- trying to bypass",
        "",
      ].join("\n"),
      "utf8",
    );

    const result = runOxlint(configPath, bypassFile);
    const rules = result.diagnostics.map((d) => d.code.replace(/^coding-kit\((.+)\)$/, "coding-kit/$1"));
    expect(rules).toContain("coding-kit/disable-needs-reason");
  });

  it.each([
    [
      "file-wide on line 1, reason glued",
      "/* oxlint-disable coding-kit/disable-needs-reason-- x */\nexport const a = 1;\n",
    ],
    [
      "file-wide on line 1",
      "/* eslint-disable coding-kit/disable-needs-reason -- trying to bypass */\nexport const a = 1;\n",
    ],
    [
      "file-wide on a later line",
      "export const a = 1;\n/* oxlint-disable coding-kit/disable-needs-reason -- trying to bypass */\nexport const b = 2;\n",
    ],
    [
      "file-wide as the last bytes",
      "export const a = 1;\n/* oxlint-disable coding-kit/disable-needs-reason -- trying to bypass */",
    ],
    [
      "-line on line 1",
      "// oxlint-disable-line coding-kit/disable-needs-reason -- trying to bypass\nexport const a = 1;\n",
    ],
    [
      "-line in a one-line file",
      "export const a = 1; // oxlint-disable-line coding-kit/disable-needs-reason -- trying to bypass\n",
    ],
    [
      "-line in a one-line file without a newline",
      "export const a = 1; // oxlint-disable-line coding-kit/disable-needs-reason -- trying to bypass",
    ],
    [
      "-next-line on line 1",
      "// oxlint-disable-next-line coding-kit/disable-needs-reason -- trying to bypass\nexport const a = 1;\n",
    ],
    [
      "-next-line on the last line",
      "export const a = 1;\n// oxlint-disable-next-line coding-kit/disable-needs-reason -- trying to bypass\n",
    ],
  ])("cannot silence coding-kit/disable-needs-reason with a %s directive", (_name, source) => {
    const bypassFile = join(tempDir, `self-suppress-${String(_name).replace(/\W+/g, "-")}.ts`);
    writeFileSync(bypassFile, source, "utf8");
    const codes = runOxlint(configPath, bypassFile).diagnostics.map((d) => d.code);
    expect(codes).toContain("coding-kit(disable-needs-reason)");
  });

  // On one line, each of these covers the other one's report. Nothing but an error of the plugin is left.
  it.each([
    "/* oxlint-disable */ /* oxlint-disable-line */ export const a = 1;\n",
    "export const a = 1;\n/* oxlint-disable */ export const b = 2; // oxlint-disable-line\nexport const c = 3;\n",
    "/* oxlint-disable-next-line */ // oxlint-disable-line\nexport const a = 1;\n",
    "/* oxlint-disable coding-kit/disable-needs-reason -- x */ // oxlint-disable-line -- x\nexport const a = 1;\n",
    // U+FEFF is no space to Oxlint, so the dash beside it doesn't end the list of rules.
    "/* oxlint-disable */ // oxlint-disable-line no-debugger -\uFEFF coding-kit/disable-needs-reason -- a valid reason\ndebugger;\n",
    "/* oxlint-disable */ // oxlint-disable-line no-debugger \uFEFF- coding-kit/disable-needs-reason -- a valid reason\ndebugger;\n",
  ])("fails on two disables that cover each other in %j", (source) => {
    const bypassFile = join(tempDir, "cover-each-other.ts");
    writeFileSync(bypassFile, source, "utf8");
    const messages = runOxlint(configPath, bypassFile).diagnostics.map((d) => d.message);
    expect(messages.join("\n")).toMatch(/disable comments.* that hide each other's report/);
  });

  it("still reports both of two disables that do not cover each other", () => {
    const file = join(tempDir, "beside-each-other.ts");
    writeFileSync(file, "/* oxlint-disable-line */ // oxlint-disable-next-line\nexport const a = 1;\n", "utf8");
    const codes = runOxlint(configPath, file).diagnostics.map((d) => d.code);
    expect(codes).toContain("coding-kit(disable-needs-reason)");
  });

  // `unicorn/no-abusive-eslint-disable` reports a blanket disable too, but a comment may turn that rule off.
  describe("beside a reasoned disable of unicorn/no-abusive-eslint-disable", () => {
    const allowed = "// oxlint-disable-next-line unicorn/no-abusive-eslint-disable -- the code below is generated\n";
    let besideUnicorn: string;
    const codesOf = (source: string): readonly string[] => {
      const file = join(tempDir, "blanket.ts");
      writeFileSync(file, source, "utf8");
      return runOxlint(besideUnicorn, file).diagnostics.map(({ code }) => code);
    };

    beforeAll(() => {
      besideUnicorn = join(tempDir, "beside-unicorn.json");
      const names = ["unicorn/no-abusive-eslint-disable", "coding-kit/disable-needs-reason", "no-debugger"];
      const rules = Object.fromEntries(names.map((name) => [name, "error"]));
      writeFileSync(besideUnicorn, JSON.stringify({ plugins: ["unicorn"], jsPlugins: [pluginEntry], rules }), "utf8");
    });

    it.each([
      `${allowed}/* oxlint-disable */\ndebugger;\n`,
      `${allowed}/* eslint-disable */\ndebugger;\n`,
      `${allowed}/* oxlint-disable -- the code below is generated */\ndebugger;\n`,
      `${allowed}/* oxlint-disable - the code below is generated */\ndebugger;\n`,
      `${allowed}/* oxlint-disable , */\ndebugger;\n`,
      `${allowed}/*\n oxlint-disable\n*/\ndebugger;\n`,
      `${allowed}// oxlint-disable\ndebugger;\n`,
      `${allowed}/* oxlint-disable */\ndebugger;\n/* oxlint-enable */\n`,
      `${allowed}/* oxlint-disable */\r\ndebugger;\r\n`,
      `${allowed}/* oxlint-disable */ debugger;`,
      `${allowed}debugger; // oxlint-disable-line\n`,
      `${allowed}debugger; // oxlint-disable-line`,
      `${allowed}debugger; /* eslint-disable-line -- the code here is generated */\n`,
      `${allowed}// oxlint-disable-next-line\ndebugger;\n`,
      `${allowed}/* oxlint-disable-line */ // oxlint-disable-next-line\ndebugger;`,
      `${allowed}/* oxlint-disable\u0085*/\ndebugger;\n`,
      "/* oxlint-disable */\ndebugger;\n",
    ])("reports the blanket disable in %j", (source) => {
      expect(codesOf(source)).toContain("coding-kit(disable-needs-reason)");
    });

    it.each([
      "// oxlint-disable-next-line no-debugger -- the test needs a real stop\ndebugger;\n",
      "debugger; // oxlint-disable-line no-debugger -- the test needs a real stop\n",
      "/* oxlint-disable no-debugger -- the test needs a real stop */\ndebugger;\n/* oxlint-enable no-debugger */\n",
      `${allowed}export const a = 1;\n`,
    ])("passes %j", (source) => {
      expect(codesOf(source)).toStrictEqual([]);
    });
  });

  // Oxlint 1.100.0 takes exceptions for an element, and before that it reported each list that Safari needs.
  it("lets a list keep the role that Safari drops, and no other element repeat its own", () => {
    const config = defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react" });
    const rule = "jsx-a11y/no-redundant-roles";
    const own = join(tempDir, "roles.json");
    writeFileSync(own, JSON.stringify({ plugins: ["jsx-a11y"], rules: { [rule]: config.rules?.[rule] ?? "off" } }));
    const file = join(tempDir, "roles.tsx");
    const lines = [
      'export const list = <ul role="list"><li role="listitem">a</li></ul>;',
      'export const steps = <ol role="list"><li>a</li></ol>;',
      'export const save = <button role="button">Save</button>;',
      'export const home = <a href="/" role="link">Home</a>;',
    ];
    writeFileSync(file, lines.join("\n"));
    const found = runOxlint(own, file).diagnostics.filter(({ code }) => code.includes("no-redundant-roles"));
    expect(found.map(({ labels }) => labels?.[0]?.span.line)).toEqual([3, 4]);
  });

  it("runs the plugin on the scripts of .vue and .svelte files, but not their templates", () => {
    const vue = join(tempDir, "Profile.vue");
    writeFileSync(
      vue,
      [
        '<script lang="ts">',
        "export const TITLES = { a: 1 };",
        "</script>",
        '<script setup lang="ts">',
        "const props = defineProps<{ html: string }>();",
        "const open = ref(false);",
        "let currentUser: string | undefined;",
        "async function load(id: string) { currentUser = await fetchUser(id); }",
        "function show(el: HTMLElement) { el.innerHTML = props.html; }",
        "</script>",
        '<template><p v-html="props.html" @click="show" /></template>',
      ].join("\n"),
    );
    const svelte = join(tempDir, "Profile.svelte");
    writeFileSync(
      svelte,
      [
        '<script lang="ts" module>',
        'export const TITLE = "Profile";',
        "</script>",
        '<script lang="ts">',
        "let { first, last }: { first: string; last: string } = $props();",
        'let full = $state("");',
        "$effect(() => {",
        "  full = `${first} ${last}`;",
        "});",
        "</script>",
        "<p>{@html full}</p>",
      ].join("\n"),
    );
    const found = runOxlint(configPath, [vue, svelte], tempDir).diagnostics.map(
      ({ code, labels }) => [code, labels?.[0]?.span.line] as const,
    );
    const own = found.filter(([code]) => /no-raw-html-sinks|svelte-runes|nuxt-security|no-module-state/.test(code));
    expect(own.toSorted((a, b) => a[0].localeCompare(b[0]))).toEqual([
      ["coding-kit(no-raw-html-sinks)", 9],
      ["coding-kit(svelte-runes)", 7],
    ]);
  });

  // Type-aware rules and `tsc` read no such script, so these two keep every form there.
  describe("in the script of a component", () => {
    const codesOf = (name: string, wrap: (code: string) => string, codes: readonly string[]): readonly string[][] => {
      const files = codes.map((code, at) => {
        const file = join(tempDir, `component-${String(at)}-${name}`);
        writeFileSync(file, wrap(code), "utf8");
        return file;
      });
      const { diagnostics } = runOxlint(configPath, files, tempDir);
      return files.map((file) =>
        diagnostics
          .filter(({ filename, code }) => file.endsWith(filename) && /no-json-parse-cast|no-boolean-sort/.test(code))
          .map(({ code }) => code),
      );
    };
    const script = (code: string): string => `<script lang="ts">\n${code}\n</script>\n`;
    const valid = [
      "async function load(req: Request) { const body: unknown = JSON.parse(await req.text()); return body; }",
      "async function load(req: Request) { const body: any = JSON.parse(await req.text()); return body; }",
      "async function load(req: Request) { const body: Order = OrderSchema.parse(JSON.parse(await req.text())); return body; }",
      // The program's own file, and a text that this file can't trace.
      'const config: Config = JSON.parse(readFileSync("config.json", "utf8"));',
      "function parse(text: string): Config { return JSON.parse(text); }",
      "async function load(req: Request): Promise<unknown> { return JSON.parse(await req.text()); }",
      "async function load(req: Request) { return JSON.parse(await req.text()); }",
      // The inner function has no type of its own.
      "function load(req: Request): Loader { return async () => { return JSON.parse(await req.text()); }; }",
      "function sort(rows: Row[]) { rows.sort((a, b) => a.at - b.at); }",
    ];
    const invalid = [
      "const read = (text: string) => JSON.parse(text) as Order;",
      "const read = (text: string) => <Order>JSON.parse(text);",
      "async function load(req: Request) { const body: Order = JSON.parse(await req.text()); return body.id; }",
      "async function load(req: Request) { const { id }: Order = JSON.parse(await req.text()); return id; }",
      "async function load(req: Request): Promise<Order> { return JSON.parse(await req.text()); }",
      "const load = (req: Request): Order => JSON.parse(req.headers.get('x-order') ?? '');",
      "function load(req: Request): Order { return JSON.parse(req.body); }",
      // A cast under a declared type is one mistake.
      "async function load(req: Request) { const o: Order = JSON.parse(await req.text()) as Order; return o; }",
      "async function load(req: Request) { const o: Order = <Order>JSON.parse(await req.text()); return o; }",
      "async function load(req: Request) { const o: Order = (JSON.parse(await req.text()) as Order)!; return o; }",
      "async function load(req: Request): Promise<Order> { return JSON.parse(await req.text()) as Order; }",
      "const load = (req: Request): Order => JSON.parse(req.body) as Order;",
      "async function load(req: Request) { const o: Order = JSON.parse(await req.text())!; return o; }",
      "async function load(req: Request) { const o: Order = JSON.parse(await req.text()) as any; return o; }",
    ];

    it.each([
      ["Page.vue", script],
      ["Page.svelte", script],
      ["Page.astro", (code: string) => `---\n${code}\n---\n`],
    ] as const)("no-json-parse-cast reads each cast and declared type of %s", (name, wrap) => {
      expect(codesOf(name, wrap, valid)).toEqual(valid.map(() => []));
      expect(codesOf(name, wrap, invalid)).toEqual(invalid.map(() => ["coding-kit(no-json-parse-cast)"]));
    });

    it("no-boolean-sort-comparator reads a comparator with a cast", () => {
      const code = "function sort(rows: Row[]) { rows.sort((a, b) => (a.at > b.at) as never); }";
      expect(codesOf("Sort.vue", script, [code])).toEqual([["coding-kit(no-boolean-sort-comparator)"]]);
    });
  });

  it("runs the plugin on an .astro file's frontmatter and scripts, but not its template", () => {
    const page = join(tempDir, "page.astro");
    writeFileSync(
      page,
      [
        "---",
        'const next = Astro.url.searchParams.get("next") ?? "/";',
        'Astro.cookies.set("sid", crypto.randomUUID());',
        "if (next) return Astro.redirect(next);",
        "---",
        "<p>{Astro.redirect(next)}</p>",
        "<script>",
        "  const user = process.env.SECRET_KEY;",
        "</script>",
        "",
      ].join("\n"),
      "utf8",
    );

    const lines = runOxlint(configPath, page)
      .diagnostics.map((d) => `${d.code}:${d.labels?.[0]?.span.line}`)
      .toSorted();
    expect(lines).toEqual([
      "coding-kit(env-only-in-config):8",
      "coding-kit(require-secure-cookie-flags):3",
      "coding-kit(safe-redirect):4",
    ]);
  });
});
