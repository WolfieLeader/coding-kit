package a

import (
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/trace"
)

func sets(userID string, given attribute.Set) []metric.MeasurementOption {
	perUser := attribute.NewSet(attribute.String("route", "/"), attribute.String("user.id", userID))

	return []metric.MeasurementOption{
		metric.WithAttributeSet(attribute.NewSet(attribute.String("user_id", userID))), // want `metric label "user_id" takes a new value`
		metric.WithAttributeSet(perUser), // want `metric label "user.id" takes a new value`
		metric.WithAttributeSet(attribute.NewSet(attribute.String("route", "/"))),
		metric.WithAttributeSet(attribute.NewSet()),
		metric.WithAttributeSet(given),
	}
}

func literals(span trace.Span, email string) metric.MeasurementOption {
	span.SetAttributes(
		attribute.KeyValue{Key: "user.email", Value: attribute.StringValue(email)}, // want `span attribute "user.email" names personal data`
		attribute.KeyValue{emailKey, email},                                        // want `span attribute "user.email" names personal data`
		attribute.KeyValue{Value: email, Key: mailKey},                             // want `span attribute "user.email" names personal data`
		attribute.KeyValue{Key: "user.email", Value: attribute.BoolValue(email != "")},
		attribute.KeyValue{Key: "response.token", Value: attribute.IntValue(12)},
		attribute.KeyValue{Value: email},
		attribute.KeyValue{},
	)

	return metric.WithAttributes([]attribute.KeyValue{
		{Key: "session.id", Value: email}, // want `metric label "session.id" takes a new value`
		{Key: "route", Value: "/"},
	}...)
}
