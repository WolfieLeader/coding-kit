# A server proves who it is

With the certificate check off, anyone on the way can answer as the server and read every request. A private authority goes in the list of trusted ones.

Checked by `no-tls-verify-off` (TypeScript) and `G402` (Go).

> **No Blood case:** its HTTP client has no setting that turns the check off.

## Bad: the check is off

```ts
import { Agent } from "undici";

export const agent = new Agent({ connect: { rejectUnauthorized: false } }); // bad
```

```go
package client

import (
	"crypto/tls"
	"net/http"
	"time"
)

func newClient() *http.Client {
	return &http.Client{
		Timeout:   5 * time.Second,
		Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true, MinVersion: tls.VersionTLS12}}, // bad
	}
}
```

## Good: a private authority

```ts
import { Agent } from "undici";

export const newAgent = (ca: string) => new Agent({ connect: { ca } });
```

```go
package client

import (
	"crypto/tls"
	"crypto/x509"
	"net/http"
	"time"
)

func newClient(roots *x509.CertPool) *http.Client {
	return &http.Client{
		Timeout:   5 * time.Second,
		Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}},
	}
}
```

## Look-alike: the check, said out loud

```ts
import { Agent } from "undici";

export const agent = new Agent({ connect: { rejectUnauthorized: true } });
```

```go
package client

import "crypto/tls"

func config() *tls.Config {
	return &tls.Config{InsecureSkipVerify: false, MinVersion: tls.VersionTLS13}
}
```
