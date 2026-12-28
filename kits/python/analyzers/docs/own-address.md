# own-address

Take the address of your site from the settings, not from the request.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

Whoever sends a request also writes its `Host` header. A stranger asks for a new password for someone else and sends `Host: evil.example`. The mail then links to `https://evil.example/reset?token=…`, and one click hands over the account.

## ❌ Bad

```python
from fastapi import Request


async def forgot(request: Request, token: str, mail) -> None:
    host = request.headers["host"]
    await mail.send(f"https://{host}/reset?token={token}")
```

## ✅ Good

```python
async def forgot(site: str, token: str, mail) -> None:
    await mail.send(f"{site}/reset?token={token}")
```

```python
from fastapi import HTTPException, Request

HOSTS = frozenset({"example.com", "example.org"})


async def forgot(request: Request, token: str, mail) -> None:
    host = request.headers["host"]
    if host not in HOSTS:
        raise HTTPException(400)
    await mail.send(f"https://{host}/reset?token={token}")
```

## Details

A link that starts with the `Host` or `X-Forwarded-Host` header, `request.host`, `request.url.netloc` or `request.base_url`, when it opens something: it has a token or a code in it, its path is one of `reset`, `verify`, `confirm`, `magic`, `invite`, `activate` or `callback`, or it goes into a function named for a mail or a message. The rule follows the host through variables, f-strings, `%`, `format` and `urljoin`, and reports a link once.

It passes on the lines that run only after a check of the host against a list, a fixed value or the end of your own domain (`.example.com`). So does a link back to the sender without a token, such as a redirect to `https`, and `settings.url or request.base_url`, where the settings come first.

Django's `request.get_host()` and `build_absolute_uri()` pass, because `ALLOWED_HOSTS` checks them. The rule doesn't know Flask's `url_for(..., _external=True)`, which takes the host from the request too when `SERVER_NAME` isn't set.
