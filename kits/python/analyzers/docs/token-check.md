# token-check

Verify every JWT signature and expiration, and set `exp` when signing.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

The payload of a JWT is plain base64 text that anyone can forge. Only verifying the signature with a pinned algorithm list proves who issued it, and `exp` stops a stolen token from working forever.

## ❌ Bad

```python
import jwt


def user_of(token: str) -> str:
    payload = jwt.decode(token, options={"verify_signature": False})
    return str(payload["sub"])
```

```python
import jwt


def issue(user_id: str, key: str) -> str:
    return jwt.encode({"sub": user_id}, key, algorithm="HS256")
```

## ✅ Good

```python
from datetime import UTC, datetime, timedelta

import jwt


def issue(user_id: str, key: str) -> str:
    end = datetime.now(UTC) + timedelta(minutes=15)
    return jwt.encode({"sub": user_id, "exp": end}, key, algorithm="HS256")


def user_of(token: str, key: str) -> str:
    payload = jwt.decode(
        token,
        key,
        algorithms=["HS256"],
        options={"require": ["exp"]},
    )
    return str(payload["sub"])
```

## Details

Reports `jwt.decode` with `verify_signature: False`, `verify_exp: False`, `verify_aud: False`, `verify_iss: False`, missing `algorithms`, or `"none"` in `algorithms`, as well as `jwt.encode` with a literal payload missing `"exp"`.

Unverified decoding to look up the signing key when the same function then verifies the same token is left out, as are functions explicitly named `unverified`/`insecure` and test files.
