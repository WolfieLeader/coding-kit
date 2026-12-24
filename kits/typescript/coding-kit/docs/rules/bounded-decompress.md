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

## ✅ Good

```ts
import { gunzipSync } from "node:zlib";

const body = gunzipSync(upload, { maxOutputLength: 10 * 1024 * 1024 });
```

```ts
import { createGunzip } from "node:zlib";

source.pipe(createGunzip()).pipe(limitBytes);
```

## Details

Require finite `maxOutputLength` on `node:zlib` buffer decompression calls (streams need a byte-counting Transform guard), and `readMaxBytes` on Connect servers (default ~4 GiB per message). Data that is written in the code passes.
