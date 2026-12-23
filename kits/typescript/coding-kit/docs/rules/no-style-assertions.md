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

Refuse asserting Tailwind classes or CSS rules in UI tests.
