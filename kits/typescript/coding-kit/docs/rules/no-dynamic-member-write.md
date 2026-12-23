# no-dynamic-member-write

Don't write to a property that the caller names.

**Severity:** 🟠 High · **Stack:** React · **Runs:** Browser / React (prod)

## Why

The name can be `innerHTML` or `__proto__`, and then the write runs a script or changes every object.

## ❌ Bad

```ts
element[name] = value;
```

## ✅ Good

```ts
element.title = value;
```

```ts
const settings = new Map<string, string>();
settings.set(name, value);
```

## Details

Refuse `obj[key] = val` outside allowlisted DOM modules when a caller can pick `key`; on a plain table (`{}`, `Record<string, T>`), only when it comes from a request. A key of the object itself passes: `for (const key of Object.keys(texts)) texts[key] = "";`.
