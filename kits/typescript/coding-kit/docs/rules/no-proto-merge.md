# no-proto-merge

Don't copy the key `__proto__` in a deep merge.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Prod only

## Why

`JSON.parse` keeps a key `__proto__`. A deep merge that goes down into it lands on the prototype that all objects share. Then `{ "__proto__": { "isAdmin": true } }` makes every user of the program an admin.

## ❌ Bad

```ts
function merge(target, source) {
  for (const key of Object.keys(source)) {
    if (isObject(source[key])) merge(target[key], source[key]);
    else target[key] = source[key];
  }
}
```

## ✅ Good

```ts
function merge(target, source) {
  for (const key of Object.keys(source)) {
    if (key === "__proto__" || key === "constructor") continue;
    if (isObject(source[key])) merge(target[key], source[key]);
    else target[key] = source[key];
  }
}
```

```ts
const settings = { ...defaults, ...body };
```

## Details

Reports a function that calls itself and writes `target[key]` for each key of another object, unless it names `__proto__` or asks `Object.hasOwn(target, key)` first. The same question about the source doesn't help, because `JSON.parse` makes `__proto__` an own key there. A copy one level deep, such as a spread, passes.
