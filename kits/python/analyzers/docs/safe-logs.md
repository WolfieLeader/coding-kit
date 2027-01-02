# safe-logs

Keep secrets, raw headers, raw URLs and request bodies out of logs.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

Logs are copied, retained and read by more people than the database. Logging request headers, a raw URL query, a request body, `os.environ` or a secret field puts working credentials into log storage.

## ❌ Bad

```python
import structlog

logger = structlog.get_logger()


def login(password: str) -> None:
    logger.info("login", password=password)
```

```python
import structlog
from fastapi import Request

logger = structlog.get_logger()


def seen(request: Request) -> None:
    logger.info("request", headers=request.headers)
```

## ✅ Good

```python
import structlog
from fastapi import Request

logger = structlog.get_logger()


def seen(request: Request, status: int) -> None:
    logger.info("request", path=request.url.path, status=status)
```

```python
import structlog

logger = structlog.get_logger()


def rotated(secret: object) -> None:
    logger.info("rotated", secret=secret.name, max_tokens=4096)
```

## Details

Reads `logging`, `structlog`, `loguru`, any name that ends in `logger` or `log`, `bind_contextvars` of `structlog`, and `print` outside command-line programs. It looks in the message, f-strings, t-strings, `%` arguments, the fields that a format text reads from the call (`"{0.access_token}"`, which `logging` and `structlog` don't fill in), `extra={}` and keywords, and reports:

- secrets, tokens, password hashes, one-time codes and private keys
- all headers, or one such as `authorization` or `cookie`
- a whole URL with its query, a request body, or `os.environ`

These pass: a masked or hashed value (`hash_token(token)`), a fact about it (`len(token)`, `token is None`, `secret.name`, `max_tokens`, `key_id`), `request.url.path`, and a parameter typed `SecretStr`. Test files are left out.
