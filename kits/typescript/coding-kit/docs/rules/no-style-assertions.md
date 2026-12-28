# no-style-assertions

Test what people see, not which classes it has.

**Severity:** ⚪ Low · **Stack:** Tests · **Runs:** Opt-in (UI Tests)

## Why

A new color breaks the test and nothing else. A button without a name breaks nothing in the test, and is broken for people.

## ❌ Bad

```ts
expect(button).toHaveClass("bg-primary");
```

```ts
assert(html.includes("bg-red-500"));
```

```ts
expect(html.match(/min-h-14/)).not.toBeNull();
```

## ✅ Good

```ts
expect(button).toHaveAccessibleName("Save");
```

## Details

Refuse asserting Tailwind classes or CSS rules in UI tests. A text is a list of classes when each word looks like one, and one of them has a value that Tailwind writes: `p-4`, `text-sm`, `bg-red-500`. So `content-type`, `self-service`, `top-rated` and the id `text-1` pass.

The rule reads `toContain`, `toMatch` and `toHaveClass`, `assert.match(html, /p-4/)` and `assert.include(html, "p-4")`, and `.includes()`, `.match()` and `.matchAll()` whose answer goes into an `expect` or an `assert`, also by a name: `const isRed = html.includes("bg-red-500"); assert(isRed)`. In a pattern it looks past what stands around the classes: `/class="[^"]*w-full/`. Code that only asks, `if (html.includes("p-4"))`, passes.

A selector of a stylesheet counts too, `.card:hover` and `.sheet[data-closing]`. A CSS variable passes, `--brand: #fff;`, because it is a value that the program hands to the stylesheet. An attribute by itself passes too: `data-state="open"` is what the program says about its state.
