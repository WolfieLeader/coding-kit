// Package goose stands in for github.com/pressly/goose/v3 at v3.30.2.
package goose

import (
	"context"
	"database/sql"
	"io/fs"
)

type (
	Dialect        string
	Provider       struct{}
	ProviderOption interface{ apply() }
	SessionLocker  interface{}
	Locker         interface{}
)

const (
	DialectMySQL    Dialect = "mysql"
	DialectPostgres Dialect = "postgres"
	DialectSQLite3  Dialect = "sqlite3"
)

func NewProvider(Dialect, *sql.DB, fs.FS, ...ProviderOption) (*Provider, error) { return nil, nil }
func WithSessionLocker(SessionLocker) ProviderOption                            { return nil }
func WithLocker(Locker) ProviderOption                                          { return nil }
func WithVerbose(bool) ProviderOption                                           { return nil }
func Up(*sql.DB, string) error                                                  { return nil }
func UpContext(context.Context, *sql.DB, string) error                          { return nil }
func Down(*sql.DB, string) error                                                { return nil }
func Run(string, *sql.DB, string, ...string) error                              { return nil }
func RunContext(context.Context, string, *sql.DB, string, ...string) error      { return nil }
func Status(*sql.DB, string) error                                              { return nil }
func SetDialect(string) error                                                   { return nil }

// OpenDBWithDriver sets a dialect that goose can't know (db.go:11). That is no choice of the package that imports goose.
func OpenDBWithDriver(driver, _ string) (*sql.DB, error) { return nil, SetDialect(driver) }
