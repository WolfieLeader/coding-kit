# Telemetry holds no personal data, and a metric has few series

Every new value of a metric label is a new time series, so an ID there grows without end. Traces are searched with fewer access checks than the database, so an email or a secret doesn't belong on a span. An ID does: it is how you find the trace.

Checked by `safe-telemetry-keys` (TypeScript), `telemetrykeys` (Go), `telemetry-keys` (Python) and `telemetry-keys` (Rust).

> **No Blood case:** `metric-label` reads the labels of a metric, and nothing reads the names on a span yet.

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

```py
from opentelemetry.trace import Span


def tag(span: Span, email: str, phone: str) -> None:
    span.set_attribute("user.email", email)  # bad
    span.set_attribute("userEmail", email)  # bad
    span.set_attribute("customer.phone_number", phone)  # bad
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

pub fn tag(span: &mut impl Span, email: String, phone: String) {
    span.set_attribute(KeyValue::new("user.email", email.clone())); // bad
    span.set_attribute(KeyValue::new("userEmail", email)); // bad
    span.set_attribute(KeyValue::new("customer.phone_number", phone)); // bad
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

```py
from opentelemetry.trace import Span


def tag(span: Span, value: str) -> None:
    span.set_attribute("password", value)  # bad
    span.set_attribute("session_cookie", value)  # bad
    span.set_attribute("access_token", value)  # bad
    span.set_attribute("token_value", value)  # bad
    span.set_attribute("api_key", value)  # bad
    span.set_attribute("http.request.header.authorization", value)  # bad
    span.set_attribute("jwt", value)  # bad
    span.set_attribute("card.number", value)  # bad
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

pub fn tag(span: &mut impl Span, value: String) {
    span.set_attribute(KeyValue::new("password", value.clone())); // bad
    span.set_attribute(KeyValue::new("session_cookie", value.clone())); // bad
    span.set_attribute(KeyValue::new("access_token", value.clone())); // bad
    span.set_attribute(KeyValue::new("token_value", value.clone())); // bad
    span.set_attribute(KeyValue::new("api_key", value.clone())); // bad
    span.set_attribute(KeyValue::new("http.request.header.authorization", value.clone())); // bad
    span.set_attribute(KeyValue::new("jwt", value.clone())); // bad
    span.set_attribute(KeyValue::new("card.number", value)); // bad
}
```

## Bad: a URL with its query on a span

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, url: URL): void {
  span.setAttribute("url.full", url.href); // bad
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, url string) {
	span.SetAttributes(attribute.String("url.full", url)) // bad
}
```

```py
from opentelemetry.trace import Span


def tag(span: Span, url: str) -> None:
    span.set_attribute("url.full", url)  # bad
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

pub fn tag(span: &mut impl Span, url: String) {
    span.set_attribute(KeyValue::new("url.full", url)); // bad
}
```

## Bad: the query of a request on a span

> **Rust differs:** it passes OpenTelemetry's own name for it, `url.query`, on a span. The value can still hold a token, so take `token=` out of it first.

```ts
import type { Span } from "@opentelemetry/api";

export function tag(span: Span, url: URL): void {
  span.setAttribute("url.query", url.search); // bad
}
```

```go
package telemetry

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func tag(span trace.Span, query string) {
	span.SetAttributes(attribute.String("url.query", query)) // bad
}
```

```py
from opentelemetry.trace import Span


def tag(span: Span, query: str) -> None:
    span.set_attribute("url.query", query)  # bad
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

pub fn tag(span: &mut impl Span, query: String) {
    span.set_attribute(KeyValue::new("url.query", query)); // bad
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

```py
from opentelemetry.trace import Span


def tag(span: Span, ip: str) -> None:
    span.set_attribute("client.address", ip)  # bad
    span.set_attribute("client_ip", ip)  # bad
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

pub fn tag(span: &mut impl Span, ip: String) {
    span.set_attribute(KeyValue::new("client.address", ip.clone())); // bad
    span.set_attribute(KeyValue::new("client_ip", ip)); // bad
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

```py
from metrics import request_counter


def count(one: str) -> None:
    request_counter.add(1, {"user_id": one})  # bad
    request_counter.add(1, {"orderId": one})  # bad
    request_counter.add(1, {"device.id": one})  # bad
    request_counter.add(1, {"client_ip": one})  # bad
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::metrics::Counter;

pub fn count(requests: &Counter<u64>, id: String) {
    requests.add(1, &[KeyValue::new("user_id", id.clone())]); // bad
    requests.add(1, &[KeyValue::new("orderId", id.clone())]); // bad
    requests.add(1, &[KeyValue::new("device.id", id.clone())]); // bad
    requests.add(1, &[KeyValue::new("client_ip", id)]); // bad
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

```py
from metrics import request_counter


def count(status: str) -> None:
    request_counter.add(1, {"route": "/orders/{id}", "status": status})
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::metrics::Counter;

pub fn count(requests: &Counter<u64>, status: String) {
    requests.add(1, &[KeyValue::new("route", String::from("/orders/{id}")), KeyValue::new("status", status)]);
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

```py
from opentelemetry.trace import Span


def tag(span: Span, one: str) -> None:
    span.set_attribute("user.id", one)
    span.set_attribute("order_id", one)
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

pub fn tag(span: &mut impl Span, id: String) {
    span.set_attribute(KeyValue::new("user.id", id.clone()));
    span.set_attribute(KeyValue::new("order_id", id));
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

```py
from opentelemetry.trace import Span


def tag(span: Span, value: str, length: int) -> None:
    span.set_attribute("email.verified", value)
    span.set_attribute("email.domain", value)
    span.set_attribute("email_hash", value)
    span.set_attribute("password_reset", value)
    span.set_attribute("secret.name", value)
    span.set_attribute("server.ip_address", value)
    span.set_attribute("password.length", length)
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

pub fn tag(span: &mut impl Span, value: String, length: i64) {
    span.set_attribute(KeyValue::new("email.verified", value.clone()));
    span.set_attribute(KeyValue::new("email.domain", value.clone()));
    span.set_attribute(KeyValue::new("email_hash", value.clone()));
    span.set_attribute(KeyValue::new("password_reset", value.clone()));
    span.set_attribute(KeyValue::new("secret.name", value.clone()));
    span.set_attribute(KeyValue::new("server.ip_address", value));
    span.set_attribute(KeyValue::new("password.length", length));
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

```py
from opentelemetry.trace import Span


def tag(span: Span, cursor: str, count: int) -> None:
    span.set_attribute("next_page_token", cursor)
    span.set_attribute("token_count", count)
    span.set_attribute("time_to_first_token", count)
```

```rs
use opentelemetry::KeyValue;
use opentelemetry::trace::Span;

pub fn tag(span: &mut impl Span, cursor: String, count: i64) {
    span.set_attribute(KeyValue::new("next_page_token", cursor));
    span.set_attribute(KeyValue::new("token_count", count));
    span.set_attribute(KeyValue::new("time_to_first_token", count));
}
```
