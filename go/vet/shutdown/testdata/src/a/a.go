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
