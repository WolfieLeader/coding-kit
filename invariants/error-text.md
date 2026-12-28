# An internal error's text stays in the log

A database's error names tables, hosts and values. Log it, and tell the caller only that something went wrong.

Checked by `no-sensitive-output` (TypeScript), `httperrortext` (Go) and `error-text` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: the caller reads our error

```ts
import { Hono } from "hono";

export const app = new Hono().onError((err, c) => c.json({ error: err.message }, 500)); // bad
```

```go
package api

import "net/http"

func count(w http.ResponseWriter, _ *http.Request, run func() error) {
	if err := run(); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError) // bad
	}
}
```

```blood
namespace app

pub fn count() -> http.Response needs { sql.Db } {
    let text = try { "${sql"SELECT count(*) FROM users WHERE true".scalar<i64>()?}" } catch { e => "failed: $e" }
    http.Response.ok(text) // bad
}
```

## Bad: the text gets a name first

```ts
import { Hono } from "hono";

export const app = new Hono().onError((err, c) => {
  const message = `count failed: ${err.message}`;
  return c.json({ error: message }, 500); // bad
});
```

```go
package api

import (
	"fmt"
	"net/http"
)

func count(w http.ResponseWriter, _ *http.Request, run func() error) {
	if err := run(); err != nil {
		message := fmt.Sprintf("count failed: %v", err)
		http.Error(w, message, http.StatusInternalServerError) // bad
	}
}
```

```blood
namespace app

pub fn count() -> http.Response needs { sql.Db } {
    try { http.Response.ok("${sql"SELECT count(*) FROM users WHERE true".scalar<i64>()?}") } catch {
        e => {
            let message = "count failed: $e"
            http.Response.ok(message) // bad
        }
    }
}
```

## Bad: the answer is written by hand

```ts
export async function count(run: () => Promise<number>): Promise<Response> {
  try {
    return Response.json({ count: await run() });
  } catch (error) {
    return new Response(String(error), { status: 500 }); // bad
  }
}
```

```go
package api

import (
	"encoding/json"
	"net/http"
)

func count(w http.ResponseWriter, _ *http.Request, run func() error) {
	if err := run(); err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()}) // bad
	}
}
```

> **No Blood case:** a handler returns its answer, and writes none by hand.

## Good: a fixed answer, and the error in the log

```ts
import { Hono } from "hono";

type Log = { readonly error: (fields: object, message: string) => void };

export const routes = (log: Log) =>
  new Hono().onError((err, c) => {
    log.error({ err }, "request failed");
    return c.json({ error: "internal" }, 500);
  });
```

```go
package api

import (
	"log/slog"
	"net/http"
)

func count(w http.ResponseWriter, r *http.Request, log *slog.Logger, run func() error) {
	if err := run(); err != nil {
		log.ErrorContext(r.Context(), "count failed", slog.Any("error", err))
		http.Error(w, "internal error", http.StatusInternalServerError)
	}
}
```

```blood
namespace app

pub fn count() -> http.Response needs { sql.Db, std.Log } {
    try { http.Response.ok("${sql"SELECT count(*) FROM users WHERE true".scalar<i64>()?}") } catch {
        e => {
            let text = "$e"
            std.Log.error("count failed", [.Str("error", text)])
            http.Response.status(500)
        }
    }
}
```

## Look-alike: what the caller did wrong

```ts
import { Hono } from "hono";

export const app = new Hono().get("/users/:id", (c) => {
  const id = Number(c.req.param("id"));
  return Number.isInteger(id) ? c.json({ id }) : c.json({ error: "id is not a number" }, 400);
});
```

```go
package api

import (
	"net/http"
	"strconv"
)

func user(w http.ResponseWriter, r *http.Request) {
	if _, err := strconv.Atoi(r.PathValue("id")); err != nil {
		http.Error(w, "id is not a number", http.StatusBadRequest)
	}
}
```

```blood
namespace app

pub fn user(req: http.Request) -> http.Response {
    match req.param(0) {
        .Some(id) => http.Response.ok(id),
        .None => http.Response.status(400),
    }
}
```
