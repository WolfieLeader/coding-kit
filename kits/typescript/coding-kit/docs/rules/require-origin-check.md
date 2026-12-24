# require-origin-check

Compare the whole origin, and ask every message where it comes from.

**Severity:** 🟠 High · **Stack:** Security, React · **Runs:** Prod only

## Why

`evil-example.com` ends with `example.com`, and `example.com.evil.net` starts with it. Anyone can register such a name. And any site that opens or frames your page can send it a message.

## ❌ Bad

```ts
const isAllowed = (origin: string) => origin.endsWith("example.com");
```

```ts
window.addEventListener("message", (event) => {
  run(event.data.command);
});
```

`*` gives the token to whichever site is in that window now.

```ts
window.parent.postMessage({ accessToken }, "*");
```

## ✅ Good

```ts
const isAllowed = (origin: string) => origin === "https://example.com" || origin.endsWith(".example.com");
```

```ts
window.addEventListener("message", (event) => {
  if (event.origin !== "https://app.example.com") return;
  run(event.data.command);
});
```

```ts
window.parent.postMessage({ accessToken }, "https://app.example.com");
```

## Details

Reports `endsWith`, `startsWith`, `includes` and `indexOf` with a site's name on something named `origin` or `referer`, and `endsWith` on a `host` or `hostname`. `host.includes("youtube.com")` passes: it mostly picks a player or a theme. So does `endsWith` with the dot in front (`.example.com`), and `startsWith` with the end behind it (`https://example.com/`). Reports a `message` listener on `window` that uses `event.data` and never reads `event.origin` or `event.source`; writing them to the console is no check. One that hands the whole event to a function passes, and so does one that only compares the data with a text of its own: then a stranger can only pick one of your own steps. Reports a token or a password in `postMessage` to `*`.
