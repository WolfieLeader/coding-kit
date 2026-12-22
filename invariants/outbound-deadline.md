# Every outbound call has a deadline

A peer that stops answering must not hold a request, a goroutine or a connection forever. The caller sets the longest time it will wait.

Checked by `require-fetch-deadline` (TypeScript) and `httpclienttimeout` (Go).

## Bad: a call with no deadline

```ts
export const load = (url: string) => fetch(url, { redirect: "error" }); // bad
```

```go
package client

import "net/http"

var client = &http.Client{} // bad
```

## Bad: a deadline that is switched off

```ts
export const load = (url: string) => fetch(url, { redirect: "error", signal: null }); // bad
```

> **No Go case:** a Go client starts with no deadline, so `Timeout: 0` only says it out loud. That is the stream below.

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

## Look-alike: a stream that must stay open, and says so

> **No TypeScript case:** a stream passes the caller's `signal`, which is the case above.

```go
package client

import "net/http"

var client = &http.Client{Timeout: 0}
```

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
