# no-redacted-value

Open a `Redacted` secret only in the file that sends it.

**Severity:** 🟡 Medium · **Stack:** Effect · **Runs:** Opt-in (Effect)

## Why

`Redacted` keeps a secret out of logs until someone opens it. With one place that may, you know where to look.

## ❌ Bad

```ts
// src/billing/charge.ts
import { Redacted } from "effect";

const key = Redacted.value(apiKey);
```

## ✅ Good

```ts
// src/adapters/stripe.ts
import { Redacted } from "effect";

const headers = { authorization: `Bearer ${Redacted.value(apiKey)}` };
```

```ts
// src/billing/charge.ts
import { Redacted } from "effect";

const key = Redacted.make(raw);
```

## Options

The examples use:

```json
{
  "allowPaths": [
    "src/adapters"
  ]
}
```

## Details

Restrict `Redacted.value()` / `makeEquivalence()` to configured `allowPaths` adapters.

`revealMethods: ["open"]` replaces the methods that show a secret, `value` and `makeEquivalence`.
