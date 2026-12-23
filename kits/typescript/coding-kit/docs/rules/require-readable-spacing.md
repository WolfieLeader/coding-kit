# require-readable-spacing

Leave a blank line after the imports and around large declarations.

**Severity:** ⚪ Low · **Stack:** Core TypeScript · **Runs:** Opt-in (autofix)

## Why

Functions and classes that touch are hard to scan. Short constants and types may stay together. `oxlint --fix` writes the lines.

## ❌ Bad

```ts
import { db } from "./db.ts";
const LIMIT = 10;
```

## ✅ Good

```ts
import { db } from "./db.ts";

const LIMIT = 10;
const PAGE = 1;

function load() {
  return db.list(LIMIT, PAGE);
}
```

## Details

Require blank lines after imports and around major declarations while keeping consecutive single-line constants/types grouped (CRLF-safe).
