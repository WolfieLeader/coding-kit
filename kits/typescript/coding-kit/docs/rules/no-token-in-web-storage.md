# no-token-in-web-storage

Keep a sign-in token in a cookie that scripts can't read.

**Severity:** 🟡 Medium · **Stack:** Security, React · **Runs:** Prod only

## Why

Every script on the page can read `localStorage` and `sessionStorage`, also one from a hacked package or an advertisement. It sends the token away, and someone else is signed in as your user.

## ❌ Bad

```ts
localStorage.setItem("access_token", session.token);
```

```ts
window.sessionStorage.auth = JSON.stringify({ user, refreshToken });
```

## ✅ Good

```ts
setCookie(c, "session", token, { httpOnly: true, secure: true, sameSite: "Lax" });
```

```ts
localStorage.setItem("theme", theme);
```

## Details

Reports `setItem` and a written property of `localStorage` or `sessionStorage`, when the key or the value is named like a token, a password or a key, also inside `JSON.stringify({ … })`, and after `trim()`, `btoa()` or `encodeURIComponent()`. It also finds `const { setItem } = localStorage`. A text that is written in the code passes, and so does what only describes a token (`{ selectedToken: token.symbol }`).
