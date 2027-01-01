# bounded-read

Read a request's body and unpacked data only up to a limit.

**Severity:** 🟠 High · **Stack:** FastAPI, Starlette · **Runs:** Outside tests

## Why

A caller can send as many bytes as they like, and a few kilobytes of gzip can unpack to gigabytes. Either one takes all the memory.

## ❌ Bad

```python
import gzip


def unpack(packed: bytes) -> bytes:
    return gzip.decompress(packed)
```

```python
from fastapi import FastAPI, UploadFile

app = FastAPI()


@app.post("/photos")
async def photo(file: UploadFile) -> int:
    return len(await file.read())
```

## ✅ Good

`wbits=31` reads gzip. Take one byte more than the limit, and refuse what reaches it.

```python
import zlib

MAX_SIZE = 10 << 20


def unpack(packed: bytes) -> bytes:
    data = zlib.decompressobj(wbits=31).decompress(packed, MAX_SIZE + 1)
    if len(data) > MAX_SIZE:
        raise ValueError("the file is too large")
    return data
```

```python
from fastapi import FastAPI, HTTPException, UploadFile

MAX_SIZE = 10 << 20

app = FastAPI()


@app.post("/photos")
async def photo(file: UploadFile) -> int:
    data = await file.read(MAX_SIZE + 1)
    if len(data) > MAX_SIZE:
        raise HTTPException(413)
    return len(data)
```

## Details

**Unpacked data.** `gzip.decompress`, `zlib.decompress` and those of `bz2`, `lzma` and `compression.zstd`, which take no limit at all. Also a `zlib.decompressobj()` that gets no `max_length`, and a `GzipFile`, `BZ2File`, `LZMAFile`, or `ZstdFile` that is read to its end or copied with `shutil.copyfileobj`. Also `gzip.open` and `compression.*.open` on a `BytesIO` or on the `file` of an upload. A loop passes when it counts what comes out and stops at a limit: `total += len(data)`, then `if total > MAX_SIZE: raise`. Counting the packed chunks proves nothing, and `max_length` is still better, because one chunk can unpack to a thousand times its size. Data that is written in the code or in a file that the code names passes, and data that was just decrypted, because whoever packed it has your key. So does data that goes straight into `pickle.loads`: whoever packed that can already run code.

**A body.** `await request.body()` of Starlette and FastAPI, and `read()` of an `UploadFile`, with no size. Neither framework limits a body until you say so. For `request.body()`, the rule reports it only in a file that makes the app, `FastAPI()` or `Starlette()`, because a middleware for every body is added there. For `UploadFile.read()`, it reports an unbounded read in route files too. The parameter must have the type, so a request of another library passes. Flask, Django and aiohttp have a setting for the whole app, and are left out.

A file passes when it says anything about a limit: `Content-Length`, `file.size`, or a name such as `MAX_UPLOAD_SIZE` or `LimitBodySize`. The rule doesn't check what the limit is. It can't see one that a proxy or another file sets, and doesn't know that `gzip.open(path)` can read an upload. It doesn't read `zipfile` and `tarfile`, whose files each have their own size.
