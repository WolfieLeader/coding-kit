package a

import (
	"context"

	"gorm.io/gorm"
)

type Row struct{ gorm.Model }

type Rows struct{ db *gorm.DB }

func (r *Rows) BadGorm(ctx context.Context, row *Row) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := r.db.Create(row).Error; err != nil { // want "call Create inside transaction callback uses outer r.db instead of transaction parameter tx"
			return err
		}
		if err := r.db.WithContext(ctx).Save(row).Error; err != nil { // want `call Save inside transaction callback uses outer r.db.WithContext\(ctx\) instead`
			return err
		}
		if err := save(ctx, r.db); err != nil { // want "passes outer r.db inside transaction callback"
			return err
		}

		return tx.Save(row).Error
	})
}

func (r *Rows) GoodGorm(ctx context.Context, row *Row) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if err := save(ctx, tx); err != nil {
			return err
		}

		return tx.WithContext(ctx).Clauses(row).Save(row).Error
	})
}

// GORM writes these into the query of tx, and doesn't run them.
func (r *Rows) GoodSubquery(rows []Row) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		tx.Where("id IN (?)", r.db.Model(rows).Select("id")).Find(rows)

		return tx.Where(r.db.Where("a = 1").Or("b = 2")).Find(rows).Error
	})
}

func (r *Rows) BadInQuery(rows []Row, n int64) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		return tx.Where("n > ?", r.db.Model(rows).Count(&n).Error).Find(rows).Error // want `call Count inside transaction callback uses outer r.db.Model\(rows\) instead`
	})
}
