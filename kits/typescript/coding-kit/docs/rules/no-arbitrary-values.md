# no-arbitrary-values

Use the theme's sizes, not numbers in square brackets.

**Severity:** ⚪ Low · **Stack:** Design system, React · **Runs:** Opt-in (Design System)

## Why

`w-[347px]` is a size that nobody else uses, so things don't line up. A CSS variable passes.

## ❌ Bad

```tsx
const panel = <div className="w-[347px]" />;
```

## ✅ Good

```tsx
const panel = <div className="w-80" />;
```

```tsx
const panel = <div className="w-[var(--sidebar-width)]" />;
```

## Details

Refuse arbitrary Tailwind bracket values (`w-[347px]`) while permitting `var(--*)`/`--spacing()`.

`transition-[width,height]` lists names, and no scale has those. With `allowKeywordProperties: true` a value of names alone passes, `grid-cols-[auto_1fr]` included. Don't write `transition-all` instead: it animates every property that changes.
