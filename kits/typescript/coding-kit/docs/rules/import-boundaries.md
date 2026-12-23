# import-boundaries

Keeps an import out of the folders where it doesn't belong.

**Severity:** 🟡 Medium · **Stack:** Architecture · **Runs:** Auto (via helpers)

## Why

When only `core/` may talk to the database, you know where to look, and you can change it. You don't write these options by hand: `domainPurity()`, `coreOnlyImports()` and `boundaries()` do.

## ❌ Bad

```ts
// src/web/page.tsx
import { Pool } from "pg";
```

## ✅ Good

```ts
// src/web/page.tsx
import { listUsers } from "../core/users.ts";
```

```ts
// src/core/users.ts
import { Pool } from "pg";
```

## Options

The examples use:

```json
{
  "policies": [
    {
      "files": [
        "**/src/web/**"
      ],
      "patterns": [
        {
          "regex": "^pg$",
          "message": "Import pg only inside core/."
        }
      ]
    }
  ]
}
```

## Details

Enforce additive import restrictions from `domainPurity()`, `coreOnlyImports()`, and `boundaries()` without clobbering `eslint/no-restricted-imports`.
