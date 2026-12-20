// Package connect is a stub of connectrpc.com/connect/v2 v2.2.0 (connect.go:307).
package connect

type ServerInterceptor func(next any) any

type Server struct{}

func NewServer(interceptors ...ServerInterceptor) *Server { return &Server{} }
