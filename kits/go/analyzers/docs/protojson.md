# protojson

Write protobuf messages as JSON with `protojson`.

**Severity:** 🟡 Medium · **Stack:** Protobuf · **Runs:** Always

## Why

`encoding/json` doesn't know protobuf. It uses other field names, and breaks oneofs, enums and timestamps.

## ❌ Bad

```go
import (
	"encoding/json"

	"example.com/shop/orderpb"
)

func encode(order *orderpb.Order) ([]byte, error) {
	return json.Marshal(order)
}
```

## ✅ Good

```go
import (
	"google.golang.org/protobuf/encoding/protojson"

	"example.com/shop/orderpb"
)

func encode(order *orderpb.Order) ([]byte, error) {
	return protojson.Marshal(order)
}
```

## Details

A protobuf message (a type with `ProtoReflect() protoreflect.Message`) passed to `encoding/json` v1 or v2: it writes proto field names, not lowerCamelCase, and breaks oneofs, enums and well-known types. Fix: `protojson`. A message with its own `MarshalJSON`/`UnmarshalJSON` (v2: `MarshalJSONTo`/`UnmarshalJSONFrom`) is skipped.
