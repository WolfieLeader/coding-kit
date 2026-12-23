# require-image-dimensions

Say how big an image is before it loads.

**Severity:** ⚪ Low · **Stack:** Design system, React · **Runs:** Web App (prod)

## Why

Without a size the page jumps when the image arrives, and people tap the wrong thing. A lazy image can't also be the most important one.

## ❌ Bad

```tsx
const photo = <img src="/a.png" alt="Shop" />;
```

```tsx
const photo = <img src="/a.png" width={320} height={180} loading="lazy" fetchPriority="high" alt="Shop" />;
```

## ✅ Good

```tsx
const photo = <img src="/a.png" width={320} height={180} alt="Shop" />;
```

```tsx
const photo = <img src="/a.png" className="aspect-video w-full" alt="Shop" />;
```

## Details

Require a size on an `<img>` that loads in the page's flow (`width`/`height`, `aspect-*`/`size-*`, or a class with its own stylesheet), and forbid `loading="lazy"` + `fetchPriority="high"`. Pictures drawn on the server for emails and previews pass, and so does an image in a box with a fixed size and `overflow-hidden`.
