# An internal error's text stays in the log

A database's error names tables, hosts and values. Log it, and tell the caller only that something went wrong.

Checked by `no-sensitive-output` (TypeScript), `httperrortext` (Go), `error-text` (Python), `error-text` (Blood) and `error-text` (Rust).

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

```py
from collections.abc import Callable

from fastapi import HTTPException


def count(run: Callable[[], int]) -> int:
    try:
        return run()
    except OSError as error:
        raise HTTPException(status_code=500, detail=str(error)) from error  # bad
```

```blood
namespace app

pub fn count() -> http.Response needs { sql.Db } {
    let text = try { "${sql"SELECT count(*) FROM users WHERE true".scalar<i64>()?}" } catch { e => "failed: $e" }
    http.Response.ok(text) // bad
}
```

```rs
use std::io;

use axum::http::StatusCode;

pub fn count(found: io::Result<u64>) -> Result<String, (StatusCode, String)> {
    found
        .map(|count| count.to_string())
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string())) // bad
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

```py
from collections.abc import Callable

from fastapi.responses import JSONResponse


def count(run: Callable[[], int]) -> JSONResponse:
    try:
        return JSONResponse({"count": run()})
    except OSError as error:
        message = f"count failed: {error}"
        return JSONResponse({"error": message}, status_code=500)  # bad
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

```rs
use std::io;

use axum::http::StatusCode;

pub fn count(found: io::Result<u64>) -> (StatusCode, String) {
    match found {
        Ok(count) => (StatusCode::OK, count.to_string()),
        Err(err) => {
            let message = format!("count failed: {err}");
            (StatusCode::INTERNAL_SERVER_ERROR, message) // bad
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

```py
from collections.abc import Callable

from starlette.responses import Response


def count(run: Callable[[], int]) -> Response:
    try:
        return Response(str(run()))
    except OSError as error:
        return Response(repr(error), status_code=500)  # bad
```

> **No Blood case:** a handler returns its answer, and writes none by hand.

```rs
use std::io;

use axum::response::Response;

pub fn count(found: io::Result<u64>) -> Result<Response, String> {
    match found {
        Ok(count) => Response::builder().status(200).body(count.to_string()),
        Err(err) => Response::builder().status(500).body(format!("{err:?}")), // bad
    }
}
```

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

```py
import logging
from collections.abc import Callable

from fastapi import HTTPException

log = logging.getLogger(__name__)


def count(run: Callable[[], int]) -> int:
    try:
        return run()
    except OSError as error:
        log.exception("count failed")
        raise HTTPException(status_code=500, detail="internal error") from error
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

```rs
use std::io;

use axum::http::StatusCode;

pub fn count(found: io::Result<u64>, log: impl Fn(&str)) -> (StatusCode, String) {
    match found {
        Ok(count) => (StatusCode::OK, count.to_string()),
        Err(err) => {
            log(&format!("count failed: {err}"));
            (StatusCode::INTERNAL_SERVER_ERROR, "internal error".to_owned())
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

```py
from fastapi import HTTPException


def user(text: str) -> int:
    try:
        return int(text)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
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

```rs
use axum::http::StatusCode;

pub fn user(text: &str) -> Result<u64, (StatusCode, String)> {
    text.parse::<u64>()
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}
```
