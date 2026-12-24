// Package gorm is a stub of gorm.io/gorm.
package gorm

type (
	DB    struct{ Error error }
	Model struct {
		ID uint `gorm:"primarykey"`
	}
)

func (*DB) Create(row any) *DB            { return nil }
func (*DB) Save(row any) *DB              { return nil }
func (*DB) First(into any, by ...any) *DB { return nil }
func (*DB) Clauses(conditions ...any) *DB { return nil }
