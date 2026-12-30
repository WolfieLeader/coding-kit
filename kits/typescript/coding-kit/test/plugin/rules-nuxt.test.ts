import { createTester, getRule } from "./rule-tester.ts";

const tsTester = createTester("ts");

const SERVER_MIDDLEWARE = "/repo/server/middleware/auth.ts";
const ROUTE_MIDDLEWARE = "/repo/app/middleware/auth.ts";
const API = "/repo/server/api/report.get.ts";
const COMPOSABLE = "/repo/app/composables/useCart.ts";

tsTester.run("nuxt-security", getRule("nuxt-security"), {
  valid: [
    // Middleware that loads the user and lets each route decide.
    {
      code: 'export default defineEventHandler(async (event) => {\n  event.context.user = await readUser(getCookie(event, "session"));\n});',
      filename: SERVER_MIDDLEWARE,
    },
    // A path match with no access decision.
    {
      code: 'export default defineEventHandler((event) => {\n  if (event.path.startsWith("/old")) return sendRedirect(event, "/new", 301);\n});',
      filename: SERVER_MIDDLEWARE,
    },
    // Exempting a path fails closed: `/Login` still needs a user.
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  const user = useUser();\n  if (to.path !== "/login" && !user.value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
    },
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  if (PUBLIC.has(to.path)) return;\n  if (!useUser().value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
    },
    // A named middleware that pages ask for, and one that reads the page's own meta.
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  if (to.meta.requiresAuth && !useUser().value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
    },
    // The sign-in page guards nothing: a signed-in user is sent on.
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  const user = useUser();\n  if (to.path === "/login" && user.value) return navigateTo("/");\n});',
      filename: ROUTE_MIDDLEWARE,
    },
    // `path` of something that is no request.
    {
      code: 'export default defineEventHandler((event) => {\n  if (file.path.startsWith("/admin") && !event.context.user) throw createError({ statusCode: 403 });\n});',
      filename: API,
    },
    // Not a handler: a menu may look at its own path.
    {
      code: 'export function isAdminLink(to: Route, user: User) {\n  if (to.path.startsWith("/admin") && !user) return navigateTo("/login");\n}',
      filename: "/repo/app/utils/menu.ts",
    },
    // Cached for everyone, and it reads nobody.
    {
      code: "export default defineCachedEventHandler(async (event) => loadPost(getRouterParam(event, 'id')), { maxAge: 60 });",
      filename: API,
    },
    { code: "export default defineCachedEventHandler((event) => load(event.context.params.id));", filename: API },
    // One entry for each user, or none for the signed-in ones.
    {
      code: "export default defineCachedEventHandler((event) => load(event.context.user.id), { getKey: (event) => event.context.user.id });",
      filename: API,
    },
    {
      code: 'export default defineCachedEventHandler((event) => load(getCookie(event, "session")), { varies: ["cookie"] });',
      filename: API,
    },
    {
      code: "export default defineCachedEventHandler((event) => load(event.context.user), { shouldBypassCache: (event) => Boolean(event.context.user) });",
      filename: API,
    },
    // Options from another file, or spread in, may have a key.
    { code: "export default defineCachedEventHandler((event) => load(event.context.user), options);", filename: API },
    {
      code: "export default defineCachedEventHandler((event) => load(event.context.user), { ...perUser, maxAge: 5 });",
      filename: API,
    },
    // The same read without a cache.
    { code: "export default defineEventHandler((event) => load(event.context.user));", filename: API },
    // Another library's function of that name.
    {
      code: 'import { defineCachedEventHandler } from "./cache.ts";\nexport default defineCachedEventHandler((event) => load(event.context.user));',
      filename: API,
    },
    // State made for each caller.
    { code: "export function useCart() {\n  const items = ref([]);\n  return { items };\n}", filename: COMPOSABLE },
    { code: 'export const useCart = () => useState("cart", () => []);', filename: COMPOSABLE },
    {
      code: 'export const useCart = defineStore("cart", () => {\n  const items = ref([]);\n  return { items };\n});',
      filename: "/repo/app/stores/cart.ts",
    },
    // The top level of `<script setup>` runs for each component.
    { code: "const open = ref(false);", filename: "/repo/app/components/Menu.vue" },
    // It never runs on the server.
    { code: "export const size = ref(0);", filename: "/repo/app/plugins/resize.client.ts" },
    // What a click opens in one browser is nobody's data on the server.
    {
      code: 'export const isPublishDialogOpen = ref(false);\nexport const reportAccount = ref<Account>();\nexport const commandInput = ref("");',
      filename: COMPOSABLE,
    },
    // Somebody else's `ref`.
    { code: 'import { ref } from "lit/directives/ref.js";\nexport const input = ref(0);', filename: COMPOSABLE },
  ],
  invalid: [
    {
      code: 'export default defineEventHandler((event) => {\n  if (event.path.startsWith("/admin") && !event.context.user) {\n    throw createError({ statusCode: 401 });\n  }\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'export default defineEventHandler((event) => {\n  const { pathname } = getRequestURL(event);\n  if (pathname.startsWith("/admin")) {\n    if (!event.context.user) return sendRedirect(event, "/login");\n  }\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    {
      code: 'import { defineEventHandler, createError } from "h3";\nexport default defineEventHandler(async (event) => {\n  const path = event.path;\n  if (/^\\/admin/.test(path)) {\n    const session = await getUserSession(event);\n    if (session.user === undefined) throw createError({ statusCode: 403 });\n  }\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 4 }],
    },
    // vue-router matches `/Admin` to the page `/admin`.
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  const { loggedIn } = useUserSession();\n  if (to.path.startsWith("/admin") && !loggedIn.value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  if (to.path === "/account" && useUser().value == null) return abortNavigation();\n});',
      filename: ROUTE_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    // The first caller's report, for everyone who asks for the URL.
    {
      code: "export default defineCachedEventHandler(async (event) => {\n  return loadReport(event.context.user.id);\n}, { maxAge: 60 });",
      filename: API,
      errors: [{ messageId: "cachedCaller", line: 2 }],
    },
    {
      code: "export default cachedEventHandler((event) => {\n  const { session } = event.context;\n  return load(session);\n});",
      filename: API,
      errors: [{ messageId: "cachedCaller", line: 2 }],
    },
    // Nitro takes the cookies out before the handler runs, so nobody is ever signed in.
    {
      code: 'import { defineCachedEventHandler, getCookie } from "#imports";\nexport default defineCachedEventHandler((event) => load(getCookie(event, "session")), { swr: true });',
      filename: API,
      errors: [{ messageId: "cachedCaller", line: 2 }],
    },
    {
      code: "export default defineCachedEventHandler(async (event) => {\n  const { user } = await requireUserSession(event);\n  return load(user.id);\n});",
      filename: API,
      errors: [{ messageId: "cachedCaller", line: 2 }],
    },
    // One value for every visitor of the server.
    { code: "export const isLoggedIn = ref(false);", filename: COMPOSABLE, errors: [{ messageId: "sharedState" }] },
    { code: "export const user = ref<User>();", filename: COMPOSABLE, errors: [{ messageId: "sharedState" }] },
    {
      code: 'import { reactive } from "vue";\nconst cart = reactive({ items: [] });\nexport const useCart = () => cart;',
      filename: COMPOSABLE,
      errors: [{ messageId: "sharedState", line: 2 }],
    },
    {
      code: "const currentUser = shallowRef(null), b = 1;\nexport { currentUser, b };",
      filename: COMPOSABLE,
      errors: [{ messageId: "sharedState" }],
    },
  ],
});

tsTester.run("throw-route-answers (Nuxt)", getRule("throw-route-answers"), {
  valid: [
    'export default defineNuxtRouteMiddleware(() => navigateTo("/login"));',
    'export default defineNuxtRouteMiddleware(() => {\n  if (!useUser().value) return navigateTo("/login");\n});',
    // In a component it goes there by itself.
    'async function leave() {\n  await navigateTo("/");\n}',
    'export default defineNuxtRouteMiddleware(() => {\n  onNuxtReady(() => {\n    navigateTo("/");\n  });\n});',
    // To another site, Nuxt answers before the middleware returns.
    'export default defineNuxtRouteMiddleware(() => {\n  navigateTo("https://example.com", { external: true });\n});',
    "export default defineEventHandler(() => {\n  throw createError({ statusCode: 404 });\n});",
    "const failure = createError({ statusCode: 404 });",
    // With an error, it throws.
    'export default defineNuxtRouteMiddleware((to) => {\n  if (!isKnown(to)) abortNavigation("No such page");\n});',
    'import { createError } from "./errors.ts";\ncreateError("x");',
    'import { navigateTo } from "./nav.ts";\nexport default defineNuxtRouteMiddleware(() => {\n  navigateTo("/");\n});',
  ],
  invalid: [
    {
      code: 'export default defineNuxtRouteMiddleware(() => {\n  if (!useUser().value) navigateTo("/login");\n});',
      errors: [{ messageId: "notReturned", line: 2, data: { name: "navigateTo" } }],
    },
    {
      code: 'import { defineNuxtRouteMiddleware, navigateTo } from "#app";\nexport default defineNuxtRouteMiddleware(async () => {\n  if (!(await loadUser())) {\n    await navigateTo("/login");\n  }\n});',
      errors: [{ messageId: "notReturned", line: 4 }],
    },
    {
      code: "export default defineNuxtRouteMiddleware((to) => {\n  if (!isKnown(to)) abortNavigation();\n});",
      errors: [{ messageId: "notReturned", line: 2, data: { name: "abortNavigation" } }],
    },
    {
      code: "export default defineEventHandler((event) => {\n  if (!event.context.user) createError({ statusCode: 401 });\n  return load();\n});",
      errors: [{ messageId: "notThrown", line: 2 }],
    },
    {
      code: 'import { createError } from "h3";\nexport function find(id: string) {\n  createError("No such item");\n}',
      errors: [{ messageId: "notThrown", line: 3 }],
    },
  ],
});

tsTester.run("safe-redirect (Nuxt)", getRule("safe-redirect"), {
  valid: [
    // Without `external`, Nuxt refuses another site.
    "async function go() {\n  await navigateTo(useRoute().query.next);\n}",
    'navigateTo("https://docs.example.com/start", { external: true });',
    "navigateTo(`/orders/${id}`, { external: true });",
    "async function pay() {\n  const { url } = await $fetch('/api/checkout');\n  await navigateTo(url, { external: true });\n}",
    'export default defineEventHandler((event) => sendRedirect(event, "/home"));',
    'export default defineEventHandler((event) => {\n  const next = getQuery(event).next;\n  if (!ALLOWED.has(next)) return sendRedirect(event, "/");\n  return sendRedirect(event, next);\n});',
    'import { sendRedirect } from "./mail.ts";\nsendRedirect(event, getQuery(event).next);',
  ],
  invalid: [
    {
      code: "async function go() {\n  const route = useRoute();\n  await navigateTo(route.query.next, { external: true });\n}",
      errors: [{ messageId: "unsafeRedirect", line: 3 }],
    },
    {
      code: "export default defineNuxtRouteMiddleware((to) => navigateTo(to.query.redirect, { external: true }));",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "export default defineEventHandler((event) => sendRedirect(event, getQuery(event).next as string));",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'import { getQuery, sendRedirect } from "h3";\nexport default defineEventHandler((event) => {\n  const { redirectTo } = getQuery(event);\n  return sendRedirect(event, redirectTo, 302);\n});',
      errors: [{ messageId: "unsafeRedirect", line: 4 }],
    },
  ],
});

tsTester.run("no-public-env-secret (Nuxt)", getRule("no-public-env-secret"), {
  valid: [
    {
      code: 'export default defineNuxtConfig({ runtimeConfig: { stripeSecretKey: "", public: { siteName: "Shop", stripeKey: "" } } });',
      filename: "/repo/nuxt.config.ts",
    },
    {
      code: "export default defineNuxtConfig({ runtimeConfig: { apiSecret: process.env.API_SECRET } });",
      filename: "/repo/nuxt.config.ts",
    },
    // They say something about a password, and hold none.
    {
      code: 'export default defineNuxtConfig({ runtimeConfig: { public: { passwordMinLength: 12, resetPasswordUrl: "/reset" } } });',
      filename: "/repo/nuxt.config.ts",
    },
    // Whether there is one, and not which.
    {
      code: "export default defineNuxtConfig({ runtimeConfig: { public: { hasPayments: Boolean(process.env.STRIPE_SECRET) } } });",
      filename: "/repo/nuxt.config.ts",
    },
    { code: 'const settings = { runtimeConfig: { public: { apiSecret: "" } } };', filename: "/repo/src/other.ts" },
    { code: "const url = process.env.NUXT_PUBLIC_API_BASE;", filename: "/repo/nuxt.config.ts" },
  ],
  invalid: [
    {
      code: 'export default defineNuxtConfig({ runtimeConfig: { public: { stripeSecretKey: "" } } });',
      filename: "/repo/nuxt.config.ts",
      errors: [{ messageId: "publicConfig", data: { name: "stripeSecretKey" } }],
    },
    {
      code: "export default defineNuxtConfig({\n  runtimeConfig: {\n    public: { api: { key: process.env.API_SECRET } },\n  },\n});",
      filename: "/repo/apps/web/nuxt.config.ts",
      errors: [{ messageId: "publicConfig", line: 3, data: { name: "API_SECRET" } }],
    },
    {
      code: "const secret = process.env.NUXT_PUBLIC_STRIPE_SECRET;",
      filename: "/repo/nuxt.config.ts",
      errors: [{ messageId: "publicSecret" }],
    },
  ],
});

tsTester.run("no-raw-html-sinks (Vue)", getRule("no-raw-html-sinks"), {
  valid: [
    'import { h } from "vue";\nh("p", { class: "note" }, text);',
    'import { h } from "vue";\nh("p", { innerHTML: "<b>Note</b>" });',
    'import { h } from "./hyper.ts";\nh("p", { innerHTML: text });',
  ],
  invalid: [
    {
      code: 'import { h } from "vue";\nh("p", { innerHTML: props.text });',
      errors: [{ messageId: "rawHtml", line: 2 }],
    },
    {
      code: 'import { createVNode as v } from "vue";\nv("iframe", { srcdoc: page, title: "Page" });',
      errors: [{ messageId: "rawHtml", line: 2 }],
    },
    { code: 'export const Note = () => h("p", { innerHTML: text });', errors: [{ messageId: "rawHtml" }] },
  ],
});

tsTester.run("require-server-input-validation (Nuxt)", getRule("require-server-input-validation"), {
  valid: [
    "export default defineEventHandler(async (event) => {\n  const item = await readValidatedBody(event, Item.parse);\n  return save(item);\n});",
    "export default defineEventHandler(async (event) => Item.parse(await readBody(event)));",
    "export default defineEventHandler(async (event) => {\n  const body: unknown = await readBody(event);\n  return Item.parse(body);\n});",
    "export default defineEventHandler(async (event) => {\n  const body = await readBody<{ id: unknown }>(event);\n  return check(body);\n});",
    'import { readBody } from "./files.ts";\nconst text = await readBody<Report>(file);',
  ],
  invalid: [
    {
      code: "export default defineEventHandler(async (event) => {\n  const body = await readBody<Item>(event);\n  return save(body);\n});",
      errors: [{ messageId: "typedRead", line: 2, data: { name: "readBody", validated: "readValidatedBody" } }],
    },
    {
      code: 'import { getQuery } from "h3";\nexport default defineEventHandler((event) => {\n  const query: Filter = getQuery(event);\n  return find(query);\n});',
      errors: [{ messageId: "typedRead", line: 3, data: { name: "getQuery", validated: "getValidatedQuery" } }],
    },
    {
      code: "export default defineEventHandler(async (event) => {\n  await db.insert(items).values(await readBody(event));\n});",
      errors: [{ messageId: "typedRead", line: 2 }],
    },
  ],
});

tsTester.run("no-module-state (components)", getRule("no-module-state"), {
  // Without `lang="ts"`, the test tool reads these files as JavaScript.
  valid: [
    // Each component has its own: the top level of `<script setup>` and of a Svelte component runs for every one.
    {
      code: "let currentUser;\nasync function load(id) {\n  currentUser = await fetchUser(id);\n}",
      filename: "/repo/app/components/Profile.vue",
    },
    {
      code: "let currentUser = $state();\nasync function load(id) {\n  currentUser = await fetchUser(id);\n}",
      filename: "/repo/src/lib/Profile.svelte",
    },
    { code: "const client = new QueryClient();", filename: "/repo/src/routes/+layout.svelte" },
  ],
  invalid: [
    {
      code: "let currentUser: User | undefined;\nexport async function load(id: string) {\n  currentUser = await fetchUser(id);\n}",
      filename: "/repo/src/lib/profile.svelte.ts",
      errors: [{ messageId: "callData" }],
    },
  ],
});

tsTester.run("nuxt-security (how a handler is written)", getRule("nuxt-security"), {
  valid: [
    // It names the sign-in page, and answers nobody.
    {
      code: 'export default defineEventHandler((event) => {\n  const isAdmin = event.path.startsWith("/admin");\n  if (event.path.startsWith("/menu") && !event.context.user) return { user: null, loginUrl: "/login" };\n  return { isAdmin };\n});',
      filename: API,
    },
    // Only the paths on the list are open, so an unknown spelling still needs a user.
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  if (to.path.startsWith("/login")) return;\n  if (!useUser().value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
    },
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  if (!to.path.startsWith("/login")) return;\n  if (useUser().value) return navigateTo("/");\n});',
      filename: ROUTE_MIDDLEWARE,
    },
    // After it comes no check of who is asking.
    {
      code: 'export default defineEventHandler((event) => {\n  if (!event.path.startsWith("/old")) return;\n  return sendRedirect(event, "/new", 301);\n});',
      filename: SERVER_MIDDLEWARE,
    },
    // A log line answers nobody.
    {
      code: 'export default defineEventHandler((event) => {\n  if (event.path.startsWith("/admin") && !event.context.user) console.error("not signed in");\n});',
      filename: SERVER_MIDDLEWARE,
    },
    // The second thing that route middleware gets is the page that the visitor leaves.
    {
      code: 'export default defineNuxtRouteMiddleware((to, { path }) => {\n  if (path === "/checkout" && !useUser().value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
    },
  ],
  invalid: [
    // An early return for every other path opens `/Admin`.
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  if (!to.path.startsWith("/admin")) return;\n  if (!useUser().value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'export default defineEventHandler(async (event) => {\n  if (event.path !== "/admin" && !event.path.startsWith("/admin/")) {\n    return;\n  }\n  const session = await getUserSession(event);\n  if (!session.user) throw createError({ statusCode: 401 });\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    // The handler stands above the call that takes it.
    {
      code: 'const auth = (event) => {\n  if (event.path.startsWith("/admin") && !event.context.user) throw createError({ statusCode: 401 });\n};\nexport default defineEventHandler(auth);',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'function guard(to) {\n  if (to.path.startsWith("/admin") && !useUser().value) return navigateTo("/login");\n}\nexport default defineNuxtRouteMiddleware(guard);',
      filename: ROUTE_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    // It takes what it needs out of its first parameter.
    {
      code: 'export default defineNuxtRouteMiddleware(({ path }) => {\n  if (path.startsWith("/admin") && !useUser().value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'export default defineEventHandler(({ path: at, context }) => {\n  if (at.startsWith("/admin") && !context.user) throw createError({ statusCode: 401 });\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    // h3's object form.
    {
      code: 'export default defineEventHandler({\n  handler(event) {\n    if (event.path.startsWith("/admin") && !event.context.user) throw createError({ statusCode: 401 });\n  },\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    {
      code: 'const check = (event) => {\n  if (event.path.startsWith("/admin") && !event.context.user) throw createError({ statusCode: 401 });\n};\nexport default defineEventHandler({ onRequest: [check], handler: () => load() });',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    // Other ways to read the path.
    {
      code: 'export default defineEventHandler((event) => {\n  const path = getRequestPath(event);\n  if (path.startsWith("/admin") && !event.context.user) throw createError({ statusCode: 401 });\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    {
      code: 'export default defineNuxtRouteMiddleware((to) => {\n  if (to.path.toLowerCase().startsWith("/admin") && !useUser().value) return navigateTo("/login");\n});',
      filename: ROUTE_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    {
      code: 'export default defineEventHandler((event) => {\n  if (event.node.req.url?.startsWith("/admin") && !event.context.user) throw createError({ statusCode: 401 });\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
    // The whole of h3.
    {
      code: 'import * as h3 from "h3";\nexport default h3.defineEventHandler((event) => {\n  if (h3.getRequestPath(event).startsWith("/admin") && !event.context.user) throw h3.createError({ statusCode: 401 });\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 3 }],
    },
    // It answers with a status, and throws nothing.
    {
      code: 'export default defineEventHandler((event) => {\n  if (event.path.startsWith("/admin") && event.context.user?.role !== "admin") {\n    setResponseStatus(event, 403);\n    return "No";\n  }\n});',
      filename: SERVER_MIDDLEWARE,
      errors: [{ messageId: "pathAuth", line: 2 }],
    },
  ],
});

tsTester.run("nuxt-security (what a cached route reads)", getRule("nuxt-security"), {
  valid: [
    {
      code: 'export default defineCachedEventHandler((event) => load(getHeaders(event).authorization), { varies: ["Authorization"] });',
      filename: API,
    },
    {
      code: 'export default defineCachedEventHandler((event) => load(event.context.user), { varies: ["cookie", "accept-language"] });',
      filename: API,
    },
    // Each host is a tenant, and each has its own entry.
    {
      code: 'export default defineCachedEventHandler((event) => load(event.context.tenant), { varies: ["host"] });',
      filename: API,
    },
    // The app's own header may name the caller, and so may a list of another file.
    {
      code: 'export default defineCachedEventHandler((event) => load(event.context.user), { varies: ["x-user-id"] });',
      filename: API,
    },
    {
      code: "export default defineCachedEventHandler((event) => load(event.context.user), { varies: PER_USER });",
      filename: API,
    },
    // What is the same for everyone.
    {
      code: 'export default defineCachedEventHandler((event) => load(event.headers.get("accept-language"), getHeaders(event).host));',
      filename: API,
    },
  ],
  invalid: [
    // These headers are the same for many callers.
    {
      code: 'export default defineCachedEventHandler((event) => load(event.context.user), { varies: ["accept-language"] });',
      filename: API,
      errors: [{ messageId: "cachedCaller" }],
    },
    {
      code: "export default defineCachedEventHandler((event) => load(event.context.user), { varies: [] });",
      filename: API,
      errors: [{ messageId: "cachedCaller" }],
    },
    // Nitro takes out each header that the list doesn't name.
    {
      code: 'export default defineCachedEventHandler((event) => load(getCookie(event, "session")), { varies: ["authorization"] });',
      filename: API,
      errors: [{ messageId: "cachedCaller" }],
    },
    {
      code: 'export default defineCachedEventHandler((event) => {\n  const session = getCookie(event, "session");\n  return load(session, getHeader(event, "authorization"));\n}, { varies: ["cookie"] });',
      filename: API,
      errors: [{ messageId: "cachedCaller", line: 3 }],
    },
    {
      code: "export default defineCachedEventHandler((event) => load(getHeaders(event).authorization));",
      filename: API,
      errors: [{ messageId: "cachedCaller" }],
    },
    {
      code: "export default defineCachedEventHandler((event) => {\n  const { cookie } = getRequestHeaders(event);\n  return load(cookie);\n});",
      filename: API,
      errors: [{ messageId: "cachedCaller", line: 2 }],
    },
    {
      code: 'export default defineCachedEventHandler((event) => load(event.headers.get("Authorization")));',
      filename: API,
      errors: [{ messageId: "cachedCaller" }],
    },
    {
      code: "export default defineCachedEventHandler((event) => {\n  const headers = event.node.req.headers;\n  return load(headers.cookie);\n});",
      filename: API,
      errors: [{ messageId: "cachedCaller", line: 3 }],
    },
    {
      code: "export default defineCachedEventHandler(({ context }) => load(context.user));",
      filename: API,
      errors: [{ messageId: "cachedCaller" }],
    },
    {
      code: "export default defineCachedEventHandler(({ context: { user } }) => load(user));",
      filename: API,
      errors: [{ messageId: "cachedCaller" }],
    },
    {
      code: "const report = (event) => load(event.context.user);\nexport default defineCachedEventHandler(report);",
      filename: API,
      errors: [{ messageId: "cachedCaller", line: 1 }],
    },
  ],
});

tsTester.run("nuxt-security (names of one visitor's data)", getRule("nuxt-security"), {
  valid: [
    "export const isUserMenuOpen = ref(false);",
    "export const showCart = ref(false);",
    "export const cartOpen = ref(false);",
    "export const userMenu = ref(false);",
    "export const profileDialog = ref(false);",
    "export const users = ref([]);",
    'export const designToken = ref("");',
  ].map((code) => ({ code, filename: COMPOSABLE })),
  invalid: [
    "export const authUser = ref(null);",
    "export const userProfile = ref(null);",
    'export const accessToken = ref("");',
    "export const cartItems = ref([]);",
    "export const loggedInUser = shallowRef(null);",
    'export const refresh_token = ref("");',
    'import * as vue from "vue";\nexport const user = vue.ref(null);',
  ].map((code) => ({ code, filename: COMPOSABLE, errors: [{ messageId: "sharedState" }] })),
});

tsTester.run("throw-route-answers (Nuxt, named)", getRule("throw-route-answers"), {
  valid: [
    'const guard = () => navigateTo("/login");\nexport default defineNuxtRouteMiddleware(guard);',
    // Nothing gives this one to Nuxt.
    'const leave = () => {\n  navigateTo("/");\n};\nonMounted(leave);',
  ],
  invalid: [
    {
      code: 'const guard = () => {\n  if (!useUser().value) navigateTo("/login");\n};\nexport default defineNuxtRouteMiddleware(guard);',
      errors: [{ messageId: "notReturned", line: 2, data: { name: "navigateTo" } }],
    },
    {
      code: 'export default defineNuxtRouteMiddleware(guard);\nfunction guard() {\n  if (!useUser().value) navigateTo("/login");\n}',
      errors: [{ messageId: "notReturned", line: 3 }],
    },
    {
      code: 'import * as h3 from "h3";\nexport default h3.defineEventHandler((event) => {\n  if (!event.context.user) h3.createError({ statusCode: 401 });\n});',
      errors: [{ messageId: "notThrown", line: 3 }],
    },
  ],
});

tsTester.run("safe-redirect (Nuxt, other ways to call)", getRule("safe-redirect"), {
  valid: [
    // The app's own server picked it.
    'async function pay() {\n  const { redirectUrl } = await $fetch("/api/checkout");\n  await navigateTo(redirectUrl, { external: true });\n}',
    'async function pay() {\n  const { data } = await useFetch("/api/checkout");\n  await navigateTo(data.value.redirectUrl, { external: true });\n}',
  ],
  invalid: [
    {
      code: 'import * as h3 from "h3";\nexport default h3.defineEventHandler((event) => h3.sendRedirect(event, h3.getQuery(event).next));',
      errors: [{ messageId: "unsafeRedirect", line: 2 }],
    },
    // A name alone says that somebody handed it on.
    {
      code: "const leave = (redirectUrl: string) => navigateTo(redirectUrl, { external: true });",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "const go = navigateTo;\ngo(useRoute().query.next, { external: true });",
      errors: [{ messageId: "unsafeRedirect", line: 2 }],
    },
  ],
});

tsTester.run("no-public-env-secret (Nuxt, nested)", getRule("no-public-env-secret"), {
  valid: [
    // It says something about a password, and holds none.
    'export default defineNuxtConfig({ runtimeConfig: { public: { password: { minLength: 12, resetUrl: "/reset" }, passwordPolicy: { minSymbols: 2, isStrict: true } } } });',
    "export default defineNuxtConfig({ runtimeConfig: { public: { ...shared, ...{ siteName: 'Shop' } } } });",
  ].map((code) => ({ code, filename: "/repo/nuxt.config.ts" })),
  invalid: [
    {
      code: 'export default defineNuxtConfig({ runtimeConfig: { public: { serviceRole: { key: "" } } } });',
      filename: "/repo/nuxt.config.ts",
      errors: [{ messageId: "publicConfig", data: { name: "serviceRole.key" } }],
    },
    {
      code: 'export default defineNuxtConfig({ runtimeConfig: { public: { dbPasswordUrl: "" } } });',
      filename: "/repo/nuxt.config.ts",
      errors: [{ messageId: "publicConfig", data: { name: "dbPasswordUrl" } }],
    },
    {
      code: 'const shared = { siteName: "Shop", apiSecret: "" };\nexport default defineNuxtConfig({ runtimeConfig: { public: { ...shared } } });',
      filename: "/repo/nuxt.config.ts",
      errors: [{ messageId: "publicConfig", line: 1, data: { name: "apiSecret" } }],
    },
    {
      code: "export default defineNuxtConfig({ runtimeConfig: { public: { ...process.env } } });",
      filename: "/repo/nuxt.config.ts",
      errors: [{ messageId: "publicConfig", data: { name: "process.env" } }],
    },
  ],
});

tsTester.run("no-raw-html-sinks (Vue, JSX)", getRule("no-raw-html-sinks"), {
  valid: [
    'import { defineComponent } from "vue";\nexport const Note = defineComponent(() => () => <p innerHTML="<b>Note</b>" title={text} />);',
    { code: "export const Note = () => <p innerHTML={text} />;", filename: "/repo/src/Note.tsx" },
  ].map((given) => (typeof given === "string" ? { code: given, filename: "/repo/src/Note.tsx" } : given)),
  invalid: [
    {
      code: 'import { defineComponent } from "vue";\nexport const Note = defineComponent((props) => () => <p innerHTML={props.text} />);',
      filename: "/repo/src/Note.tsx",
      errors: [{ messageId: "rawHtml", line: 2, data: { name: "innerHTML" } }],
    },
    {
      code: "export default defineComponent((props) => () => <iframe srcdoc={`<p>${props.text}</p>`} />);",
      filename: "/repo/app/components/Note.tsx",
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: 'import * as vue from "vue";\nvue.h("p", { innerHTML: props.text });',
      errors: [{ messageId: "rawHtml", line: 2 }],
    },
  ],
});

tsTester.run("require-server-input-validation (Nuxt, h3 as a whole)", getRule("require-server-input-validation"), {
  valid: ['import * as h3 from "h3";\nconst find = async (event) => Item.parse(await h3.readBody(event));'],
  invalid: [
    {
      code: 'import * as h3 from "h3";\nconst find = async (event) => {\n  const item = await h3.readBody<Item>(event);\n  return save(item);\n};',
      errors: [{ messageId: "typedRead", line: 3, data: { name: "readBody", validated: "readValidatedBody" } }],
    },
  ],
});
