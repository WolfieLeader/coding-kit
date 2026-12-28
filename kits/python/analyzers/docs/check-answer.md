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
def is_signed(signature: bytes, body: bytes) -> bool:
    return signer.accepts(signature, body)


def handle(signature: bytes, body: bytes) -> None:
    is_signed(signature, body)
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


def require_ours(sent: bytes, wanted: bytes) -> None:
    if not hmac.compare_digest(sent, wanted):
        raise PermissionError


def handle(sent: bytes, wanted: bytes) -> None:
    require_ours(sent, wanted)
    ship()
```

## Details

Reports a call that stands alone on its line, when the file shows that it answers with a bool:

- `compare_digest`, `bcrypt.checkpw`, and the password checks of Django and Werkzeug
- a function or a `self.` method of the same file, named like a check (`verify_…`, `check_…`, `validate_…`, `is_…`), that returns a bool
- any call named `is_…`, `has_…` or `can_…`

A check that raises has no answer to read, so `cipher.verify(tag)`, `serializer.is_valid(raise_exception=True)` and an imported `verify_token(token)`, whose body is in another file, pass. Test files are left out.
