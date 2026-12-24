# require-server-input-validation

Check what a client sends to a server function before you use it.

**Stack:** Security, TanStack, Next.js, Astro · **Runs:** Backend, TanStack Start, Next.js, Astro (prod)

## Why

A server function is a public endpoint. Its TypeScript types are gone at run time, so a client can send any value.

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

## Details

Validate what clients send to server functions: `.validator(...)` on `createServerFn` reading `data` (and flag the removed pre-1.0 `.inputValidator(...)`), `input` on Astro `defineAction` handlers that read their input, `unknown` or `FormData` parameters on `"use server"` functions (Next.js Server Actions), and `createValidateInterceptor()` on a Connect server whose file sets no `interceptors` and never imports protovalidate.
