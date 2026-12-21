package a

import (
	"context"
	"errors"

	"github.com/twmb/franz-go/pkg/kgo"
)

func badProduce(ctx context.Context, cl *kgo.Client, r *kgo.Record) {
	cl.Produce(ctx, r, nil)    // want "Produce with a nil promise drops the produce error"
	cl.TryProduce(ctx, r, nil) // want "TryProduce with a nil promise drops the produce error"
	cl.ProduceSync(ctx, r)     // want "the ProduceSync result holds the produce errors"
	_ = cl.ProduceSync(ctx, r) // want "the ProduceSync result holds the produce errors"
}

func goodProduce(ctx context.Context, cl *kgo.Client, r *kgo.Record, report func(error)) error {
	cl.Produce(ctx, r, func(_ *kgo.Record, err error) { report(err) })

	results := cl.ProduceSync(ctx, r)
	if len(results) == 0 {
		return nil
	}

	return cl.ProduceSync(ctx, r).FirstErr()
}

func badPoll(ctx context.Context, cl *kgo.Client, apply func(*kgo.Record)) {
	for {
		fetches := cl.PollFetches(ctx) // want "fetch errors are never read"
		fetches.EachRecord(apply)
	}
}

func badChain(ctx context.Context, cl *kgo.Client, apply func(*kgo.Record)) {
	cl.PollRecords(ctx, 100).EachRecord(apply) // want "fetch errors are never read"
}

func goodPoll(ctx context.Context, cl *kgo.Client, apply func(*kgo.Record)) error {
	for {
		fetches := cl.PollFetches(ctx)
		if fetches.IsClientClosed() {
			return nil
		}

		if err := fetches.Err(); err != nil {
			return err
		}

		fetches.EachRecord(apply)
	}
}

// The Fetches go to code that reads the errors.
func goodHandOff(ctx context.Context, cl *kgo.Client, handle func(kgo.Fetches) error) error {
	fetches := cl.PollFetches(ctx)

	return handle(fetches)
}

func goodErrorOnly(ctx context.Context, cl *kgo.Client) error {
	return cl.PollFetches(ctx).Err()
}

func badCommit(ctx context.Context, cl *kgo.Client, apply func(*kgo.Record) error) error {
	records := cl.PollFetches(ctx).Records()                  // want "fetch errors are never read"
	if err := cl.CommitRecords(ctx, records...); err != nil { // want "offsets committed before the records are applied"
		return err
	}

	for _, r := range records {
		if err := apply(r); err != nil {
			return err
		}
	}

	return nil
}

func goodCommit(ctx context.Context, cl *kgo.Client, records []*kgo.Record, apply func(*kgo.Record) error) error {
	for _, r := range records {
		if err := apply(r); err != nil {
			return err
		}
	}

	return cl.CommitRecords(ctx, records...)
}

func badCallbacks(cl *kgo.Client) []kgo.Opt {
	return []kgo.Opt{
		kgo.OnPartitionsRevoked(func(ctx context.Context, c *kgo.Client, _ map[string][]int32) {
			c.Close() // want "Close inside a partition callback deadlocks the client"
		}),
		kgo.OnPartitionsLost(func(ctx context.Context, c *kgo.Client, _ map[string][]int32) {
			_ = c.LeaveGroupContext(ctx) // want "LeaveGroupContext inside a partition callback deadlocks the client"
		}),
		kgo.OnPartitionsAssigned(func(ctx context.Context, c *kgo.Client, _ map[string][]int32) {
			c.LeaveGroup() // want `LeaveGroup inside a partition callback deadlocks the client: .*; leave or close from another goroutine: go cl.LeaveGroup\(\)$`
		}),
	}
}

func goodCallbacks(commit func(context.Context) error) []kgo.Opt {
	return []kgo.Opt{
		kgo.OnPartitionsRevoked(func(ctx context.Context, c *kgo.Client, _ map[string][]int32) {
			_ = commit(ctx)
			_ = c.LeaveGroupContext(nil)
		}),
		kgo.OnPartitionsLost(func(ctx context.Context, c *kgo.Client, _ map[string][]int32) {
			go c.Close()
		}),
	}
}

func badPromise(ctx context.Context, cl *kgo.Client, r *kgo.Record) {
	cl.Produce(ctx, r, func(next *kgo.Record, err error) {
		if errors.Is(err, context.Canceled) {
			return
		}

		_ = cl.Flush(ctx) // want "Flush inside a produce promise can deadlock the client"
	})
}

func goodPromise(ctx context.Context, cl *kgo.Client, r *kgo.Record, report func(error)) {
	cl.Produce(ctx, r, func(next *kgo.Record, err error) {
		if err != nil {
			go cl.Produce(ctx, next, func(_ *kgo.Record, err error) { report(err) })
		}
	})
}
