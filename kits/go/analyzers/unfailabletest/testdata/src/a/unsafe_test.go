package a

import (
	"testing"
	. "unsafe"

	"github.com/stretchr/testify/assert"
)

func TestLayoutByShortName(t *testing.T) {
	assert.Equal(t, uintptr(16), Sizeof(layout{}))
}
