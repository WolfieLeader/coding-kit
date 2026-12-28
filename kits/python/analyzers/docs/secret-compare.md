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

Reports `==`, `!=`, `in`, `not in` and `match` guards comparing secrets, passwords, password/PIN/OTP hashes, one-time login codes, private/access keys or computed HMAC values.

Leaves out `None`/empty checks, ORM column filter expressions (`Checkout.client_secret == x`), enum members (`TokenType.access_token`), magic-byte file signatures, `set`/`dict` hash lookups, pagination cursors (`next_page_token`), split text words, same-form password confirmations (`password1 == password2`, `form.password == form.password_confirm`), stored-vs-stored token rotation checks (`row.token != current.token`) and test files.
