# effect-ui-security

Keep raw HTML, inline scripts, plain secrets and the DevTools out of an Effect UI page.

**Severity:** 🟠 High · **Stack:** Effect UI · **Runs:** Effect UI (prod)

## Why

Effect UI escapes text, but not what goes through `innerHTML`, `srcdoc` or an `on*` attribute. It also sends the Model to the browser, so a password in it must be `Schema.Redacted`.

## ❌ Bad

```ts
import { Html } from "effect/ui/html";

export const view = h.div.prop("innerHTML", comment);
```

```ts
import { Html } from "effect/ui/html";

export const view = h.a.attr("onclick", script);
```

```ts
import { Schema } from "effect";
import { Html } from "effect/ui/html";

const Model = Schema.Struct({ email: Schema.String, password: Schema.String });
```

## ✅ Good

```ts
import { Html } from "effect/ui/html";

export const view = h.button.on("click", () => save).children(comment);
```

```ts
import { Schema } from "effect";
import { Html } from "effect/ui/html";

const Model = Schema.Struct({ email: Schema.String, password: Schema.Redacted(Schema.String) });
```

## Details

Block `innerHTML`/`outerHTML`/`srcdoc` through `.prop`/`.props`/`.attr`/`.attrs`, inline `on*` attributes, `h.el("script" \| "style")`, a `data:text/html` address in `href` or `src`, password, token and key fields in `Schema.Struct`, `TaggedStruct`, `Class` and `TaggedClass` that are not `Schema.Redacted`, and `@effect/ui-devtools` Layers outside a development flag or a `*.dev.*` entry.

The flag has to choose the DevTools: `isDev ? DevTools.layer() : Layer.empty`, `NODE_ENV !== "production"` or `if (!import.meta.env.PROD)`. The other way round is reported.
