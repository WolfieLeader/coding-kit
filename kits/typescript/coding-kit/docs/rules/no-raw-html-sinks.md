# no-raw-html-sinks

Put text into the page as text, not as HTML.

**Severity:** 🟠 High · **Stack:** Security, React, Effect UI, Astro · **Runs:** Browser / React / Effect UI / Astro (prod)

## Why

A dynamic string that a DOM API reads as HTML can carry a script, which then runs as your page (XSS). HTML that you must render goes through DOMPurify in one module, and `override()` lifts the rule there.

## ❌ Bad

```ts
element.innerHTML = comment;
```

```ts
element.insertAdjacentHTML("beforeend", "<li>" + name + "</li>");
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
