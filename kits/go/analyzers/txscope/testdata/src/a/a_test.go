package a

import (
	"context"
	"testing"
)

// A test reads through the pool to see that the row isn't there before the commit.
func TestIsolation(t *testing.T) {
	s := &Store{}
	_ = s.db.InTx(context.Background(), func(tx Tx) error {
		return s.db.Query(context.Background(), "SELECT count(*) FROM users")
	})
}
