# session-cookie

Set `httponly`, `secure` and `samesite` on a cookie that signs someone in.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

Without `HttpOnly` a script on the page can read the session. Without `Secure` it travels over plain HTTP, and without `SameSite` other sites can send it along with their requests.

## ❌ Bad

```python
from fastapi import Response


def login(response: Response, token: str) -> None:
    response.set_cookie("session", token, httponly=True)
```

## ✅ Good

```python
from fastapi import Response


def login(response: Response, token: str) -> None:
    response.set_cookie("session", token, httponly=True, secure=True, samesite="lax")
```

```python
from fastapi import Response


def theme(response: Response, name: str) -> None:
    response.set_cookie("theme", name)
```

## Details

`set_cookie` without `httponly=True` or `secure=True`, when the cookie's name signs someone in: `session`, `sid`, `auth`, `jwt`, `access_token`, `remember_me`. The name can be a text, a constant of the file, or the name of a variable. A `Set-Cookie` header that is written as a text is read the same way. `samesite` may be missing with Starlette and FastAPI, whose default is `lax`. Flask, Django and aiohttp send none, so there it is reported.

It passes when a flag is worked out (`secure=not DEBUG`), and with `samesite="none"` beside `secure=True`, which a page in another site's frame needs. So do a cookie that is taken away (`max_age=0`, an empty value), a CSRF token, which a page has to read, a name that only says something about a sign-in, such as `last_login_method`, and options that the rule can't see: `**settings.cookie`. A dict of the same file is read.
