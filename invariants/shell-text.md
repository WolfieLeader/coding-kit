# A shell never runs a value as code

A value inside a shell script becomes a part of the script: the folder `x; rm -rf ~` then runs `rm`. Start the program itself, with the value as one of its arguments.

Checked by `no-shell-exec` (TypeScript), `G204` (Go), `S602` or `python-command-injection` (Python), `shell-text` (Blood) and `rust-command-injection` (Rust).

## Bad: a value in the script

```ts
import { exec } from "node:child_process";

export function list(dir: string) {
  return exec(`ls ${dir}`); // bad
}
```

```go
package files

import (
	"context"
	"os/exec"
)

func list(ctx context.Context, dir string) ([]byte, error) {
	return exec.CommandContext(ctx, "sh", "-c", "ls "+dir).Output() // bad
}
```

```py
import subprocess


def show(folder: str) -> None:
    subprocess.run(f"ls {folder}", shell=True, check=True)  # bad


def count(folder: str) -> None:
    subprocess.run(["sh", "-c", f"ls {folder} | wc -l"], check=True)  # bad
```

```blood
namespace app

pub fn list(dir: str) -> std.sys.Command {
    let cmd = std.sys.command("sh")
    cmd.args = ["-c", "ls $dir"] // bad
    cmd
}
```

```rs
use std::process::Command;

pub fn list(dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("sh").arg("-c").arg(format!("ls {dir}")).output() // bad
}
```

## Bad: a check or an escape that isn't about a shell

```ts
import { exec } from "node:child_process";

import { isRelativePath } from "./paths.ts";

export function list(dir: string) {
  if (!isRelativePath(dir)) throw new Error("dir");
  return exec(`ls ${dir}`); // bad
}
```

```go
package files

import (
	"context"
	"os/exec"
	"regexp"
)

func list(ctx context.Context, dir string) ([]byte, error) {
	return exec.CommandContext(ctx, "sh", "-c", "ls "+regexp.QuoteMeta(dir)).Output() // bad
}
```

```py
import asyncio
import re


async def show(folder: str) -> None:
    await asyncio.create_subprocess_shell("ls " + re.escape(folder))  # bad
```

```blood
namespace app

pub fn list(dir: str) -> std.sys.Command {
    let cmd = std.sys.command("sh")
    if dir.starts_with("/") { return cmd }
    cmd.args = ["-c", "ls $dir"] // bad
    cmd
}
```

```rs
use std::process::Command;

pub fn list(dir: &str) -> std::io::Result<Option<std::process::Output>> {
    if dir.starts_with('/') {
        return Ok(None);
    }
    Command::new("sh").arg("-c").arg(format!("ls {dir}")).output().map(Some) // bad
}
```

## Good: no shell, and the value after `--`

```ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export async function list(dir: string) {
  return await promisify(execFile)("ls", ["--", dir], { timeout: 5000 });
}
```

```go
package files

import (
	"context"
	"os/exec"
)

func list(ctx context.Context, dir string) ([]byte, error) {
	return exec.CommandContext(ctx, "ls", "--", dir).Output()
}
```

```py
import subprocess


def show(folder: str) -> None:
    subprocess.run(["ls", "--", folder], check=True, timeout=5)
```

```blood
namespace app

pub fn list(dir: str) -> std.sys.Command {
    let cmd = std.sys.command("ls")
    cmd.args = ["--", dir.clone()]
    cmd
}
```

```rs
use std::process::Command;

pub fn list(dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("ls").arg("--").arg(dir).output()
}
```

## Look-alike: a script with nothing pasted into it

```ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export async function count() {
  return await promisify(execFile)("sh", ["-c", "ls | wc -l"], { timeout: 5000 });
}
```

```go
package files

import (
	"context"
	"os/exec"
)

func count(ctx context.Context) ([]byte, error) {
	return exec.CommandContext(ctx, "sh", "-c", "ls | wc -l").Output()
}
```

```py
import subprocess


def count() -> None:
    subprocess.run(["sh", "-c", "ls | wc -l"], check=True, timeout=5)
```

```blood
namespace app

pub fn count() -> std.sys.Command {
    let cmd = std.sys.command("sh")
    cmd.args = ["-c", "ls | wc -l"]
    cmd
}
```

```rs
use std::process::Command;

pub fn count() -> std::io::Result<std::process::Output> {
    Command::new("sh").args(["-c", "ls | wc -l"]).output()
}
```
