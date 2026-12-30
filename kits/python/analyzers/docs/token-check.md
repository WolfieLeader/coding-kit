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

Reads PyJWT, python-jose, Authlib and joserfc, and reports:

- a decode with no `algorithms`, with `"none"`, or with the algorithm that the token itself names, however many variables it goes through
- a check turned off: `verify_signature`, `verify_exp`, `verify_aud` or `verify_iss` set to `False`, or `verify=False`
- an Authlib or joserfc decode whose claims nobody validates
- an encode whose payload is written in full and has no `exp`

The options and the algorithms can also stand in the module: `algorithms=ALGORITHMS`.

These pass: a decode that runs only for an algorithm that you take, `if alg not in ALLOWED: raise` (and not `if alg == "none": raise`, which lets every other one in); reading a token first to find its key, when the same function then verifies it; a function whose name says `unverified` or `insecure`; a payload that comes from elsewhere; and test files.
