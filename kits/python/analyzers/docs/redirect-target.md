# redirect-target

Redirect only to a path you wrote, or to an address you checked.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

A link to our own login page with `?next=https://evil.example` ends on another site, with our name on the way in. There it asks for the password again.

## ❌ Bad

```python
from fastapi import FastAPI
from fastapi.responses import RedirectResponse

app = FastAPI()


@app.get("/login")
def login(next: str = "/") -> RedirectResponse:
    return RedirectResponse(next)
```

A slash at the start proves nothing. A browser reads `/\evil.example` as `//evil.example`, which is another site.

```python
from flask import redirect, request


def back():
    page = request.args.get("next", "/")
    if not page.startswith("/") or page.startswith("//"):
        page = "/"
    return redirect(page)
```

## ✅ Good

```python
from fastapi import FastAPI
from fastapi.responses import RedirectResponse

PAGES = {"account": "/account", "orders": "/orders"}

app = FastAPI()


@app.get("/login")
def login(next: str = "account") -> RedirectResponse:
    return RedirectResponse(PAGES.get(next, "/"))
```

```python
from urllib.parse import urljoin, urlsplit

from flask import redirect, request

SITE = "https://app.example.com/"


def back():
    page = urljoin(SITE, request.args.get("next", "/"))
    if urlsplit(page).netloc != "app.example.com":
        page = SITE
    return redirect(page)
```

## Details

A part of a request in `RedirectResponse`, in the `redirect` of Flask and Django, in `HttpResponseRedirect`, in aiohttp's `HTTPFound` and its likes, and in a `Location` header. What counts as a request, and how the rule follows it, is as in [code-from-input](code-from-input.md). Pydantic's `HttpUrl` counts too: it checks that a text is a link, and not whose.

It passes when the start is fixed: `f"https://app.example.com/{path}"` or `f"/users/{name}"`. Without the slash after the host it doesn't, because `https://app.example.com` and `.evil.example` make another site. It also passes on the lines that run only after a check: against a list, of the parsed `netloc` or `hostname`, of the start `https://app.example.com/`, or by a function such as Django's `url_has_allowed_host_and_scheme`. When that function is in the same file, the rule reads it, and one that only looks for slashes doesn't count. A pattern counts when it refuses `//evil.example`, `/\\evil.example` and `https://evil.example`, so `re.fullmatch(r"/[a-z0-9-]+", next)` does and `re.fullmatch(r"/(?:.*)", next)` doesn't. Neither does `https://[a-z]+\.com/.*`, which lets `evil.com` in. Neither does an empty `netloc`: `urlsplit("/\\evil.example").netloc` is empty too.

The `Referer` header and cookies pass, because a link can't write them.
