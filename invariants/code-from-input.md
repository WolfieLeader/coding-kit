# A request never picks the code that runs

A module, a plugin and a template are programs. Whoever picks one, or writes it, runs their code as our server.

Checked by `no-code-from-input` (TypeScript), `requestcode` (Go), `code-from-input` (Python) and `code-from-input` (Rust).

> **No Blood case:** its kit has no rule to compare yet.

## Bad: the request names the plugin

```ts
import { Hono } from "hono";

export const app = new Hono().get("/run", async (c) => {
  const plugin: unknown = await import(`./plugins/${c.req.query("name") ?? "main"}.ts`); // bad
  return c.json({ loaded: plugin !== undefined });
});
```

```go
package plugins

import (
	"net/http"
	"plugin"
)

func load(r *http.Request) (*plugin.Plugin, error) {
	return plugin.Open("/srv/plugins/" + r.FormValue("name")) // bad
}
```

```py
import importlib

from fastapi import FastAPI

app = FastAPI()


@app.get("/run")
def run(name: str) -> dict[str, bool]:
    plugin = importlib.import_module(f"plugins.{name}")  # bad
    return {"loaded": plugin is not None}
```

```rs
use axum::extract::Query;
use libloading::Library;

pub struct Run {
    pub name: String,
}

pub async fn run(Query(run): Query<Run>) -> Result<Library, String> {
    // SAFETY: a sample, and nothing runs it.
    unsafe { Library::new(format!("/srv/plugins/{}.so", run.name)) } // bad
}
```

## Good: we name it

```ts
import { Hono } from "hono";

export const app = new Hono().get("/run", async (c) => {
  const plugin: unknown = await import("./plugins/main.ts");
  return c.json({ loaded: plugin !== undefined });
});
```

```go
package plugins

import "plugin"

func load() (*plugin.Plugin, error) {
	return plugin.Open("/srv/plugins/main.so")
}
```

```py
import importlib

from fastapi import FastAPI

app = FastAPI()


@app.get("/run")
def run() -> dict[str, bool]:
    plugin = importlib.import_module("plugins.main")
    return {"loaded": plugin is not None}
```

```rs
use libloading::Library;

pub async fn run() -> Result<Library, String> {
    // SAFETY: a sample, and nothing runs it.
    unsafe { Library::new("/srv/plugins/main.so") }
}
```

## Look-alike: the request picks from our own list

```ts
import { Hono } from "hono";

const PLUGINS = {
  main: async (): Promise<unknown> => await import("./plugins/main.ts"),
  search: async (): Promise<unknown> => await import("./plugins/search.ts"),
};

export const app = new Hono().get("/run", async (c) => {
  const plugin = c.req.query("name") === "search" ? await PLUGINS.search() : await PLUGINS.main();
  return c.json({ loaded: plugin !== undefined });
});
```

```go
package plugins

import (
	"net/http"
	"os"
	"plugin"
)

func load(r *http.Request, known map[string]bool) (*plugin.Plugin, error) {
	name := r.FormValue("name")
	if !known[name] {
		return nil, os.ErrNotExist
	}
	return plugin.Open("/srv/plugins/" + name)
}
```

```py
import importlib

from fastapi import FastAPI, HTTPException

PLUGINS = frozenset({"main", "search"})

app = FastAPI()


@app.get("/run")
def run(name: str) -> dict[str, bool]:
    if name not in PLUGINS:
        raise HTTPException(404)
    plugin = importlib.import_module(f"plugins.{name}")
    return {"loaded": plugin is not None}
```

```rs
use axum::extract::Query;
use libloading::Library;

const PLUGINS: [&str; 2] = ["main", "search"];

pub struct Run {
    pub name: String,
}

pub async fn run(Query(run): Query<Run>) -> Result<Library, String> {
    if !PLUGINS.contains(&run.name.as_str()) {
        return Err("no such plugin".to_owned());
    }
    // SAFETY: a sample, and nothing runs it.
    unsafe { Library::new(format!("/srv/plugins/{}.so", run.name)) }
}
```
