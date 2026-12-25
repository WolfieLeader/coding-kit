# no-arbitrary-values

Use the theme's sizes, not numbers in square brackets.

**Severity:** ⚪ Low · **Stack:** Design system, React · **Runs:** Opt-in (Design System)

## Why

`w-[347px]` is a size that nobody else uses, so things don't line up. A CSS variable passes.

## ❌ Bad

```tsx
const panel = <div className="w-[347px]" />;
```

```tsx
const box = "rounded p-[13px]";
const panel = <div className={box} />;
```

```tsx
const panel = <div className="[--gap:13px]" />;
```

## ✅ Good

```tsx
const panel = <div className="w-80" />;
```

```tsx
const panel = <div className="w-[var(--sidebar-width)]" />;
```

## Details

Refuse arbitrary Tailwind bracket values (`w-[347px]`) while permitting `var(--*)`/`--spacing()`. Classes in a `const` of the same file are read where a `className` or `cn()` uses them, and reported once, at the `const`.

A custom property is reported for a size in `px`, `rem` or `em` that isn't zero: `[--gap:13px]`. Any other value passes, such as `[--columns:3]`, `[--angle:45deg]` and `[--gap:--spacing(3)]`.

`transition-[width,height]` lists names, and no scale has those. With `allowKeywordProperties: true` a value of names alone passes, `grid-cols-[auto_1fr]` included. Don't write `transition-all` instead: it animates every property that changes.
