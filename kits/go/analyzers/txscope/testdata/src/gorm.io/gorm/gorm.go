// Package gorm is a stub of gorm.io/gorm.
package gorm

import (
	"context"
	"database/sql"
)

type (
	DB    struct{ Error error }
	Model struct {
		ID uint `gorm:"primarykey"`
	}
)

func (*DB) Create(row any) *DB                   { return nil }
func (*DB) Save(row any) *DB                     { return nil }
func (*DB) Updates(values any) *DB               { return nil }
func (*DB) First(into any, by ...any) *DB        { return nil }
func (*DB) Find(into any, by ...any) *DB         { return nil }
func (*DB) Count(into *int64) *DB                { return nil }
func (*DB) Model(row any) *DB                    { return nil }
func (*DB) Select(query any, more ...any) *DB    { return nil }
func (*DB) Where(query any, values ...any) *DB   { return nil }
func (*DB) Or(query any, values ...any) *DB      { return nil }
func (*DB) Clauses(conditions ...any) *DB        { return nil }
func (*DB) Exec(query string, values ...any) *DB { return nil }
func (*DB) WithContext(ctx context.Context) *DB  { return nil }
func (*DB) Transaction(run func(tx *DB) error, options ...*sql.TxOptions) error {
	return nil
}
func (*DB) Raw(sql string, values ...any) *DB { return nil }
func (*DB) Order(value any) *DB               { return nil }
func (*DB) Get(key string) (any, bool)        { return nil, false }

func (db *DB) Begin(opts ...*sql.TxOptions) *DB { return db }
func (db *DB) Commit() *DB                      { return db }
func (db *DB) Rollback() *DB                    { return db }
