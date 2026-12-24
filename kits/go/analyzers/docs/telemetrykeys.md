# telemetrykeys

Keep personal data out of traces, and IDs out of metric labels.

**Severity:** 🟡 Medium · **Stack:** OpenTelemetry, Prometheus · **Runs:** Always

## Why

Each value of a metric label makes a new time series, so `user_id` makes one for every user. Traces are read by many people and kept for long.

## ❌ Bad

```go
import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func describe(span trace.Span, email string) {
	span.SetAttributes(attribute.String("user.email", email))
}
```

```go
import "github.com/prometheus/client_golang/prometheus"

var logins = prometheus.NewCounterVec(prometheus.CounterOpts{Name: "logins_total"}, []string{"user_id"})
```

## ✅ Good

```go
import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func describe(span trace.Span, userID string) {
	span.SetAttributes(attribute.String("user.id", userID))
}
```

```go
import "github.com/prometheus/client_golang/prometheus"

var logins = prometheus.NewCounterVec(prometheus.CounterOpts{Name: "logins_total"}, []string{"method", "result"})
```

## Details

An OpenTelemetry span attribute whose key names personal data or a secret (`user.email`, `card_number`, `cvv`, `password` ...), and a metric attribute or Prometheus label that holds an ID (`user_id`, `request_id`, `order_id` ...) or personal data. Keys are split into words at `.`, `_`, `-` and case changes; only constant keys are read, also from a variable of the function or the package, and from a list that `append` adds to. The key must end in the word: a fact about the data (`email.verified`, `password.length`, `next_page_token`) passes, and so does a `Bool` attribute. `promauto.With(reg)` labels are read too.
