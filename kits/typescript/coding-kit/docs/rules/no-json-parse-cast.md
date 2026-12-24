# no-json-parse-cast

Check JSON from outside before you give it a type.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Prod only

## Why

`as User` checks nothing. A missing field shows up later, far away, as `undefined`.

## ❌ Bad

```ts
const user = JSON.parse(input) as User;
```

## ✅ Good

```ts
const user = zUser.parse(JSON.parse(input));
```

```ts
const raw = JSON.parse(input) as unknown;
```

## Details

Refuse `JSON.parse(...) as T` on text from outside the program (a request, a file, `localStorage`, a response) with no check. `unknown` and `Record<string, unknown>` pass, since the code still has to look, and so does `Partial<T>` on text that no request sent. A cast passes when the next statement checks each field that it takes, and when a signature over the text was checked first. ``JSON.parse(`"${raw}"`) as string`` passes: a text in quotes is a text.
