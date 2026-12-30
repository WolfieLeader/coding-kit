# telemetry-keys

Keep personal data out of traces, and IDs out of metric labels and names.

**Severity:** 🟡 Medium · **Stack:** OpenTelemetry, Prometheus · **Runs:** Always

## Why

Each value of a metric label makes a new time series, so `user_id` makes one for every user. Traces are read by many people and kept for long.

## ❌ Bad

```rust
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

fn describe(span: &mut impl Span, email: String) {
    span.set_attribute(KeyValue::new("user.email", email));
}
```

```rust
use prometheus::{IntCounterVec, Opts};

fn logins() -> prometheus::Result<IntCounterVec> {
    IntCounterVec::new(Opts::new("logins_total", "Logins"), &["user_id"])
}
```

```rust
fn handle(tracer: &impl Tracer, order_id: &str) {
    let span = tracer.start(format!("order {order_id}"));
}
```

## ✅ Good

```rust
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

fn describe(span: &mut impl Span, user_id: String) {
    span.set_attribute(KeyValue::new("user.id", user_id));
}
```

```rust
use prometheus::{IntCounterVec, Opts};

fn logins() -> prometheus::Result<IntCounterVec> {
    IntCounterVec::new(Opts::new("logins_total", "Logins"), &["method", "result"])
}
```

```rust
fn handle(order_id: &str) {
    let span = tracing::info_span!("ship order", order.id = order_id);
}
```

## Details

Three things, in `opentelemetry`, `tracing`, `prometheus` and `metrics`:

- **A span** with a key that names personal data or a secret: `user.email`, `card_number`, `password`, `url.full`. An ID may stand there, since it is how you find the trace, and so may OpenTelemetry's own `url.query`: take secrets such as `token=` out of it first.
- **A metric** with a label that holds an ID (`user_id`, `request_id`, `order_id`) or personal data.
- **A name or a key** of a span or a metric that has an ID in it: `format!("order {order_id}")`. A part with few values, `format!("{method} {route}")`, is fine.

Keys are split into words at `.`, `_`, `-` and case changes, and are read in place, from a constant or from a variable with one value. The key must end in the word: a fact about the data (`email.verified`, `password.length`, `next_page_token`) passes, and so does a yes, a no, a count, a text that the code itself holds, or a `field::Empty`. A constant from another module is read by its name: `trace::URL_FULL`.

An object counts as a span when its name ends in `span`, and as a tracer when its name ends in `tracer`. The rule doesn't read the fields of `#[instrument]`.
