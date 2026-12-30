# bounded-read

Read a request's body and unpacked data only up to a limit.

**Severity:** 🟠 High · **Stack:** axum, flate2, zstd · **Runs:** Outside tests

## Why

A caller can send as many bytes as they like, and a few kilobytes of gzip can unpack to gigabytes. Either one takes all the memory.

## ❌ Bad

```rust
use std::io::{self, Read as _};

use flate2::read::GzDecoder;

fn unpack(packed: &[u8]) -> io::Result<Vec<u8>> {
    let mut data = Vec::new();
    GzDecoder::new(packed).read_to_end(&mut data)?;
    Ok(data)
}
```

```rust
use axum::body::to_bytes;
use axum::extract::Request;

async fn photo(request: Request) -> Result<usize, axum::Error> {
    let body = to_bytes(request.into_body(), usize::MAX).await?;
    Ok(body.len())
}
```

## ✅ Good

Take one byte more than the limit, and refuse what reaches it.

```rust
use std::io::{self, Read as _};

use flate2::read::GzDecoder;

const LIMIT: u64 = 10 << 20;

fn unpack(packed: &[u8]) -> io::Result<Vec<u8>> {
    let mut data = Vec::new();
    let read = GzDecoder::new(packed).take(LIMIT + 1).read_to_end(&mut data)?;
    if read as u64 > LIMIT {
        return Err(io::Error::other("the file is too large"));
    }
    Ok(data)
}
```

```rust
use axum::body::to_bytes;
use axum::extract::Request;

const LIMIT: usize = 10 << 20;

async fn photo(request: Request) -> Result<usize, axum::Error> {
    let body = to_bytes(request.into_body(), LIMIT).await?;
    Ok(body.len())
}
```

## Details

**Unpacked data.** `read_to_end`, `read_to_string` and `io::copy` on a decoder without `take` before them: those of `flate2`, `bzip2`, `xz2`, `zstd`, `brotli` and `async-compression`, also through a variable, a `BufReader` or a parameter with the type. Also `zstd::decode_all` and miniz_oxide's `decompress_to_vec`, which take no limit at all. What an encoder writes passes, and so does data that is a part of the program: `include_bytes!`, a constant, or a `&'static [u8]` field.

It also passes data that mostly only you can have packed: a file opened by its path, what was just decrypted, because whoever packed it has your key, and a record whose type packs it too, in a file that has nothing to do with HTTP. A decoder of `flate2::write` that fills a new `Vec`, and a file of a `ZipArchive`, count too. Those two pass when the function names a limit, such as `if file.size() > MAX_ENTRY`. The rule doesn't see a decoder that another library reads, such as `tar::Archive::new(GzDecoder::new(file))`.

**A body.** `axum::body::to_bytes(body, usize::MAX)`, or another type's `MAX`, and `body.collect()` of `http-body-util` on a request's body. Also what takes the limit off the extractors: `DefaultBodyLimit::disable()` with no `RequestBodyLimitLayer` in the file, and `limit(usize::MAX)` on actix-web's `PayloadConfig`, `JsonConfig` or `FormConfig`. The body of a `response` passes, and so does one from `into_limited_body()`.

A read passes when its function, one that it calls, or a middleware of the file says anything about a limit of a body: `Content-Length`, `size_hint`, or a name such as `MAX_UPLOAD_SIZE`. A `RequestBodyLimitLayer` counts for the whole file, and a comment never does. The rule doesn't check what the limit is. `DefaultBodyLimit` doesn't count, because axum applies it to its extractors and not to `to_bytes`.
