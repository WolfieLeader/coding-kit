package a

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"slices"
)

const maxFrame = 1 << 20

var errTooLarge = errors.New("frame too large")

func badBigEndian(r io.Reader, header []byte) ([]byte, error) {
	n := binary.BigEndian.Uint32(header)
	buf := make([]byte, n) // want "n comes from the wire and sizes an allocation with no limit"
	_, err := io.ReadFull(r, buf)

	return buf, err
}

func badVarint(r *bufio.Reader) ([]byte, error) {
	size, err := binary.ReadUvarint(r)
	if err != nil {
		return nil, err
	}

	buf := make([]byte, 0, int(size)) // want "size comes from the wire"

	return buf, nil
}

func badRead(r io.Reader, b *bytes.Buffer) error {
	var length uint64
	if err := binary.Read(r, binary.LittleEndian, &length); err != nil {
		return err
	}

	b.Grow(int(length)) // want "length comes from the wire"

	return nil
}

func goodChecked(r io.Reader, header []byte) ([]byte, error) {
	n := binary.BigEndian.Uint32(header)
	if n > maxFrame {
		return nil, errTooLarge
	}

	buf := make([]byte, n)
	_, err := io.ReadFull(r, buf)

	return buf, err
}

func goodClamped(header []byte) []byte {
	n := int(binary.LittleEndian.Uint64(header))
	n = min(n, maxFrame)

	return make([]byte, n)
}

func goodValidated(header []byte, valid func(uint32) error) ([]byte, error) {
	n := binary.BigEndian.Uint32(header)
	if err := valid(n); err != nil {
		return nil, err
	}

	return make([]byte, n), nil
}

// A 16-bit length cannot ask for more than 64 KiB.
func goodNarrow(header []byte) []byte {
	n := binary.BigEndian.Uint16(header)

	return make([]byte, n)
}

// A check after the allocation is too late.
func badLateCheck(header []byte) ([]byte, error) {
	n := binary.BigEndian.Uint32(header)
	buf := make([]byte, n) // want "n comes from the wire"

	if n > maxFrame {
		return nil, errTooLarge
	}

	return buf, nil
}

func goodMinInline(header []byte) []byte {
	n := binary.BigEndian.Uint32(header)

	return make([]byte, min(n, maxFrame))
}

func goodMinConverted(header []byte) []byte {
	n := binary.BigEndian.Uint64(header)

	return make([]byte, int(min(maxFrame, n)))
}

// A length above zero is still unbounded.
func badPositive(header []byte) []byte {
	n := binary.BigEndian.Uint32(header)
	if n > 0 {
		return make([]byte, n) // want "n comes from the wire"
	}

	return nil
}

// min of the length with itself bounds nothing.
func badMinSelf(header []byte) []byte {
	n := binary.BigEndian.Uint32(header)

	return make([]byte, min(n, n+1)) // want "n comes from the wire"
}

func badInline(header []byte) []byte {
	return make([]byte, binary.BigEndian.Uint32(header)) // want "comes from the wire"
}

func badInlineConverted(header []byte) []byte {
	return make([]byte, 0, int(binary.BigEndian.Uint32(header))+4) // want "comes from the wire"
}

func badPlus(header []byte) []byte {
	n := int(binary.BigEndian.Uint32(header)) + 4

	return make([]byte, n) // want "n comes from the wire"
}

func badMap(header []byte) map[string]int {
	n := binary.BigEndian.Uint32(header)

	return make(map[string]int, n) // want "n comes from the wire"
}

func goodInlineMin(header []byte) []byte {
	return make([]byte, min(binary.BigEndian.Uint32(header), maxFrame))
}

// A remainder is below what it is divided by.
func goodRemainder(header []byte) []byte {
	n := binary.BigEndian.Uint32(header) % maxFrame

	return make([]byte, n)
}

// What is left of a buffer is no longer than the buffer.
func goodRest(b []byte) []byte {
	n := len(b) - int(binary.BigEndian.Uint32(b))

	return make([]byte, n)
}

func badMinus(header []byte) []byte {
	return make([]byte, binary.BigEndian.Uint32(header)-4) // want "comes from the wire"
}

func goodInlineCompared(b []byte) []byte {
	if binary.BigEndian.Uint32(b) > maxFrame {
		return nil
	}

	return make([]byte, int(binary.BigEndian.Uint32(b))+4)
}

func badInlineOther(a, b []byte) []byte {
	if binary.BigEndian.Uint32(a) > maxFrame || binary.BigEndian.Uint32(b) > 0 {
		return nil
	}

	return make([]byte, binary.BigEndian.Uint32(b)) // want "comes from the wire"
}

// The second length is another one: the header was read again, or moved on.
func badInlineReused(r io.Reader, header []byte) ([]byte, []byte) {
	if binary.BigEndian.Uint32(header) > maxFrame {
		return nil, nil
	}

	key := make([]byte, binary.BigEndian.Uint32(header))
	if _, err := io.ReadFull(r, header[:4]); err != nil {
		return nil, nil
	}

	return key, make([]byte, binary.BigEndian.Uint32(header)) // want "comes from the wire"
}

// The second read fills another part of the header.
func goodInlineParts(r io.Reader, header []byte) []byte {
	if binary.BigEndian.Uint32(header[:4]) > maxFrame {
		return nil
	}

	if _, err := io.ReadFull(r, header[4:8]); err != nil {
		return nil
	}

	return make([]byte, binary.BigEndian.Uint32(header[:4]))
}

func badInlineParts(r io.Reader, header []byte, at int) []byte {
	if binary.BigEndian.Uint32(header[:4]) > maxFrame || binary.BigEndian.Uint32(header[at:]) > maxFrame {
		return nil
	}

	if _, err := io.ReadFull(r, header[2:6]); err != nil {
		return nil
	}

	a := make([]byte, binary.BigEndian.Uint32(header[:4])) // want "comes from the wire"

	return append(a, make([]byte, binary.BigEndian.Uint32(header[at:]))...) // want "comes from the wire"
}

func badInlineMoved(b []byte) []byte {
	if binary.BigEndian.Uint32(b) > maxFrame {
		return nil
	}

	b = b[4:]

	return make([]byte, binary.BigEndian.Uint32(b)) // want "comes from the wire"
}

func goodInlinePrinted(b []byte) ([]byte, error) {
	if binary.BigEndian.Uint32(b) > maxFrame {
		return nil, fmt.Errorf("%w: %x", errTooLarge, b)
	}

	b = make([]byte, binary.BigEndian.Uint32(b))

	return b, nil
}

func badSlicesGrow(header, buf []byte) []byte {
	n := int(binary.BigEndian.Uint32(header))

	return slices.Grow(buf, n) // want "n comes from the wire"
}

func badPair(header []byte) ([]byte, []byte) {
	keys, vals := binary.BigEndian.Uint32(header), binary.BigEndian.Uint32(header[4:])

	return make([]byte, keys), make([]byte, vals) // want "keys comes from the wire" "vals comes from the wire"
}

func badVar(header []byte) []byte {
	var n = binary.BigEndian.Uint32(header)

	return make([]byte, n) // want "n comes from the wire"
}

type frame struct{ Kind, Flags uint8 }

func goodStruct(r io.Reader, target *frame) error {
	var f frame
	if err := binary.Read(r, binary.BigEndian, &f); err != nil {
		return err
	}

	return binary.Read(r, binary.BigEndian, target)
}

type limits struct{}

func (limits) clamp(n int) int { return min(n, maxFrame) }

func badOwnLimit(header []byte, l limits) []byte {
	n := int(binary.BigEndian.Uint32(header))

	return make([]byte, l.clamp(n)) // want "n comes from the wire"
}

func ownBuiltins(header []byte) []byte {
	make := func(kind string, n int) []byte { return nil }
	n := int(binary.BigEndian.Uint32(header))

	return make("frame", n)
}

func badOwnMin(header []byte) []byte {
	min := func(n, most int) int { return n }
	n := int(binary.BigEndian.Uint32(header))

	return make([]byte, min(n, maxFrame)) // want "n comes from the wire"
}
