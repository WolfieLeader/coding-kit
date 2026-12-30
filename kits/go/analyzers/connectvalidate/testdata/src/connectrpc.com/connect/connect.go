// Package connect is a stub of connectrpc.com/connect v1.21.1 (error.go:141).
package connect

type Code uint32

const (
	CodeInvalidArgument Code = 3
	CodeInternal        Code = 13
)

type Error struct{}

func NewError(c Code, underlying error) *Error { return nil }
