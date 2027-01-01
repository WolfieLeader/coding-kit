# secret-compare

Compare secrets in constant time with `hmac.compare_digest`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

`==`, `!=` and `in` stop at the first byte that differs, so the time they take tells an attacker how much of a guess matched. `hmac.compare_digest` takes the same time for any equal-length inputs.

## ❌ Bad

```python
def allowed(api_key: str, stored: str) -> bool:
    return api_key == stored
```

```python
import hashlib
import hmac


def verify(body: bytes, header: str, key: bytes) -> bool:
    expected = hmac.new(key, body, hashlib.sha256).hexdigest()
    return header == expected
```

## ✅ Good

```python
import hmac


def allowed(api_key: bytes, stored: bytes) -> bool:
    return hmac.compare_digest(api_key, stored)
```

```python
def missing(token: str | None) -> bool:
    return token is None or token == ""
```

## Details

Reports `==`, `!=`, `in`, `not in` and `match` guards on a password, token, API key, signature, one-time code or computed HMAC, also when it comes from a header, the environment, or a list such as `API_KEYS.split(",")`.

These pass, because nobody can guess with them:

- `None`, an empty text and a length
- a database query (`Checkout.client_secret == x`) and a lookup in a `set` or `dict`
- a name that is no secret: `token_type`, `key_id`, `next_page_token`, or the `token` of a lexer
- a password typed twice, two stored values (`row.token != current.token`), and the `client_secret` of a payment that the provider and the database both hold
- two values of one request, such as a CSRF header and its cookie
- a token whose signature the code has checked, and what was in it, also through a name: `claims["jti"] == session.token`
- a cookie whose name says that it signs nobody in: `request.cookies.get("theme")`
- a command-line program and test files
