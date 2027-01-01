# telemetry-keys

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Placing personal data (`email`, `phone`, `authorization`) on tracing spans leaks PII to observability vendors, and placing entity IDs (`user_id`, `request_id`) in metric tags or names causes unbounded time-series cardinality.

The rule reads a key in each of its forms: a text, `AttributeKey.stringKey("user.email")`, `Tag.of("user_id", id)`, and the names in a list of names and values. Personal data is no metric tag either: `client_ip`, `customer_ip`, `visitor.ip` and `email` have as many values as you have visitors.

❌ PII on span and entity ID in metric tag:

```kotlin
package demo
fun record(span: Any, meter: Any, email: String, userId: String) {
    span.setAttribute("user.email", email)
    meter.counter("requests", "user_id", userId)
}
```

✅ Safe bounded attributes on spans and metrics:

```kotlin
package demo
fun record(span: Any, meter: Any) {
    span.setAttribute("http.method", "POST")
    meter.counter("requests", "status", "200")
}
```
