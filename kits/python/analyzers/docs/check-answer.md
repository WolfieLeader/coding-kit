# check-answer

Read the answer of every security check before going on.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

A check only protects the code when it stops on a `False` answer. Alone on its own line, `hmac.compare_digest(sent, wanted)` compares two values and changes nothing.

## ❌ Bad

```python
import hmac


def handle(sent: bytes, wanted: bytes) -> None:
    hmac.compare_digest(sent, wanted)
    ship()
```

```python
def handle(signature: bytes, body: bytes) -> None:
    verify_signature(signature, body)
    ship()
```

## ✅ Good

```python
import hmac


def handle(sent: bytes, wanted: bytes) -> None:
    if not hmac.compare_digest(sent, wanted):
        return
    ship()
```

```python
import hmac


def is_ours(sent: bytes, wanted: bytes) -> bool:
    return hmac.compare_digest(sent, wanted)
```

## Details

Reports standalone expression statements whose return value is discarded for `hmac.compare_digest`, `secrets.compare_digest`, `cipher.verify(...)`, `is_valid`, and functions or methods starting with `verify_`, `check_`, `is_valid_` or `validate_` (leaving out `check_call`, `check_output` and `check_returncode`).

Test files are left out.
