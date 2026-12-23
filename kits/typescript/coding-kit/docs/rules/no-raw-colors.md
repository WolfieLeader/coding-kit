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

Refuse raw Tailwind palette colors and hex/rgb/hsl/oklch values in favor of semantic tokens.
