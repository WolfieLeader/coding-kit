# Python rules

Each rule of [`request-input.yaml`](opengrep/request-input.yaml): why it's there, what it reports, and what to write instead. [Other tools' rules](#rules-of-other-tools) are at the end.

`go test ./kits/python/` runs every example. Ruff and ty accept the bad ones with the kit's `service` profile, so only these rules catch them.

## python-sql-injection

**Severity:** 🔴 Critical

A value pasted into a query can change what the query does: the name `' OR true --` deletes every user. The rule follows a text parameter, or what a request holds, to the call that runs the query.

❌ The name is a part of the query:

```python
import psycopg


def remove(db: psycopg.Connection, name: str) -> None:
    db.execute(f"DELETE FROM users WHERE name = '{name}'")
```

❌ The caller names the column:

```python
from sqlalchemy import text
from sqlalchemy.orm import Session


def sorted_users(session: Session, order: str) -> None:
    query = "SELECT id FROM users"
    query += " ORDER BY " + order
    session.execute(text(query))
```

✅ Send the value beside the text, and take the column from a list in the code:

```python
import psycopg

COLUMNS = {"name": "full_name", "age": "born_at"}


def remove(db: psycopg.Connection, name: str) -> None:
    db.execute("DELETE FROM users WHERE name = %s", (name,))


def sorted_users(db: psycopg.Connection, order: str) -> None:
    db.execute(f"SELECT id FROM users ORDER BY {COLUMNS[order]}")
```

✅ Psycopg quotes a name that has to come from outside:

```python
import psycopg
from psycopg import sql


def count(db: psycopg.Connection, table: str) -> None:
    db.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(table)))
```

## python-command-injection

**Severity:** 🔴 Critical

A shell reads a value in its script as more script: the folder `x; rm -rf ~` then runs `rm`. Ruff reports `shell=True` and `os.system()`. This rule has the other ways to a shell: `sh -c`, `asyncio.create_subprocess_shell()` and a command sent over SSH. AnyIO's `run_process()` starts a list as a program, which passes, and hands a text to the shell, which is reported.

❌ The folder is a part of the script:

```python
import subprocess


def size(folder: str) -> None:
    subprocess.run(["sh", "-c", f"du -s {folder} | cut -f 1"], check=True)
```

❌ asyncio's shell:

```python
import asyncio


async def size(folder: str) -> None:
    await asyncio.create_subprocess_shell(f"du -s {folder}")
```

✅ Start the program itself, with the value after `--`:

```python
import asyncio
import subprocess


def size(folder: str) -> None:
    subprocess.run(["du", "-s", "--", folder], check=True)


async def size_later(folder: str) -> None:
    await asyncio.create_subprocess_exec("du", "-s", "--", folder)
```

✅ When it has to be a script, pass the value as an argument of the script:

```python
import subprocess


def size(folder: str) -> None:
    script = 'du -s -- "$1" | cut -f 1'
    subprocess.run(["sh", "-c", script, "sh", folder], check=True)
```

**Known limits:** The rule reads a shell command that is written in one piece: `["sh", "-c", script]`, as a list or a tuple, behind a variable or `args=`, and after another program, as in `["env", "bash", "-c", script]`. It doesn't see a script that joins the list later (`command.append(script)`, `["sh", "-c"] + [script]`), or an option between the shell and `-c` (`["sh", "-e", "-c", script]`). It does see `-ec`.

## python-ssrf

**Severity:** 🟠 High

A server that opens the address a stranger sent also opens the ones that only it can reach: a database's admin page, or the cloud's metadata service with its keys. A check of the end of a host needs the dot, `.endswith(".example.com")`, because `evil-example.com` ends with `example.com` too. A check that a setting turns off, `if host not in HOSTS and not ALLOW_ANY_HOST`, is none, and `url = other` after the check needs a new one.

❌ The caller chooses the address:

```python
import httpx
from fastapi import APIRouter

router = APIRouter()


@router.get("/preview")
def preview(url: str) -> str:
    return httpx.get(url).text
```

❌ Or only its host:

```python
import httpx
from fastapi import APIRouter

router = APIRouter()


@router.get("/status")
def status(region: str) -> str:
    return httpx.get(f"https://{region}.example.com/status").text
```

✅ Write the origin in the code, and put the value in the path:

```python
from urllib.parse import quote

import httpx
from fastapi import APIRouter

router = APIRouter()


@router.get("/items/{item}")
def show(item: str) -> str:
    return httpx.get(f"https://api.example.com/items/{quote(item, safe='')}").text
```

✅ Or check the host against a list. httpx follows no redirect unless you ask it to, and a redirect would leave the list:

```python
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException

router = APIRouter()
HOSTS = frozenset({"hooks.example.com"})


@router.post("/hooks")
def call(url: str) -> int:
    if urlsplit(url).hostname not in HOSTS:
        raise HTTPException(status_code=422)
    return httpx.post(url).status_code
```

## python-path-traversal

**Severity:** 🟠 High

`ROOT / name` leaves the folder when the name is `../../etc/passwd`, and forgets the folder when it is `/etc/passwd`. The name of an uploaded file comes from the caller too. The target of a `rename()`, a `move()` or a `copy()` counts when it is a path or is called on one, so `playlist.rename(title)` passes.

❌ A name from the query:

```python
from pathlib import Path

from fastapi import APIRouter

router = APIRouter()
ROOT = Path("/srv/files")


@router.get("/files")
def show(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")
```

❌ A check without `resolve()`. `/srv/files/../key` is "relative to" `/srv/files`:

```python
from pathlib import Path

from fastapi import APIRouter, HTTPException

router = APIRouter()
ROOT = Path("/srv/files")


@router.get("/files")
def show(name: str) -> str:
    path = ROOT / name
    if not path.is_relative_to(ROOT):
        raise HTTPException(status_code=404)
    return path.read_text(encoding="utf-8")
```

✅ Keep the last part of the name alone, or resolve the path and then check it:

```python
from pathlib import Path

from fastapi import APIRouter, HTTPException, UploadFile

router = APIRouter()
ROOT = Path("/srv/files")


@router.post("/files")
def upload(file: UploadFile) -> None:
    name = Path(file.filename or "file").name
    (ROOT / name).write_bytes(file.file.read())


@router.get("/files")
def show(name: str) -> str:
    path = (ROOT / name).resolve()
    if not path.is_relative_to(ROOT):
        raise HTTPException(status_code=404)
    return path.read_text(encoding="utf-8")
```

## python-tar-fully-trusted

**Severity:** 🟠 High

Whoever packed an archive chose the path of each file in it, and `../../etc/cron.d/job` is one. Since Python 3.14 `tarfile` refuses such a path, unless the code asks for the filter that trusts everything.

❌ The check is turned off:

```python
import tarfile


def unpack(file: str) -> None:
    with tarfile.open(file) as archive:
        archive.extractall("/srv/files", filter="fully_trusted")
```

✅ Python's default, the filter `data`:

```python
import tarfile


def unpack(file: str) -> None:
    with tarfile.open(file) as archive:
        archive.extractall("/srv/files")
```

## python-tls-verify-off

**Severity:** 🟠 High

With the certificate check off, anyone on the way can answer as the server and read every request. Ruff reports `verify=False` and an unverified context. This rule has the same switch as an attribute, and behind a constant.

❌ The context checks nothing:

```python
import ssl


def context() -> ssl.SSLContext:
    made = ssl.create_default_context()
    made.check_hostname = False
    made.verify_mode = ssl.CERT_NONE
    return made
```

❌ Any server with a real certificate can answer, whatever its name:

```python
import ssl


def context() -> ssl.SSLContext:
    made = ssl.create_default_context()
    made.check_hostname = False
    return made
```

❌ The switch has a name:

```python
import httpx

VERIFY = False


def orders() -> str:
    return httpx.get("https://api.example.com/orders", verify=VERIFY).text
```

✅ Trust the private authority:

```python
import ssl


def context() -> ssl.SSLContext:
    return ssl.create_default_context(cafile="ca.pem")
```

**Known limits:** The rule follows `verify=VERIFY` to a plain `VERIFY = False` in the same file, in a call on `httpx` or `requests` themselves. It doesn't follow a setting, an attribute (`self.verify`), a constant from another file, or a name that is assigned twice.

## python-http-timeout

**Severity:** 🟡 Medium

A server that stops answering holds the call, and the request that waits for it, forever. Ruff reports the functions and the clients of httpx. This rule has a call on a client, a socket and a mail server.

❌ One call takes the client's deadline off:

```python
import httpx


def orders(client: httpx.Client) -> str:
    return client.get("https://api.example.com/orders", timeout=None).text
```

❌ The standard library has no deadline of its own:

```python
import smtplib


def server() -> smtplib.SMTP:
    return smtplib.SMTP("smtp.example.com", 587)
```

✅ Say how long, in seconds:

```python
import smtplib

import httpx


def orders(client: httpx.Client) -> str:
    return client.get("https://api.example.com/orders", timeout=30).text


def server() -> smtplib.SMTP:
    return smtplib.SMTP("smtp.example.com", 587, timeout=10)
```

✅ A stream may stay quiet for as long as it likes, and still has to connect:

```python
import httpx


def stream() -> httpx.Client:
    return httpx.Client(timeout=httpx.Timeout(5, read=None))
```

## python-unsafe-deserialization

**Severity:** 🟠 High

Loaders that reconstruct arbitrary Python objects run code embedded in the input. Ruff reports `pickle` and `yaml.load()`. This rule covers `yaml.unsafe_load()`, `yaml.full_load()`, `yaml.load_all()` without a safe loader, `_pickle`, `cloudpickle`, `joblib.load()`, `numpy.load(..., allow_pickle=True)`, also as its third argument, and `torch.load(..., weights_only=False)`.

❌ Unsafe YAML and pickle loaders:

```python
import yaml


def read_config(raw: str) -> object:
    return yaml.full_load(raw)
```

```python
import torch


def read_weights(path: str) -> object:
    return torch.load(path, weights_only=False)
```

✅ Use safe loaders that only build plain data:

```python
import torch
import yaml


def read_config(raw: str) -> object:
    return yaml.safe_load(raw)


def read_weights(path: str) -> object:
    return torch.load(path, weights_only=True)
```

## Rules of other tools

- **Ruff**: `ruff rule <CODE>` prints the page of a rule, and [docs.astral.sh/ruff/rules](https://docs.astral.sh/ruff/rules/) has all of them. [ruff.yaml](ruff.yaml) says why each is on or off.
- **ty**: `ty explain rule <name>` prints the page of a rule, and [docs.astral.sh/ty/reference/rules](https://docs.astral.sh/ty/reference/rules/) has all of them. [ty.yaml](ty.yaml) says why each is on or off.
- **TID251** is where the picks are: [picks.yaml](picks.yaml) says what each banned name is replaced by.
