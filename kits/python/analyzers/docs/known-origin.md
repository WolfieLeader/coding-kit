# known-origin

Compare the whole origin, and answer only the sites that you know.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

`origin.endswith("example.com")` is also true for `https://evil-example.com`, which anyone can register. And an answer that repeats whatever `Origin` it was sent, with credentials, lets every page on the web read it with your visitor's cookie.

## ❌ Bad

```python
def is_ours(origin: str) -> bool:
    return origin.endswith("example.com")
```

With credentials, Starlette's `*` sends each origin back.

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True)
```

## ✅ Good

```python
ORIGINS = frozenset({"https://example.com", "https://app.example.com"})


def is_ours(origin: str) -> bool:
    return origin in ORIGINS
```

```python
from urllib.parse import urlsplit


def is_ours(origin: str) -> bool:
    host = urlsplit(origin).hostname or ""
    return host == "example.com" or host.endswith(".example.com")
```

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://app.example.com"],
    allow_credentials=True,
)
```

## Details

**A part of a name.** `endswith`, `startswith`, `in` and `find` on something named `origin` or `referer`, or read from that header, and `endswith` on a `host`, `hostname`, `netloc` or `domain`, with a text that leaves room for another site. So `http://localhost` is reported, because `http://localhost.evil.example` starts with it. `.example.com` with its dot passes at the end, and `https://example.com/` and `http://localhost:` pass at the start. `"youtube.com" in host` passes, because it mostly picks a player.

**A pattern.** `re.match`, `re.search` and `re.fullmatch` on the same names, and `allow_origin_regex`, when the pattern has no end or has `.*` right before the name: `https://.*example\.com`.

**An answer for everyone.** `Access-Control-Allow-Origin` set to the request's own `Origin` beside `Access-Control-Allow-Credentials`, on lines that run without a check. The same as options: Starlette's `allow_origins=["*"]`, or a pattern such as `.*` or `https?://.*`, with `allow_credentials=True`, and Flask-CORS with `supports_credentials=True` and no list.
