# no-json-parse-cast

Check JSON from outside before you give it a type.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Prod only

## Why

A cast checks nothing. A missing field shows up later, far away, as `undefined`.

## ❌ Bad

```ts
const user = JSON.parse(input) as unknown as User;
```

```ts
// src/User.vue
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

In a TypeScript file, refuse the double cast `JSON.parse(...) as unknown as T`: it goes around the compiler on purpose, and no comment can allow it here. `typescript/no-unsafe-type-assertion` reports a plain `as T`, and `typescript/no-unsafe-assignment` and `no-unsafe-return` report a declared type. None of them reads a `.vue`, `.svelte` or `.astro` file, so there this rule reports all of them.

It counts text from outside the program (a request, a file, `localStorage`, a response) that nothing checks. `unknown` and `Record<string, unknown>` pass, since the code still has to look, and so does `Partial<T>` on text that no request sent. A cast passes when the next statement checks each field that it takes, and when a signature over the text was checked first. ``JSON.parse(`"${raw}"`) as string`` passes: a text in quotes is a text.

`JSON.parse` gives `any`, so `const order: Order = JSON.parse(text)` and `return JSON.parse(text)` from a function that declares its result are as unchecked as a cast. In a component, the rule reports these only for text that a request sent, because programs often declare the type of their own files this way.
