package a

import (
	"runtime"
	"testing"
	"time"
	"unsafe"

	"github.com/stretchr/testify/assert"
)

func TestEmpty(t *testing.T) {} // want "TestEmpty runs no code, so it passes by construction"

type porter interface{ Port() int }

type server struct{}

func (server) Port() int { return DefaultPort }

func TestSatisfies(_ *testing.T) { // want "TestSatisfies runs no code"
	var _ porter = (*server)(nil)
}

// A test that only checks the code does not panic, or races under -race,
// runs code: it is not reported.
func TestNoPanic(t *testing.T) {
	t.Parallel()

	got := Port()
	t.Logf("port %d", got)
}

func TestConstants(t *testing.T) {
	assert.Equal(t, 30*time.Second, DefaultTimeout) // want "this assertion compares two constants"

	if DefaultPort != 8080 { // want "this assertion compares two constants"
		t.Fatalf("port %d", DefaultPort)
	}
}

func TestChecks(t *testing.T) {
	if got := Port(); got != DefaultPort {
		t.Errorf("Port() = %d, want %d", got, DefaultPort)
	}
}

func TestTestify(t *testing.T) {
	assert.Equal(t, DefaultPort, Port())
}

func TestHelper(t *testing.T) {
	check(t, Port())
}

func TestSubtests(t *testing.T) {
	t.Run("port", func(t *testing.T) {
		if Port() == 0 {
			t.Fatal("no port")
		}
	})
}

// A platform gate is no assertion.
func TestPlatform(t *testing.T) {
	if runtime.GOOS != "windows" {
		if Port() == 0 {
			t.Fatal("no port")
		}
	}

	if DefaultPort == 8080 {
		t.Log("default port")
	}
}

func TestPanics(t *testing.T) {
	if Port() == 0 {
		panic("no port")
	}
}

// A layout check holds the compiler's choice, not a restated constant.
func TestLayout(t *testing.T) {
	type header struct {
		a uint32
		b uint32
	}

	assert.Equal(t, uintptr(8), unsafe.Sizeof(header{}))
}

func check(t *testing.T, port int) {
	t.Helper()

	if port == 0 {
		t.Fatal("no port")
	}
}

func BenchmarkPort(b *testing.B) {
	for b.Loop() {
		Port()
	}
}

// Pinning an enum's wire values guards a contract, not a restated constant.
func TestStatusWire(t *testing.T) {
	assert.Equal(t, 1, int(StatusPaid))

	if StatusNew != 0 {
		t.Fatal("StatusNew moved")
	}
}

// Text that others read or store is a contract, pinned on purpose.
func TestPinnedText(t *testing.T) {
	assert.Equal(t, "template:info", CacheKey)
}

// Two named constants that must agree fail when only one is changed.
func TestNamedAgree(t *testing.T) {
	assert.Equal(t, connectBound+writeBound, totalBound)

	if DefaultTimeout != 2*totalBound {
		t.Fatal("the default must cover two attempts")
	}
}

func TestLiterals(t *testing.T) {
	const local = "a"

	assert.Equal(t, "a", "a")           // want "this assertion compares two constants"
	assert.Equal(t, "a", local)         // want "this assertion compares two constants"
	assert.Equal(t, CacheKey, CacheKey) // want "this assertion compares two constants"
}
