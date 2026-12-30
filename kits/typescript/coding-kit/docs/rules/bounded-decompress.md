# bounded-decompress

Give every decompression a size limit.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Prod only

## Why

A few kilobytes can unpack to gigabytes and take the server down. With `maxOutputLength` the call fails instead.

## ❌ Bad

```ts
import { gunzipSync } from "node:zlib";

const body = gunzipSync(upload);
```

A stream has no such option, so count the bytes after it.

```ts
source.pipeThrough(new DecompressionStream("gzip")).pipeTo(target);
```

A file and an answer take every byte, so neither is a limit.

```ts
import { createGunzip } from "node:zlib";

await pipeline(request, createGunzip(), createWriteStream(path));
```

## ✅ Good

```ts
import { gunzipSync } from "node:zlib";

const body = gunzipSync(upload, { maxOutputLength: 10 * 1024 * 1024 });
```

```ts
import { createGunzip } from "node:zlib";

source.pipe(createGunzip()).pipe(limitBytes);
```

```ts
import { unzipSync } from "fflate";

const files = unzipSync(upload, { filter: (file) => file.originalSize <= MAX_BYTES });
```

## Details

Require finite `maxOutputLength` on `node:zlib` buffer decompression calls (streams need a byte-counting Transform right after them: `createWriteStream`, `res` and `reply` don't count), an `out` buffer on `fflate` calls or a `filter` on its `unzip`, and `readMaxBytes` on Connect servers (default ~4 GiB per message). `new zlib.Gunzip()` counts as `createGunzip()`. `new Gunzip(…)` of `fflate` needs a function that counts the bytes and throws. `Bun.gunzipSync`, `Bun.inflateSync` and `Bun.zstdDecompress` have no limit at all: use the ones of `node:zlib`. A `TextDecoderStream` after a `DecompressionStream` limits nothing. Data that is written in the code passes.
