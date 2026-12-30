# no-zoom-lock

Let people zoom.

**Severity:** 🟡 Medium · **Stack:** React, Next.js · **Runs:** React, Browser, Web App, Astro, Effect UI

## Why

Someone who sees badly needs it, and WCAG 1.4.4 asks for it.

## ❌ Bad

```tsx
const meta = <meta name="viewport" content="width=device-width, user-scalable=no" />;
```

Next.js

```ts
export const viewport = { width: "device-width", initialScale: 1, maximumScale: 1 };
```

## ✅ Good

```tsx
const meta = <meta name="viewport" content="width=device-width, initial-scale=1" />;
```

## Details

Refuse a viewport that disables pinch-to-zoom: in a meta tag, in a text, and in the `viewport` or `generateViewport` that a Next.js file exports, also with `export { viewport }` or a `const` that they use (`maximumScale` below 2, `userScalable` of `false` or `"no"`). WCAG asks for zooming to 200%, so `maximum-scale=1.5` stops people too.

It runs wherever a page is drawn: React, Vue, Svelte, Effect UI, Astro, and plain browser code.
