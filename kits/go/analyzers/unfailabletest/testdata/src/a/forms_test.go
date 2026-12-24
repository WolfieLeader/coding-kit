package a

import (
	"testing"
	"unsafe"

	"github.com/stretchr/testify/assert"
)

const pad = 8

type layout struct{ a, b int64 }

// The compiler picks the layout, wherever it stands in the text.
func TestLayoutWithPad(t *testing.T) {
	assert.Equal(t, unsafe.Sizeof(layout{})+pad, uintptr(24))
	assert.Equal(t, pad+unsafe.Sizeof(layout{}), uintptr(24))
}

func TestNoAssertions(t *testing.T) {
	limit := DefaultPort
	if DefaultPort > 1024 {
		t.Error("only a comparison for equality restates")
	}

	if DefaultPort == 8080 {
		limit++
	}

	if DefaultPort == 8080 {
		<-t.Context().Done()
	}

	compare := assert.New(t)
	compare.Equal(DefaultPort, 8080) // want "this assertion compares two constants"
	assert.Equal(sides(t))

	equal(t, DefaultPort, limit)
	Equal(1, 1)
}

func equal(*testing.T, int, int) {}

func Equal(int, int) {}

func sides(t *testing.T) (*testing.T, any, any) { return t, 1, 1 }

func Testable(port int) {}
