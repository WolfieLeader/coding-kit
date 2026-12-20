# Valibot, ArkType and TypeBox: details beyond the trial

Facts on Valibot, ArkType and TypeBox that [data-and-validation.md](data-and-validation.md) does not hold: release cadence, package names, unknown-key and coercion settings, what errors carry and where they go, eval and precompile mechanics, extra speed and bundle rows, framework adapters and what the maintainers say. Facts only, dated 2026-12-20.

[data-and-validation.md](data-and-validation.md) already holds the side-by-side table (versions on 2026-12-13, sizes, Standard Schema, JSON Schema, `new Function`) and, in its section "Trial: Zod, Valibot, ArkType and TypeBox on four runtimes", the speed trial, the default unknown-key and error-text tables, TypeBox's missing Standard Schema, the `typebox/compile` phase-out, the advisory list, `javascript:` URLs and the TypeBox crash on Workers. None of that is repeated here.

- **Versions:** `npm view <pkg> version time` on 2026-12-20.
- **Installed and read** (pnpm 12.29, `minimumReleaseAge: 1440`, build scripts not run): valibot 1.6.0, arktype 3.0.11, `@ark/aot` 3.0.11, typebox 1.4.10, `@sinclair/typebox` 0.34.52, `@valibot/to-json-schema` 1.8.1, hono 5.0.3, `@hono/standard-validator` 0.4.2, `@hono/valibot-validator` 0.6.3, `@hono/arktype-validator` 2.0.3, `@hono/typebox-validator` 1.1.0, hono-openapi 1.6.0, `@standard-community/standard-json` 0.4.1, `@standard-community/standard-openapi` 0.2.12, zod 4.6.7, esbuild 0.28.2. Unpacked and read only: `@tanstack/start-client-core` 1.170.40, `@hookform/resolvers` 7.0.24.
- **Probes run on Node 26.15.0:** unknown keys, `__proto__`, coercion and error text; defaults and input mutation; 100,000-character inputs against the built-in email and URL checks; Standard Schema issue JSON; TypeBox `Code()`.
- **Speed and size run:** the trial's User schema and 100,000 records, median of rounds 3 to 7, on Node 26.15.0, Node with `--disallow-code-generation-from-strings`, Bun 1.5.0 `bun run`, a Bun 1.5.0 `bun build --compile` executable, and Cloudflare Workers through `wrangler dev` 4.176.0 (workerd 1.20261216.1, `compatibility_date` 2026-12-20). This is a separate run from the trial in data-and-validation.md; compare numbers within one table.
- **Read:** each package's README and shipped docs, arktype's shipped agent skill (`arktype/skills/arktype/SKILL.md`), valibot.dev `llms-guides.txt` and its agent skill, arktype.io `docs/configuration.md`, TypeBox docs sources under `design/website/docs/` and `example/standard/` on `sinclairzx81/typebox` main, Cloudflare compatibility-flag docs, the GitHub advisory database and each repository's security advisories and issues.

## Versions and cadence

| | valibot | arktype | typebox |
| --- | --- | --- | --- |
| Latest (date) | 1.6.0 (2026-12-04) | 3.0.11 (2026-12-18); 3.0.0 on 2026-12-02 | 1.4.10 (2026-12-17) |
| Stable releases in 2026 | 7 | 22 | 119 |
| Minors | 1.3 2026-03-17, 1.4 2026-05-05, 1.5 2026-09-09, 1.6 2026-12-04 | 2.2 2026-03-04, 3.0 2026-12-02 | 1.1 2026-02-20, 1.2 2026-06-04, 1.3 2026-06-21, 1.4 2026-10-16 |
| Runtime dependencies | none | none (`@ark/schema` and `@ark/util` are devDependencies bundled into `out/`) | none |
| Module format | ESM and CJS | ESM | ESM only ("1.x ... **ESM only.**", typebox readme "Versions") |

## Package names

From each installed `package.json` `exports` and `npm view`:

- **valibot:** `valibot` (exports only `.`). Companions: `@valibot/to-json-schema` 1.8.1, `@valibot/i18n` 1.4.0. The guides also show `@valibot/valibot` (JSR name, `guides.txt` L149). Ecosystem: `@hono/valibot-validator` 0.6.3, `drizzle-valibot` 0.4.2, `@formisch/react` 1.2.0 (peer `valibot >=1.4.1 <2`), `@conform-to/valibot` 1.21.5, `@tanstack/valibot-form-adapter` 0.42.1, `@orpc/valibot` 1.17.4, `@hookform/resolvers/valibot`.
- **arktype:** `arktype` plus subpaths `arktype/codecs`, `/graph`, `/config`, `/errors`, `/i18n`, `/locales/de`, `/locales/en`, `/mutatesInput`, `/patterns`, `/regex`, `/runtime`, `/schema`, `/schema/internal`, `/schema/issueFeatures`, `/schema/runtime`, `/schema/runtime/none`, `/schema/runtime/none-lean`, `/schema/runtime/lean`, `/util`, `/internal`, `/internal/*`. Companions: `@ark/aot` 3.0.11 (subpaths `/eslint`, `/unplugin`, `/bun`, `/node`, `/shadow`, `/turbopack`, `/turbopack/runtime`), `@ark/schema` 0.56.9, `@ark/util` 0.56.9, `@ark/fs`, `@ark/attest`, `arkregex` 0.0.27 (`@ark/regex` is deprecated: "Install arkregex instead"). Ecosystem: `@hono/arktype-validator` 2.0.3, `drizzle-arktype` 0.1.3, `@orpc/arktype` 1.17.4, `@hookform/resolvers/arktype`. The package ships a `bin` named `ark` and a `skills/` folder; pnpm 12.29 printed "Packages awaiting approval: arktype skills" on install.
- **typebox 1.x:** `typebox`, `typebox/compile`, `/error`, `/format`, `/guard`, `/schema`, `/system`, `/type`, `/value`. Legacy: `@sinclair/typebox` with `/compiler`, `/errors`, `/parser`, `/syntax`, `/system`, `/type`, `/value`. `@sinclair/typemap` 0.10.1 is marked `deprecated: "Deprecated"` and peers `@sinclair/typebox ^0.34.30`. `@sinclair/typebox-codegen` 0.11.1. Ecosystem: `@hono/typebox-validator` 1.1.0 (peer `typebox ^1.0.30`), `@fastify/type-provider-typebox` 6.3.1 (peer `typebox ^1.1.14`), `@hookform/resolvers/typebox`. `drizzle-typebox` 0.3.3 peers `@sinclair/typebox >=0.34.8` (the 0.x line, not `typebox` 1.x).
- **Drizzle:** drizzle-orm 1.0.0-rc.6 exports no `zod`, `valibot`, `arktype` or `typebox` subpath (checked its `exports` keys).

## TypeBox's Standard Schema adapter

The TypeBox repository has a reference adapter to copy, not a package: `example/standard/` ("A unified adapter that compiles TypeScript definitions, TypeBox types, or JSON Schema into a Standard Schema V1 compatible interface", readme.md). It imports `Validator` from `typebox/schema`. Issue #1723 (closed 2026-10-22) fixed its `target` handling.

## Unknown keys and `__proto__`

Probe: `JSON.parse('{"name":"a","extra":1,"__proto__":{"admin":true}}')` against a schema `{ name: string }`. The defaults are in data-and-validation.md; these are the other settings.

| Library, schema | Output own keys | `Object.assign({}, out)` gets the prototype `{admin:true}` |
| --- | --- | --- |
| valibot `v.looseObject`, `v.record` | `name`, `extra` (`__proto__` dropped) | no |
| valibot `v.strictObject` | Rejects: `Invalid key: Expected never but received "extra"` | — |
| arktype `"+": "reject"` | Rejects: `extra must be removed`, `__proto__ must be removed` | — |
| arktype `Record<string, unknown>` | `name`, `extra`, `__proto__` | **yes** |

No library polluted `Object.prototype` itself. Sources for the defaults:

- valibot: "The `object` schema removes unknown entries" (valibot.dev guides, Objects). `record()` skips `__proto__`, `prototype`, `constructor` (`_isValidObjectKey`, `valibot/dist/index.mjs` L491-492).
- arktype: "`"ignore"` (default): allow undeclared keys and keep them in the output" (arktype.io/docs/configuration.md, onUndeclaredKey). Its skill: "To remove them everywhere, as Zod does, call `configure({ onUndeclaredKey: "delete" })`". Issues #1699 (closed 2026-10-20, `onUndeclaredKey` kept keys named after `Object.prototype` members) and #1754 (closed 2026-11-20, `FormData.parse` field `__proto__` set the output's prototype) are fixed; 3.0.11 deleted `__proto__` under `"+": "delete"` in the probe.
- typebox: `Value.Parse` returns the input unchanged when `Check` passes (`build/value/parse/parse.mjs` L39-46); JSON Schema objects allow extra properties unless `additionalProperties: false`. Issues #1698 (closed 2026-09-26, `Value.Clean` kept `toString`-style keys) and #1729 (closed 2026-10-27, `Value.Clone` dropped `__proto__`-named own keys) are fixed.
- valibot `v.is()`: "If a type guard is used, ... transformations have no effect and unknown keys of an object are not removed. Therefore, this approach is not as safe and powerful as the two previous ways." (guides, Parse data).

## Coercion and defaults

- **valibot:** no coercion (`v.number()` rejects `"42"`). The 1.0 migration notes: "The `coerce` method has been removed because we felt it was an insecure API." (guides L2638).
- **arktype:** no coercion; parsing is opt-in through `.parse` keywords (`string.integer.parse`, `string.json.parse`, ...). Defaults go into a copy: the input was unchanged in the probe; `mutatesInput` defaults to `false` (configuration.md).
- **typebox:** `correctiveParse: false` by default (`build/system/settings/settings.mjs` L14).
  - With it off, `Value.Parse` and `Compile().Parse` do not apply `default` and throw for a missing defaulted key (probe: `must have required properties n`).
  - With it on, Parse runs Clone, Default, Convert, Clean, Assert, and converts `"42"` to `42` and `"1"` to `true` for every validator in the process (settings are global). Docs: "Corrective Parse ... ⚠️ This feature can impact performance. It is not recommended for use in high throughput applications." (`docs/value/parse.md`).
  - `Value.Clean` and `Value.Default` write into the value passed (probe). `Value.Clean` docs: "⚠️ The Clean function may return invalid data if the provided value is itself invalid."

## What errors carry, and where they go

Probe input `"sk_live_SECRET123"` where a number is expected. The headline message per library is in data-and-validation.md.

| | More of what the error holds |
| --- | --- |
| valibot | `v.email()`: `Invalid email: Received "sk_live_SECRET123"`; picklist messages echo the value too; length checks print the length only. Each issue has `input`; each `path` item has the parent `input` object and `value`. `JSON.stringify(issues)` of a `{password, age}` body contained the password. `ValiError.message` contains the value. |
| arktype | `must be an email address` (no value). `issue.data` holds the value; `JSON.stringify` of the `~standard` issues did not contain it. |
| typebox | `must match format "email"`. `ParseError` and `AssertError` put `{ source, errors, value }` in a non-enumerable `cause` (`build/value/assert/assert.mjs` L11); `util.inspect(err)`, which is what `console.error` prints, shows the whole input, other keys included; `JSON.stringify(err)` is `{}`. |

valibot issue #1139 (open, 2025-04-09) asks to add the issue path to the `ValiError` message by default.

Where issues leave the process:

- TanStack Start 1.170.40 `execValidator`: `if (result.issues) throw new Error(JSON.stringify(result.issues, void 0, 2))` (`@tanstack/start-client-core/dist/esm/createServerFn.js` L166-171). With valibot that message holds the raw input (traced, not run end to end).
- `@hono/standard-validator` 0.4.2 default 400: `c.json({ data: sanitizeData(value, target), error: processedIssues, success: false }, 400)` (dist/index.mjs L150-156); only `header` `cookie` is removed (L2, `RESTRICTED_DATA_FIELDS`).
- `@hono/valibot-validator` 0.6.3 default 400: `c.json(sanitizeResult(result, target), 400)` (dist/index.mjs L44), the whole safeParse result minus header cookies.
- `@hono/arktype-validator` 2.0.3 default 400: `{ success: false, errors: out }` (dist/index.mjs L33-36).
- `@hono/typebox-validator` 1.1.0 default 400: `{ success: false, errors }` from `compiled.Errors(data)` (dist/index.js). It imports `Compile` from `typebox/compile`; with `useClean` it calls `compiled.Clean(unprocessedData)`, which writes into the request value.

## Advisories and ReDoS

- GitHub advisory database, 2025 and 2026 (`gh api /advisories?ecosystem=npm&affects=<pkg>`):
  - valibot GHSA-vqpr-j7v3-hqw9 / CVE-2025-66020, high, 2025-11-26: ReDoS in `EMOJI_REGEX` (`v.emoji()`), `>= 0.31.0, < 1.2.0`, fixed 1.2.0. "A short, maliciously crafted string (e.g., <100 characters) can cause the regex engine to consume excessive CPU time (minutes)". The PoC (`'\u{1F1E6}'.repeat(49) + '0'`) took 1 ms on 1.6.0.
  - valibot GHSA-5qjj-4xww-7phc / CVE-2026-59952, medium, 2026-07-24: `record()` keys like `toString` make `flatten()` throw, `<= 1.4.1`, fixed 1.4.2. "applications that validate user-controlled objects with `record()` and flatten validation errors for API responses can crash the request path". The repro on 1.6.0 returned `{"nested":{"toString":[...]}}`.
  - None for arktype, `@ark/*`, typebox, `@sinclair/typebox`, the four `@hono` validators or hono-openapi. No repository security advisories on `arktypeio/arktype` or `sinclairzx81/typebox`.
- 100,000-character adversarial inputs (long local part, dotted local part, long dotted domain, dashed domain, long URI path and authority) took at most 5.8 ms on each built-in check: valibot `email`, `rfcEmail`, `url`; arktype `string.email`, `string.url`, `string.url.http`; typebox `Format.IsEmail`, `IsUrl`, `IsUri`.
- Why `javascript:alert(1)` passes: valibot `v.url()` uses `URL.canParse` (dist/index.mjs L3807-3814); arktype's skill says "`string.url.http` (`string.url` allows `mailto:` and `javascript:`)"; typebox `format: "url"` falls back to `URL.canParse` (`build/format/url.mjs` L8), and `format: "uri"` passes it too. TypeBox's docs ship the setup for Ajv as "Optional" (`docs/overview/2_setup.md`).

## Eval and precompile

- **valibot:** no `new Function` or `eval` in `dist/index.mjs` (grep, 0 hits). No precompile step. Valibot's docs list `valibot-serialize` (third party) for turning a schema "to (tree-shaking safe) static code".
- **arktype:**
  - Compiles each Type with `new Function` (`DynamicFunction`). `jitless` defaults to `envHasCsp()` (`out/chunk-LZQSGSXO.js` L348), a cached `new Function("return false")` probe (`out/chunk-XMSEXUB7.js` L830-836); a JIT that throws later sets `refusesJit` and falls back (`out/chunk-E5MXT45N.js` L58-65).
  - Docs: "Cloudflare Workers allow `new Function` only as a Worker loads, and a Type compiles once it's used, so a Type first used within a request isn't compiled. To check with compiled code there, precompile your Types, or read a Type's `precompilation` where it's defined" and "Configuring `jitless` globally also skips the check for `new Function`, which a strict Content-Security-Policy would report as a violation" (configuration.md, jitless).
  - Precompile: "`@ark/aot` constructs each Type when the project builds and replaces it with a standalone validator that imports only `arktype/runtime`" and "it runs under a Content-Security-Policy that blocks `eval`" (precompile.md L46). Plugins: Vite, esbuild, Rollup, Rolldown, webpack, Rspack, Rsbuild, Farm, `precompile.bun()` for `Bun.build`, Turbopack through `withPrecompile` (skill references/precompile.md).
  - Rules the build enforces: "A definition reading a parameter, or a function calling `.or`, `.pick` or another composing method at runtime, fails the build"; "Don't set `allowUnsafe` or switch to `runtime: "arktype"` to get past one"; "A library that others install doesn't precompile itself". `@ark/aot` ships an ESLint config (`@ark/aot/eslint`, `configs.recommended`) and `ark check`.
- **typebox:**
  - `Evaluate` is `new (globalThis.Function)(...args)` (`build/system/environment/evaluate.mjs`); `CanEvaluate()` probes once, caches the answer, then ANDs `useAcceleration` (L21-25), so the probe runs even with `useAcceleration: false`. `Compile` and `Schema.Compile` pick evaluated or dynamic checks from that cached answer (`build/schema/build.mjs` L36-40). `Value.*` does not evaluate code (no `Function(` in the `typebox/value` bundle).
  - Docs: "TypeBox will automatically fall back to interpreted dynamic checking if it detects a restrictive Content Security Policy" (`docs/compile/3_accelerate.md`).
  - `Code()` from `typebox/compile` returns `{ Code, External }`: "standalone ESM validation modules that can be written to disk ... a way to achieve high throughput validation in Content Security Policy restricted environments" (`docs/compile/2_code.md`). The generated module exports `Check` and `SetExternal` only; regex patterns live in `External.variables`, which the module must receive at run time (probe).
  - A TypeBox maintainer reply on #1095: "In 1.0.x, this is automatically handled by TypeBox. You can just call `Compile` and it will auto degrade". The crash this does not cover is in data-and-validation.md.
- **Cloudflare Workers:** the `allow_eval_during_startup` flag is in workerd `compat.capnp` L801-805. The web-standards page still says `eval()` and `new Function` "are not allowed".
- **zod 4.6.7, for comparison:** `allowsEval` returns `false` when `navigator.userAgent` includes `"Cloudflare"` (`zod/v4/core/util.js` L218-233), and `compile()` catches and returns the schema unchanged unless `strict` (`v4/core/compile.js` L55-68).

## Speed rows the trial does not have

100,000 records of the trial's User schema (5,995 valid; all libraries agree), median ms. Workers timings come from `wrangler dev` (local workerd).

| | Node 26 | Node, eval refused | Bun 1.5 `bun run` | `bun compile` | Workers |
| --- | --- | --- | --- | --- | --- |
| arktype + `@ark/aot` (esbuild plugin) | 3.2 | 2.9 | 3.5 | 3.2 | 2-3 |
| typebox `typebox/schema` `Compile` at module scope | 5.7 | 119.6 | 4.0 | 4.3 | 4 |
| typebox `Value.Check` | 114 | 120 | 82 | 82 | 101-107 |
| typebox `Compile` first called inside a request | — | — | — | — | 101-106 (fallback); `EvalError` if a startup `Compile` ran first |

- arktype's runtime JIT on Workers ran at 10-11 ms (jitless); a first call at module scope did not change it.
- `bun compile` with `--bytecode`: arktype JIT 4.2 ms and typebox JIT 3.3 ms; zod 4.6.7 `safeParse` 36.1 ms against 37.5 ms without it.

## Browser bundles

The same User schema plus one check, esbuild 0.28.2, `platform: "browser"`, minified, `conditions: ["production"]`:

| | min bytes | gzip bytes | Builds code from strings |
| --- | --- | --- | --- |
| valibot | 5,883 | 1,942 | no |
| zod/mini 4.6.7 | 20,061 | 6,766 | (zod probes, not measured here) |
| arktype | 389,943 | 129,817 | yes |
| arktype + `@ark/aot` | 6,470 | 2,706 | no |
| typebox `typebox/compile` | 166,758 | 42,157 | yes |
| typebox `typebox/schema` | 176,941 | 42,385 | yes |
| typebox `typebox/value` | 151,586 | 38,829 | no |

Strict CSP in a browser (traced from code, not run in a browser): valibot generates no code. arktype probes `new Function` on first configuration unless `jitless: true` is configured, then falls back; `@ark/aot` output has no `new Function`. typebox probes on the first `Compile` even with `useAcceleration: false`, then falls back to dynamic checks at the `Value.Check` speed. zod's own comment notes that "strict CSPs report the caught `new Function` as a `securitypolicyviolation` even though the throw is swallowed".

## Framework integration

- **Hono 5:** valibot and arktype work with `@hono/standard-validator` (needs `~standard`) or their own validators; typebox needs `@hono/typebox-validator` (uses `typebox/compile`, compiles when `tbValidator(...)` is called).
- **TanStack Start 1.170.40 `.validator()`:** accepts a Standard Schema, an object with `parse`, or a function (`execValidator`). valibot and arktype pass directly; a typebox `Validator` has `Parse` (capital P), so it needs `(input) => C.Parse(input)` or the reference adapter.
- **OpenAPI:** hono-openapi 1.6.0 peers `hono ^4.11.2`; 1.6.1 (published 2026-12-20) peers `^4.11.2 || ^5.0.0`. Its `@standard-community/standard-json` 0.4.1 peers `arktype ^2.1.20` (pnpm reports unmet against 3.0.11), `valibot ^1.4.2` with `@valibot/to-json-schema ^1.3.0`, and `typebox ^1.0.17`; it recognises a TypeBox `Validator` by shape (`Check`, `Errors`, `Type` methods), since TypeBox has no `~standard`. arktype has `toJsonSchema()` built in; valibot needs `@valibot/to-json-schema` (default draft-07); a TypeBox type is JSON Schema.
- **Forms:** `@hookform/resolvers` 7.0.24 has `valibot`, `arktype` (`^2 || ^3`), `typebox` (`^1.0.0`, imports `typebox/compile`, `/value`, `/error`, `/system`) and `standard-schema` resolvers. arktype's skill: "react-hook-form takes them through `standardSchemaResolver` from `@hookform/resolvers/standard-schema`".

## What the maintainers say

- **valibot:** "import * as v from 'valibot'" (agent skill); "It does not make a difference whether you use individual imports or a wildcard import. Tree shaking and code splitting should work in both cases." (guides); "it is therefore important to apply zero trust security and to check request data thoroughly" (guides, Use cases); "If you set `abortEarly` to `true`, data validation immediately aborts upon finding the first issue." The project publishes an agent skill, `llms.txt` and an MCP server at `https://valibot.dev/mcp` (guides, Coding agents).
- **arktype** (shipped skill):
  - "Calling a type returns the validated data or an `ArkErrors` instance. It does not throw, so check with `instanceof type.errors` rather than wrapping it in `try`/`catch`."
  - "Don't mutate the argument of a `.pipe()` callback. It's the caller's data ... Output shares what a Type didn't change with its input too, where Zod returns copies, so copy a parsed array before sorting or pushing to it." Probe: `out.tags === input.tags` was true for arktype, false for valibot.
  - "Global configuration ... goes through `configure` from `arktype/config`, in its own file, imported first by every file that creates a Type. Calling `configure` after any Type is created ... throws unless it changes nothing."
  - "With `"sideEffects": false` in `package.json`, a bundler drops `import "./arktype.config.ts"`"; "Never interpolate a type into a string"; "Keep the code free of casts and `any`"; "Don't hand-write a TypeScript interface next to the type. Derive it with `typeof T.infer`".
  - README: "Migrate with one prompt ... `npx skills add arktypeio/arktype`".
- **typebox:** `maxErrors` "acts as a safeguard against potential denial-of-service (DoS) attacks" (default 8); `maxInstantiationCount` "can be useful if evaluating string-encoded types originating from untrusted sources" (`docs/system/1_settings.md`). Issue #1747 (open, 2026-11-26), opened by the project, flags `typebox[.]org` as "in no way affiliated with the project" and consistent with SEO poisoning; the docs are at `sinclairzx81.github.io/typebox`.

## Not determined

- arktype on Workers through the docs' other route, reading `.precompilation` at the definition: not tried.
- A real browser with a strict CSP (violation reports, fallback speed): traced from code, not run.
- TanStack Start with valibot leaking input through `execValidator`: traced from source, not run in a Start app.
- Whether `typebox/schema` will gain an equivalent of `Code()`: unstated.
- hono-openapi 1.6.1 (Hono 5 peer) was 0 days old on the snapshot date and was not installed.
- Workers timings are local workerd under `wrangler dev`; hosted Workers' timers differ.
