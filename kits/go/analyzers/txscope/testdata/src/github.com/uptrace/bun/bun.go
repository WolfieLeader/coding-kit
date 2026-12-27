package bun

import "context"

type DB struct{}
type RawQuery struct{}
type SelectQuery struct{}

func (*DB) NewRaw(query string, args ...any) *RawQuery                 { return nil }
func (*DB) ExecContext(ctx context.Context, query string, args ...any) {}
func (*SelectQuery) Where(query string, args ...any) *SelectQuery      { return nil }
