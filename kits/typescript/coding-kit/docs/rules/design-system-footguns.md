# design-system-footguns

Refuses Tailwind classes that go wrong on a phone, stutter, never exist, or hide where the keyboard is.

**Severity:** 🟡 Medium · **Stack:** Design system, React · **Runs:** Web App (prod)

## Why

`h-screen` is taller than what a phone shows, so the bottom of the page hides under the browser's bar. `transition-all` also animates sizes and positions, and that stutters. Tailwind reads your files as text, so a class with a value from code in it gets no CSS. And without a focus ring, someone who uses the keyboard can't see where they are.

## ❌ Bad

```tsx
const view = <div className="flex h-screen flex-col" />;
```

```tsx
const view = <main className="grid min-h-screen place-items-center" />;
```

```tsx
const view = <div className={`w-[${width}px]`} />;
```

```tsx
const view = <button className="rounded outline-none">Save</button>;
```

## ✅ Good

```tsx
const view = <div className="flex h-dvh flex-col" />;
```

```tsx
const view = <button className="transition-colors hover:bg-muted" />;
```

```tsx
const view = <button className="rounded outline-none focus-visible:ring-2">Save</button>;
```

## Details

Refuse `h-screen`, `max-h-screen` and `h-[100vh]` on what a phone shows, `min-h-screen` where the layout centers by it, and `transition-all` where one exact transition covers the change (opt-in RTL & z-index). An element that phones never show (`hidden md:flex`) passes, and so do a page under `embed`, which a frame shows, and the `max-h-screen` of a list of toasts.

- **A lost focus ring** is `outline-none`, `outline-0` or `outline-hidden` on a button, a link or another element that the Tab key reaches, with no `focus:`, `focus-visible:` or `data-[highlighted]:` style on it, and no `focus-within:` around it. A text field passes, since its caret shows the focus.
- **One option for each:** `banViewportHeight`, `banWideTransition`, `banDynamicClasses` and `banFocusRingRemoval`. Set `banViewportHeight: false` for an app that runs on desktops alone.
- `banFootgunClasses: false` turns all four off, except the ones that you set yourself, and leaves the checks below.
- `enforceLogical: true` reports `ml-4`, `float-left` and `scroll-pl-4`, which stay on the same side in Arabic or Hebrew.
- `banNumericZIndex: true` reports `z-50`. `z-0` passes, unless you set `allowZZero: false`.
