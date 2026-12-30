# sveltekit-security

Check the user where the data is loaded, and send no secret to the page.

**Severity:** 🟠 High · **Stack:** Svelte & SvelteKit · **Runs:** SvelteKit (prod)

## Why

- **`event.url.pathname` is the path as it was sent.** `/%61dmin` opens `/admin` and doesn't start with `/admin`. `event.route.id` names the route that SvelteKit found.
- **A layout's `load` doesn't come first.** The `load` of a page runs at the same time, and a browser can ask for the page's data alone.
- **What a `load` returns is in the page's HTML**, also when no component shows it.

## ❌ Bad

```ts
// src/hooks.server.ts
export const handle = async ({ event, resolve }) => {
  if (event.url.pathname.startsWith("/admin") && !event.locals.user) redirect(303, "/login");
  return resolve(event);
};
```

```ts
// src/routes/admin/+layout.server.ts
export const load = ({ locals }) => {
  if (!locals.user) redirect(303, "/login");
};
```

```ts
// src/routes/map/+page.server.ts
import { MAPS_SECRET } from "$app/env/private";

export const load = async () => ({ places: await listPlaces(), key: MAPS_SECRET });
```

```ts
// vite.config.ts
export default defineConfig({ plugins: [sveltekit({ csrf: { trustedOrigins: ["*"] } })] });
```

## ✅ Good

```ts
// src/hooks.server.ts
export const handle = async ({ event, resolve }) => {
  if (event.route.id?.startsWith("/admin") && !event.locals.user) redirect(303, "/login");
  return resolve(event);
};
```

```ts
// src/routes/admin/+page.server.ts
export const load = async ({ locals }) => {
  if (!locals.user) redirect(303, "/login");
  return { reports: await listReports(locals.user.id) };
};
```

```ts
// src/routes/map/+page.server.ts
import { MAPS_SECRET } from "$app/env/private";

export const load = async () => ({ places: await listPlaces(MAPS_SECRET) });
```

```ts
// vite.config.ts
export default defineConfig({
  plugins: [sveltekit({ csrf: { trustedOrigins: ["https://pay.example.com"] } })],
});
```

## Details

- **Path checks:** in the `handle` of `hooks.server`, in what it gives to `sequence(…)`, and in a function that takes `{ event, resolve }`: a branch that matches `event.url.pathname` and then turns a visitor away, also after `toLowerCase()`. So does an early return for the other paths, with the user check after it: `if (!pathname.startsWith("/admin")) return resolve(event)`. A check that lets some paths out (`pathname !== "/login" && !event.locals.user`) fails closed, and passes.
- **Layout guards:** a `load` in `+layout.server` that turns away a visitor with no user. Loading the user there for the layout to show is fine, and so is a link to the sign-in page (`{ loginUrl: "/login" }`).
- **Private variables:** a value from `$app/env/private`, or from SvelteKit 2's `$env/static/private` and `$env/dynamic/private`, in what a `load` of `+page.server` or `+layout.server` returns, also through a variable, a spread, a list, a template literal, `+`, `??` or `? :`. Passing it to a function is fine.
- **CSRF:** `"*"` in `csrf.trustedOrigins` of the Vite or Svelte config, and SvelteKit 2's `csrf: { checkOrigin: false }` in `svelte.config`. SvelteKit 3 took that option out, and its build fails on it.
