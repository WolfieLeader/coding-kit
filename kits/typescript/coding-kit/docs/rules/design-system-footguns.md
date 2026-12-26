# design-system-footguns

Refuses two Tailwind classes that go wrong on a phone or stutter.

**Severity:** 🟡 Medium · **Stack:** Design system, React · **Runs:** Web App (prod)

## Why

`h-screen` is taller than what a phone shows, so the bottom of the page hides under the browser's bar. `transition-all` also animates sizes and positions, and that stutters.

## ❌ Bad

```tsx
const view = <div className="flex h-screen flex-col" />;
```

```tsx
const view = <main className="grid min-h-screen place-items-center" />;
```

## ✅ Good

```tsx
const view = <div className="flex h-dvh flex-col" />;
```

```tsx
const view = <button className="transition-colors hover:bg-muted" />;
```

## Details

Refuse `h-screen` and `max-h-screen` on what a phone shows, `min-h-screen` where the layout centers by it, and `transition-all` where one exact transition covers the change (opt-in RTL & z-index). An element that phones never show (`hidden md:flex`) passes, and so do a page under `embed`, which a frame shows, and the `max-h-screen` of a list of toasts.

- `banFootgunClasses: false` turns the classes above off, and leaves the checks that you turn on yourself.
- `banNumericZIndex: true` reports `z-50`. `z-0` passes, unless you set `allowZZero: false`.
