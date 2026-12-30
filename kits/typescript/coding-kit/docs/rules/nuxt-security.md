# nuxt-security

Check the user in the route, cache nothing that belongs to one user, and keep state in `useState`.

**Severity:** 🟠 High · **Stack:** Vue & Nuxt · **Runs:** Nuxt (prod)

## Why

- **A path check has gaps.** Vue Router opens the page `/admin` for `/Admin` too, and `to.path` keeps the capital A. So `startsWith("/admin")` says no, and the page opens.
- **A cached route has one answer per URL.** The first caller's report goes to everyone who asks after them.
- **A `ref` at the top of a file is made once per server.** What one visitor puts in it is rendered for the next.

## ❌ Bad

```ts
// app/middleware/auth.global.ts
export default defineNuxtRouteMiddleware((to) => {
  const user = useUser();
  if (to.path.startsWith("/admin") && !user.value) return navigateTo("/login");
});
```

```ts
// server/middleware/auth.ts
export default defineEventHandler((event) => {
  if (event.path.startsWith("/api/admin") && !event.context.user) {
    throw createError({ statusCode: 401 });
  }
});
```

```ts
// server/api/report.get.ts
export default defineCachedEventHandler((event) => loadReport(event.context.user.id), { maxAge: 60 });
```

```ts
// app/composables/useCart.ts
const cart = ref([]);

export const useCart = () => cart;
```

## ✅ Good

A page asks for its check by name, and a server route asks for its user.

```ts
// app/middleware/auth.ts
export default defineNuxtRouteMiddleware(() => {
  if (!useUser().value) return navigateTo("/login");
});
```

```ts
// server/api/admin/report.get.ts
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  return loadReport(user.id);
});
```

```ts
// server/api/report.get.ts
export default defineCachedEventHandler((event) => loadReport(event.context.user.id), {
  maxAge: 60,
  getKey: (event) => event.context.user.id,
});
```

```ts
// app/composables/useCart.ts
export const useCart = () => useState("cart", () => []);
```

## Details

- **Path checks:** in `defineNuxtRouteMiddleware` and `defineEventHandler`, a branch that matches `to.path`, `event.path`, `getRequestPath(event)` or the `pathname` of `getRequestURL(event)` and then turns a visitor away, also after `toLowerCase()`. So does an early return for the other paths, with the user check after it: `if (!to.path.startsWith("/admin")) return`. The handler can have a name, take `({ path })`, or be the `handler` or `onRequest` of h3's object form. A check that lets some paths out (`to.path !== "/login" && !user.value`) fails closed, and passes. A link to the sign-in page in an answer (`{ loginUrl: "/login" }`) turns nobody away.
- **Cached callers:** `defineCachedEventHandler` whose handler reads `event.context.user` and the like, a cookie, or an `authorization` header, with no `getKey` or `shouldBypassCache` in its options. `varies` helps when it names what the handler reads: `["cookie"]` for a cookie. `["accept-language"]` gives many callers one entry. Nitro takes the headers that `varies` doesn't name out of the request, so without it a cookie is never there. A header of your own in the list, such as `x-user-id`, counts for `event.context`, and so does `host` for `event.context.tenant`.
- **Shared state:** `ref`, `shallowRef`, `reactive` and `shallowReactive` at the top of a file, in a variable named after one visitor: `user`, `currentUser`, `userProfile`, `accessToken`, `cartItems`, `isLoggedIn`. Other state, such as `isUserMenuOpen`, passes: only a click in one browser sets it. A `.vue` file passes, since its `<script setup>` runs for each component, and so does a `.client.ts` file, which never runs on the server.
