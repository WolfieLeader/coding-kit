import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import plugin from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** Checks and lists that a file writes itself: the mistakes that get through them, and the ones that hold. */
function run(rule: string, title: string, messageId: string, mistakes: readonly string[], fine: readonly string[]) {
  const found = plugin.rules[rule];
  if (found === undefined) throw new Error(`missing rule: ${rule}`);
  tester.run(`${rule} (${title})`, found as unknown as Parameters<RuleTester["run"]>[1], {
    valid: [...fine],
    invalid: mistakes.map((code) => ({ code, errors: [{ messageId }] })),
  });
}

/** A handler that redirects to what `safePath` returns. */
const goesTo = (body: string): string =>
  `function safePath(next: string) { ${body} } app.get("/back", (c) => c.redirect(safePath(c.req.query("next") ?? "/")));`;
/** The same in a page, which can also run the text as a script. */
const opens = (body: string): string =>
  `function safeUrl(next: string) { ${body} } export const go = () => { window.location.href = safeUrl(new URLSearchParams(location.search).get("next") ?? "/"); };`;
const asksFirst = (body: string): string =>
  `const isSafeUrl = (next: string): boolean => { ${body} }; export function go(returnTo: string) { if (isSafeUrl(returnTo)) window.location.href = returnTo; }`;
const loader = (body: string): string =>
  `import { redirect } from "react-router"; export async function loader({ request, params }: Args) { ${body} }`;

run(
  "safe-redirect",
  "words that name no redirect",
  "unsafeRedirect",
  [
    `import { replace } from "react-router"; export async function loader({ request }) { return replace(new URL(request.url).searchParams.get("next") ?? "/"); }`,
    `import { replace } from "@remix-run/node"; export const action = async ({ request }) => { const form = await request.formData(); throw replace(String(form.get("next"))); };`,
    `export const go = (req) => new Response(null, { status: 302, headers: { LOCATION: req.query.next } });`,
    `export const go = (req, res) => { res.setHeader("LOCATION", req.query.next); };`,
  ],
  [`import { replace } from "react-router"; export const loader = () => replace("/home");`],
);

run(
  "safe-redirect",
  "a check that the rule runs",
  "unsafeRedirect",
  [
    goesTo(`if (next.indexOf("//") !== -1) return "/"; return next;`),
    goesTo(`if (next === undefined) return "/"; return next;`),
    goesTo(`if (next === void 0) return "/"; return next;`),
    // A browser drops a line break too, and not only a tab.
    ...["\\t\\n", "\\t\\r"].map((taken) =>
      goesTo(
        String.raw`if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || /[${taken}]/.test(next)) return "/"; return next;`,
      ),
    ),
    // `https://app.example.com@evil.example` is a user name, and then the site.
    `const SITE = "https://app.example.com"; ${goesTo(`if (!next.startsWith(SITE) || next.slice(SITE.length).startsWith(".")) return "/"; return next;`)}`,
    `const SITE = "https://app.example.com/"; ${goesTo(`return next.startsWith(SITE.slice(0, -1)) ? next : SITE;`)}`,
    // The text that is checked is not the first one, or waits in an object.
    `const safePath = (home: string, next: string) => (next.startsWith("/") ? next : home); export const go = (returnTo: string) => { window.location.href = safePath("/home", returnTo); };`,
    `const safePath = ({ next, home = "/" }: Target) => (next.startsWith("/") ? next : home); app.get("/", (c) => c.redirect(safePath({ next: c.req.query("next") })));`,
    `const safePath = (target: Target) => (target.next.startsWith("/") ? target.next : target.home); app.get("/", (c) => c.redirect(safePath({ next: c.req.query("next"), home: HOME })));`,
    `const isSafePath = ({ path }: Target) => path.startsWith("/"); app.get("/", (c) => { const next = c.req.query("next"); if (!isSafePath({ path: next })) return; return c.redirect(next); });`,
    `const isSafePath = (target: Target) => target.path.startsWith("/"); app.get("/", (c) => { const next = c.req.query("next"); if (!isSafePath({ path: next, base: BASE })) return; return c.redirect(next); });`,
  ],
  [
    // The `finally` has the last word.
    goesTo(`try { if (next.length > 1) return next; return "/"; } finally { return "/home"; }`),
    `const safePath = (home: string, next: string) => (/^\\/[a-z]/.test(next) ? next : home); export const go = (returnTo: string) => { window.location.href = safePath("/home", returnTo); };`,
    `const safePath = ({ next, home = "/" }: Target) => (/^\\/[a-z]/.test(next) ? next : home); app.get("/", (c) => c.redirect(safePath({ next: c.req.query("next") })));`,
    `const isSafePath = ({ path }: Target) => /^\\/[a-z]/.test(path); app.get("/", (c) => { const next = c.req.query("next"); if (!isSafePath({ path: next })) return; return c.redirect(next); });`,
    // More than a file shows: a part that is spread in, and a name that is worked out.
    `const safePath = ({ next }: Target) => (next.startsWith("/") ? next : "/"); app.get("/", (c) => c.redirect(safePath({ ...defaults, next: c.req.query("next") })));`,
    `const safePath = ({ [KEY]: next }: Target) => (next.startsWith("/") ? next : "/"); app.get("/", (c) => c.redirect(safePath({ next: c.req.query("next") })));`,
    // A pattern that never ends for the text `https://my-shop-checkout-preview.example.com.evil.example`.
    goesTo(
      String.raw`return /^https:\/\/([\w-]+\.?)+\/$/.test(next) && next.startsWith("https://my-shop-checkout-preview.example.com") ? next : "/";`,
    ),
    // Long texts and lists would fill the memory, so the rule stops, and the name counts.
    goesTo(
      `${Array.from({ length: 9 }, (_, i) => `const t${i + 1} = ${i === 0 ? "next + next" : `t${i} + t${i}`};`).join(" ")} return t9.length > 5000 ? next : "/";`,
    ),
    goesTo(
      `${Array.from({ length: 9 }, (_, i) => `const t${i + 1} = ${i === 0 ? "`${next}${next}`" : `\`\${t${i}}\${t${i}}\``};`).join(" ")} return t9.length > 5000 ? next : "/";`,
    ),
    goesTo(
      `const long = next.replaceAll("e", "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee").replaceAll("e", "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"); return long.length > 1000 && next.concat(long, long, long).length > 5000 ? next : "/";`,
    ),
    goesTo(`const long = next.replaceAll("e", "${"e".repeat(150)}"); return long.split("").length > 300 ? next : "/";`),
    // `String([next])` says nothing about a page, and lists in lists double as texts do.
    goesTo("const list = [next, next]; return `${list}`.length > 0 ? next : '/';"),
    goesTo(`const list = [next, next]; return "".concat(list).length > 0 ? next : "/";`),
  ],
);

run(
  "safe-redirect",
  "a script in a page",
  "unsafeRedirect",
  [
    // Right for a server: `javascript:alert(1)` in a `Location` header opens nothing.
    opens(String.raw`return /^(?:https?:|[/\\\s])/i.test(next) ? "/" : next;`),
    opens(String.raw`return /^(?:https?:|javascript:|[/\\\s])/i.test(next) ? "/" : next;`),
    // `javascript://own.example/%0aalert(1)` has the host of the page.
    opens(`const url = new URL(next, location.origin); return url.host === location.host ? url.href : "/";`),
    opens(
      `const url = new URL(next, window.location.href); return url.hostname === window.location.hostname ? url.href : "/";`,
    ),
    opens(
      `const url = new URL(next, "https://app.example.com"); return url.host === "app.example.com" ? url.href : "/";`,
    ),
    // `https://own.example//evil.example` has the path `//evil.example`.
    opens(
      `const url = new URL(next, location.origin); if (url.origin !== location.origin) return "/"; return url.pathname + url.search;`,
    ),
    `const isSafe = (next: string, site: string) => next.startsWith(site); export function go(returnTo: string) { if (isSafe(returnTo, "https://app.example.com")) window.location.href = returnTo; }`,
    asksFirst(`return new URL(next, location.origin).host === location.host;`),
    asksFirst(String.raw`return !/^(?:https?:|[/\\\s])/i.test(next);`),
  ],
  [
    goesTo(String.raw`return /^(?:https?:|[/\\\s])/i.test(next) ? "/" : next;`),
    opens(`const url = new URL(next, location.origin); return url.origin === location.origin ? url.href : "/";`),
    asksFirst(`return new URL(next, location.origin).origin === location.origin;`),
    asksFirst(
      `const url = new URL(next, location.origin); return url.protocol === "https:" && url.host === location.host;`,
    ),
    `const isSafeUrl = (next: string) => new URL(next, location.origin).host === location.host; export function go(returnTo: string) { if (!isSafeUrl(returnTo)) return; if (!PAGES.has(returnTo)) return; window.location.href = returnTo; }`,
    opens(
      `const { origin, pathname, search } = new URL(next, location.origin); if (origin !== location.origin) return "/"; return location.origin + pathname + search;`,
    ),
    // Another thing called `location` is no page.
    `import { location } from "./shop"; ${opens(`return new URL(next, location.origin).host === location.host ? next : "/";`)}`,
  ],
);

run(
  "safe-redirect",
  "the path that the router matched",
  "unsafeRedirect",
  [
    loader(
      `const next = new URL(request.url).searchParams.get("next") ?? "/"; const target = new URL(next, "https://app.example.com"); await load(params.id); throw redirect(target.pathname);`,
    ),
    loader(
      `await load(params.id); throw redirect(new URL((await request.formData()).get("next"), "https://app.example.com").pathname);`,
    ),
  ],
  [
    loader(`const url = new URL(request.url); await load(params.id); throw redirect(url.pathname);`),
    loader(`await load(params.id); throw redirect(new URL(request.url).pathname.replace("/old", "/new"));`),
    loader(`await load(params.id); throw redirect(request.nextUrl.pathname);`),
  ],
);

const remove = (body: string, head = "async function f(name?: string)"): string =>
  `${head} { ${body} await db.delete(users).where(and(...filters)); }`;
const maybe = "const filters: SQL[] = []; if (name) filters.push(eq(users.name, name));";
const given = "async function f(filters: SQL[])";

run(
  "drizzle-write-needs-where",
  "a list that can be empty",
  "deleteMissingWhere",
  [
    // They look at the list, and put nothing in it.
    remove(`${maybe} console.log(filters);`),
    remove(`${maybe} logger.info({ filters }, "delete");`),
    remove(`${maybe} const text = JSON.stringify(filters);`),
    remove(`${maybe} if (Array.isArray(filters) && Boolean(filters)) log("delete");`),
    remove(`${maybe} if (filters) log("delete");`),
    remove(`${maybe} const all = filters;`),
    // Too late for this write.
    `async function f() { const filters: SQL[] = []; await db.delete(users).where(and(...filters)); addTeam(filters); }`,
    `async function f() { const filters: SQL[] = []; await db.delete(users).where(and(...filters)); return filters; }`,
    `async function f() { const filters: SQL[] = []; await db.delete(users).where(and(...filters)); filters[0] = eq(users.id, id); }`,
    // A type says nothing about the items.
    `async function f() { const filters = []; await db.delete(users).where(and(...(filters as SQL[]))); }`,
    `async function f() { const filters = []; await db.delete(users).where(and(...filters!)); }`,
    `async function f() { const filters = []; await db.delete(users).where(and(...(filters satisfies SQL[]))); }`,
    // They don't say that there is one.
    remove(`if (100 < filters.length) return;`, given),
    remove(`if (0 <= filters.length) log("some");`, given),
    remove(`if (filters.length < 2) log("few");`, given),
    remove(`if (filters.length === 3) return;`, given),
    `${given} { if (filters.length !== 3) await db.delete(users).where(and(...filters)); }`,
    `${given} { if (filters.length >= 0) await db.delete(users).where(and(...filters)); }`,
    `${given} { if (filters.length > least) await db.delete(users).where(and(...filters)); }`,
    // Emptied after the check, or after the first item.
    ...["filters.pop();", "filters.shift();", "filters.splice(0);", "filters.length = 0;", "filters.length--;"].flatMap(
      (empties) => [
        remove(`if (filters.length === 0) return; ${empties}`, given),
        remove(`const filters = [eq(users.team, team)]; ${empties}`),
        remove(`const filters = [eq(users.team, team)]; if (name) { ${empties} }`),
      ],
    ),
    remove(`const filters = [eq(users.team, team)]; const all = filters; all.length = 0;`),
    remove(`let filters = [eq(users.team, team)]; filters = [];`),
    remove(`const filters = [eq(users.team, team)]; filters.length -= 1;`),
    `async function f() { const filters = [eq(users.team, team)]; for (const step of steps) { switch (step.kind) { case "all": { filters.length = 0; break; } } await db.delete(users).where(and(...filters)); } }`,
    // Not in both branches.
    remove(`let filters: SQL[] = []; if (name) { filters = [eq(users.name, name)]; } else { log("all"); }`),
    remove(
      `const filters: SQL[] = []; if (name) filters.push(eq(users.name, name)); else if (team) filters.push(eq(users.team, team));`,
    ),
    `async function f() { const filters: SQL[] = []; if (name) { filters.push(eq(users.name, name)); } else { await db.delete(users).where(and(...filters)); filters.push(eq(users.team, team)); } }`,
    remove(`let filters = [eq(users.team, team)]; if (name) filters = [];`),
    remove(`let filters: SQL[] = []; if (name) filters = [eq(users.name, name)];`),
    `async function f() { const filters = [eq(users.team, team)]; for (const step of steps) { await db.delete(users).where(and(...filters)); filters.length = 0; } }`,
    `async function f() { const filters = [eq(users.team, team)]; for (const team of teams) { for (const step of team.steps) { await db.delete(users).where(and(...filters)); } filters.pop(); } }`,
    `async function f() { const filters = [eq(users.team, team)]; for (const step of steps) { if (step.last) { filters.length = 0; continue; } await db.delete(users).where(and(...filters)); } }`,
    `async function f() { const filters = [eq(users.team, team)]; for (const step of steps) { if (step.last) { filters.length = 0; break; } } await db.delete(users).where(and(...filters)); }`,
    remove(`const filters: SQL[] = []; try { filters.push(teamOf(name)); } catch { log("no team"); }`),
    remove(`const filters: SQL[] = []; const target = { filters, team }; logger?.info(target);`),
    `async function f() { const filters: SQL[] = []; if (name) { filters.push(eq(users.name, name)); } else { await db.delete(users).where(and(...filters)); } }`,
    // A type that allows none.
    remove("", "async function f(filters: [])"),
    remove("", "async function f(filters: [SQL?])"),
    remove("", "async function f(filters: [first?: SQL])"),
    remove("", "async function f(filters: [...SQL[]])"),
    remove("", "async function f(filters: readonly [...rest: SQL[]])"),
  ],
  [
    remove(`const filters: SQL[] = []; addTeam(filters);`),
    remove(`const filters: SQL[] = []; await addTeam({ filters, team });`),
    remove(`const filters: SQL[] = []; const all = filters; all.push(eq(users.team, team));`),
    remove(`const filters: SQL[] = []; (filters as unknown[]).push(eq(users.team, team));`),
    remove(`const filters: SQL[] = []; filters[0] = eq(users.team, team);`),
    ...[
      "0 === filters.length",
      "1 > filters.length",
      "filters.length <= 0",
      "filters.length == 0",
      "filters.length < 2",
      "filters.length !== 1",
    ].map((none) => remove(`if (${none}) return;`, given)),
    ...[
      "0 < filters.length",
      "filters.length >= 2",
      "filters.length != 0",
      "filters.length === 1",
      "2 <= filters.length",
    ].map((some) => `${given} { if (${some}) await db.delete(users).where(and(...filters)); }`),
    remove(`const LEAST = 1; if (filters.length < LEAST) return;`, given),
    remove(`filters.push(eq(users.team, team));`, given),
    remove(`filters.length = 0; filters.push(eq(users.team, team));`, given),
    remove(`const filters = [eq(users.team, team)]; filters.splice(1, 0);`),
    remove(`const filters: SQL[] = []; filters.splice(0, 0, eq(users.team, team));`),
    remove(`let filters: SQL[] = []; filters = [eq(users.team, team)];`),
    remove(`let filters = [eq(users.team, team)]; filters = [...filters, eq(users.name, name)];`),
    remove(`let filters: SQL[] = []; [filters] = await load();`),
    remove(`let filters = [eq(users.team, team)]; filters = filters.map(same);`),
    remove(`const filters: SQL[] = []; const target = { filters, team }; addTeam(target);`),
    // It never gets from there to here, or keeps some.
    remove(`const filters = [eq(users.team, team)]; filters.splice(100);`),
    remove(`const filters = [eq(users.team, team)]; filters.length = 1;`),
    remove(`const filters = [eq(users.team, team)]; if (name) { filters.length = 0; return; }`),
    remove(`const filters = [eq(users.team, team)]; if (name) { filters.length = 0; } else`),
    remove(`const filters = [eq(users.team, team)]; const clear = () => { filters.length = 0; };`),
    `async function f() { const filters = [eq(users.team, team)]; for (const step of steps) { if (step.last) { filters.length = 0; break; } await db.delete(users).where(and(...filters)); } }`,
    `async function f() { const filters = [eq(users.team, team)]; for (const step of steps) { if (step.last) { filters.length = 0; continue; } filters.push(step.filter); await db.delete(users).where(and(...filters)); } }`,
    remove(`const filters: SQL[] = []; if (!addTeam(filters)) return;`),
    remove(`const filters: SQL[] = []; await Promise.all(names.map((name) => addName(filters, name)));`),
    `async function f() { let filters: SQL[] = []; for (filters of lists) { await db.delete(users).where(and(...filters)); } }`,
    // In both branches, or one that leaves.
    remove(
      `let filters: SQL[] = []; if (name) { filters = [eq(users.name, name)]; } else { filters = [eq(users.team, team)]; }`,
    ),
    remove(
      `const filters: SQL[] = []; if (name) filters.push(eq(users.name, name)); else if (team) filters.push(eq(users.team, team)); else filters.push(eq(users.id, id));`,
    ),
    remove(`const filters: SQL[] = []; if (name) filters.push(eq(users.name, name)); else return;`),
    remove(`const filters: SQL[] = []; try { filters.push(teamOf(name)); } catch { return; }`),
    remove(`const filters: SQL[] = []; do { filters.push(next()); } while (more());`),
    // Emptied for the next round, and asked about in each.
    `async function f(rows: Row[]) { const filters: SQL[] = []; for (const row of rows) { filters.push(eq(users.id, row.id)); if (filters.length >= 100) { await db.delete(users).where(or(...filters)); filters.length = 0; } } if (filters.length > 0) await db.delete(users).where(or(...filters)); }`,
    remove("", "async function f(filters: [SQL, ...SQL[]])"),
    remove("", "async function f(filters: [first: SQL, second?: SQL])"),
    remove("", "async function f(filters: [...SQL[], SQL])"),
    remove("", "async function f(filters: [...[SQL, SQL]])"),
  ],
);
