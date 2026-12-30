# no-raw-html-sinks

Put text into the page as text, not as HTML.

**Severity:** 🟠 High · **Stack:** Security, React, Effect UI, Astro, Vue & Nuxt, Svelte & SvelteKit · **Runs:** Browser, React, Effect UI, Astro, Vue, Nuxt, Svelte, SvelteKit (prod)

## Why

A dynamic string that a DOM API reads as HTML can carry a script, which then runs as your page (XSS). HTML that you must render goes through DOMPurify in one module, and `override()` lifts the rule there.

## ❌ Bad

```ts
element.innerHTML = comment;
```

```ts
element.insertAdjacentHTML("beforeend", "<li>" + name + "</li>");
```

```ts
import { h } from "vue";

const note = h("p", { innerHTML: comment });
```

```ts
import { createRawSnippet } from "svelte";

const note = createRawSnippet((text) => ({ render: () => `<p>${text()}</p>` }));
```

## ✅ Good

```ts
element.textContent = comment;
```

```ts
const item = document.createElement("li");
item.textContent = name;
element.append(item);
```

## Details

Refuse a dynamic string in a DOM API that parses HTML: `innerHTML`, `outerHTML` and `srcdoc` (also through `setAttribute`), `insertAdjacentHTML`, `document.write`/`writeln`, `createContextualFragment`, `setHTMLUnsafe` and `parseHTMLUnsafe`. Static strings, `textContent`, the Sanitizer API's `setHTML`, a `<template>` that the code only reads, and a frame whose `sandbox` allows no scripts pass; the one module that renders HTML through DOMPurify lifts it with `override()`, as with `react/no-danger`.

It also reads `innerHTML` and `srcdoc` in the properties of Vue's `h()` and `createVNode()`, on an element in Vue's JSX (`<p innerHTML={text} />`), and each value that the `render` of Svelte's `createRawSnippet` returns. A number that `Intl.NumberFormat` wrote there passes. A file of JSX counts as Vue's when it imports `vue` or calls `defineComponent`. Oxlint sees no template, so `v-html` and `{@html}` need a reviewer, or ESLint with the parser of that framework.
