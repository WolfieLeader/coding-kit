package pgxpool

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// Pool has the one method of pgxpool's Pool that the fixtures call.
type Pool struct{}

// Query has the signature of pgxpool's Pool.Query.
func (*Pool) Query(context.Context, string, ...any) (pgx.Rows, error) { return nil, nil }
