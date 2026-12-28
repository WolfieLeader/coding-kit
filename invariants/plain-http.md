# Nothing leaves our network without encryption

Everyone between us and the other machine can read and change what goes over `http://`, the token in its header included.

Checked by `no-plain-http` (TypeScript), `plainhttp` (Go), `plain-http` (Python), `plain-http` (Blood) and `plain-http` (Rust).

## Bad: a payment over http://

```ts
export async function charge(amount: number, signal: AbortSignal) {
  return await fetch("http://payments.example.com/charge", { method: "POST", body: String(amount), signal }); // bad
}
```

```go
package payments

import (
	"context"
	"net/http"
)

func charge(ctx context.Context) (*http.Request, error) {
	return http.NewRequestWithContext(ctx, http.MethodPost, "http://payments.example.com/charge", http.NoBody) // bad
}
```

```py
import httpx


async def charge(client: httpx.AsyncClient, amount: int) -> None:
    await client.post("http://payments.example.com/charge", json={"amount": amount})  # bad
```

```blood
namespace app

pub fn payments() -> http.ClientFetchConfig {
    http.ClientFetchConfig { allow_http: true } // bad
}
```

```rs
pub async fn charge(client: &reqwest::Client) -> Result<reqwest::Response, String> {
    client.post("http://payments.example.com/charge").send().await // bad
}
```

## Good: over https://

```ts
export async function charge(amount: number, signal: AbortSignal) {
  return await fetch("https://payments.example.com/charge", { method: "POST", body: String(amount), signal });
}
```

```go
package payments

import (
	"context"
	"net/http"
)

func charge(ctx context.Context) (*http.Request, error) {
	return http.NewRequestWithContext(ctx, http.MethodPost, "https://payments.example.com/charge", http.NoBody)
}
```

```py
import httpx


async def charge(client: httpx.AsyncClient, amount: int) -> None:
    await client.post("https://payments.example.com/charge", json={"amount": amount})
```

```blood
namespace app

pub fn charge(move card: http.ClientBody) -> u16 needs { http.Client } fails { http.ClientError } {
    http.Client.post("https://payments.example.com/charge", card)?.status
}
```

```rs
pub async fn charge(client: &reqwest::Client) -> Result<reqwest::Response, String> {
    client.post("https://payments.example.com/charge").send().await
}
```

## Look-alike: a service on this machine, and one in this cluster

```ts
export async function health(signal: AbortSignal) {
  return await Promise.all([
    fetch("http://localhost:8080/health", { signal }),
    fetch("http://billing.default.svc.cluster.local/health", { signal }),
  ]);
}
```

```go
package payments

import (
	"context"
	"net/http"
)

func health(ctx context.Context) (*http.Request, error) {
	return http.NewRequestWithContext(ctx, http.MethodGet, "http://localhost:8080/health", http.NoBody)
}

func billing(ctx context.Context) (*http.Request, error) {
	return http.NewRequestWithContext(ctx, http.MethodGet, "http://billing.default.svc.cluster.local/health", http.NoBody)
}
```

```py
import httpx


async def health(client: httpx.AsyncClient) -> None:
    await client.get("http://localhost:8080/health")
    await client.get("http://billing.default.svc.cluster.local/health")
```

```blood
namespace app

pub fn client_for(host: str) -> http.ClientFetchConfig {
    let is_ours = host == "localhost" || host.ends_with(".svc.cluster.local")
    if is_ours { return http.ClientFetchConfig { allow_http: true } }
    http.ClientFetchConfig {}
}
```

```rs
pub async fn health(client: &reqwest::Client) -> Result<reqwest::Response, String> {
    client.get("http://localhost:8080/health").send().await?;
    client.get("http://billing.default.svc.cluster.local/health").send().await
}
```
