package assert

// TestingT is the part of testing.T an assertion needs.
type TestingT interface {
	Errorf(format string, args ...any)
}

// Equal has the signature of testify's assert.Equal, and nothing behind it:
// the fixtures only need a call that testifylint recognizes.
func Equal(TestingT, any, any, ...any) bool { return true }

// True has the signature of testify's assert.True.
func True(TestingT, bool, ...any) bool { return true }
