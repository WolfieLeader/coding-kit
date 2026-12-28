# Every outbound call has a deadline

A peer that stops answering must not hold a request, a goroutine or a connection forever. The caller sets the longest time it will wait.

Checked by `require-fetch-deadline` (TypeScript), `httpclienttimeout` (Go), `S113` or `python-http-timeout` (Python), `deadline-off` (Blood) and `rust-unbounded-client` or `clippy::disallowed_methods` (Rust).

## Bad: a call with no deadline

```ts
export const load = (url: string) => fetch(url, { redirect: "error" }); // bad
```

```go
package client

import "net/http"

var client = &http.Client{} // bad
```

```py
import requests


def load(url: str) -> requests.Response:
    return requests.get(url)  # bad
```

> **No Blood case:** its client gives up after 60 seconds unless the code says otherwise.

```rs
pub fn load() -> reqwest::Client {
    reqwest::Client::new() // bad
}
```

## Bad: a deadline that is switched off

```ts
export const load = (url: string) => fetch(url, { redirect: "error", signal: null }); // bad
```

> **No Go case:** a Go client starts with no deadline, so `Timeout: 0` only says it out loud. That is the stream below.

```py
import httpx


def load(url: str) -> httpx.Response:
    return httpx.get(url, timeout=None)  # bad
```

```blood
namespace app

pub fn timeout() -> http.ClientTimeout {
    http.ClientTimeout { connect_ms: 5_000, total_ms: 0 } // bad
}
```

> **No Rust case:** `reqwest::ClientBuilder` has no setting that switches a timeout back off; omitting `.timeout(...)` is the case above.

## Bad: a deadline on something else

```ts
import { server } from "./server.ts";

export async function restart(url: string): Promise<Response> {
  await server.close({ signal: AbortSignal.timeout(5000) });
  return fetch(url, { redirect: "error" }); // bad
}
```

```go
package client

import (
	"context"
	"net/http"
	"time"
)

func restart(ctx context.Context, server *http.Server, url string) (*http.Response, error) {
	client := &http.Client{} // bad
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		return nil, err
	}
	return client.Get(url)
}
```

```py
import asyncio

import httpx


async def restart(server: asyncio.Server, client: httpx.AsyncClient, url: str) -> httpx.Response:
    async with asyncio.timeout(5):
        await server.wait_closed()
    return await client.get(url, timeout=None)  # bad
```

> **No Blood case:** its client gives up after 60 seconds unless the code says otherwise.

```rs
use std::time::Duration;

pub fn restart() -> Result<reqwest::Client, String> {
    let _shutdown_budget = Duration::from_secs(5);
    reqwest::Client::builder().build() // bad
}
```

## Good: a deadline on the call

```ts
export const load = (url: string) => fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
```

```go
package client

import (
	"net/http"
	"time"
)

var client = &http.Client{Timeout: 5 * time.Second}
```

```py
import httpx


def load(url: str) -> httpx.Response:
    return httpx.get(url, timeout=5)
```

```blood
namespace app

pub fn load(url: str) -> http.ClientRequest {
    http.ClientRequest.get(url).with_timeout(http.ClientTimeout { total_ms: 5_000 })
}
```

```rs
use std::time::Duration;

pub fn load() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().timeout(Duration::from_secs(5)).build()
}
```

## Look-alike: the deadline is set in another statement

```ts
export function load(url: string) {
  const init = { redirect: "error", signal: AbortSignal.timeout(5000) } as const;
  return fetch(url, init);
}
```

```go
package client

import (
	"net/http"
	"time"
)

func newClient(wait time.Duration) *http.Client {
	c := &http.Client{}
	c.Timeout = wait
	return c
}
```

```py
import httpx


def new_client(seconds: float) -> httpx.Client:
    client = httpx.Client()
    client.timeout = httpx.Timeout(seconds)
    return client
```

```blood
namespace app

pub fn timeout(wait: u64) -> http.ClientTimeout {
    let timeout = http.ClientTimeout.default()
    timeout.total_ms = wait
    timeout
}
```

```rs
use std::time::Duration;

pub fn new_client(wait: Duration) -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder();
    let builder = builder.timeout(wait);
    builder.build()
}
```

## Look-alike: the caller brings the deadline

```ts
export const load = (url: string, signal: AbortSignal) => fetch(url, { redirect: "error", signal });
```

```go
package client

import (
	"context"
	"net/http"
	"time"
)

func load(ctx context.Context, url string) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		return nil, err
	}
	client := &http.Client{}
	return client.Do(req)
}
```

```py
import httpx


async def load(client: httpx.AsyncClient, url: str, seconds: float) -> httpx.Response:
    return await client.get(url, timeout=seconds)
```

```blood
namespace app

pub fn load(url: str, timeout: http.ClientTimeout) -> http.ClientRequest {
    http.ClientRequest.get(url).with_timeout(timeout)
}
```

```rs
use std::time::Duration;

pub fn load(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder().timeout(timeout).build()
}
```

## Look-alike: a stream that must stay open, and says so

> **No TypeScript case:** a stream passes the caller's `signal`, which is the case above.

```go
package client

import "net/http"

var client = &http.Client{Timeout: 0}
```

```py
import httpx

client = httpx.Client(timeout=httpx.Timeout(5, read=None))
```

```blood
namespace app

pub fn timeout() -> http.ClientTimeout { http.ClientTimeout.streaming() }
```

> **No Rust case:** streaming requests use a dedicated client or per-request timeout rather than a streaming preset.

## Look-alike: something else with the same name

```ts
type Cache = { fetch: (key: string) => string };
export const read = (cache: Cache, key: string) => cache.fetch(key);
```

```go
package client

type Client struct{ Name string }

var client = &Client{}
```

```py
class Cache:
    def get(self, key: str, timeout: float | None) -> str:
        return f"{key} {timeout}"


def read(cache: Cache, key: str) -> str:
    return cache.get(key, timeout=None)
```

```blood
namespace app

pub struct Report { total_ms: u64 }

pub fn empty() -> Report { Report { total_ms: 0 } }
```

```rs
pub struct Client {
    pub name: String,
}

impl Client {
    #[must_use]
    pub fn new() -> Self {
        Self { name: String::new() }
    }
}
```
