# require-catch-binding

Do something with an error that you catch.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Always

## Why

A dropped error is a failure that nobody hears about. A comment that says why passes, and so does a `try` that asks one question, such as "is this a URL?".

## ❌ Bad

```ts
try {
  save(order);
} catch {
  showSaved();
}
```

```ts
try {
  save(order);
} catch (error) {
  void error;
}
```

## ✅ Good

```ts
try {
  save(order);
} catch (error) {
  throw new Error("Could not save the order", { cause: error });
}
```

```ts
function parseUrl(text: string) {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}
```

## Details

Refuse a `catch` that does something and leaves the error out: one with no binding, or with only `void error`. Oxlint reports the rest, an empty block with `no-empty` and a binding that nothing reads with `no-unused-vars`. That one skips `.vue`, `.svelte` and `.astro` files, so there this rule reports it.

A comment that says why passes, and so does a `try` around one question (is this JSON, a URL, a file?) that answers no, or a `catch` that gives another answer than the `try`. `return next()` is not one: it lets everyone in when the check breaks. In an app, telling the visitor is an answer only when the text names the cause: "Invalid JSON", and not "Something went wrong".
