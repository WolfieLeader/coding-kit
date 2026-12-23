# franzgo

Handle Kafka errors, and commit after the work is done.

**Severity:** 🟠 High · **Stack:** Kafka (franz-go) · **Runs:** Always

## Why

franz-go reports a failed send only to the promise, so with `nil` the message is lost in silence. An offset that is committed before the work is done skips those records after a crash.

## ❌ Bad

```go
import (
	"context"

	"github.com/twmb/franz-go/pkg/kgo"
)

func send(ctx context.Context, client *kgo.Client, record *kgo.Record) {
	client.Produce(ctx, record, nil)
}
```

```go
import (
	"context"

	"github.com/twmb/franz-go/pkg/kgo"
)

func consume(ctx context.Context, client *kgo.Client, apply func(*kgo.Record)) {
	for {
		fetches := client.PollFetches(ctx)
		fetches.EachRecord(apply)
	}
}
```

## ✅ Good

```go
import (
	"context"
	"log/slog"

	"github.com/twmb/franz-go/pkg/kgo"
)

func send(ctx context.Context, client *kgo.Client, record *kgo.Record) {
	client.Produce(ctx, record, func(_ *kgo.Record, err error) {
		if err != nil {
			slog.Error("produce failed", "err", err)
		}
	})
}
```

```go
import (
	"context"

	"github.com/twmb/franz-go/pkg/kgo"
)

func consume(ctx context.Context, client *kgo.Client, apply func(*kgo.Record) error) error {
	fetches := client.PollFetches(ctx)
	if err := fetches.Err(); err != nil {
		return err
	}

	records := fetches.Records()
	for _, record := range records {
		if err := apply(record); err != nil {
			return err
		}
	}

	return client.CommitRecords(ctx, records...)
}
```

## Details

franz-go (the kit's Kafka pick): `Produce`/`TryProduce` with a nil promise, a dropped `ProduceSync` result, `Fetches` whose errors are never read, `CommitRecords` before the loop that applies the records, and `Close`/`LeaveGroup` in a partition callback or `Flush`/`ProduceSync`/`Produce` in a promise (both deadlock the client per franz-go v1.22.4's docs). Work started with `go` is skipped.
