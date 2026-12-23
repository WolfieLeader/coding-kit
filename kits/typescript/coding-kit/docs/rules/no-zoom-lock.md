# no-zoom-lock

Let people zoom.

**Severity:** 🟡 Medium · **Stack:** React, Next.js · **Runs:** React

## Why

Someone who sees badly needs it, and WCAG 1.4.4 asks for it.

## ❌ Bad

```tsx
const meta = <meta name="viewport" content="width=device-width, user-scalable=no" />;
```

Next.js

```ts
export const viewport = "width=device-width, initial-scale=1, maximum-scale=1";
```

## ✅ Good

```tsx
const meta = <meta name="viewport" content="width=device-width, initial-scale=1" />;
```

## Details

Refuse viewport meta tags that disable pinch-to-zoom.
