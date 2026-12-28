# What a peer sends is read up to a limit

A small compressed message can unpack to gigabytes, and a body can go on without end. The reader says how much it accepts, and fails past that.

Checked by `bounded-decompress` (TypeScript) and `boundedio` (Go).

> **No Python case:** its kit has no rule to compare yet.

> **No Blood case:** the standard library's unpackers stop at 64 MiB and its HTTP server refuses a body over 1 MiB, unless the code says otherwise.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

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
