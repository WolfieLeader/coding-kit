# prefer-zod-validate

Use `.validate()` when you only need yes or no.

**Severity:** ⚪ Low · **Stack:** Zod · **Runs:** Prod only

## Why

`.safeParse()` collects a list of errors that nobody reads. `.validate()` (Zod 4.6) skips that, and narrows the type.

## ❌ Bad

```ts
import { z } from "zod";

if (zUser.safeParse(input).success) {
  save(input);
}
```

```ts
import { z } from "zod";

const zScores = z.record(z.number());
```

## ✅ Good

```ts
import { z } from "zod";

if (zUser.validate(input)) {
  save(input);
}
```

```ts
import { z } from "zod";

const zScores = z.record(z.string(), z.number());
```

## Options

The examples use:

```json
{
  "disallowCompile": true
}
```

The kit sets `disallowCompile` for `cloudflare-workers` and `bun-compile`, where `z.compile()` is refused or slower.

## Details

Prefer Zod 4.6 `.validate()`/`.validateAsync()` over `.safeParse().success`, and `z.record(key, value)` with both arguments; with `disallowCompile` (on in `cloudflare-workers` and `bun-compile`), flag `z.compile()` and `import "zod/compile"`. `typescript/no-deprecated` reports `z.string().email()` and `z.nativeEnum()`.
