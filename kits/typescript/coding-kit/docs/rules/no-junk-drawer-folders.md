# no-junk-drawer-folders

Name a file after what it is about.

**Severity:** ⚪ Low · **Stack:** Architecture · **Runs:** Prod only

## Why

Nobody knows what is in `utils.ts`, so people write the same thing again. A general helper may stay in `src/utils/`. A file that uses the app's own code belongs next to that code.

## ❌ Bad

```ts
// src/utils/total.ts
import type { Invoice } from "../billing/invoice.ts";

export const total = (invoice: Invoice) => invoice.lines.length;
```

```ts
// src/billing/helpers.ts
export const round = 1;
export const format = 2;
export const parse = 3;
```

## ✅ Good

```ts
// src/billing/total.ts
import type { Invoice } from "./invoice.ts";

export const total = (invoice: Invoice) => invoice.lines.length;
```

```ts
// src/utils/chunk.ts
export const chunk = (list: string[], size: number) => list.slice(0, size);
```

## Details

Refuse a file named after no subject (`utils.ts`, `helpers.ts`, `common.ts`, `shared.ts`, `misc.ts`, or the index of such a folder) once it exports three values (types don't count), and a file in `src/utils/`, `src/helpers/` or `src/misc/` that imports the app's own code: it belongs with that code.
