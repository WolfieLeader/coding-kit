# A server proves who it is

With the certificate check off, anyone on the way can answer as the server and read every request. A private authority goes in the list of trusted ones.

Checked by `no-tls-verify-off` (TypeScript), `G402` (Go), `S501` or `python-tls-verify-off` (Python) and `rust-tls-verify-off` (Rust).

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

```py
import ssl

import httpx

client = httpx.Client(verify=False)  # bad


def context() -> ssl.SSLContext:
    trusting = ssl.create_default_context()
    trusting.check_hostname = False
    trusting.verify_mode = ssl.CERT_NONE  # bad
    return trusting
```

```rs
use std::time::Duration;

pub fn new_client() -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder().timeout(Duration::from_secs(5));
    builder.danger_accept_invalid_certs(true).build() // bad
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

```py
import ssl

import httpx


def new_client(ca: str) -> httpx.Client:
    return httpx.Client(verify=ssl.create_default_context(cafile=ca))
```

```rs
use std::time::Duration;

pub fn new_client(cert: reqwest::Certificate) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .add_root_certificate(cert)
        .build()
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

```py
import ssl

import httpx

client = httpx.Client(verify=True)


def context() -> ssl.SSLContext:
    strict = ssl.create_default_context()
    strict.check_hostname = True
    strict.verify_mode = ssl.CERT_REQUIRED
    return strict
```

```rs
use std::time::Duration;

// The profile bans `danger_accept_invalid_certs(false)` too: a variable there turns the check off.
pub fn new_client() -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder().timeout(Duration::from_secs(5));
    builder.https_only(true).build()
}
```
