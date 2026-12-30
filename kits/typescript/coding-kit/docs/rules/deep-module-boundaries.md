# deep-module-boundaries

Use another module only through its `index.ts`.

**Severity:** ⚪ Low · **Stack:** Architecture · **Runs:** Opt-in (Architecture)

## Why

Once other code reaches into a module's inner files, you can't change them without breaking it.

## ❌ Bad

```ts
// src/modules/orders/service.ts
import { round } from "../billing/internal/calc.ts";
```

An alias reaches the same file.

```ts
// src/modules/orders/service.ts
import { round } from "@/modules/billing/internal/calc.ts";
```

This makes every inner file public.

```ts
// src/modules/billing/index.ts
export * from "./internal/calc.ts";
```

## ✅ Good

```ts
// src/modules/orders/service.ts
import { charge } from "../billing/index.ts";
```

## Options

The examples use:

```json
{
  "roots": [
    "src/modules"
  ]
}
```

## Details

Import modules only through root entry files; block cross-module test fixtures and `export *` internals. It reads the text of an import, a `require()` or a type `import("…")`, where `@/`, `~/` and `#/` stand for a folder above a root, such as `src`. [`checkArchitecture()`](../../README.md#module-boundaries) follows each import to its file, whatever your aliases are called.

`testFolders: ["checks"]` names the folders whose files are tests and fixtures. It replaces the default, `tests` and `__tests__`.
