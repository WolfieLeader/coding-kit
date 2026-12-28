# A link to our site doesn't start from the request

Whoever sends a request writes its Host header too. A link in a mail that is built from it opens the site that they picked, with the token in it.

Checked by `no-host-header-link` (TypeScript), `hostlink` (Go) and `host-link` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: the reset link starts with the Host header

```ts
import { Hono } from "hono";

import { sendMail } from "./mail.ts";

export const app = new Hono().post("/forgot", async (c) => {
  await sendMail(`https://${c.req.header("host")}/reset?token=${crypto.randomUUID()}`); // bad
  return c.body(null, 204);
});
```

```go
package reset

import "net/http"

func forgot(r *http.Request, token string, mail func(string) error) error {
	return mail("https://" + r.Host + "/reset?token=" + token) // bad
}
```

```blood
namespace app

pub fn reset_link(req: http.Request, token: str) -> str {
    let host = req.header("host") ?? ""
    "https://$host/reset?token=$token" // bad
}
```

## Good: our address comes from the config

```ts
import { Hono } from "hono";

import { env } from "./env.ts";
import { sendMail } from "./mail.ts";

export const app = new Hono().post("/forgot", async (c) => {
  await sendMail(`${env.SITE_URL}/reset?token=${crypto.randomUUID()}`);
  return c.body(null, 204);
});
```

```go
package reset

func forgot(site, token string, mail func(string) error) error {
	return mail(site + "/reset?token=" + token)
}
```

```blood
namespace app

pub fn reset_link(site: str, token: str) -> str { "$site/reset?token=$token" }
```

## Look-alike: a host from our own list

```ts
import { Hono } from "hono";

import { sendMail } from "./mail.ts";

const HOSTS = new Set(["example.com", "example.org"]);

export const app = new Hono().post("/forgot", async (c) => {
  const host = c.req.header("host") ?? "";
  if (!HOSTS.has(host)) return c.body(null, 400);
  await sendMail(`https://${host}/reset?token=${crypto.randomUUID()}`);
  return c.body(null, 204);
});
```

```go
package reset

import "net/http"

func forgot(r *http.Request, hosts map[string]bool, token string, mail func(string) error) error {
	if !hosts[r.Host] {
		return nil
	}
	return mail("https://" + r.Host + "/reset?token=" + token)
}
```

```blood
namespace app

pub fn reset_link(req: http.Request, hosts: Vec<str>, token: str) -> Option<str> {
    let host = req.header("host") ?? ""
    if !hosts.contains(host) { return .None }
    .Some("https://$host/reset?token=$token")
}
```
