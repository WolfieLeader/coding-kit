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

Reports passwords, password hashes, private keys and signing secrets in `JSONResponse` or route handler dict returns, as well as bare secrets returned via `PlainTextResponse`, `HTMLResponse` or `Response`.

Token-issuing endpoints returning named tokens (`grant`, `login`, or payloads with `"token_type"`), CSRF tokens meant for the page (`csrf_token`), and test files are left out.
