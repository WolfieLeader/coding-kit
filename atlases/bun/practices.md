# Practices

The practices that Bun 1.5.0's own docs and lint rules state: compiling ahead of time, writing code that compiles well, hardening, startup, testing compiled code, containers, the server, the tsconfig, and the 29 rules of Bun's `bun` lint plugin. Docs are cited at tag `bun-v1.5.0`. "The post" is [bun.com/blog/bun-v1.5](https://bun.com/blog/bun-v1.5), fetched on 2026-12-20. Where a coding-kit rule covers related ground, it is named. Snapshot basis and method: [README.md](README.md).

## When to compile ahead of time

- Stay with the JIT when the hot code is untyped JavaScript from npm, when you build on one platform and deploy to another, when a library generates its hot code with `new Function`, when a dependency replaces built-in methods, when the time goes into WebAssembly loaded at runtime, or when you need breakpoints ([aot.mdx:42-49](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L42-L49)).
- "If you aren't sure, build both ways and put both under the same load." `--no-aot` builds the JIT executable to compare ([aot.mdx:51-56](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L51-L56)).
- If the executable is slower than `bun run`, look in this order: untyped hot code, a value that fails its declared type, code generated at runtime, WebAssembly the build didn't compile, and code loaded from disk ([troubleshooting.mdx:83-91](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/troubleshooting.mdx#L83-L91)).
- `bun check --aot` reports the errors a build would give, without building ([aot.mdx:110](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L110)). `"noCheck": true` in `tsconfig.json` turns them all off, as it does for `tsc` ([troubleshooting.mdx:28](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/troubleshooting.mdx#L28)).
- JavaScript files are not type checked by the build, "even with `checkJs` or `// @ts-check`" ([aot.mdx:117](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L117)).

## Code that compiles well

`bun compile --explain` (or `bun check --aot --explain`, without building) lists the slow lines, worst first, with a fix for each. "Fix the first warning and run it again. Stop when no warning is left." ([explain.mdx:9-11](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L9-L11)). `--explain=json` prints one object per line, totals first ([explain.mdx:93](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L93)). "Aim for no warnings rather than 100%." ([explain.mdx:125](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L125)).

| Pattern Bun's docs report | Bun's fix | Source | Closest coding-kit rule |
| --- | --- | --- | --- |
| `as`, `any` or `!` on a value of another type | Convert: `Number(query.page)`, not `query.page as number` | [types.mdx:58-67](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/types.mdx#L58-L67) | — |
| Reading fields of `JSON.parse`, `response.json()` or `request.json()` results | Copy what you need into your own object or class instance; to validate, take it as `unknown` and check each field | [types.mdx:69-77](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/types.mdx#L69-L77), [explain.mdx:142-159](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L142-L159) | `no-json-parse-cast` |
| Casting parsed data to your own type, as in `(await response.json()) as User[]` | Take it as `unknown` or `any`, and copy it | [explain.mdx:274-281](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L274-L281) | `no-json-parse-cast` |
| Computed keys: `counts[word] = ...`, `handlers[name]()`, `delete cache[key]` | A `Map` | [explain.mdx:368-377](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L368-L377), [types.mdx:79-90](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/types.mdx#L79-L90) | `no-dynamic-member-write` (browser and React layers) |
| `delete`, `Object.assign`, `Object.defineProperty`, getters or setters in object literals | Declare every property up front; `session.token = undefined` | [explain.mdx:342-353](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L342-L353) | — |
| A field set on only some paths of a constructor | Set it on every path | [explain.mdx:355-366](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L355-L366) | — |
| A field that holds objects and sometimes a number, string or boolean | `null` for an empty value | [explain.mdx:311-320](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L311-L320) | — |
| `fn.bind(obj)` | An arrow function | [explain.mdx:253-260](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L253-L260) | — |
| `module.exports = ...` | An ES module | [explain.mdx:289-296](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L289-L296) | — |
| Classes that extend `Array`, `EventEmitter` or an unseen class; decorators | Hold the object in a field; move hot fields to an undecorated class | [explain.mdx:379-399](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L379-L399) | — |
| Arrays filled by index or by `Array.from(list, convert)` | Fill with `push()`; loop with `for...of` | [explain.mdx:217-224](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L217-L224), [explain.mdx:401-403](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L401-L403) | — |
| Passing your object to code the compiler can't see (including `console.log`, `structuredClone`, `throw`) | Pass only the values needed; a spread doesn't help | [explain.mdx:262-272](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L262-L272) | — |
| Mixing caught errors into arrays of your objects | Keep them in their own array | [explain.mdx:298-309](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L298-L309) | — |
| A computed `import()` or `require()` | A static `import` | [explain.mdx:230-232](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/explain.mdx#L230-L232) | — |
| Fields of objects created by the million | `import type { int32 } from "bun"`; the build must prove each store fits, usually with `\| 0` | [types.mdx:92-113](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/types.mdx#L92-L113) | — |

`--explain=guards` lists the type guards that can fail at runtime ([debugging.mdx:231-257](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/debugging.mdx#L231-L257)).

## Hardening

- For programs that handle untrusted input, `--aot-harden=proof-checks,bounds-checks` adds checks. In a tight loop over typed objects, `proof-checks` runs about 5 times slower and `bounds-checks` about 1.7 times slower. Both are off by default, and "They don't catch every compiler bug." ([aot.mdx:124-143](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L124-L143)).
- `--disallow-code-generation-from-strings` makes `eval()` and `new Function()` throw. `=strict` refuses every way a string becomes code; in an executable, "only the code inside the executable can run" (the post; [code-generation-from-strings.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/code-generation-from-strings.mdx)). It also lets the compiler optimize more, and stops a dependency's `new Function` from blocking `--trim` ([compatibility.mdx:324](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L324), [size.mdx:72-78](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/size.mdx#L72-L78)).
- "The development error page sends source code and file paths to whoever made the request. Don't deploy with `development: true`, `--hot` or `--watch`." Error messages and stack traces can contain request input and absolute paths: don't send them to clients in production ([error-handling.mdx:30-39](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/error-handling.mdx#L30-L39)).
- `--compile-inspector` makes the executable larger and slower: "Leave the flag out of production builds" ([debugging.mdx:281](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/debugging.mdx#L281)).
- `bun build --aot-stored-strings` and `--aot-stored-strings-json` list the strings in an executable, to check whether a word ended up in it. Searching the raw bytes is unreliable ([debugging.mdx:61-74](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/debugging.mdx#L61-L74)).
- `--sourcemap=external` moves names, paths and positions out of the executable. Upload the map to the error tracker and deploy without it ([debugging.mdx:35-51](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/debugging.mdx#L35-L51), [debugging.mdx:95-102](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/debugging.mdx#L95-L102)).
- `--no-env-file` disables automatic `.env` loading, "for example in production or CI/CD pipelines" ([environment-variables.mdx:92](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/environment-variables.mdx#L92)). A `bun compile` executable doesn't read `.env` or `bunfig.toml` unless built to ([compatibility.mdx:235](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L235)).
- `// bun-ignore TS100xxx <why>` silences a compiler warning on one line. "Use the text after the code to say why." The reason is not required ([troubleshooting.mdx:51-67](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/troubleshooting.mdx#L51-L67)). The closest coding-kit rule is `disable-needs-reason`, which covers lint disable comments.

## Startup and size

- `--aot-order` lays the executable out by a recorded start. One large CLI went from 1.67 s to 0.69 s cold start. Recording works on Linux; profiles survive code changes ([aot.mdx:145-176](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L145-L176)). A small Hono service on Linux started 0.1 ms faster cold with a profile, inside the noise ([aot-trial.md](aot-trial.md#--aot-order-on-linux)).
- `--trim` removes unused Bun and Node.js APIs; `--explain=trim` says what was kept and why. `eval`, `node:vm`, `bun:ffi`, computed imports, `--external` and `--compile-inspector` block it ([size.mdx:22-61](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/size.mdx#L22-L61)). `--trim-locales`, `--no-compile-function-source` and `--no-compile-runtime` shrink it further ([size.mdx:63-70](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/size.mdx#L63-L70)).
- "`bun test` runs your source files and can't find these errors, so test the executable itself" ([size.mdx:86](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/size.mdx#L86)).
- For JIT executables: `--bytecode` moves parsing to build time, and `--bytecode-order` lays bytecode out by a recorded run ([executables.mdx:290-400](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/executables.mdx#L290-L400)).

## Testing compiled code

- `bun test --aot` compiles the tests and everything they import, then runs the compiled code. Type errors are warnings there, not build failures ([debugging.mdx:108-148](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/debugging.mdx#L108-L148)).
- "Tests don't cover embedded files, so also run the executable itself." ([debugging.mdx:152](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/debugging.mdx#L152)).
- "Try your executable on a machine that doesn't have your source code." `__dirname` still points at the build folder, so a forgotten `--asset` works on the build machine ([compatibility.mdx:60-62](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L60-L62)).
- `bun run --aot` runs the compiler's checks, then the source with read-only built-ins ([debugging.mdx:227-229](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/debugging.mdx#L227-L229)).
- Match errors with `error.name` or `instanceof`, not `error.message` ([compatibility.mdx:396](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L396)).

## Libraries in compiled code

- zod 4 generates its hot path with `new Function`, which an executable interprets: "Call `z.config({ jitless: true })` before you create a schema" ([compatibility.mdx:315-319](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L315-L319)). In the trial, `jitless` made validation about 11% faster, and a parser written to a source file at build time made it 15x faster ([aot-trial.md](aot-trial.md#zod)).
- Tracers that patch modules as they load, like OpenTelemetry's, "Instrument nothing" ([compatibility.mdx:356](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L356)).
- `"sideEffects": false` is followed, for your own `package.json` too. `--ignore-dce-annotations` restores a package that does work on load ([compatibility.mdx:376-386](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L376-L386)).
- Library authors: an `"aot"` condition in `exports` lets `bun compile` use the typed `index.aot.ts` that `bun build --dts` writes (the post; [libraries.mdx:66](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/libraries.mdx#L66)).

## Containers

- A Linux executable needs `libc.so.6`, `libm.so.6` and the loader, so any glibc image works, including distroless `base`. `FROM scratch` fails with `exec /server: no such file or directory`. Alpine needs a musl target ([executables.mdx:270-288](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/executables.mdx#L270-L288)). `bun compile` can't cross-compile, so it has to run on the target platform ([compatibility.mdx:422](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L422)).
- The executable doesn't set `NODE_ENV`; compiled code sees `production` as a constant, but `Bun.env.NODE_ENV` and code loaded from disk read it at runtime ([executables.mdx:493](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/executables.mdx#L493), [compatibility.mdx:209-231](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L209-L231)).

## Server

- `Bun.serve` closes a connection after 10 seconds without data, including a request whose handler hasn't written a byte yet. `idleTimeout` takes up to 255 seconds; `0` disables it ([server.mdx:295-297](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/server.mdx#L295-L297)).
- It runs in production mode unless `development: true`, `--hot` or `--watch` ([error-handling.mdx:6](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/error-handling.mdx#L6)).
- `maxRequestBodySize` does not appear in the docs at the tag.

## tsconfig

Bun's recommended `compilerOptions`, which `bun init` writes ([typescript.mdx:18-55](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/typescript.mdx#L18-L55), [typescript-6.mdx:40-75](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/typescript-6.mdx#L40-L75)): `lib` and `target` `ESNext`, `module` `Preserve`, `moduleDetection` `force`, `jsx` `react-jsx`, `allowJs`, `types: ["bun"]`, `moduleResolution` `bundler`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `noEmit`, `strict`, `skipLibCheck`, `noFallthroughCasesInSwitch`, `noUncheckedIndexedAccess`, `noImplicitOverride`. `noUnusedLocals`, `noUnusedParameters` and `noPropertyAccessFromIndexSignature` are listed as off. From TypeScript 6, `types` must name `bun` explicitly ([typescript-6.mdx:10-14](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/typescript-6.mdx#L10-L14)).

## Bun's `bun` lint plugin

29 rules, all off by default, from the rule pages under [`docs/lint/rules/bun`](https://github.com/oven-sh/bun/tree/bun-v1.5.0/docs/lint/rules/bun). The reason is each page's first paragraph, shortened.

| Rule | Reason | Closest coding-kit rule |
| --- | --- | --- |
| `no-env-at-module-scope` | A read at module scope happens once, at first import, so behaviour depends on import order | `env-only-in-config` (reads only in the config module) |
| `no-side-effects-on-import` | Top-level calls run for every importer, and a bundler has to keep the file | `no-module-state` (mutable module state) |
| `no-eager-dynamic-import` | A top-level `import()` always loads the module | — |
| `no-eager-native-addon` | Loading an addon at the top level fails every importer if it's missing | — |
| `zod-prefer-lazy-schema` | Top-level Zod schemas are built at import, "With hundreds of schemas, that makes every start slower" | — |
| `no-cwd-dependent-path` | `readFileSync("config.json")` resolves against the start directory, not the file | `no-cwd-relative-read` (a read by a path that hangs on the start directory) |
| `prefer-url-for-sibling-files` | Bundlers follow `new URL("./file", import.meta.url)`, not joined strings | — |
| `no-literal-temp-dir` | `/tmp` ignores `TMPDIR` and Windows | — |
| `prefer-timeout-signal` | `AbortSignal.timeout()` aborts with `TimeoutError`, telling timeouts from cancellations | `require-fetch-deadline` (a `signal` on every `fetch`) |
| `axios-no-unbounded-requests` | axios has no default timeout | axios is refused in the picks |
| `no-unhandled-emitter-errors` | An `error` event with no listener ends the process; `try` doesn't catch it | — |
| `no-unportable-commands` | Some commands don't work the same on Windows | `no-shell-exec` (no shell strings) |
| `no-console-window-flash` | Child processes flash a console window on Windows without `windowsHide` | — |
| `no-cast-to-brand` | `raw as UserId` outside the brand's module skips its check | — |
| `fast-check-no-unseeded-random` | `Math.random()` in a property breaks fast-check's seed replay and shrinking | — |
| `consistent-directive-prefix` | Mixed `eslint-disable` and `oxlint-disable` spellings hide from searches | `disable-needs-reason` (reason on each disable) |
| `no-negative-repeat-count` | `repeat(width - label.length)` throws once the label is longer | — |
| `no-array-just-to-count` | `split("\n").length` allocates an array for one number | — |
| `prefer-builtin-sleep` | `Bun.sleep(ms)` says what a `setTimeout` promise does | — |
| `prefer-local-module` | Importing a package directly skips the project's wrapper | `import-boundaries` (configured import policies) |
| `no-redundant-catch-type`, `no-useless-spread-fallback`, `no-restricted-text`, `format`, `jsx-no-forbidden-nesting`, `react-no-latest-value-ref`, `react-no-local-render-helpers`, `react-no-namespace-hooks`, `react-prefer-updater-function` | Style, text, formatting, HTML nesting and React rules | — |
