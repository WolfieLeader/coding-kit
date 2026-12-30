# require-server-input-validation

Check what a client sends to a server function or a route before you use it.

**Severity:** 🟠 High · **Stack:** Security, Hono, TanStack, Next.js, Astro, Vue & Nuxt, Svelte & SvelteKit · **Runs:** Backend, TanStack Start, Next.js, Astro, Nuxt, SvelteKit (prod)

## Why

A server function and a route are public endpoints. Their TypeScript types are gone at run time, so a client can send any value: `{"token": {"ne": ""}}` where the type says text matches another user's row, and `{"isAdmin": true}` lands in the row that you update.

## ❌ Bad

TanStack Start

```ts
const save = createServerFn({ method: "POST" }).handler(async ({ data }) => store(data));
```

Next.js Server Action

```ts
"use server";

export async function save(input: Invoice) {
  await store(input);
}
```

Hono

```ts
const body = await c.req.json<{ token: string }>();
const user = await db.query.users.findFirst({ where: { token: body.token } });
```

```ts
await db.update(users).set(await c.req.json()).where(eq(users.id, id));
```

Nuxt

```ts
export default defineEventHandler(async (event) => {
  const item = await readBody<Item>(event);
  return store(item);
});
```

SvelteKit remote function

```ts
import { command } from "$app/server";

export const save = command("unchecked", async (item: Item) => store(item));
```

## ✅ Good

```ts
const save = createServerFn({ method: "POST" })
  .validator(zInvoice)
  .handler(async ({ data }) => store(data));
```

```ts
"use server";

export async function save(input: unknown) {
  await store(zInvoice.parse(input));
}
```

```ts
const body = zReset.parse(await c.req.json());
const user = await db.query.users.findFirst({ where: { token: body.token } });
```

```ts
export default defineEventHandler(async (event) => {
  const item = await readValidatedBody(event, (body) => zItem.parse(body));
  return store(item);
});
```

```ts
import { command } from "$app/server";

export const save = command(zItem, async (item) => store(item));
```

## Details

Validate what clients send to server functions: `.validator(...)` on `createServerFn` reading `data` (and flag the removed pre-1.0 `.inputValidator(...)`), `input` on Astro `defineAction` handlers that read their input, `unknown` or `FormData` parameters on `"use server"` functions (Next.js Server Actions), a schema on a request body, and `createValidateInterceptor()` on a Connect server whose file sets no `interceptors` and never imports protovalidate.

It follows a builder in a const or a function of the file, another name for `createServerFn`, and the `ctx` that a handler hands on. A `.validator(...)` that gives back what it got checks nothing, on a `createMiddleware()` too: `(d: Save) => ({ ...d })`. So does a `URL.parse()` or `qs.parse()`. SolidStart's `query(async (slug: string) => { "use server"; … }, "page")` passes when its parameters are texts, numbers or lists of them and it changes nothing: a wrong key finds nothing.

A request body is reported when it gets a type or goes into a row and no schema sees it: `c.req.json<Reset>()`, `const body: Reset = await c.req.json()`, a function that returns `Promise<Reset>`, `.set(...)` and `.values(...)`, also inside a spread (`.set({ ...body })`). `c.req.parseBody()` and `(await c.req.json()) as Reset` count the same. What `defineHandler({ json: zReset })` of Hono 5 hands on has its schema. Nuxt's `readBody<Item>(event)`, `getQuery` and `getRouterParams` are read the same way, and so is an `"unchecked"` remote function whose input has a type, on the parameter or in `command<Item, void>("unchecked", …)`. Hono declares `json<T = unknown>()`, so TypeScript takes the type from the code around the call and says nothing. `unknown` passes, and so does a body that only a schema gets. An argument of your own function, `save(await c.req.json())`, isn't seen: read the body into a variable first, and TypeScript asks for the check.
