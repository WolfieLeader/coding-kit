// Package store holds the program's one database handle, as many programs do.
package store

import "context"

type DB struct{}

func (*DB) Exec(context.Context, string) error { return nil }

var Pool = &DB{}

func Shared() *DB { return Pool }

func From(context.Context) *DB { return Pool }

// Queries is generated with a database argument in each method.
type Queries struct{}

func New() *Queries { return &Queries{} }

func (*Queries) CreateUser(context.Context, any, string) error { return nil }
