# require-server-input-validation

Check what a client sends to a server function or a route before you use it.

**Severity:** 🟠 High · **Stack:** Security, Hono, TanStack, Next.js, Astro · **Runs:** Backend, TanStack Start, Next.js, Astro (prod)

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

## Details

Validate what clients send to server functions: `.validator(...)` on `createServerFn` reading `data` (and flag the removed pre-1.0 `.inputValidator(...)`), `input` on Astro `defineAction` handlers that read their input, `unknown` or `FormData` parameters on `"use server"` functions (Next.js Server Actions), a schema on a request body, and `createValidateInterceptor()` on a Connect server whose file sets no `interceptors` and never imports protovalidate.

A request body is reported when it gets a type or goes into a row and no schema sees it: `c.req.json<Reset>()`, `const body: Reset = await c.req.json()`, a function that returns `Promise<Reset>`, `.set(...)` and `.values(...)`. Hono declares `json<T = unknown>()`, so TypeScript takes the type from the code around the call and says nothing. `unknown` passes, and so does a body that only a schema gets. An argument of your own function, `save(await c.req.json())`, isn't seen: read the body into a variable first, and TypeScript asks for the check.
