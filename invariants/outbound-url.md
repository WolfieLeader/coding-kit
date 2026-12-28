# A caller can't choose which server we call

A server that fetches any address it is given also fetches the ones only it can reach: the cloud's metadata service and every internal API. Choose the host in the code.

Checked by `coding-kit.ssrf` (TypeScript), `G704` (Go), `python-ssrf` (Python), `request-url` (Blood) and `rust-ssrf` (Rust).

## Bad: the caller sends the address

```ts
import { Hono } from "hono";

export const app = new Hono().get("/proxy", async (c) => {
  const url = c.req.query("url") ?? "";
  const got = await fetch(url, { signal: AbortSignal.timeout(5000) }); // bad
  return c.json({ status: got.status });
});
```

```go
package proxy

import "net/http"

func proxy(w http.ResponseWriter, r *http.Request, client *http.Client) {
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, r.FormValue("url"), http.NoBody) // bad
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	got, err := client.Do(req) // bad
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	defer got.Body.Close()
	w.WriteHeader(got.StatusCode)
}
```

```py
import httpx
from fastapi import FastAPI

app = FastAPI()


@app.get("/proxy")
def proxy(url: str) -> int:
    return httpx.get(url).status_code  # bad
```

```blood
namespace app

pub fn proxy(req: http.Request) -> http.Response needs { http.Client } fails { http.ClientError } {
    let url = req.header("x-target") ?? ""
    http.Response.status(http.Client.get(url)?.status) // bad
}
```

```rs
use axum::Query;

pub async fn proxy(Query(url): Query<String>, client: reqwest::Client) -> Result<reqwest::Response, String> {
    client.get(url).send().await // bad
}
```

## Bad: the address is part of the request's body

```ts
import { Hono } from "hono";

export const app = new Hono().post("/hook", async (c) => {
  const body = await c.req.json<{ hook: { url: string } }>();
  const { url } = body.hook;
  const got = await fetch(url, { method: "POST", signal: AbortSignal.timeout(5000) }); // bad
  return c.json({ status: got.status });
});
```

```go
package proxy

import (
	"encoding/json"
	"net/http"
)

type hook struct{ URL string }

func send(w http.ResponseWriter, r *http.Request, client *http.Client) {
	var body hook
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, body.URL, http.NoBody) // bad
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	got, err := client.Do(req) // bad
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	defer got.Body.Close()
	w.WriteHeader(got.StatusCode)
}
```

> **Go differs:** gosec follows what the request's own methods return, and not a body that is decoded into a struct.

```py
import httpx
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()


class Hook(BaseModel):
    url: str


class Body(BaseModel):
    hook: Hook


@app.post("/hook")
def send(body: Body) -> int:
    url = body.hook.url
    return httpx.post(url).status_code  # bad
```

```blood
namespace app

@derive(std.Json)
pub struct Hook { url: str }

pub fn send(req: http.Request) -> u16 needs { http.Client } fails { http.ClientError, http.Answered } {
    let hook = req.json<Hook>()?
    http.Client.get(hook.url)?.status // bad
}
```

```rs
use axum::Json;

pub struct Hook {
    pub url: String,
}

pub async fn send(Json(hook): Json<Hook>, client: reqwest::Client) -> Result<reqwest::Response, String> {
    let Hook { url } = hook;
    client.post(url).send().await // bad
}
```

## Good: the host is ours

```ts
import { Hono } from "hono";

export const app = new Hono().get("/rate", async (c) => {
  const url = new URL("https://rates.example.com/v1/latest");
  url.searchParams.set("base", c.req.query("base") ?? "EUR");
  const got = await fetch(url, { signal: AbortSignal.timeout(5000) });
  return c.json({ status: got.status });
});
```

```go
package proxy

import (
	"net/http"
	"net/url"
)

func rate(w http.ResponseWriter, r *http.Request, client *http.Client) {
	query := url.Values{"base": {r.FormValue("base")}}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, "https://rates.example.com/v1/latest?"+query.Encode(), http.NoBody)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	got, err := client.Do(req)
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	defer got.Body.Close()
	w.WriteHeader(got.StatusCode)
}
```

```py
import httpx
from fastapi import FastAPI

app = FastAPI()


@app.get("/rate")
def rate(base: str = "EUR") -> int:
    return httpx.get("https://rates.example.com/v1/latest", params={"base": base}).status_code
```

```blood
namespace app

pub fn rate() -> http.Response needs { http.Client } fails { http.ClientError } {
    http.Response.status(http.Client.get("https://rates.example.com/v1/latest")?.status)
}
```

```rs
use axum::Query;

pub async fn rate(Query(base): Query<String>, client: reqwest::Client) -> Result<reqwest::Response, String> {
    let url = format!("https://rates.example.com/v1/latest?base={base}");
    client.get(url).send().await
}
```

## Look-alike: the address comes from the settings

```ts
export async function health(config: { readonly url: string }) {
  const got = await fetch(config.url, { signal: AbortSignal.timeout(5000) });
  return got.ok;
}
```

```go
package proxy

import (
	"context"
	"fmt"
	"net/http"
)

type config struct{ URL string }

func health(ctx context.Context, c config, client *http.Client) (int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.URL, http.NoBody)
	if err != nil {
		return 0, fmt.Errorf("health: %w", err)
	}
	got, err := client.Do(req)
	if err != nil {
		return 0, fmt.Errorf("health: %w", err)
	}
	defer got.Body.Close()
	return got.StatusCode, nil
}
```

```py
from dataclasses import dataclass

import httpx


@dataclass(frozen=True)
class Config:
    url: str


def health(config: Config) -> bool:
    return httpx.get(config.url).is_success
```

```blood
namespace app

pub struct Config { url: str }

pub fn health(config: Config) -> u16 needs { http.Client } fails { http.ClientError } {
    http.Client.get(config.url)?.status
}
```

```rs
pub struct Config {
    pub url: String,
}

pub async fn health(config: &Config, client: reqwest::Client) -> Result<reqwest::Response, String> {
    client.get(&config.url).send().await
}
```
