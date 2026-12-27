// Package metric is a stub of OpenTelemetry v1.48.0.
package metric

import "go.opentelemetry.io/otel/attribute"

type MeasurementOption interface{}

func WithAttributes(attributes ...attribute.KeyValue) MeasurementOption { return nil }

func WithAttributeSet(attributes attribute.Set) MeasurementOption { return nil }
