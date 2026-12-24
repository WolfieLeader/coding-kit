# no-unguarded-throwing-builtin

Catch the error of a built-in that throws on bad input.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Prod only

## Why

`JSON.parse`, `decodeURIComponent`, `atob` and `BigInt` throw when the text is malformed, so any client can turn a request into a 500.

## ❌ Bad

```ts
const name = decodeURIComponent(req.query.name);
```

```ts
const data = JSON.parse(await req.text());
```

## ✅ Good

```ts
try {
  return zOrder.parse(JSON.parse(await req.text()));
} catch (error) {
  throw new BadRequest("Not a valid order", { cause: error });
}
```

```ts
const data = Effect.try({
  try: () => JSON.parse(raw),
  catch: (cause) => new ParseError({ cause }),
});
```

## Details

Require `try/catch` or `Effect.try*` around `JSON.parse`, `decodeURIComponent`, `atob` and `BigInt` on text from a request or `localStorage`. It passes when every call of a private function sits in a `try`, when a signature over the text was checked first, and for `BigInt` when a regex allowed only digits.
