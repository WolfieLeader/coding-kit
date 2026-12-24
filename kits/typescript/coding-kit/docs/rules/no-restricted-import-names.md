# no-restricted-import-names

Refuses some of a module's exports, and leaves the rest.

**Severity:** ⚪ Low · **Stack:** Architecture, React, Effect · **Runs:** Auto (via the stack)

## Why

React 19 passes `ref` as a normal prop, so `forwardRef` is no longer needed. The stack you pick sets the list.

## ❌ Bad

```tsx
import { forwardRef } from "react";
```

## ✅ Good

```tsx
import * as React from "react";

const Field = ({ ref, ...props }: React.ComponentProps<"input">) => <input ref={ref} {...props} />;
```

## Options

The examples use:

```json
{
  "paths": [
    {
      "name": "react",
      "importNames": [
        "forwardRef"
      ],
      "message": "Pass ref as a prop."
    }
  ]
}
```

## Details

Ban some of a module's exports (`forwardRef` and `createElement` from `react`, Effect's `Schema` under `schema: "zod"`) where they are read: a named import or re-export, or a member of a namespace or default import, `import()` or `require()`. Oxlint's `importNames` would also reject every `import * as React from "react"`.
