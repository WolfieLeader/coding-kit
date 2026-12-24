# wirealloc

Check a length from the network before you allocate it.

**Severity:** 🟠 High · **Stack:** Networking · **Runs:** Always

## Why

Four bytes can say "4 GB follows". The program reserves that memory before anything else has arrived.

## ❌ Bad

```go
import "encoding/binary"

func buffer(header []byte) []byte {
	size := binary.BigEndian.Uint32(header)

	return make([]byte, size)
}
```

## ✅ Good

```go
import (
	"encoding/binary"
	"errors"
)

const maxFrame = 1 << 20

func buffer(header []byte) ([]byte, error) {
	size := binary.BigEndian.Uint32(header)
	if size > maxFrame {
		return nil, errors.New("the frame is too large")
	}

	return make([]byte, size), nil
}
```

## Details

A 32- or 64-bit length decoded with `encoding/binary` (`Uint32`, `Uint64`, `Uvarint`, `ReadUvarint`, `binary.Read`) that sizes `make` (a slice, a map or a channel) or `Grow` before it is compared with a maximum (a comparison with 0 does not count), passed to a function, or set again. A length in the call itself counts, and so does one with something added to it. `make([]byte, min(n, max))` is bounded, and so is what a length leaves of a buffer (`len(b) - n`).

**It can't see** a length kept in a field (`frame.size`), or one that a function of your own returns.
