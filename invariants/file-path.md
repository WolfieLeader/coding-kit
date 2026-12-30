# A caller's name can't leave the folder

The name `../../etc/passwd` walks out of the folder it is joined to. Open files through something that stays inside.

Checked by `coding-kit.path-traversal` (TypeScript), `G703` or `osroot` (Go), `python-path-traversal` (Python), `file-path` (Blood) and `rust-path-traversal` (Rust).

## Bad: the name is joined to the folder

```ts
import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const app = new Hono().get("/file", async (c) => {
  const path = join("/srv/files", c.req.query("name") ?? "");
  return c.text(await readFile(path, "utf8")); // bad
});
```

```go
package files

import (
	"net/http"
	"os"
	"path/filepath"
)

func download(w http.ResponseWriter, r *http.Request) {
	if _, err := os.Stat(filepath.Join("/srv/files", r.FormValue("name"))); err != nil { // bad
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusOK)
}
```

```py
from pathlib import Path

from fastapi import FastAPI

app = FastAPI()
ROOT = Path("/srv/files")


@app.get("/file")
def download(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")  # bad
```

```blood
namespace app

pub fn download(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let name = req.param(0) ?? ""
    http.Response.ok(std.sys.Fs.read_text("/srv/files/$name")?) // bad
}
```

```rs
use axum::Path;

pub fn download(Path(name): Path<String>) -> std::io::Result<String> {
    std::fs::read_to_string(format!("/srv/files/{name}")) // bad
}
```

## Bad: a check that also lets the folder's neighbours in

```ts
import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = "/srv/files";

export const app = new Hono().get("/file", async (c) => {
  const path = resolve(ROOT, c.req.query("name") ?? "");
  if (!path.startsWith(ROOT)) return c.text("not found", 404);
  return c.text(await readFile(path, "utf8")); // bad
});
```

```go
package files

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

func download(w http.ResponseWriter, r *http.Request) {
	path := filepath.Join("/srv/files", r.FormValue("name"))
	if !strings.HasPrefix(path, "/srv/files") {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if _, err := os.Stat(path); err != nil { // bad
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusOK)
}
```

```py
from pathlib import Path

from fastapi import FastAPI, HTTPException

app = FastAPI()
ROOT = Path("/srv/files")


@app.get("/file")
def download(name: str) -> str:
    path = (ROOT / name).resolve()
    if not str(path).startswith(str(ROOT)):
        raise HTTPException(status_code=404)
    return path.read_text(encoding="utf-8")  # bad
```

```blood
namespace app

pub fn download(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let path = "/srv/files/${req.param(0) ?? ""}"
    if !path.starts_with("/srv/files") { return http.Response.status(404) }
    http.Response.ok(std.sys.Fs.read_text(path)?) // bad
}
```

```rs
use axum::Path;

pub fn download(Path(name): Path<String>) -> std::io::Result<Option<String>> {
    let path = format!("/srv/files/{name}");
    if !path.starts_with("/srv/files") {
        return Ok(None);
    }
    std::fs::read_to_string(path).map(Some) // bad
}
```

## Bad: the name comes in the body

```ts
import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const app = new Hono().post("/file", async (c) => {
  const body = await c.req.parseBody();
  return c.text(await readFile(join("/srv/files", String(body["name"])), "utf8")); // bad
});
```

```go
package files

import (
	"encoding/json/v2"
	"net/http"
	"os"
	"path/filepath"
)

func remove(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string `json:"name"`
	}
	if err := json.UnmarshalRead(http.MaxBytesReader(w, r.Body, 1<<20), &in); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if err := os.Remove(filepath.Join("/srv/files", in.Name)); err != nil { // bad
		w.WriteHeader(http.StatusNotFound)
	}
}
```

```py
from pathlib import Path

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()
ROOT = Path("/srv/files")


class Named(BaseModel):
    name: str


@app.post("/file")
def download(named: Named) -> str:
    return (ROOT / named.name).read_text(encoding="utf-8")  # bad
```

```blood
namespace app

@derive(std.Json)
pub struct Named { name: str }

pub fn download(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed, http.Answered } {
    let named = req.json<Named>()?
    http.Response.ok(std.sys.Fs.read_text("/srv/files/${named.name}")?) // bad
}
```

```rs
use axum::Json;

pub struct Named {
    name: String,
}

pub fn download(Json(named): Json<Named>) -> std::io::Result<String> {
    std::fs::read_to_string(format!("/srv/files/{}", named.name)) // bad
}
```

## Good: nothing outside the folder opens

```ts
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

export const app = new Hono().get("/files/*", serveStatic({ root: "/srv/public" }));
```

```go
package files

import (
	"net/http"
	"os"
)

func download(w http.ResponseWriter, r *http.Request, root *os.Root) {
	file, err := root.Open(r.FormValue("name"))
	if err != nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	defer file.Close()
	w.WriteHeader(http.StatusOK)
}
```

```py
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

app = FastAPI()
app.mount("/files", StaticFiles(directory="/srv/public"))
```

```blood
namespace app

pub enum Report { Daily, Weekly }

pub fn download(report: Report) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let path = match report {
        .Daily => "/srv/files/daily.txt",
        .Weekly => "/srv/files/weekly.txt",
    }
    http.Response.ok(std.sys.Fs.read_text(path)?)
}
```

```rs
pub enum Report {
    Daily,
    Weekly,
}

pub fn download(report: &Report) -> std::io::Result<String> {
    let path = match report {
        Report::Daily => "/srv/files/daily.txt",
        Report::Weekly => "/srv/files/weekly.txt",
    };
    std::fs::read_to_string(path)
}
```

## Look-alike: a file that the settings name

```ts
import { readFile } from "node:fs/promises";

export async function load(config: { readonly path: string }) {
  return await readFile(config.path, "utf8");
}
```

```go
package files

import (
	"fmt"
	"os"
)

type config struct{ Path string }

func load(c config) ([]byte, error) {
	data, err := os.ReadFile(c.Path)
	if err != nil {
		return nil, fmt.Errorf("load: %w", err)
	}
	return data, nil
}
```

```py
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Config:
    path: Path


def load(config: Config) -> str:
    return config.path.read_text(encoding="utf-8")
```

```blood
namespace app

pub struct Config { path: str }

pub fn load(config: Config) -> str needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    std.sys.Fs.read_text(config.path)?
}
```

```rs
pub struct Config {
    pub path: String,
}

pub fn load(config: &Config) -> std::io::Result<String> {
    std::fs::read_to_string(&config.path)
}
```

## Look-alike: a name that is checked to stay inside

```ts
import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

const ROOT = "/srv/files";

export const app = new Hono().get("/file", async (c) => {
  const path = resolve(ROOT, c.req.query("name") ?? "");
  if (!path.startsWith(ROOT + sep)) return c.text("not found", 404);
  return c.text(await readFile(path, "utf8"));
});
```

```go
package files

import (
	"net/http"
	"os"
	"path/filepath"
)

func download(w http.ResponseWriter, r *http.Request) {
	name := r.FormValue("name")
	if !filepath.IsLocal(name) {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if _, err := os.Stat(filepath.Join("/srv/files", name)); err != nil { // reported
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusOK)
}
```

> **Go differs:** gosec doesn't know `filepath.IsLocal`, and passes `os.Root`, which also stops a symbolic link.

```py
from pathlib import Path

from fastapi import FastAPI, HTTPException

app = FastAPI()
ROOT = Path("/srv/files")


@app.get("/file")
def download(name: str) -> str:
    path = (ROOT / name).resolve()
    if not path.is_relative_to(ROOT):
        raise HTTPException(status_code=404)
    return path.read_text(encoding="utf-8")
```

```blood
namespace app

pub fn download(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let name = req.param(0) ?? ""
    if name.contains("/") || name.contains("..") { return http.Response.status(404) }
    http.Response.ok(std.sys.Fs.read_text("/srv/files/$name")?)
}
```

```rs
use axum::Path;

const ROOT: &str = "/srv/files";

pub fn download(Path(name): Path<String>) -> std::io::Result<Option<String>> {
    let path = std::path::Path::new(ROOT).join(name).canonicalize()?;
    if !path.starts_with(ROOT) {
        return Ok(None);
    }
    std::fs::read_to_string(path).map(Some)
}
```
