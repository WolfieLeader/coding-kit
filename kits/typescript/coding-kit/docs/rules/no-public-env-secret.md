# no-public-env-secret

Don't give a secret a public prefix.

**Severity:** 🔴 Critical · **Stack:** Security, TanStack, Next.js, Astro · **Runs:** Web App (prod)

## Why

The bundler copies the value of every `NEXT_PUBLIC_*`, `VITE_*` and `PUBLIC_*` variable into the browser code, where each visitor can read it.

## ❌ Bad

```ts
const key = process.env["NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY"];
```

## ✅ Good

```ts
const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const url = process.env["NEXT_PUBLIC_SUPABASE_URL"];
```

## Details

Refuse reading `NEXT_PUBLIC_*`, `VITE_*` or `PUBLIC_*` variables named like a secret (`SECRET`, `PASSWORD`, `PRIVATE_KEY`, `SERVICE_ROLE`): the bundler inlines them into browser code.
