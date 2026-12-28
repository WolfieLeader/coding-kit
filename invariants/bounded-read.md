# What a peer sends is read up to a limit

A small compressed message can unpack to gigabytes, and a body can go on without end. The reader says how much it accepts, and fails past that.

Checked by `bounded-decompress` (TypeScript), `boundedio` (Go), `bounded-read` (Python) and `bounded-read` (Rust).

> **No Blood case:** the standard library's unpackers stop at 64 MiB and its HTTP server refuses a body over 1 MiB, unless the code says otherwise.

## Bad: unpacking with no limit

```ts
import { gunzipSync } from "node:zlib";

export const unpack = (packed: Buffer) => gunzipSync(packed); // bad
```

```go
package unpack

import (
	"compress/gzip"
	"io"
)

func unpack(packed io.Reader) ([]byte, error) {
	gz, err := gzip.NewReader(packed)
	if err != nil {
		return nil, err
	}
	return io.ReadAll(gz) // bad
}
```

```py
import gzip


def unpack(packed: bytes) -> bytes:
    return gzip.decompress(packed)  # bad
```

```rs
use std::io::{self, Read as _};

use flate2::read::GzDecoder;

pub fn unpack(packed: &[u8]) -> io::Result<Vec<u8>> {
    let mut data = Vec::new();
    GzDecoder::new(packed).read_to_end(&mut data)?; // bad
    Ok(data)
}
```

## Bad: unpacking to a stream with no limit

```ts
import { createWriteStream } from "node:fs";
import { createGunzip } from "node:zlib";
import type { Readable } from "node:stream";

export const unpack = (packed: Readable, path: string) => packed.pipe(createGunzip()).on("data", () => path); // bad
```

```go
package unpack

import (
	"compress/gzip"
	"io"
	"os"
)

func unpack(packed io.Reader, out *os.File) error {
	gz, err := gzip.NewReader(packed)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, gz) // bad
	return err
}
```

```py
import gzip
import shutil
from typing import BinaryIO


def unpack(packed: BinaryIO, out: BinaryIO) -> None:
    shutil.copyfileobj(gzip.GzipFile(fileobj=packed), out)  # bad
```

```rs
use std::fs::File;
use std::io;

use flate2::read::GzDecoder;

pub fn unpack(packed: &[u8], out: &mut File) -> io::Result<u64> {
    let mut unpacked = GzDecoder::new(packed);
    io::copy(&mut unpacked, out) // bad
}
```

## Bad: a request body with no limit

```ts
import type { Context } from "hono";

export const save = async (c: Context) => (await c.req.text()).length; // bad
```

> **TypeScript differs:** Hono sets the limit once for the whole app, with the `bodyLimit` middleware, and Oxlint reads one file at a time, so it can't tell whether a handler's body has one.

```go
package server

import (
	"io"
	"net/http"
)

func save(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // bad
}
```

```py
from fastapi import FastAPI, Request

app = FastAPI()


@app.post("/notes")
async def save(request: Request) -> int:
    return len(await request.body())  # bad
```

```rs
use axum::body::{Body, to_bytes};

pub async fn save(body: Body) -> Result<usize, String> {
    let bytes = to_bytes(body, usize::MAX).await?; // bad
    Ok(bytes.len())
}
```

> **Python needs the app in the file:** FastAPI also sets the limit once, with a middleware where the app is made. The rule reports a body there, and stays silent in a file that only has routes.

## Good: a limit where it unpacks

```ts
import { gunzipSync } from "node:zlib";

export const unpack = (packed: Buffer) => gunzipSync(packed, { maxOutputLength: 1_048_576 });
```

```go
package unpack

import (
	"compress/gzip"
	"errors"
	"io"
)

const limit = 1 << 20

func unpack(packed io.Reader) ([]byte, error) {
	gz, err := gzip.NewReader(packed)
	if err != nil {
		return nil, err
	}
	data, err := io.ReadAll(io.LimitReader(gz, limit+1))
	if err != nil {
		return nil, err
	}
	if len(data) > limit {
		return nil, errors.New("over 1 MiB")
	}
	return data, nil
}
```

```py
import zlib

LIMIT = 1 << 20


def unpack(packed: bytes) -> bytes:
    data = zlib.decompressobj(wbits=31).decompress(packed, LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("over 1 MiB")
    return data
```

```rs
use std::io::{self, Read as _};

use flate2::read::GzDecoder;

const LIMIT: u64 = 1 << 20;

pub fn unpack(packed: &[u8]) -> io::Result<Vec<u8>> {
    let mut data = Vec::new();
    let read = GzDecoder::new(packed).take(LIMIT + 1).read_to_end(&mut data)?;
    if read as u64 > LIMIT {
        return Err(io::Error::other("over 1 MiB"));
    }
    Ok(data)
}
```

## Look-alike: the limit comes from the caller

```ts
import { gunzipSync } from "node:zlib";

export const unpack = (packed: Buffer, maxOutputLength: number) => gunzipSync(packed, { maxOutputLength });
```

```go
package unpack

import (
	"compress/gzip"
	"io"
)

func unpack(gz *gzip.Reader, limit int64) ([]byte, error) {
	return io.ReadAll(io.LimitReader(gz, limit))
}
```

```py
import zlib


def unpack(packed: bytes, limit: int) -> bytes:
    return zlib.decompressobj(wbits=31).decompress(packed, max_length=limit)
```

```rs
use std::io::{self, Read as _};

use flate2::read::GzDecoder;

pub fn unpack(packed: GzDecoder<&[u8]>, limit: u64) -> io::Result<Vec<u8>> {
    let mut data = Vec::new();
    packed.take(limit).read_to_end(&mut data)?;
    Ok(data)
}
```

## Look-alike: packing, which only shrinks

```ts
import { gzipSync } from "node:zlib";

export const pack = (data: Buffer) => gzipSync(data);
```

```go
package pack

import (
	"compress/gzip"
	"io"
	"os"
)

func pack(out io.Writer, file *os.File) error {
	gz := gzip.NewWriter(out)
	if _, err := io.Copy(gz, file); err != nil {
		return err
	}
	return gz.Close()
}
```

```py
import gzip


def pack(data: bytes) -> bytes:
    return gzip.compress(data)
```

```rs
use std::io::{self, Read as _};

use flate2::Compression;
use flate2::read::GzEncoder;

pub fn pack(data: &[u8]) -> io::Result<Vec<u8>> {
    let mut packed = Vec::new();
    GzEncoder::new(data, Compression::default()).read_to_end(&mut packed)?;
    Ok(packed)
}
```
