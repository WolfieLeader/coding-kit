# no-public-env-secret

Don't give a secret a public prefix.

**Severity:** 🔴 Critical · **Stack:** Security, TanStack, Next.js, Astro · **Runs:** Web App (prod)

## Why

The bundler copies the value of every `NEXT_PUBLIC_*`, `VITE_*`, `PUBLIC_*`, `EXPO_PUBLIC_*`, `REACT_APP_*` and `GATSBY_*` variable into the browser code, where each visitor can read it.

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

Refuse reading a variable with such a prefix that is named like a secret (`SECRET`, `PASSWORD`, `PRIVATE_KEY`, `SERVICE_ROLE`): the bundler inlines it into browser code. A `PASSWORD` name that ends in `_URL`, `_LENGTH` or `_LOGIN` holds none: `VITE_PASSWORD_MIN_LENGTH`. The address of a database does (`VITE_DB_PASSWORD_URL`), and so does one with another of these words (`VITE_SECRET_WEBHOOK_URL`).
