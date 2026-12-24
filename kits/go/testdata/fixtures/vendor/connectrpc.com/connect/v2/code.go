package connect

// Code stands in for the reason that a call failed. The real one has 16.
type Code uint32

// The codes a fixture names, and two that it doesn't.
const (
	CodeCanceled    Code = 1
	CodeNotFound    Code = 5
	CodeInternal    Code = 13
	CodeUnavailable Code = 14
)
