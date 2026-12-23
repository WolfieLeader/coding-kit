# safe-file-mode

Write file permissions in octal, and let nobody else write.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Prod only

## Why

`755` is a decimal number, and as permissions it means `0o1363`. A path with mode `0o777` can be changed by every user on the machine.

## ❌ Bad

```ts
import { chmodSync } from "node:fs";

chmodSync("bin/run", 755);
```

```ts
import { chmodSync } from "node:fs";

chmodSync("data", 0o777);
```

## ✅ Good

```ts
import { chmodSync, writeFileSync } from "node:fs";

chmodSync("bin/run", 0o755);
writeFileSync("key.pem", key, { mode: 0o600 });
```

## Details

Require octal literals (`0o755`, `0o600`) for `node:fs` permission modes, and refuse `chmod` to a world-writable mode.
