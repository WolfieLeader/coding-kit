// Package query stands in for the kit's template kits/go/templates/query.
package query

type written string

type SQL struct{ text string }

func Text(t written) SQL                     { return SQL{string(t)} }
func Join(between written, parts ...SQL) SQL { return SQL{} }
func (q SQL) String() string                 { return q.text }
