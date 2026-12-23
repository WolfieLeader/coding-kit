# no-shell-exec

Run a program directly, with its arguments in a list. Don't go through a shell.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Always

## Why

A shell reads its whole text as code, so a file named `; rm -rf ~` runs. `execFile` and `spawn` pass each argument as it is.

## ❌ Bad

```ts
import { execSync } from "node:child_process";

execSync("ls " + folder);
```

```ts
import { spawn } from "node:child_process";

spawn("git", ["status"], { shell: true });
```

In Bun Shell, `raw` turns the escaping off.

```ts
import { $ } from "bun";

await $`ls ${{ raw: folder }}`;
```

## ✅ Good

```ts
import { execFileSync } from "node:child_process";

execFileSync("ls", [folder]);
```

A fixed script may take the value as an argument.

```ts
import { spawn } from "node:child_process";

spawn("sh", ["-c", 'echo "$1"', "_", userInput]);
```

## Details

Refuse `child_process.exec`/`execSync`, `shell: true`, and `sh -c` with a dynamic script, including `Bun.spawn` and Bun Shell (`$`) with `{ raw: dynamic }`; use `execFile`/`spawn` with argv arrays. A script that is wholly written in the code passes, and in a test file one that no text from outside reaches. A number may stand in it. Text that was escaped for SQL or for a regex, or that passed a check such as `isRelativePath`, may not: `;` gets through both.
