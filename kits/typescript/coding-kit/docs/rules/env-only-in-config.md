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

Restrict `process.env` / `import.meta.env` / `Bun.env` / `Deno.env` / Workers `c.env.*_SECRET` reads to the config module. Writes and `NODE_ENV` pass, and so does what a shell, a terminal, the system or npm says about itself (`TERM`, `HOME`, `NO_COLOR`, `APPDATA`, `npm_execpath`). Next.js's `NEXT_RUNTIME` passes too, because its build replaces the name where it stands. `CI` doesn't pass. With `astro: true` (on under Astro), point to `astro:env`, since Astro writes `import.meta.env` values into the build.

`secretsOnly: true` is for Cloudflare Workers, where `c.env` holds each secret beside plain bindings such as a database. Every file may then read one binding by its name, `c.env.HYPERDRIVE`. The rule reports a binding named for a secret (`HMAC_KEY`, `ADMIN_TOKEN`), also each one of a rotation (`HMAC_KEY_A`, `API_TOKEN_2`, `API_TOKEN_OLD`), a key that isn't known, `...rest`, and the whole `c.env` where it is copied or handed on. Only a function from a config module may get it: `readConfig(c.env)` from `../config.ts` or `../core/env.ts`. `KEY_ID` holds no secret and passes.

`envForwardingModules: ["core/crypto"]` names more modules that may take the whole `c.env`, `sign(c.env, text)` from `../core/crypto.ts`. It lets no file read a secret by itself: name the module in `allowPaths` too, if it does.

Tests pass, also `*.e2e.ts` and what is in `__tests__/`: they set the environment of what they run. `allowPaths: ["src/core/settings.ts"]` names config modules, for a project that turns the rule on by itself. With the kit's config, `paths.config` does it.
