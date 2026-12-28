# no-public-env-secret

Don't give a secret a public prefix.

**Severity:** 🔴 Critical · **Stack:** Security, TanStack, Next.js, Astro · **Runs:** Web App (prod)

## Why

The bundler copies the value of every `NEXT_PUBLIC_*`, `VITE_*`, `PUBLIC_*`, `EXPO_PUBLIC_*`, `REACT_APP_*` and `GATSBY_*` variable into the browser code, where each visitor can read it. Vite's `define` does the same with everything you put in it.

## ❌ Bad

```ts
const key = process.env["NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY"];
```

```ts
import { defineConfig } from "vite";

export default defineConfig({
  define: { __API_SECRET__: JSON.stringify(process.env.API_SECRET) },
});
```

## ✅ Good

```ts
const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const url = process.env["NEXT_PUBLIC_SUPABASE_URL"];
```

```ts
import { defineConfig } from "vite";

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version) },
});
```

## Details

Refuse reading a variable with such a prefix that is named like a secret (`SECRET`, `PASSWORD`, `PRIVATE_KEY`, `SERVICE_ROLE`): the bundler inlines it into browser code. A `PASSWORD` name that ends in `_URL`, `_LENGTH` or `_LOGIN` holds none: `VITE_PASSWORD_MIN_LENGTH`. The address of a database does (`VITE_DB_PASSWORD_URL`), and so does one with another of these words (`VITE_SECRET_WEBHOOK_URL`). In a Vite config it reads `define` too, and refuses a secret by its name, also after `const { API_SECRET } = loadEnv(mode, folder, "")`, or the whole of `process.env` or of `loadEnv(mode, folder, "")`: the empty prefix loads every variable. With no prefix, or `"VITE_"`, it loads only what the page has anyway.
