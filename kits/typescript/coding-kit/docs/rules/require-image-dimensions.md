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
const photo = <img src="/a.png" className={isWide ? "w-40" : "h-10"} alt="Shop" />;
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

Require a size on an `<img>` that loads in the page's flow, and forbid `loading="lazy"` + `fetchPriority="high"`.

- **A size is** `width` and `height`, also in `style`, `aspect-*`, `size-*`, or `w-*` with `h-*`. Every branch of a condition needs one.
- **These pass without one:** a name from a stylesheet or a CSS Module, on the image or on the box around it, a `data:` address, an image out of the page's flow, and a box with a fixed size and `overflow-hidden`.
- **A height is enough** where nothing stands beside the image: `<a href="/"><img className="h-8" … /></a>`.
- **`h-full` and `max-h-full`** count in a box that has a height.
- **Pictures drawn on the server** for emails and previews pass.
