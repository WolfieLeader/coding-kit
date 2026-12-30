# no-dynamic-regexp

Don't let any text become a regular expression.

**Severity:** 🟠 High · **Stack:** Core TypeScript · **Runs:** Prod only

## Why

A text from outside can match things you didn't mean, or be slow enough to stop the server (ReDoS).

## ❌ Bad

```ts
const pattern = new RegExp("^" + input);
```

`search`, `match` and `matchAll` turn a string into a pattern too.

```ts
export const find = (text: string, query: string) => text.search(`^${query}`);
```

A loop that makes the same pattern compiles it again on each round.

```ts
for (const line of lines) if (new RegExp("^\\d+$").test(line)) count += 1;
```

## ✅ Good

```ts
const pattern = new RegExp("^" + RegExp.escape(input));
```

```ts
const pattern = /^[a-z]+$/i;
```

## Details

Refuse a `new RegExp(...)`, or a string pattern for `match`, `matchAll` or `search`, that any text can get into. `RegExp.escape()`, a constant, a type that lists the allowed texts and a text checked against a list first pass. `Reflect.construct(RegExp, …)` and `const R = RegExp` count too. In a loop, refuse one whose text is written in the code: it can move above the loop. One with `g` or `y` passes, because it remembers where it stopped.
