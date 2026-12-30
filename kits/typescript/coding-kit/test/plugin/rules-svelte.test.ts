import { createTester, getRule } from "./rule-tester.ts";

const tsTester = createTester("ts");

// The test tool reads this file as JavaScript: only Oxlint knows its `lang="ts"`.
const COMPONENT = "/repo/src/lib/Card.svelte";
const HOOKS = "/repo/src/hooks.server.ts";
const PAGE = "/repo/src/routes/admin/+page.server.ts";
const LAYOUT = "/repo/src/routes/admin/+layout.server.ts";
const VITE = "/repo/vite.config.ts";

tsTester.run("svelte-runes", getRule("svelte-runes"), {
  valid: [
    {
      code: 'let { title, open = $bindable(true) } = $props();\nlet count = $state(0);\nconst double = $derived(count * 2);\nexport function reset() {\n  count = 0;\n}\nexport const KINDS = ["a"];',
      filename: COMPONENT,
    },
    // The same words outside a component mean something else.
    { code: "export let count = 0;\n$: for (const a of b) continue $;", filename: "/repo/src/lib/count.ts" },
    { code: "export let count = 0;", filename: "/repo/src/lib/count.svelte.ts" },
    { code: "outer: for (const a of b) continue outer;", filename: COMPONENT },
    // An effect that reaches outside the component.
    { code: "let name = $state('');\n$effect(() => {\n  document.title = name;\n});", filename: COMPONENT },
    {
      code: "let n = $state(0);\n$effect(() => {\n  const id = setInterval(() => (n += 1), 1000);\n  return () => clearInterval(id);\n});",
      filename: COMPONENT,
    },
    // What it reads is measured, loaded or random: no derived value could follow it.
    {
      code: "let el = $state();\nlet width = $state(0);\n$effect(() => {\n  width = el.clientWidth;\n});",
      filename: COMPONENT,
    },
    { code: "let isReady = $state(false);\n$effect(() => {\n  isReady = true;\n});", filename: COMPONENT },
    {
      code: "let { id } = $props();\nlet user = $state();\n$effect(() => {\n  user = cache.get(id);\n});",
      filename: COMPONENT,
    },
    // A plain variable or a function of the app: `$derived` wouldn't follow the one, and may not run the other.
    {
      code: "let { id } = $props();\nlet offset = 1;\nlet next = $state(0);\n$effect(() => {\n  next = id + offset;\n});\n$effect(() => {\n  next = track(id);\n});",
      filename: COMPONENT,
    },
    // The variable is no state, or the value adds to the old one.
    {
      code: "let { value } = $props();\nlet previous;\n$effect(() => {\n  previous = value;\n});",
      filename: COMPONENT,
    },
    {
      code: "let { value } = $props();\nlet total = $state(0);\n$effect(() => {\n  total += value;\n});",
      filename: COMPONENT,
    },
    {
      code: "let { value } = $props();\nlet all = $state([]);\n$effect(() => {\n  all = [...all, value];\n});",
      filename: COMPONENT,
    },
    { code: "const $$props = {};\nuse($$props);", filename: "/repo/src/lib/a.ts" },
  ],
  invalid: [
    { code: "export let title;", filename: COMPONENT, errors: [{ messageId: "legacyProp", data: { name: "title" } }] },
    {
      code: 'export let kind = "a", open = false;',
      filename: COMPONENT,
      errors: [{ messageId: "legacyProp", data: { name: "kind, open" } }],
    },
    {
      code: "let count = 0;\n$: double = count * 2;\n$: if (count > 9) {\n  count = 0;\n}",
      filename: COMPONENT,
      errors: [
        { messageId: "legacyReactive", line: 2 },
        { messageId: "legacyReactive", line: 3 },
      ],
    },
    { code: "const all = { ...$$props };", filename: COMPONENT, errors: [{ messageId: "legacyProps" }] },
    { code: "const rest = $$restProps;", filename: COMPONENT, errors: [{ messageId: "legacyProps" }] },
    {
      code: "let count = $state(0);\nlet double = $state(0);\n$effect(() => {\n  double = count * 2;\n});",
      filename: COMPONENT,
      errors: [{ messageId: "effectDerives", line: 3, data: { name: "double" } }],
    },
    {
      code: "let { data } = $props();\nlet name = $state(data.name);\n$effect(() => {\n  name = data.name.trim();\n});",
      filename: COMPONENT,
      errors: [{ messageId: "effectDerives" }],
    },
    {
      code: "let { items, query } = $props();\nlet shown = $state([]);\n$effect(() => {\n  shown = items.filter((item) => item.name.includes(query));\n});",
      filename: COMPONENT,
      errors: [{ messageId: "effectDerives", data: { name: "shown" } }],
    },
    {
      code: "export class Cart {\n  items = $state([]);\n}\nexport function useTotal() {\n  let count = $state(1);\n  let total = $state(0);\n  $effect(() => void (total = count));\n  $effect(() => {\n    total = `${count}`;\n  });\n}",
      filename: "/repo/src/lib/cart.svelte.ts",
      errors: [{ messageId: "effectDerives", line: 8 }],
    },
  ],
});

tsTester.run("sveltekit-security", getRule("sveltekit-security"), {
  valid: [
    {
      code: 'export const handle = async ({ event, resolve }) => {\n  event.locals.user = await readUser(event.cookies.get("session"));\n  return await resolve(event);\n};',
      filename: HOOKS,
    },
    // The route that SvelteKit matched, whatever the address looked like.
    {
      code: 'export const handle = ({ event, resolve }) => {\n  if (event.route.id?.startsWith("/admin") && !event.locals.user) redirect(303, "/login");\n  return resolve(event);\n};',
      filename: HOOKS,
    },
    // Exempting a path fails closed.
    {
      code: 'export const handle = ({ event, resolve }) => {\n  if (event.url.pathname !== "/login" && !event.locals.user) redirect(303, "/login");\n  return resolve(event);\n};',
      filename: HOOKS,
    },
    // A path match with no access decision.
    {
      code: 'export const handle = ({ event, resolve }) => {\n  if (event.url.pathname.startsWith("/old")) redirect(308, "/new");\n  return resolve(event);\n};',
      filename: HOOKS,
    },
    // A guard in the page's own load.
    {
      code: 'export const load = ({ locals }) => {\n  if (!locals.user) redirect(303, "/login");\n  return { name: locals.user.name };\n};',
      filename: PAGE,
    },
    // A layout that hands on the user, and one that sends a signed-in one away.
    { code: "export const load = ({ locals }) => ({ user: locals.user });", filename: LAYOUT },
    {
      code: 'export const load = ({ locals }) => {\n  if (locals.user) redirect(303, "/");\n};',
      filename: "/repo/src/routes/(auth)/+layout.server.ts",
    },
    // The secret is used, and not sent.
    {
      code: 'import { API_KEY } from "$app/env/private";\nexport const load = async () => {\n  const items = await list(API_KEY);\n  return { items, isLive: API_KEY.startsWith("live_"), total: await count(API_KEY) };\n};',
      filename: PAGE,
    },
    {
      code: 'import { SITE_NAME } from "$app/env/public";\nexport const load = () => ({ name: SITE_NAME });',
      filename: PAGE,
    },
    // Not what a load returns.
    {
      code: 'import { API_KEY } from "$app/env/private";\nconst connect = () => ({ key: API_KEY });\nexport const load = async () => ({ items: await connect().list() });',
      filename: PAGE,
    },
    {
      code: 'export default defineConfig({ plugins: [sveltekit({ csrf: { trustedOrigins: ["https://pay.example.com"] } })] });',
      filename: VITE,
    },
    { code: 'export default { cors: { trustedOrigins: ["*"] } };', filename: VITE },
    { code: 'const options = { csrf: { trustedOrigins: ["*"] } };', filename: "/repo/src/lib/auth.ts" },
  ],
  invalid: [
    // `/%61dmin` is the same page.
    {
      code: 'export const handle: Handle = async ({ event, resolve }) => {\n  if (event.url.pathname.startsWith("/admin") && !event.locals.user) {\n    redirect(303, "/login");\n  }\n  return resolve(event);\n};',
      filename: HOOKS,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'const guard: Handle = async ({ event, resolve }) => {\n  const { pathname } = event.url;\n  if (pathname === "/admin") {\n    if (event.locals.user === undefined) error(401, "Sign in first");\n  }\n  return resolve(event);\n};\nexport const handle = sequence(session, guard);',
      filename: HOOKS,
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    {
      code: 'export async function handle({ event, resolve }) {\n  if (event.url.pathname.startsWith("/api/admin") && event.locals.user?.role !== "admin") {\n    return new Response("Forbidden", { status: 403 });\n  }\n  return resolve(event);\n}',
      filename: HOOKS,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    // A page under it loads at the same time, and alone when only it is asked for.
    {
      code: 'export const load: LayoutServerLoad = async ({ locals }) => {\n  if (!locals.user) redirect(303, "/login");\n  return { user: locals.user };\n};',
      filename: LAYOUT,
      errors: [{ messageId: "layoutGuard", line: 2 }],
    },
    {
      code: 'export async function load({ locals }) {\n  if (locals.session == null) {\n    error(401, "Sign in first");\n  }\n}',
      filename: "/repo/src/routes/+layout.server.js",
      errors: [{ messageId: "layoutGuard", line: 2 }],
    },
    // One guard inside another branch is one mistake.
    {
      code: 'export const load = async ({ locals }) => {\n  if (!env.DISABLE_AUTH) {\n    const session = await readSession(locals);\n    if (!session) redirect(303, "/login");\n  }\n};',
      filename: LAYOUT,
      errors: [{ messageId: "layoutGuard", line: 4 }],
    },
    {
      code: 'import { MAPS_KEY } from "$app/env/private";\nexport const load: PageServerLoad = async () => {\n  return { items: [], mapsKey: MAPS_KEY };\n};',
      filename: PAGE,
      errors: [{ messageId: "privateInPage", line: 3, data: { name: "MAPS_KEY" } }],
    },
    {
      code: 'import { env } from "$env/dynamic/private";\nexport const load = () => ({ config: { key: env.MAPS_KEY } });',
      filename: LAYOUT,
      errors: [{ messageId: "privateInPage", line: 2, data: { name: "MAPS_KEY" } }],
    },
    {
      code: 'import { TOKEN as token } from "$env/static/private";\nexport function load() {\n  if (isOpen()) return { token };\n  return { url: `/feed?token=${token}` };\n}',
      filename: PAGE,
      errors: [
        { messageId: "privateInPage", line: 3 },
        { messageId: "privateInPage", line: 4 },
      ],
    },
    {
      code: 'export default defineConfig({ plugins: [sveltekit({ csrf: { trustedOrigins: ["*"] } })] });',
      filename: VITE,
      errors: [{ messageId: "csrfOff" }],
    },
    {
      code: 'const trustedOrigins = ["https://pay.example.com", "*"];\nexport default { kit: { csrf: { trustedOrigins } } };',
      filename: "/repo/svelte.config.js",
      errors: [{ messageId: "csrfOff", line: 2 }],
    },
  ],
});

tsTester.run("throw-route-answers (SvelteKit)", getRule("throw-route-answers"), {
  valid: [
    // They throw by themselves.
    'import { error, redirect } from "@sveltejs/kit";\nif (!user) redirect(303, "/login");\nif (!item) error(404, "No such item");',
    'import { isRedirect, redirect } from "@sveltejs/kit";\ntry {\n  redirect(303, "/");\n} catch (error) {\n  if (isRedirect(error)) throw error;\n  log(error);\n}',
    'import { redirect } from "@sveltejs/kit";\ntry {\n  await save();\n} catch (error) {\n  redirect(303, "/failed");\n}',
    'import { fail } from "@sveltejs/kit";\nexport const actions = { default: async () => fail(400, { message: "No" }) };',
    'import { fail } from "vitest";\nfail("no");',
  ],
  invalid: [
    {
      code: 'import { redirect } from "@sveltejs/kit";\ntry {\n  await save();\n  redirect(303, "/done");\n} catch (cause) {\n  log(cause);\n}',
      errors: [{ messageId: "caught", line: 4, data: { name: "redirect" } }],
    },
    {
      code: 'import { error as httpError, fail } from "@sveltejs/kit";\ntry {\n  if (!item) httpError(404, "No such item");\n} catch {\n  return fail(500);\n}',
      errors: [{ messageId: "caught", line: 3, data: { name: "error" } }],
    },
    {
      code: 'import { fail } from "@sveltejs/kit";\nexport const actions = {\n  default: async () => {\n    if (!isValid) fail(400, { message: "No" });\n    await save();\n  },\n};',
      errors: [{ messageId: "notReturned", line: 4, data: { name: "fail" } }],
    },
  ],
});

tsTester.run("safe-redirect (SvelteKit)", getRule("safe-redirect"), {
  valid: [
    // Without `external`, SvelteKit refuses another site.
    'import { redirect } from "@sveltejs/kit";\nexport const load = ({ url }) => redirect(303, url.searchParams.get("next") ?? "/");',
    // A list of the allowed ones.
    'import { redirect } from "@sveltejs/kit";\nexport const load = ({ url }) => redirect(303, url.searchParams.get("next"), { external: ["https://pay.example.com"] });',
    'import { redirect } from "@sveltejs/kit";\nredirect(303, "https://docs.example.com/start", { external: true });',
  ],
  invalid: [
    {
      code: 'import { redirect } from "@sveltejs/kit";\nexport const load = ({ url }) => {\n  redirect(303, url.searchParams.get("next"), { external: true });\n};',
      errors: [{ messageId: "unsafeRedirect", line: 3 }],
    },
  ],
});

tsTester.run("no-public-env-secret (SvelteKit)", getRule("no-public-env-secret"), {
  valid: [
    'import { defineEnvVars } from "@sveltejs/kit/env";\nexport const variables = defineEnvVars({ API_SECRET: { schema }, SITE_NAME: { public: true } });',
    'import { defineEnvVars } from "@sveltejs/kit/env";\nexport const variables = defineEnvVars({ API_SECRET: { public: false } });',
    'import { defineEnvVars } from "./env-kit.ts";\nexport const variables = defineEnvVars({ API_SECRET: { public: true } });',
  ],
  invalid: [
    {
      code: 'import { defineEnvVars } from "@sveltejs/kit/env";\nexport const variables = defineEnvVars({\n  SITE_NAME: { public: true },\n  API_SECRET: { public: true, schema },\n});',
      errors: [{ messageId: "publicConfig", line: 4, data: { name: "API_SECRET" } }],
    },
  ],
});

tsTester.run("no-raw-html-sinks (Svelte)", getRule("no-raw-html-sinks"), {
  valid: [
    'import { createRawSnippet } from "svelte";\ncreateRawSnippet(() => ({ render: () => "<b>Note</b>" }));',
    "const chart = { render: () => html };",
  ],
  invalid: [
    {
      code: 'import { createRawSnippet } from "svelte";\nconst note = createRawSnippet((text) => ({\n  render: () => `<b>${text()}</b>`,\n}));',
      errors: [{ messageId: "rawHtml", line: 3 }],
    },
    {
      code: 'import { createRawSnippet } from "svelte";\ncreateRawSnippet((html) => {\n  return { render() { return html(); } };\n});',
      errors: [{ messageId: "rawHtml", line: 3 }],
    },
  ],
});

tsTester.run("require-server-input-validation (SvelteKit)", getRule("require-server-input-validation"), {
  valid: [
    'import { command } from "$app/server";\nexport const save = command(Item, async (item) => store(item));',
    'import { query } from "$app/server";\nexport const list = query(async () => load());',
    'import { command } from "$app/server";\nexport const save = command("unchecked", async (input: unknown) => store(Item.parse(input)));',
    'import { command } from "commander";\ncommand("unchecked", (input: Item) => store(input));',
  ],
  invalid: [
    {
      code: 'import { command } from "$app/server";\nexport const save = command("unchecked", async (item: Item) => store(item));',
      errors: [{ messageId: "uncheckedInput", line: 2 }],
    },
    {
      code: 'import { query } from "$app/server";\nexport const find = query("unchecked", async ({ id }: { id: string }) => load(id));',
      errors: [{ messageId: "uncheckedInput", line: 2 }],
    },
    {
      code: "export const POST: RequestHandler = async ({ request }) => {\n  const item: Item = await request.json();\n  return save(item);\n};",
      errors: [{ messageId: "typedBody", line: 2 }],
    },
  ],
});

tsTester.run("svelte-runes (effects that are no copy)", getRule("svelte-runes"), {
  valid: [
    // It runs once and follows nothing, and the other runs before the page changes.
    "let n = $state(1);\nlet total = $state(0);\nconst stop = $effect.root(() => {\n  total = n;\n});",
    "let n = $state(1);\nlet total = $state(0);\n$effect.pre(() => {\n  total = n;\n});",
    // An element, which starts as nothing.
    "let el = $state<HTMLDivElement | null>(null);\nlet width = $state(0);\n$effect(() => {\n  width = el?.clientWidth ?? 0;\n});",
    "let el = $state<HTMLDivElement | undefined>(undefined);\nlet width = $state(0);\n$effect(() => {\n  width = el?.clientWidth ?? 0;\n});",
    // `draft.name = …` changes the page: `$state` follows the parts of an object, and `$derived` doesn't.
    "let { user } = $props();\nlet draft = $state({ name: user.name });\n$effect(() => {\n  draft = { name: user.name };\n});",
    "let { user } = $props();\nlet tags = $state([]);\n$effect(() => {\n  tags = user ? [user.tag] : [];\n});",
    // A field of a class that this file may not follow.
    "export class Cart {\n  watch(n: number) {\n    let count = $state(n);\n    let total = $state(0);\n    $effect(() => {\n      total = count * this.price;\n    });\n  }\n}",
  ].map((code) => ({ code, filename: "/repo/src/lib/size.svelte.ts" })),
  invalid: [
    // `$state.raw` follows no parts either, so nothing is lost.
    {
      code: "let { user } = $props();\nlet draft = $state.raw({});\n$effect(() => {\n  draft = { name: user.name };\n});",
      filename: "/repo/src/lib/size.svelte.ts",
      errors: [{ messageId: "effectDerives", line: 3 }],
    },
  ],
});

tsTester.run("sveltekit-security (how a hook or a load is written)", getRule("sveltekit-security"), {
  valid: [
    // A link to the sign-in page guards nothing.
    {
      code: 'export const load = async ({ locals }) => ({ user: locals.user, ctaHref: !locals.user ? "/login" : "/dashboard" });',
      filename: LAYOUT,
    },
    {
      code: 'export const load = ({ locals }) => {\n  if (!locals.user) return { user: null, loginUrl: "/login" };\n  return { user: locals.user };\n};',
      filename: LAYOUT,
    },
    {
      code: 'export const load = async ({ locals }) => {\n  if (!locals.user) logger.error("not signed in");\n};',
      filename: LAYOUT,
    },
    // Only the listed paths are open.
    {
      code: 'export const handle = ({ event, resolve }) => {\n  if (event.url.pathname.startsWith("/login")) return resolve(event);\n  if (!event.locals.user) redirect(303, "/login");\n  return resolve(event);\n};',
      filename: HOOKS,
    },
    // Another `handle`, of no server.
    {
      code: 'export const handle = async (input) => {\n  if (input.url.pathname.startsWith("/admin") && !input.user) redirect(303, "/login");\n};',
      filename: "/repo/src/lib/clicks.ts",
    },
  ],
  invalid: [
    {
      code: 'export const handle = ({ event, resolve }) => {\n  if (!event.url.pathname.startsWith("/admin")) return resolve(event);\n  if (!event.locals.user) redirect(303, "/login");\n  return resolve(event);\n};',
      filename: HOOKS,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'export const handle = async (input) => {\n  if (input.event.url.pathname.startsWith("/admin") && !input.event.locals.user) redirect(303, "/login");\n  return input.resolve(input.event);\n};',
      filename: HOOKS,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'import { sequence } from "@sveltejs/kit/hooks";\nconst guard = async (input) => {\n  if (input.event.url.pathname.startsWith("/admin") && !input.event.locals.user) redirect(303, "/login");\n  return input.resolve(input.event);\n};\nconst handle = sequence(session, guard);\nexport { handle };',
      filename: "/repo/src/hooks.server/index.ts",
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    {
      code: 'export const handle = ({ event, resolve }) => {\n  const path = event.url.pathname.toLowerCase();\n  if (path.startsWith("/admin") && !event.locals.user) redirect(303, "/login");\n  return resolve(event);\n};',
      filename: HOOKS,
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    {
      code: 'import * as kit from "@sveltejs/kit";\nexport const handle = ({ event, resolve }) => {\n  if (event.url.pathname.startsWith("/admin") && !event.locals.user) kit.redirect(303, "/login");\n  return resolve(event);\n};',
      filename: HOOKS,
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    {
      code: 'export const handle = ({ event, resolve }) => {\n  if (event.url.pathname.startsWith("/api/admin") && event.locals.user?.role !== "admin") {\n    return Response.json({ message: "No" }, { status: 403 });\n  }\n  return resolve(event);\n};',
      filename: HOOKS,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'const load = async ({ locals }) => {\n  if (!locals.user) redirect(303, "/login");\n};\nexport { load };',
      filename: LAYOUT,
      errors: [{ messageId: "layoutGuard", line: 2 }],
    },
    {
      code: 'function guard({ locals }) {\n  if (!locals.user) redirect(303, "/login");\n}\nexport { guard as load };',
      filename: LAYOUT,
      errors: [{ messageId: "layoutGuard", line: 2 }],
    },
  ],
});

tsTester.run("sveltekit-security (ways to return a secret)", getRule("sveltekit-security"), {
  valid: [
    {
      code: 'import * as priv from "$app/env/private";\nexport const load = async () => ({ items: await list(priv.API_KEY), size: priv.API_KEY.length });',
      filename: PAGE,
    },
    {
      code: 'import { API_KEY } from "$app/env/private";\nexport const load = async () => {\n  const items = await list(API_KEY);\n  const hasKey = API_KEY !== "";\n  const data = { items, hasKey, mode: API_KEY ? "live" : "test" };\n  return data;\n};',
      filename: PAGE,
    },
    // `data` leads back to itself.
    {
      code: "export const load = async () => {\n  const data = { ...data };\n  return data;\n};",
      filename: PAGE,
    },
  ],
  invalid: [
    'import * as priv from "$app/env/private";\nexport const load = () => ({ key: priv.MAPS_SECRET });',
    'import { MAPS_SECRET } from "$app/env/private";\nexport const load = () => {\n  const key = MAPS_SECRET;\n  return { key };\n};',
    'import { MAPS_SECRET } from "$app/env/private";\nexport const load = () => {\n  const data = { key: MAPS_SECRET };\n  return data;\n};',
    'import { env } from "$env/dynamic/private";\nexport const load = () => {\n  const { MAPS_SECRET } = env;\n  return { key: MAPS_SECRET };\n};',
    'import { MAPS_SECRET } from "$app/env/private";\nexport const load = () => ({ key: MAPS_SECRET ?? "" });',
    'import { MAPS_SECRET } from "$app/env/private";\nexport const load = () => ({ keys: [MAPS_SECRET] });',
    'import { MAPS_SECRET } from "$app/env/private";\nexport const load = () => ({ header: "Bearer " + MAPS_SECRET });',
    'import { MAPS_SECRET } from "$app/env/private";\nexport const load = () => ({ key: isLive ? MAPS_SECRET : "" });',
    'import { MAPS_SECRET } from "$app/env/private";\nconst extras = { key: MAPS_SECRET };\nexport const load = () => ({ items: [], ...extras });',
    'import { MAPS_SECRET } from "$app/env/private";\nconst load = () => ({ key: MAPS_SECRET });\nexport { load };',
    'import { MAPS_SECRET } from "$app/env/private";\nconst extras = { key: MAPS_SECRET };\nexport const load = () => {\n  if (isOpen()) return extras;\n  return { ...extras };\n};',
  ].map((code) => ({
    code,
    filename: PAGE,
    errors: [{ messageId: "privateInPage", data: { name: "MAPS_SECRET" } }],
  })),
});

tsTester.run("sveltekit-security (ways to turn CSRF off)", getRule("sveltekit-security"), {
  valid: [
    {
      code: 'const PAY = "https://pay.example.com";\nconst csrf = { trustedOrigins: [PAY] };\nexport default { kit: { csrf } };',
      filename: "/repo/svelte.config.js",
    },
    { code: "export default { kit: { csrf: { checkOrigin: true } } };", filename: "/repo/svelte.config.js" },
    // Another tool's `checkOrigin`.
    { code: "export default { cors: { checkOrigin: false } };", filename: "/repo/svelte.config.js" },
  ],
  invalid: [
    {
      code: 'const ANY = "*";\nconst csrf = { trustedOrigins: [ANY] };\nexport default defineConfig({ plugins: [sveltekit({ csrf })] });',
      filename: VITE,
      errors: [{ messageId: "csrfOff", line: 2 }],
    },
    // SvelteKit 2.
    {
      code: "export default { kit: { csrf: { checkOrigin: false } } };",
      filename: "/repo/svelte.config.js",
      errors: [{ messageId: "csrfOff" }],
    },
    {
      code: "const isChecked = false;\nexport default { kit: { csrf: { checkOrigin: isChecked } } };",
      filename: "/repo/apps/web/svelte.config.ts",
      errors: [{ messageId: "csrfOff", line: 2 }],
    },
  ],
});

tsTester.run("throw-route-answers (SvelteKit, other names)", getRule("throw-route-answers"), {
  valid: ['import * as kit from "@sveltejs/kit";\nconst { fail } = kit;\nexport const save = () => fail(400);'],
  invalid: [
    {
      code: 'import { redirect } from "@sveltejs/kit";\nconst go = redirect;\ntry {\n  go(303, "/done");\n} catch (cause) {\n  log(cause);\n}',
      errors: [{ messageId: "caught", line: 4, data: { name: "redirect" } }],
    },
    {
      code: 'import * as kit from "@sveltejs/kit";\nconst { fail } = kit;\nexport const save = async () => {\n  if (!isValid) fail(400);\n};',
      errors: [{ messageId: "notReturned", line: 4, data: { name: "fail" } }],
    },
    {
      code: 'import kit = require("@sveltejs/kit");\nexport const save = async () => {\n  if (!isValid) kit.fail(400);\n};',
      errors: [{ messageId: "notReturned", line: 3 }],
    },
  ],
});

tsTester.run("safe-redirect (SvelteKit, other names)", getRule("safe-redirect"), {
  valid: [
    'import * as kit from "@sveltejs/kit";\nexport const load = ({ url }) => kit.redirect(303, url.searchParams.get("next"));',
  ],
  invalid: [
    {
      code: 'import * as kit from "@sveltejs/kit";\nexport const load = ({ url }) => kit.redirect(303, url.searchParams.get("next"), { external: true });',
      errors: [{ messageId: "unsafeRedirect", line: 2 }],
    },
    {
      code: 'import { redirect } from "@sveltejs/kit";\nconst go = redirect;\nexport const load = ({ url }) => go(303, url.searchParams.get("next"), { external: true });',
      errors: [{ messageId: "unsafeRedirect", line: 3 }],
    },
    {
      code: 'import kit = require("@sveltejs/kit");\nexport const load = ({ url }) => kit.redirect(303, url.searchParams.get("next"), { external: true });',
      errors: [{ messageId: "unsafeRedirect", line: 2 }],
    },
  ],
});

tsTester.run("no-public-env-secret (SvelteKit, public modules)", getRule("no-public-env-secret"), {
  valid: [
    'import { PUBLIC_SITE_NAME } from "$env/static/public";\nconst name = PUBLIC_SITE_NAME;',
    'import { env } from "$env/dynamic/public";\nconst name = env.PUBLIC_SITE_NAME;',
    'import { env } from "./settings.ts";\nconst name = env.PUBLIC_API_SECRET;',
  ],
  invalid: [
    {
      code: 'import { PUBLIC_API_SECRET as key } from "$env/static/public";',
      errors: [{ messageId: "publicSecret", data: { name: "PUBLIC_API_SECRET" } }],
    },
    {
      code: 'import { env } from "$env/dynamic/public";\nconst key = env.PUBLIC_API_SECRET;',
      errors: [{ messageId: "publicSecret", line: 2, data: { name: "PUBLIC_API_SECRET" } }],
    },
    {
      code: 'import { env } from "$env/dynamic/public";\nconst { PUBLIC_API_SECRET } = env;',
      errors: [{ messageId: "publicSecret", line: 2 }],
    },
    {
      code: 'import * as settings from "$env/static/public";\nconst key = settings.PUBLIC_API_SECRET;',
      errors: [{ messageId: "publicSecret", line: 2 }],
    },
  ],
});

tsTester.run("no-raw-html-sinks (Svelte, each return)", getRule("no-raw-html-sinks"), {
  valid: [
    'import { createRawSnippet } from "svelte";\ncreateRawSnippet((isOpen) => ({\n  render: () => {\n    if (isOpen()) return "<b>Open</b>";\n    return "<i>Closed</i>";\n  },\n}));',
    // A price has no markup in it.
    'import { createRawSnippet } from "svelte";\nconst price = new Intl.NumberFormat("en-US");\ncreateRawSnippet((amount) => {\n  const formatted = price.format(amount());\n  return { render: () => `<b>${formatted}</b><i>${new Intl.NumberFormat("de").format(1)}</i>` };\n});',
    // What an inner function returns goes nowhere.
    'import { createRawSnippet } from "svelte";\ncreateRawSnippet(() => ({\n  render: () => {\n    const size = names.map((name) => {\n      return name.length;\n    });\n    log(size);\n    return "<b>Names</b>";\n  },\n}));',
  ],
  invalid: [
    {
      code: 'import { createRawSnippet } from "svelte";\ncreateRawSnippet((text) => {\n  const html = `<b>${text()}</b>`;\n  return {\n    render: () => {\n      if (!text()) return "<b></b>";\n      return html;\n    },\n  };\n});',
      errors: [{ messageId: "rawHtml", line: 5 }],
    },
  ],
});

tsTester.run("require-server-input-validation (SvelteKit, other ways)", getRule("require-server-input-validation"), {
  valid: [
    'import { command } from "$app/server";\nexport const save = command<unknown, void>("unchecked", async (input) => store(Item.parse(input)));',
    'import { command } from "$app/server";\nexport const save = command<Item, void>("unchecked", async (input) => store(Item.parse(input)));',
  ],
  invalid: [
    {
      code: 'import { command } from "$app/server";\nexport const save = command<Item, void>("unchecked", async (item) => store(item));',
      errors: [{ messageId: "uncheckedInput", line: 2 }],
    },
    {
      code: 'import { query } from "$app/server";\nconst MODE = "unchecked";\nexport const find = query(MODE, async (id: string) => load(id));',
      errors: [{ messageId: "uncheckedInput", line: 3 }],
    },
    {
      code: 'import * as srv from "$app/server";\nexport const find = srv.query.batch("unchecked", async (ids: string[]) => load(ids));',
      errors: [{ messageId: "uncheckedInput", line: 2 }],
    },
    {
      code: 'import * as srv from "$app/server";\nexport const save = srv.command("unchecked", async (item: Item) => store(item));',
      errors: [{ messageId: "uncheckedInput", line: 2 }],
    },
  ],
});
