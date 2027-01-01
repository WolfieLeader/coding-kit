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

Without a shell, a value can still be an option: `--upload-pack=<command>` makes `git fetch` run a command.

```ts
import { execFileSync } from "node:child_process";

execFileSync("git", ["fetch", "origin", c.req.query("branch")]);
```

## ✅ Good

```ts
import { execFileSync } from "node:child_process";

execFileSync("git", ["fetch", "origin", "--", c.req.query("branch")]);
```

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

Refuse `child_process.exec`/`execSync`, `shell: true`, and `sh -c` with a dynamic script, including `Bun.spawn` and Bun Shell (`$`) with `{ raw: dynamic }`; use `execFile`/`spawn` with argv arrays. Two numbers pass: the `pid` of Node's own `process`, and the `pid` of a program that this file started with `spawn`, `exec` or `fork`. In such an array, a value of the request is reported when it decides how an argument begins, with no `"--"` before it: put one there, write a start in front (`refs/heads/${branch}`), or check it against a list or a pattern whose first character can't be a `-`, such as `/^\w[\w-]*$/`. `if (ref.startsWith("-")) return` and a whole URL (`z.url()`, `url.href`) pass too, and a path only when it starts at the root: `path.join("files", "../--force")` is `--force`. An escape doesn't help here. The value of an option passes (`"-m", text`), and so does what follows the script of `sh -c`. `cmd /c` and `powershell -Command` join what follows into the script, so what follows them is judged like the script itself: a whole URL doesn't pass there, because `&` starts the next command. A script that is wholly written in the code passes, and in a test file one that no text from outside reaches. A number may stand in it. Text that was escaped for SQL or for a regex, or that passed a check such as `isRelativePath`, may not: `;` gets through both.
