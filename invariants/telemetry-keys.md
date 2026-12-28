# Telemetry holds no personal data, and a metric has few series

Every new value of a metric label is a new time series, so an ID there grows without end. Traces are searched with fewer access checks than the database, so an email or a secret doesn't belong on a span. An ID does: it is how you find the trace.

Checked by `safe-telemetry-keys` (TypeScript) and `telemetrykeys` (Go).

> **No Python case:** its kit has no rule to compare yet.

> **No Blood case:** `metric-label` reads the labels of a metric, and nothing reads the names on a span yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: personal data on a span

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, email: string, phone: string): void {
  span.setAttribute("user.email", email); // bad
  span.setAttribute("userEmail", email); // bad
  span.setAttribute("customer.phone_number", phone); // bad
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, email, phone string) {
	span.SetAttributes(attribute.String("user.email", email))            // bad
	span.SetAttributes(attribute.String("userEmail", email))             // bad
	span.SetAttributes(attribute.String("customer.phone_number", phone)) // bad
}
```

## Bad: a secret on a span

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, value: string): void {
  span.setAttribute("password", value); // bad
  span.setAttribute("session_cookie", value); // bad
  span.setAttribute("access_token", value); // bad
  span.setAttribute("token_value", value); // bad
  span.setAttribute("api_key", value); // bad
  span.setAttribute("http.request.header.authorization", value); // bad
  span.setAttribute("jwt", value); // bad
  span.setAttribute("card.number", value); // bad
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, value string) {
	span.SetAttributes(attribute.String("password", value))                          // bad
	span.SetAttributes(attribute.String("session_cookie", value))                    // bad
	span.SetAttributes(attribute.String("access_token", value))                      // bad
	span.SetAttributes(attribute.String("token_value", value))                       // bad
	span.SetAttributes(attribute.String("api_key", value))                           // bad
	span.SetAttributes(attribute.String("http.request.header.authorization", value)) // bad
	span.SetAttributes(attribute.String("jwt", value))                               // bad
	span.SetAttributes(attribute.String("card.number", value))                       // bad
}
```

## Bad: a URL with its query on a span

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, url: URL): void {
  span.setAttribute("url.full", url.href); // bad
  span.setAttribute("url.query", url.search); // bad
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, url, query string) {
	span.SetAttributes(attribute.String("url.full", url))    // bad
	span.SetAttributes(attribute.String("url.query", query)) // bad
}
```

## Bad: a visitor's address on a span

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, ip: string): void {
  span.setAttribute("client.address", ip); // bad
  span.setAttribute("client_ip", ip); // bad
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, ip string) {
	span.SetAttributes(attribute.String("client.address", ip)) // bad
	span.SetAttributes(attribute.String("client_ip", ip))      // bad
}
```

## Bad: an ID on a metric

```ts
import { requestCounter } from "./metrics.ts";

export function count(id: string): void {
  requestCounter.add(1, { user_id: id }); // bad
  requestCounter.add(1, { orderId: id }); // bad
  requestCounter.add(1, { "device.id": id }); // bad
  requestCounter.add(1, { client_ip: id }); // bad
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
)

func labels(id string) []metric.MeasurementOption {
	return []metric.MeasurementOption{
		metric.WithAttributes(attribute.String("user_id", id)),   // bad
		metric.WithAttributes(attribute.String("orderId", id)),   // bad
		metric.WithAttributes(attribute.String("device.id", id)), // bad
		metric.WithAttributes(attribute.String("client_ip", id)), // bad
	}
}
```

## Good: a metric label with a few values

```ts
import { requestCounter } from "./metrics.ts";

export const count = (status: string) => requestCounter.add(1, { route: "/orders/{id}", status });
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
)

func labels(status string) metric.MeasurementOption {
	return metric.WithAttributes(attribute.String("route", "/orders/{id}"), attribute.String("status", status))
}
```

## Look-alike: an ID on a span

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, id: string): void {
  span.setAttribute("user.id", id);
  span.setAttribute("order_id", id);
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, id string) {
	span.SetAttributes(attribute.String("user.id", id), attribute.String("order_id", id))
}
```

## Look-alike: a fact about the data, not the data

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, value: string, length: number): void {
  span.setAttribute("email.verified", value);
  span.setAttribute("email.domain", value);
  span.setAttribute("email_hash", value);
  span.setAttribute("password_reset", value);
  span.setAttribute("secret.name", value);
  span.setAttribute("server.ip_address", value);
  span.setAttribute("password.length", length);
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, value string, length int) {
	span.SetAttributes(
		attribute.String("email.verified", value),
		attribute.String("email.domain", value),
		attribute.String("email_hash", value),
		attribute.String("password_reset", value),
		attribute.String("secret.name", value),
		attribute.String("server.ip_address", value),
		attribute.Int("password.length", length),
	)
}
```

## Look-alike: a token that opens nothing

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, cursor: string, count: number): void {
  span.setAttribute("next_page_token", cursor);
  span.setAttribute("token_count", count);
  span.setAttribute("time_to_first_token", count);
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, cursor string, count int) {
	span.SetAttributes(
		attribute.String("next_page_token", cursor),
		attribute.Int("token_count", count),
		attribute.Int("time_to_first_token", count),
	)
}
```
