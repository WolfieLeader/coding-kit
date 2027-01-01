# error-text

Log a server error, and don't send its text.

**Severity:** 🟡 Medium · **Stack:** Security · **Runs:** Outside tests

## Why

The text of an internal error can name hosts, users, file paths and SQL, and it goes to whoever asked.

## ❌ Bad

```python
from fastapi import HTTPException


def count(db) -> int:
    try:
        return db.count("orders")
    except OSError as error:
        raise HTTPException(status_code=500, detail=str(error)) from error
```

## ✅ Good

```python
import logging

from fastapi import HTTPException

log = logging.getLogger(__name__)


def count(db) -> int:
    try:
        return db.count("orders")
    except OSError as error:
        log.exception("count failed")
        raise HTTPException(status_code=500, detail="internal error") from error
```

## Details

An error's text in an answer with a status of 500 to 599 that is written in the code: `HTTPException`, `abort`, the `Response` classes of Starlette, FastAPI and Django, aiohttp's `json_response`, and Flask's `return body, 500`. The text can be `str(error)`, `repr(error)`, `error.args`, `traceback.format_exc()`, or a text that one of them is pasted into, also through a variable. The error is one that `except` caught, or that an error handler got.

An app of FastAPI or Starlette with `debug=True`, or `app.debug = True` after it: [its answer to a crash](https://github.com/Kludex/starlette/blob/1.11.2/starlette/middleware/errors.py) is the traceback, with the variables of each frame. `debug=settings.debug` passes, and so does either one inside `if settings.debug:`.

It passes with a status of 400 to 499, which is about the caller's own mistake, and with one that is known only at run time. So do `type(error).__name__` and `error.code`, an answer inside `if settings.debug:`, and an error whose class the project wrote, because its message is ours. The message of `json.JSONDecodeError` passes too: it only gives the line and the column of a text that is no JSON. Its `doc` is that whole text, and `__cause__` and `__context__` are other errors, so those are reported.
