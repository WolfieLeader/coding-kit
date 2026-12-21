package a

import (
	"connectrpc.com/connect/v2"
)

func bare() *connect.Server {
	return connect.NewServer() // want `connect.NewServer has no interceptors`
}

// An interceptor from a helper may validate: it is not reported.
func withInterceptor(logging connect.ServerInterceptor) *connect.Server {
	return connect.NewServer(logging)
}

// A spread slice cannot be read.
func spread(interceptors []connect.ServerInterceptor) *connect.Server {
	return connect.NewServer(interceptors...)
}

type local struct{}

func (local) NewServer() {}

func notConnect() {
	local{}.NewServer()
}
