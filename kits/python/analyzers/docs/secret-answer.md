# secret-answer

Never send a password, its hash or a bare secret in an HTTP response.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

A password or its hash never belongs in a response: anyone who sees it can test guesses offline. Sending a bare token or API key as a plain response body is usually leftover debug code.

## ❌ Bad

```python
from fastapi.responses import JSONResponse


def me(user: object) -> JSONResponse:
    return JSONResponse({"id": user.id, "password_hash": user.password_hash})
```

```python
from fastapi.responses import PlainTextResponse


def token(access_token: str) -> PlainTextResponse:
    return PlainTextResponse(access_token)
```

## ✅ Good

```python
from fastapi.responses import JSONResponse


def me(user: object) -> JSONResponse:
    return JSONResponse({"id": user.id, "name": user.name})
```

```python
from fastapi.responses import JSONResponse


def grant(access_token: str) -> JSONResponse:
    return JSONResponse({"access_token": access_token, "token_type": "Bearer"})
```

## Details

Reads the responses of FastAPI, Starlette, Flask and Django, Django REST Framework, and what a route returns. In JSON, and in an object that a route returns (`return UserOut(password_hash=...)`), it reports a password, its hash, a private key, a reset token, a cookie and the `authorization` header. In a text or HTML body it reports any secret, and in both the whole of `os.environ`.

A token or API key under its own name in JSON passes, because its owner may ask for it. So do a CSRF token, a public key, a message about a field (`{"password": "is too short"}`), an object of another class than the route's `response_model` or return type, because FastAPI sends only the fields of that one, and test files.
