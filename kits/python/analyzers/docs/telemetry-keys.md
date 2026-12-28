# telemetry-keys

Keep personal data out of traces, and IDs out of metric labels and names.

**Severity:** 🟡 Medium · **Stack:** OpenTelemetry, Prometheus · **Runs:** Always

## Why

Each value of a metric label makes a new time series, so `user_id` makes one for every user. Traces are read by many people and kept for long.

## ❌ Bad

```python
from opentelemetry.trace import Span


def describe(span: Span, email: str) -> None:
    span.set_attribute("user.email", email)
```

```python
from prometheus_client import Counter

LOGINS = Counter("logins_total", "Logins", ["user_id"])
```

```python
def handle(tracer, order_id: str) -> None:
    with tracer.start_as_current_span(f"order {order_id}"):
        ship(order_id)
```

## ✅ Good

```python
from opentelemetry.trace import Span


def describe(span: Span, user_id: str) -> None:
    span.set_attribute("user.id", user_id)
```

```python
from prometheus_client import Counter

LOGINS = Counter("logins_total", "Logins", ["method", "result"])
```

```python
def handle(tracer, order_id: str) -> None:
    with tracer.start_as_current_span("ship order", attributes={"order.id": order_id}):
        ship(order_id)
```

## Details

Three things, in OpenTelemetry and `prometheus_client`:

- **A span** with a key that names personal data or a secret: `user.email`, `card_number`, `password`, `url.full`. An ID may stand there, since it is how you find the trace.
- **A metric** with a label that holds an ID (`user_id`, `request_id`, `order_id`) or personal data.
- **A name or a key** of a span or a metric that has an ID in it: `f"order {order_id}"`. A part with few values, `f"{method} {route}"`, is fine.

Keys are split into words at `.`, `_`, `-` and case changes, and are read in place or from a variable with one value. The key must end in the word: a fact about the data (`email.verified`, `password.length`, `next_page_token`) passes, and so does a yes, a no, a count or a text that the code itself holds: `span.set_attribute("url.query", "")`. A constant from another module is read by its name: `SpanAttributes.HTTP_URL`.

An object counts as a span when its name ends in `span`, and as a metric when its name ends in `counter`, `gauge`, `histogram` or `metric`, or when the code shows how it is made.
