# svelte-runes

Write Svelte 5: props from `$props()`, and a computed value as `$derived`.

**Severity:** 🟡 Medium · **Stack:** Svelte & SvelteKit · **Runs:** Svelte

## Why

A component with one rune in it refuses `export let`, `$:` and `$$props`, so old syntax blocks every later change to the component. An `$effect` that copies a value into `$state` runs after the page has rendered: visitors see the old value first, and the page renders twice.

## ❌ Bad

```ts
// src/lib/Card.svelte
export let title;
```

```ts
// src/lib/Total.svelte
let count = 1;
$: double = count * 2;
```

```ts
// src/lib/Link.svelte
const attributes = { ...$$restProps };
```

```ts
// src/lib/Name.svelte
let { first, last } = $props();
let full = $state("");
$effect(() => {
  full = `${first} ${last}`;
});
```

## ✅ Good

```ts
// src/lib/Card.svelte
let { title } = $props();
```

```ts
// src/lib/Total.svelte
let count = $state(1);
const double = $derived(count * 2);
```

```ts
// src/lib/Link.svelte
let { href, ...attributes } = $props();
```

```ts
// src/lib/Name.svelte
let { first, last } = $props();
let full = $derived(`${first} ${last}`);
```

An effect that reaches outside the component stays an effect.

```ts
// src/lib/Title.svelte
let { title } = $props();
$effect(() => {
  document.title = title;
});
```

## Details

- **Old syntax:** `export let`, a `$:` statement, and `$$props`, `$$restProps` and `$$slots`, in the scripts of `.svelte` files. `export const` and `export function` still work in Svelte 5, and pass.
- **Effects:** an `$effect` whose only statement sets a `$state` variable to something made of `$state`, `$derived` and `$props` values. It passes when the value also comes from an element, a clock, a cache or any function of yours, from a field of `this`, or adds to the old value. A variable that starts as `null` or `undefined` is often an element, so it passes too. So does a new object or list for a `$state`: a page can bind to `draft.name` there, and `$derived` doesn't follow the parts. `$effect.pre` and `$effect.root` are not read. Checked in `.svelte.ts` and `.svelte.js` files too.
- A `$derived` declared with `let` can still be set, until what it comes from changes.
- Oxlint reads the scripts and not the markup, so `on:click`, `<slot>` and `{@html}` are for `svelte-check`, whose warnings name the first two.
