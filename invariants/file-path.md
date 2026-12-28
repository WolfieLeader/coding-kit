# A caller's name can't leave the folder

The name `../../etc/passwd` walks out of the folder it is joined to. Open files through something that stays inside.

Checked by `coding-kit.path-traversal` (TypeScript), `G703` (Go) and `file-path` (Blood).

> **No Python case:** `python-path-traversal` checks it, and its cases are only in the kit's own tests yet.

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

```blood
namespace app

pub fn download(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let name = req.param(0) ?? ""
    http.Response.ok(std.sys.Fs.read_text("/srv/files/$name")?) // bad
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

```blood
namespace app

pub fn download(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let path = "/srv/files/${req.param(0) ?? ""}"
    if !path.starts_with("/srv/files") { return http.Response.status(404) }
    http.Response.ok(std.sys.Fs.read_text(path)?) // bad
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

```blood
namespace app

pub struct Config { path: str }

pub fn load(config: Config) -> str needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    std.sys.Fs.read_text(config.path)?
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

```blood
namespace app

pub fn download(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let name = req.param(0) ?? ""
    if name.contains("/") || name.contains("..") { return http.Response.status(404) }
    http.Response.ok(std.sys.Fs.read_text("/srv/files/$name")?)
}
```
