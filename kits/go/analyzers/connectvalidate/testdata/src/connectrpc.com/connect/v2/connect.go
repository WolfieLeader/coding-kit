// Package connect is a stub of connectrpc.com/connect/v2 v2.2.0 (connect.go:307).
package connect

type ServerInterceptor func(next any) any

type Server struct{}

func NewServer(interceptors ...ServerInterceptor) *Server { return &Server{} }

type Code uint32

const (
	CodeUnknown         Code = 2
	CodeInvalidArgument Code = 3
	CodeInternal        Code = 13
	CodeUnavailable     Code = 14
	CodeDataLoss        Code = 15
)

type Error struct{}

func NewError(code Code, message string) *Error           { return nil }
func Errorf(code Code, format string, args ...any) *Error { return nil }
func (e *Error) WithCause(error) *Error                   { return e }
