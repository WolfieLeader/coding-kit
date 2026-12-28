# A request never picks the code that runs

A module, a plugin and a template are programs. Whoever picks one, or writes it, runs their code as our server.

Checked by `no-code-from-input` (TypeScript) and `requestcode` (Go).

> **No Python case:** `S102` and `S307` report each `exec` and `eval`, whatever it runs, so there is no request to follow.

> **No Blood case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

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
