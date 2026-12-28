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

Reports `logging.*`, logger methods, `structlog` and non-CLI `print` calls that write sensitive secret fields, password hashes, one-time login codes, private key PEMs, raw request headers, sensitive auth or cookie headers, raw URLs with queries, whole request bodies or `os.environ`.

Masked or hashed values (`password="[redacted]"`, `token=hash_token(token)`), safe metadata (`secret.name`, `request.url.path`, `content-type`, `cert_pem`, `status_code`, `next_page_token`, `max_tokens`) and test files are left out.
