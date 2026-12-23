# react-effect-discipline

Clean up what `useEffect` starts, list what it depends on, and don't load data in it.

**Severity:** 🟡 Medium · **Stack:** React · **Runs:** React

## Why

A listener that is never removed piles up on each visit. Without a dependency list the effect runs after every render. Data loaded in an effect has no cache and no error state, and an old answer can replace a new one.

## ❌ Bad

```tsx
useEffect(() => {
  window.addEventListener("resize", onResize);
}, []);
```

```tsx
useEffect(() => {
  setTotal(items.length);
});
```

```tsx
useEffect(() => {
  fetch(url).then((res) => res.json()).then(setUser);
}, [url]);
```

## ✅ Good

```tsx
useEffect(() => {
  window.addEventListener("resize", onResize);
  return () => window.removeEventListener("resize", onResize);
}, []);
```

```tsx
const total = items.length;
```

```tsx
const { data: user } = useQuery(userOptions(id));
```

## Details

Require a cleanup for what `useEffect` starts, refuse loading data in it, and require a dependency array where it starts something or sets state. A single late scroll or focus passes when it does nothing on a missing element (`list.current?.scrollTo()`), and so does a timer in a ref that another effect's cleanup stops.
