// Package assert is a stub of testify.
package assert

type TestingT interface{ Errorf(string, ...any) }

func Equal(t TestingT, expected, actual any, msgAndArgs ...any) bool    { return true }
func NotEqual(t TestingT, expected, actual any, msgAndArgs ...any) bool { return true }
func NoError(t TestingT, err error, msgAndArgs ...any) bool             { return true }

type Assertions struct{}

func New(t TestingT) *Assertions { return nil }

func (*Assertions) Equal(expected, actual any, msgAndArgs ...any) bool { return true }

func (*Assertions) NotEqualValuesf(expected, actual any, msg string, args ...any) bool { return true }

func Equalf(t TestingT, expected, actual any, msg string, args ...any) bool       { return true }
func EqualValuesf(t TestingT, expected, actual any, msg string, args ...any) bool { return true }
func Exactlyf(t TestingT, expected, actual any, msg string, args ...any) bool     { return true }
func NotEqualf(t TestingT, expected, actual any, msg string, args ...any) bool    { return true }
