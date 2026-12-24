# no-style-assertions

Test what people see, not which classes it has.

**Severity:** ⚪ Low · **Stack:** Tests · **Runs:** Opt-in (UI Tests)

## Why

A new color breaks the test and nothing else. A button without a name breaks nothing in the test, and is broken for people.

## ❌ Bad

```ts
expect(button).toHaveClass("bg-primary");
```

## ✅ Good

```ts
expect(button).toHaveAccessibleName("Save");
```

## Details

Refuse asserting Tailwind classes or CSS rules in UI tests. A text is a list of classes when each word looks like one, and one of them has a value that Tailwind writes: `p-4`, `text-sm`, `bg-red-500`. So `content-type`, `self-service`, `top-rated` and the id `text-1` pass.
