# no-static-element-id

Make an `id` with `useId()` where the page can hold the element twice.

**Severity:** 🟡 Medium · **Stack:** React · **Runs:** React (prod)

## Why

An `id` belongs to one element. When an icon is on the page twice, `url(#mask)` and `htmlFor` both lead to the first copy.

## ❌ Bad

```tsx
const icon = <clipPath id="mask" />;
```

```tsx
const list = rows.map((row) => <li key={row.id} id="row">{row.name}</li>);
```

## ✅ Good

```tsx
function Icon() {
  const id = useId();
  return <clipPath id={id} />;
}
```

## Details

Refuse a fixed `id` that the page is sure to hold twice: on an SVG `clipPath`, `mask` or gradient in an icon, a logo, a badge, a spinner or an avatar (by the name of the file or the component), which every copy repeats, and on an element made in a loop, in `.map()` or in `Array.from()`, also inside another function there. A component starts anew, and so does an event handler. Use React `useId()`.
