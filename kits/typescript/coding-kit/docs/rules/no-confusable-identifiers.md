# no-confusable-identifiers

Refuses a name that mixes alphabets to look like another name.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

A Cyrillic `а` looks the same as a Latin `a`, so two different variables read as one. Below, `<U+0430>` stands for the Cyrillic letter. A name in one alphabet passes.

## ❌ Bad

```ts
const p<U+0430>ssword = "x";
```

## ✅ Good

```ts
const password = "x";
```

```ts
const приветствие = "hello";
```

## Details

Refuse mixed-script Latin/Cyrillic/Greek homoglyph identifiers.
