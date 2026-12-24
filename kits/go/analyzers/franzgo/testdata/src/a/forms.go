package a

import (
	"context"

	"github.com/twmb/franz-go/pkg/kgo"
)

func badForms(ctx context.Context, cl *kgo.Client, r *kgo.Record, apply func(*kgo.Record)) {
	var declared = cl.PollFetches(ctx) // want "fetch errors are never read"
	declared.EachRecord(apply)

	fetches, tries := cl.PollFetches(ctx), 3 // want "fetch errors are never read"
	fetches.EachRecord(apply)

	tries, _ = 4, cl.ProduceSync(ctx, r) // want "the ProduceSync result holds the produce errors"
	_ = tries

	go func() {
		inside := cl.PollRecords(ctx, 1) // want "fetch errors are never read"
		inside.EachRecord(apply)
	}()

	_ = cl.PollFetches(ctx) // want "fetch errors are never read"
}

type consumer struct {
	client  *kgo.Client
	fetches kgo.Fetches
}

// What is kept in a field, others may read.
func (c *consumer) goodForms(ctx context.Context, r *kgo.Record, promise func(*kgo.Record, error)) kgo.Fetches {
	c.fetches = c.client.PollFetches(ctx)
	c.client.Produce(ctx, r, promise)

	_, results := 1, c.client.ProduceSync(ctx, r)
	_ = results.FirstErr()

	return c.client.PollFetches(ctx)
}

func (c *consumer) leave(context.Context, *kgo.Client, map[string][]int32) { c.client.LeaveGroup() }

func badLater(ctx context.Context, cl *kgo.Client, records []*kgo.Record, apply func(*kgo.Record)) {
	_ = cl.CommitRecords(ctx, records...) // want "offsets committed before the records are applied"

	count := len(records)
	for range count {
	}

	for _, r := range records {
		apply(r)
	}
}

func goodLater(ctx context.Context, cl *kgo.Client, records []*kgo.Record) []kgo.Opt {
	_ = cl.CommitRecords(ctx, records[0], records[1])
	_ = cl.CommitRecords(ctx, records[:1]...)

	c := &consumer{client: cl}

	return []kgo.Opt{kgo.OnPartitionsLost(c.leave)}
}

var client *kgo.Client

// Any function of the package can read the errors of these.
var first = client.PollFetches(context.Background())

func readFirst() error { return first.Err() }
