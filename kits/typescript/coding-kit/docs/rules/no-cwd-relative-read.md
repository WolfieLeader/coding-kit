# no-cwd-relative-read

Find a file from the folder of the code, not from where the program was started.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Node or Bun + Service (prod)

## Why

`./data` means the folder you were in when you started the service. Started from elsewhere, it reads another file or none.

## ❌ Bad

```ts
import { readFile } from "node:fs/promises";

export const seed = () => readFile("./data/seed.json", "utf8");
```

## ✅ Good

```ts
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const seed = () => readFile(join(import.meta.dirname, "data/seed.json"), "utf8");
```

Say so when you do mean the folder the program was started in.

```ts
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const userConfig = () => readFile(join(process.cwd(), "app.json"), "utf8");
```

## Details

Refuse a relative path in `node:fs`, `fs/promises`, `fs-extra` and `Bun.file` reads, also through `path.join`/`path.resolve` and `const`s: it resolves against the start directory, so the service reads another file when started elsewhere. Start from `import.meta.dirname`, or write `process.cwd()` when the start directory is meant.
