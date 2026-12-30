# fail-open

Refuse access when an auth, signature or rate-limit check fails.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

If an authentication, authorization, signature or rate-limit check catches an error and returns `True` or swallows it with `pass`, anyone who can trigger an error bypasses the check.

## ❌ Bad

```python
def is_admin(user_id: str) -> bool:
    try:
        return check_role(user_id, "admin")
    except Exception:
        return True
```

```python
def handle(signature: bytes, body: bytes) -> None:
    try:
        if not verify_signature(signature, body):
            return
    except ValueError:
        pass
    ship()
```

## ✅ Good

```python
def is_admin(user_id: str) -> bool:
    try:
        return check_role(user_id, "admin")
    except ValueError:
        return False
```

```python
def is_token_expired(token: str) -> bool:
    try:
        return check_expiry(token)
    except ValueError:
        return True
```

## Details

Reports a check of rights, a signature, a token or a rate limit that lets the caller through when it breaks:

- an `except` or `except*` that returns `True`, passes the request on (`call_next(request)`, `self.app(scope, receive, send)`), or only logs before the protected code runs
- `suppress(...)` around such a check
- `return True` because a secret or setting is missing

`is_expired`, `is_revoked` and `is_blocked` are read the other way round: for them `True` refuses, and `False` lets through. A handler that returns, raises or answers with a refusal passes, and so do test files.
