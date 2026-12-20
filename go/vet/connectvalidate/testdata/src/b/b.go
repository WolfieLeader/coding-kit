// Package b wires the validate interceptor.
package b

import (
	"connectrpc.com/connect/v2"
	"connectrpc.com/validate"
)

func server() *connect.Server {
	return connect.NewServer(validate.NewServerInterceptor())
}

// The package imports validate, so a second server is trusted too.
func admin() *connect.Server {
	return connect.NewServer()
}
