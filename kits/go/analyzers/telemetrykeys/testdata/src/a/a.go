package a

import (
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/trace"
)

const emailKey = "user.email"

func badSpan(span trace.Span, email, phone, id string) []trace.SpanStartEventOption {
	span.SetAttributes(
		attribute.String(emailKey, email),                   // want `span attribute "user.email" names personal data`
		attribute.Key("customer.phoneNumber").String(phone), // want `span attribute "customer.phoneNumber" names personal data`
		attribute.Int("payment.card_cvv", 123),              // want `span attribute "payment.card_cvv" names personal data`
		attribute.String("user.id", id),
	)

	return []trace.SpanStartEventOption{
		trace.WithAttributes(attribute.String("payment.card_number", id)), // want `span attribute "payment.card_number" names personal data`
	}
}

func goodSpan(span trace.Span, id string, port int) {
	span.SetAttributes(
		attribute.String("enduser.id", id),
		attribute.String("server.address", "localhost"),
		attribute.Int("server.port", port),
		attribute.String("http.request.method", "GET"),
	)
}

func badMetrics(userID string) metric.MeasurementOption {
	_ = promauto.NewCounterVec(prometheus.CounterOpts{Name: "logins_total"}, []string{"method", "user_id"}) // want `metric label "user_id" takes a new value per user or request`
	_ = prometheus.NewCounterVec(prometheus.CounterOpts{Name: "orders_total"}, []string{"orderId"})         // want `metric label "orderId" takes a new value`

	return metric.WithAttributes(
		attribute.String("http.route", "/orders/{id}"),
		attribute.String("client.ip", userID),  // want `metric label "client.ip" names personal data or a secret`
		attribute.String("user.email", userID), // want `metric label "user.email" names personal data or a secret`
	)
}

func goodMetrics() metric.MeasurementOption {
	_ = promauto.NewCounterVec(prometheus.CounterOpts{Name: "requests_total"}, []string{"handler", "code", "method", "tenant_id"})

	return metric.WithAttributes(attribute.String("http.response.status_code", "200"))
}

func badFactory(reg prometheus.Registerer) {
	_ = promauto.With(reg).NewCounterVec(prometheus.CounterOpts{Name: "logins_total"}, []string{"user_id"}) // want `metric label "user_id" takes a new value`
}

// A flag, a length or a kind of email holds no address.
func goodQualified(span trace.Span, n int) metric.MeasurementOption {
	span.SetAttributes(
		attribute.Bool("email.verified", true),
		attribute.Key("user.phone").Bool(false),
		attribute.Int("password.length", n),
		attribute.String("email.template", "welcome"),
	)
	_ = prometheus.NewCounterVec(prometheus.CounterOpts{Name: "emails_total"}, []string{"email_type"})

	return metric.WithAttributes(attribute.String("email.type", "receipt"))
}

func badMoreSpan(span trace.Span, value string) {
	span.SetAttributes(
		attribute.String("access_token", value),   // want `span attribute "access_token" names personal data`
		attribute.String("url.full", value),       // want `span attribute "url.full" names personal data`
		attribute.String("client.address", value), // want `span attribute "client.address" names personal data`
		attribute.String("ip", value),             // want `span attribute "ip" names personal data`
		attribute.String("token_type", value),
		attribute.String("token.usage", value),
		attribute.String("server.ip", value),
		attribute.String("secret.name", value),
	)
}

func badMoreMetric(value string) metric.MeasurementOption {
	return metric.WithAttributes(
		attribute.String("enduser.id", value), // want `metric label "enduser.id" takes a new value`
		attribute.String("userid", value),     // want `metric label "userid" takes a new value`
		attribute.String("grid", value),
	)
}

func badWholeWords(span trace.Span, value string) metric.MeasurementOption {
	span.SetAttributes(
		attribute.String("customer.apiKey", value), // want `span attribute "customer.apiKey" names personal data`
		attribute.String("url.query", value),       // want `span attribute "url.query" names personal data`
		attribute.String("phone_number", value),    // want `span attribute "phone_number" names personal data`
		attribute.String("email.domain", value),
		attribute.String("hashed_email", value),
		attribute.String("next_page_token", value),
		attribute.String("server.ip_address", value),
		attribute.Int("gen_ai.response.token", 12), // a count
	)

	return metric.WithAttributes(attribute.String("user_id_hash", value)) // want `metric label "user_id_hash" takes a new value`
}
