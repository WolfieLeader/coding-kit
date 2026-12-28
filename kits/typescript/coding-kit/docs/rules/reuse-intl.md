# reuse-intl

Make an `Intl` formatter once, and use it for every value.

**Severity:** ⚪ Low · **Stack:** Core TypeScript · **Runs:** Opt-in (prod)

## Why

`new Intl.NumberFormat()` loads the rules of a language, which takes far longer than formatting a number. In a list, a table or a chart it happens again for each row, and `toLocaleString()` hides the same work.

## ❌ Bad

```ts
export const price = (total: number) => new Intl.NumberFormat("en", { style: "currency", currency: "EUR" }).format(total);
```

```ts
const { DateTimeFormat } = Intl;

export function day(at: Date) {
  return new DateTimeFormat("en").format(at);
}
```

```ts
export const count = (total: number) => total.toLocaleString();
```

## ✅ Good

```ts
const euros = new Intl.NumberFormat("en", { style: "currency", currency: "EUR" });

export const price = (total: number) => euros.format(total);
```

```ts
// src/formatters.ts
const byLocale = new Map<string, Intl.NumberFormat>();

export function numbers(locale: string) {
  const known = byLocale.get(locale) ?? new Intl.NumberFormat(locale);
  byLocale.set(locale, known);
  return known;
}
```

## Options

The examples use:

```json
{
  "formatterModules": ["src/formatters.ts"]
}
```

## Details

Refuse `Intl.DateTimeFormat`, `Intl.NumberFormat` and `Intl.Segmenter` made inside a function, with or without `new`, also through `globalThis.Intl` and `const { NumberFormat } = Intl`. At the top of a file they pass. `toLocaleString()`, `toLocaleDateString()` and `toLocaleTimeString()` are reported everywhere, since nothing can keep their formatter.

`formatterModules` names the files, folders or globs that keep a formatter per locale or time zone. There, one that is made with a value the function got passes, `new Intl.NumberFormat(locale)`, and `new Intl.NumberFormat("en")` is still reported.
