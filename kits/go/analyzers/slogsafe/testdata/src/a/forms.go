package a

import (
	"context"
	"log/slog"
)

func pair() (string, any) { return "user", nil }

func attrs() []any { return nil }

func badForms(ctx context.Context, logger *slog.Logger, tokens []string, u User) {
	slog.InfoContext(ctx, "login", "token", tokens[0])                  // want "logging a field named for a secret"
	logger.ErrorContext(ctx, "login", "user", u)                        // want "logging struct a.User directly"
	slog.Log(ctx, slog.LevelInfo, "login", "token", tokens[0])          // want "logging a field named for a secret"
	logger.Log(ctx, slog.LevelInfo, "login", "user", u)                 // want "logging struct a.User directly"
	_ = logger.With("token", tokens[0])                                 // want "logging a field named for a secret"
	slog.Info("login", slog.Group("user", "token", tokens[0]))          // want "logging a field named for a secret"
	slog.Info("login", slog.Group("user", slog.Any("details", u)))      // want "logging struct a.User directly"
	slog.LogAttrs(ctx, slog.LevelInfo, "login", slog.Any("details", u)) // want "logging struct a.User directly"
}

func goodForms(ctx context.Context, logger *slog.Logger, value slog.Value) {
	slog.Info("login")
	slog.Info("login", slog.Any(pair()))
	slog.Info("login", "value", value)
	slog.Info("login", attrs()...)
	slog.Info("login", "left without a value")
	logger.WithGroup("user").DebugContext(ctx, "login", "id", 1)

	log := func(string, ...any) {}
	log("login", "token", "abc")
}
