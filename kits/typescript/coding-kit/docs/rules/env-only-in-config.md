# env-only-in-config

Read environment variables in one file.

**Severity:** ⚪ Low · **Stack:** Services · **Runs:** Backend (prod)

## Why

One config module can check them all when the program starts. Spread over the code, a missing variable shows up in the middle of a request. `paths.config` names your config module.

## ❌ Bad

```ts
const port = process.env.PORT;
```

## ✅ Good

```ts
import { config } from "./config.ts";

const port = config.port;
```

```ts
if (process.env.NODE_ENV === "test") {
  mockClock();
}
```

## Details

Restrict `process.env` / `import.meta.env` / `Bun.env` / `Deno.env` / Workers `c.env.*_SECRET` reads to the config module. Writes and `NODE_ENV` pass, and so does what a shell or a terminal says about itself (`TERM`, `HOME`, `NO_COLOR`). With `astro: true` (on under Astro), point to `astro:env`, since Astro writes `import.meta.env` values into the build.

`secretsOnly: true` is for Cloudflare Workers, where `c.env` holds each secret beside plain bindings such as a database. Every file may then read one binding by its name, `c.env.HYPERDRIVE`. The rule reports a binding named for a secret (`HMAC_KEY`, `ADMIN_TOKEN`), a key that isn't known, `...rest`, and the whole `c.env` where it is copied or handed on. Only a function from a config module may get it: `readConfig(c.env)` from `../config.ts` or `../core/env.ts`.
