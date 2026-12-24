# A shared cache never keeps one visitor's answer

A cache in front of the server looks at the address alone. With `Cache-Control: public`, the next visitor gets the first one's page.

Checked by `no-public-cache-with-cookie` (TypeScript) and `sharedcache` (Go).

> **No Blood case:** its kit has no rule to compare yet.

## Bad: an answer from the session is public

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const app = new Hono().get("/me", async (c) => {
  const name = await nameOf(getCookie(c, "session"));
  c.header("cache-control", "public, max-age=300"); // bad
  return c.json({ name });
});
```

```go
package me

import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=300") // bad
	w.Header().Set("X-User", session.Value)
}
```

## Good: it is private

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const app = new Hono().get("/me", async (c) => {
  const name = await nameOf(getCookie(c, "session"));
  c.header("cache-control", "private, no-store");
  return c.json({ name });
});
```

```go
package me

import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-User", session.Value)
}
```

## Look-alike: the same file for everyone

```ts
import { Hono } from "hono";

export const app = new Hono().get("/logo.svg", (c) => {
  c.header("cache-control", "public, max-age=31536000, immutable");
  return c.body("<svg/>");
});
```

```go
package me

import "net/http"

func logo(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.WriteHeader(http.StatusNoContent)
}
```
