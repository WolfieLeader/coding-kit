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

```ts
socket.onmessage = (event) => run(JSON.parse(event.data));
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

Require `try/catch` or `Effect.try*` around `JSON.parse`, `decodeURIComponent`, `atob` and `BigInt` on text from outside: a request, `localStorage`, `sessionStorage`, or a message of a socket, a window or a worker (`socket.on("message", …)` and `.once`, `addEventListener("message", …)`, `onmessage`, a parameter typed `MessageEvent`). It passes when every call of a private function sits in a `try`, when a signature over the text was checked first, and for `BigInt` when a regex allowed only digits.

It says nothing about text whose source the file doesn't show to be outside, such as a `raw: string` parameter, a database column, a file or an environment variable. On public code nearly all of those are the program's own text, or a place where a crash with a clear error is right.

It skips the files of a `scripts/` folder, which someone runs by hand and reads the error of. `src/scripts/` and `app/scripts/` are checked: they hold code that a browser or a server runs.
