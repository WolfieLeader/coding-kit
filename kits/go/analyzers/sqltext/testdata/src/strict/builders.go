package strict

import (
	"github.com/uptrace/bun"
	"gorm.io/gorm"
)

func builders(g *gorm.DB, q *bun.SelectQuery, text string) {
	g.Raw(text)   // want "text isn't written"
	g.Order(text) // want "text isn't written"
	g.Where(map[string]any{"name": text})
	g.Where("name = ?", text)
	q.Where(text) // want "text isn't written"
}
