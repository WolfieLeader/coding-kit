// Package trace is a stub of OpenTelemetry v1.48.0.
package trace

import "go.opentelemetry.io/otel/attribute"

type Span interface {
	SetAttributes(kv ...attribute.KeyValue)
}

type SpanStartEventOption interface{}

func WithAttributes(attributes ...attribute.KeyValue) SpanStartEventOption { return nil }
