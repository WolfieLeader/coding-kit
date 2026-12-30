# throw-route-answers

Throw or return what `redirect()`, `notFound()`, `navigateTo()` and `createError()` give you.

**Severity:** 🟠 High · **Stack:** TanStack, Next.js, Vue & Nuxt, Svelte & SvelteKit · **Runs:** TanStack Start, Next.js, Nuxt, SvelteKit (prod)

## Why

They only make an answer. When nothing throws or returns it, the page goes on as if nothing happened. In a `try`, your own `catch` can also swallow it.

## ❌ Bad

TanStack

```ts
import { redirect } from "@tanstack/react-router";

function load() {
  redirect({ to: "/login" });
}
```

Next.js throws for you, as SvelteKit does, and here the `catch` takes it.

```ts
import { redirect } from "next/navigation";

async function save() {
  try {
    await store();
    redirect("/done");
  } catch (error) {
    return { error: "failed" };
  }
}
```

Nuxt follows only what the middleware returns, so this page opens for everyone.

```ts
export default defineNuxtRouteMiddleware(() => {
  if (!useUser().value) navigateTo("/login");
});
```

```ts
export default defineEventHandler((event) => {
  if (!event.context.user) createError({ statusCode: 401 });
  return loadReport();
});
```

```ts
import { fail } from "@sveltejs/kit";

export const actions = {
  default: async ({ request }) => {
    const form = zForm.safeParse(await request.formData());
    if (!form.success) fail(400, { message: "Check the form" });
    await store(form.data);
  },
};
```

## ✅ Good

```ts
import { redirect } from "@tanstack/react-router";

function load() {
  throw redirect({ to: "/login" });
}
```

```ts
import { redirect } from "next/navigation";

async function save() {
  try {
    await store();
  } catch (error) {
    return { error: "failed" };
  }
  redirect("/done");
}
```

```ts
export default defineNuxtRouteMiddleware(() => {
  if (!useUser().value) return navigateTo("/login");
});
```

## Details

Catch discarded TanStack `notFound()` / `redirect()` calls, and TanStack or `next/navigation` route answers (`redirect`, `permanentRedirect`, `notFound`, `forbidden`, `unauthorized`) thrown into a `catch` that neither rethrows nor calls `unstable_rethrow` (opt-in `{ requireThrow: true }` enforces `throw` over `return`). `redirect({ throw: false })` is discarded like one without the option, and a `throw error` in a function inside the `catch` rethrows nothing.

**Nuxt:** a `navigateTo()` or an empty `abortNavigation()` in the function that `defineNuxtRouteMiddleware` gets, also by its name, that nothing returns, and a `createError()` that nothing throws. `navigateTo(url, { external: true })` and `abortNavigation(error)` act by themselves, and pass.

**SvelteKit:** a `fail()` that nothing returns, and a `redirect()`, `error()` or `invalid()` whose own `catch` swallows it.

`packages: ["./router.ts"]` and `functions: ["leave"]` name a wrapper of your own. Each replaces its default: the packages of TanStack Router, and `redirect` and `notFound`.
