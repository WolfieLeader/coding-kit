# A site is known by its whole name

`https://evil-example.com` ends in `example.com` too, and anyone can register it.

Checked by `require-origin-check` (TypeScript), `origincheck` (Go), `known-origin` (Python), `origin-check` (Blood) and `known-origin` (Rust).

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

```py
def is_ours(origin: str) -> bool:
    return origin.endswith("example.com")  # bad
```

```blood
namespace app

pub fn is_ours(origin: str) -> bool { origin.ends_with("example.com") } // bad
```

```rs
pub fn is_ours(origin: &str) -> bool {
    origin.ends_with("example.com") // bad
}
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

```py
OURS = frozenset({"https://example.com", "https://app.example.com"})


def is_ours(origin: str) -> bool:
    return origin in OURS
```

```blood
namespace app

pub fn is_ours(origin: str) -> bool { origin == "https://example.com" || origin == "https://app.example.com" }
```

```rs
const OURS: [&str; 2] = ["https://example.com", "https://app.example.com"];

pub fn is_ours(origin: &str) -> bool {
    OURS.contains(&origin)
}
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

```py
from urllib.parse import urlsplit


def is_ours(origin: str) -> bool:
    return (urlsplit(origin).hostname or "").endswith(".example.com")
```

```blood
namespace app

pub fn is_ours(host: str) -> bool { host == "example.com" || host.ends_with(".example.com") }
```

```rs
pub fn is_ours(host: &str) -> bool {
    host == "example.com" || host.ends_with(".example.com")
}
```
