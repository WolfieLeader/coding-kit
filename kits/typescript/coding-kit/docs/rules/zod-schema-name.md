# zod-schema-name

Start the name of a Zod schema with `z`.

**Severity:** ⚪ Low · **Stack:** Zod · **Runs:** Opt-in (Zod)

## Why

`zUser` is the schema, `User` is the type and `user` is a value. You see at once which one you hold.

## ❌ Bad

```ts
import { z } from "zod";

const userSchema = z.object({ id: z.string() });
```

## ✅ Good

```ts
import { z } from "zod";

const zUser = z.object({ id: z.string() });
type User = z.infer<typeof zUser>;
```

## Details

Enforce `zPascalCase` naming on Zod schema declarations. A call that returns no schema passes, such as `safeDecode`, `implement` or `z.prettifyError(error)`.
