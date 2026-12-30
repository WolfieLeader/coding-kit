# shared-cache

Don't let a shared cache keep an answer that was made for one visitor.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

A cache in front of your server looks at the address alone. With `Cache-Control: public` on `/me`, the first visitor's page is kept, and the next one gets it: name, mail address and all.

## ❌ Bad

```python
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response, users) -> dict[str, str]:
    user = await users.find(request.cookies["session"])
    response.headers["Cache-Control"] = "public, max-age=300"
    return {"name": user.name}
```

## ✅ Good

```python
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response, users) -> dict[str, str]:
    user = await users.find(request.cookies["session"])
    response.headers["Cache-Control"] = "private, no-store"
    return {"name": user.name}
```

```python
from fastapi import FastAPI, Response

app = FastAPI()


@app.get("/prices")
async def prices(response: Response) -> dict[str, int]:
    response.headers["Cache-Control"] = "public, max-age=300"
    return {"coffee": 12}
```

## Details

`Cache-Control` with `public` or `s-maxage`, or the header of one cache (`CDN-Cache-Control`, `Cloudflare-CDN-Cache-Control`, `Surrogate-Control`) with one of those or `max-age`, in a function that knows who the visitor is. It reads a cookie, the session, `request.user`, the `Authorization` header, or a header that a proxy sets: `X-Forwarded-Host`, `X-Forwarded-Proto` or `X-Forwarded-Scheme` (not in the test of an `if`, as in `if scheme == "http": return redirect(...)`), takes a parameter such as `Depends(current_user)` or `user: CurrentUser`, or sets a cookie.

It passes when `Vary` names the visitor (`Cookie`, `Authorization`, one of the headers above or `*`; `Accept-Encoding` doesn't tell visitors apart), when the header is set in one branch only or after everyone who is signed in has left, and when a later line makes the answer `private`. `s-maxage=0` keeps nothing. The rule doesn't see a visitor who is read in another function, `response.cache_control.public = True` of Flask, or Django's `@cache_control(public=True)`.
