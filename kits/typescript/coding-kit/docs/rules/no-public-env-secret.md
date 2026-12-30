# no-public-env-secret

Don't give a secret a public prefix.

**Severity:** 🔴 Critical · **Stack:** Security, TanStack, Next.js, Astro, Vue & Nuxt, Svelte & SvelteKit, React Native · **Runs:** Browser, React, Effect UI, Astro, Vue, Nuxt, Svelte, SvelteKit, React Native (prod)

## Why

The bundler copies the value of every `NEXT_PUBLIC_*`, `NUXT_PUBLIC_*`, `VITE_*`, `PUBLIC_*`, `EXPO_PUBLIC_*`, `REACT_APP_*` and `GATSBY_*` variable into the browser code, where each visitor can read it. Vite's `define` does the same with everything you put in it, and Nuxt puts `runtimeConfig.public` into each page. The `env` of `next.config` and a client `envField` of Astro go the same way. Expo ships the `extra` of `app.config.ts` inside the app.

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

```ts
// next.config.ts
export default { env: { API_SECRET: process.env.API_SECRET } };
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  runtimeConfig: { public: { stripeSecretKey: "" } },
});
```

```ts
// src/env.ts
import { defineEnvVars } from "@sveltejs/kit/env";

export const variables = defineEnvVars({ STRIPE_SECRET: { public: true } });
```

```ts
import type { ConfigContext, ExpoConfig } from "expo/config";

export default ({ config }: ConfigContext): Partial<ExpoConfig> => ({
  ...config,
  extra: { apiSecret: process.env.API_SECRET },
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

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  runtimeConfig: { stripeSecretKey: "", public: { siteName: "Shop" } },
});
```

## Details

Refuse reading a variable with such a prefix that is named like a secret (`SECRET`, `PASSWORD`, `PRIVATE_KEY`, `SERVICE_ROLE`, or an end such as `_AUTH_TOKEN`, `_ACCESS_TOKEN`, `_SIGNING_KEY` and `_DATABASE_URL`): the bundler inlines it into browser code. A public token of Mapbox, Cesium or Shopify's storefront, Firebase's database address and any `API_KEY` pass. A `PASSWORD` name that ends in `_URL`, `_LENGTH` or `_LOGIN` holds none: `VITE_PASSWORD_MIN_LENGTH`. The address of a database does (`VITE_DB_PASSWORD_URL`), and so does one with another of these words (`VITE_SECRET_WEBHOOK_URL`). In a Vite config it reads `define` too, and refuses a secret by its name, also after `const { API_SECRET } = loadEnv(mode, folder, "")`, or the whole of `process.env` or of `loadEnv(mode, folder, "")`: the empty prefix loads every variable. With no prefix, or `"VITE_"`, it loads only what the page has anyway.

In `next.config`, it refuses a secret of the environment in `env`, and in `astro.config` an `envField` with `context: "client"` that is named like a secret. In `nuxt.config`, it refuses a key of `runtimeConfig.public` that is named like a secret (`stripeSecretKey`), and one that gets a secret of the environment (`key: process.env.API_SECRET`). It reads the keys around a name and what `...shared` spreads: `serviceRole: { key: "" }` is a secret, and `password: { minLength: 12 }` is none. In SvelteKit, it refuses a secret with `public: true` in `defineEnvVars`, and one that a file reads from `$env/static/public`, `$env/dynamic/public` or `$app/env/public`.
