package a

import (
	"context"
	"net/http"
	"time"
)

func badEnded(ctx context.Context, srv *http.Server) {
	<-ctx.Done()
	_ = srv.Shutdown(ctx) // want "this context has ended already"
}

// What comes from a context that has ended has ended too.
func badEndedChild(ctx context.Context, srv *http.Server) {
	go func() {
		<-ctx.Done()

		limited, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()

		_ = srv.Shutdown(limited) // want "this context has ended already"
	}()
}

func badEndedCase(ctx context.Context, srv *http.Server, failed <-chan error) {
	select {
	case <-failed:
		_ = srv.Shutdown(ctx)
	case <-ctx.Done():
		_ = srv.Shutdown(context.WithValue(ctx, key{}, "a")) // want "this context has ended already"
	}
}

type key struct{}

func badNoLimit(ctx context.Context, srv *http.Server) {
	_ = srv.Shutdown(context.WithoutCancel(ctx)) // want "unbounded context"

	kept, cancel := context.WithCancel(context.Background())
	defer cancel()

	_ = srv.Shutdown(kept) // want "unbounded context"

	named := context.Background()
	named = context.WithValue(named, key{}, "a")
	_ = srv.Shutdown(named) // want "unbounded context"
}

func goodAfterDone(ctx context.Context, srv *http.Server) {
	<-ctx.Done()

	limited, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()

	_ = srv.Shutdown(limited)
}

func goodSameName(ctx context.Context, srv *http.Server) {
	<-ctx.Done()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	_ = srv.Shutdown(ctx)
}

func goodEndsLater(ctx context.Context, srv *http.Server) {
	limited, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	_ = srv.Shutdown(limited)

	<-ctx.Done()
}

// The second signal ends the wait.
func goodSecondSignal(srv *http.Server, second <-chan struct{}) {
	ctx, cancel := context.WithCancel(context.Background())

	go func() {
		<-second
		cancel()
	}()

	_ = srv.Shutdown(ctx)
}

func drain(srv *http.Server) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	return srv.Shutdown(ctx)
}

func goodCloseAfterHelper(srv *http.Server) {
	if err := drain(srv); err != nil {
		_ = srv.Close()
	}
}

func goodCloseDeferred(ctx context.Context, srv *http.Server) error {
	defer func() { _ = srv.Close() }()

	limited, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	return srv.Shutdown(limited)
}

func badCloseDeferred(srv *http.Server) {
	defer func() { _ = srv.Close() }() // want "immediately terminates active connections"
}
