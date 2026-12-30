# react-no-leaked-render

Compare a number before `&&` in JSX.

**Severity:** 🟡 Medium · **Stack:** React · **Runs:** React (prod)

## Why

`0 && <List />` is `0`, and React writes that `0` on the page.

## ❌ Bad

```tsx
const view = <div>{items.length && <List />}</div>;
```

## ✅ Good

```tsx
const view = <div>{items.length > 0 ? <List /> : null}</div>;
```

```tsx
const view = <div>{isOpen && <Modal />}</div>;
```

## Details

Refuse potentially numeric `{count && <Comp />}` / `{items.length && <Comp />}` expressions that leak `0` into HTML, also further in: in a branch of `open ? … : null`, after `??` or `||`, and in what `rows.map(…)` returns. `first + last && …` passes unless one side is a number: two texts show nothing when they are empty.
