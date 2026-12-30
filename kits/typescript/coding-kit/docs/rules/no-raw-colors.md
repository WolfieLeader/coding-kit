# no-raw-colors

Use the theme's color names, not colors.

**Severity:** ⚪ Low · **Stack:** Design system, React · **Runs:** Opt-in (Design System)

## Why

`bg-red-500` stays the same in dark mode and after a rebrand. `bg-danger` follows the theme.

## ❌ Bad

```tsx
const alert = <div className="bg-red-500" />;
```

```tsx
const alert = <div className="bg-[#ff00aa]" />;
```

## ✅ Good

```tsx
const alert = <div className="bg-danger text-danger-foreground" />;
```

## Details

Refuse raw Tailwind palette colors, and every other color that is written out: `[#ff00aa]`, `[red]`, `[rgb(…)]`, `[hwb(…)]`, and a `color-mix(…)` or `light-dark(…)` with one of those in it. One that mixes theme tokens alone passes, such as `bg-[color-mix(in_oklab,var(--primary)_10%,transparent)]`. Classes in a `const` of the same file are read too.

`allowWhiteBlack: true` lets `white` and `black` pass, and `allowTokens` lists classes that pass everywhere. `allow` lets one file keep one class, and asks why: `{ "file": "src/brand.tsx", "value": "bg-red-500", "reason": "The brand page shows the palette itself" }`.
