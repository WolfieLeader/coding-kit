package a

import (
	"context"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func badShutdown(srv *http.Server) {
	_ = srv.Shutdown(context.Background()) // want "unbounded context"
	_ = srv.Shutdown(context.TODO())       // want "unbounded context"
}

func badClose(srv *http.Server) {
	_ = srv.Close() // want "immediately terminates active connections"
}

func good(ctx context.Context, srv *http.Server) {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, os.Interrupt, syscall.SIGTERM)

	_, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	drainCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	if err := srv.Shutdown(drainCtx); err != nil {
		_ = srv.Close()
	}
}

// Server wraps http.Server: Close is the hard stop beside a Shutdown that drains.
type Server struct{ http *http.Server }

func (s *Server) Shutdown(ctx context.Context) error { return s.http.Shutdown(ctx) }

func (s *Server) Close() error { return s.http.Close() }

// Proxy offers only the hard stop.
type Proxy struct{ http *http.Server }

func (p *Proxy) Close() error {
	return p.http.Close() // want "immediately terminates active connections"
}

func badShutdownKept(srv *http.Server) {
	ctx := context.Background()
	_ = srv.Shutdown(ctx) // want "unbounded context"
}

func goodShutdownSetLater(srv *http.Server) {
	ctx := context.Background()

	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()

	_ = srv.Shutdown(ctx)
}

var hardStop = func(srv *http.Server) error {
	return srv.Close() // want "immediately terminates active connections"
}

func stopWithDefault(ctx context.Context, srv *http.Server) error {
	if ctx == nil {
		ctx = context.Background()
	}

	return srv.Shutdown(ctx)
}
