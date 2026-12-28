# A site is known by its whole name

`https://evil-example.com` ends in `example.com` too, and anyone can register it.

Checked by `require-origin-check` (TypeScript), `origincheck` (Go) and `origin-check` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: the end of the name is enough

```ts
export function isOurs(origin: string) {
  return origin.endsWith("example.com"); // bad
}
```

```go
package origins

import "strings"

func isOurs(origin string) bool {
	return strings.HasSuffix(origin, "example.com") // bad
}
```

```blood
namespace app

pub fn is_ours(origin: str) -> bool { origin.ends_with("example.com") } // bad
```

## Good: the origin is in our list

```ts
const OURS = new Set(["https://example.com", "https://app.example.com"]);

export function isOurs(origin: string) {
  return OURS.has(origin);
}
```

```go
package origins

func isOurs(origin string) bool {
	return origin == "https://example.com" || origin == "https://app.example.com"
}
```

```blood
namespace app

pub fn is_ours(origin: str) -> bool { origin == "https://example.com" || origin == "https://app.example.com" }
```

## Look-alike: a parsed host that ends in our name and its dot

```ts
export function isOurs(origin: string) {
  return new URL(origin).hostname.endsWith(".example.com");
}
```

```go
package origins

import (
	"net/url"
	"strings"
)

func isOurs(origin *url.URL) bool {
	return strings.HasSuffix(origin.Hostname(), ".example.com")
}
```

```blood
namespace app

pub fn is_ours(host: str) -> bool { host == "example.com" || host.ends_with(".example.com") }
```
