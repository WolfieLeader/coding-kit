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

Reports `except` handlers in auth, permission, signature or rate-limit checks that return `True` or fall through without returning or raising. Negated checks (`is_token_expired`, `is_revoked`, `is_denied`), where returning `True` fails closed, and test files are left out.
