# A session cookie is out of reach

Without `HttpOnly` a script on the page reads the session, without `Secure` the network does, and with `SameSite=None` any other site can send it.

Checked by `require-secure-cookie-flags` (TypeScript), `G124` (Go), `session-cookie` (Python), `cookie-flags` (Blood) and `session-cookie` (Rust).

## Bad: every protection is off

```ts
import { Hono } from "hono";
import { setCookie } from "hono/cookie";

export const app = new Hono().post("/login", (c) => {
  setCookie(c, "session", crypto.randomUUID(), { httpOnly: false, secure: false, sameSite: "None" }); // bad
  return c.body(null, 204);
});
```

```go
package login

import "net/http"

func login(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{Name: "session", Value: token, SameSite: http.SameSiteNoneMode}) // bad
}
```

```py
from fastapi import Response


def login(response: Response, token: str) -> None:
    response.set_cookie("session", token, httponly=False, secure=False, samesite="none")  # bad
```

```blood
namespace app

pub fn login(token: str) -> Option<str> {
    http.Cookie.format("session", token, http.CookieOptions { http_only: false, secure: false, same_site: .None }) // bad
}
```

```rs
use axum_extra::extract::cookie::{Cookie, SameSite};

pub fn login(token: String) -> Cookie<'static> {
    Cookie::build(("session", token)).http_only(false).secure(false).same_site(SameSite::None).build() // bad
}
```

## Bad: a script can read the session

```ts
import { Hono } from "hono";
import { setCookie } from "hono/cookie";

export const app = new Hono().post("/login", (c) => {
  setCookie(c, "session", crypto.randomUUID(), { httpOnly: false, secure: true, sameSite: "Lax" }); // bad
  return c.body(null, 204);
});
```

```go
package login

import "net/http"

func login(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{Name: "session", Value: token, Secure: true, SameSite: http.SameSiteLaxMode}) // bad
}
```

```py
from fastapi import Response


def login(response: Response, token: str) -> None:
    response.set_cookie("session", token, secure=True, samesite="lax")  # bad
```

```blood
namespace app

pub fn login(token: str) -> Option<str> {
    http.Cookie.format("session", token, http.CookieOptions { http_only: false }) // bad
}
```

```rs
use axum_extra::extract::cookie::{Cookie, SameSite};

pub fn login(token: String) -> Cookie<'static> {
    Cookie::build(("session", token)).secure(true).same_site(SameSite::Lax).build() // bad
}
```

## Good: all three are on

```ts
import { Hono } from "hono";
import { setCookie } from "hono/cookie";

export const app = new Hono().post("/login", (c) => {
  setCookie(c, "session", crypto.randomUUID(), { httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  return c.body(null, 204);
});
```

```go
package login

import "net/http"

func login(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name: "session", Value: token, Path: "/",
		HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode,
	})
}
```

```py
from fastapi import Response


def login(response: Response, token: str) -> None:
    response.set_cookie("session", token, httponly=True, secure=True, samesite="lax")
```

```blood
namespace app

pub fn login(token: str) -> Option<str> {
    http.Cookie.format("session", token, http.CookieOptions {})
}
```

```rs
use axum_extra::extract::cookie::{Cookie, SameSite};

pub fn login(token: String) -> Cookie<'static> {
    Cookie::build(("session", token))
        .path("/")
        .http_only(true)
        .secure(true)
        .same_site(SameSite::Lax)
        .build()
}
```

## Look-alike: a cookie that is taken away

```ts
import { Hono } from "hono";
import { deleteCookie } from "hono/cookie";

export const app = new Hono().post("/logout", (c) => {
  deleteCookie(c, "session", { path: "/", secure: true });
  return c.body(null, 204);
});
```

```go
package login

import "net/http"

func logout(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: "session", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode,
	})
}
```

```py
from fastapi import Response


def logout(response: Response) -> None:
    response.set_cookie("session", "", max_age=0)
```

```blood
namespace app

pub fn logout() -> Option<str> {
    http.Cookie.format("session", "", http.CookieOptions { max_age: .Some(0) })
}
```

```rs
use axum_extra::extract::cookie::Cookie;

pub fn logout() -> Cookie<'static> {
    Cookie::build(("session", "")).path("/").removal().build()
}
```
