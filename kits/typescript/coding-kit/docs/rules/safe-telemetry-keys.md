# safe-telemetry-keys

Keep personal data out of traces, and IDs out of metric labels.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Backend (prod)

## Why

Each value of a metric label makes a new time series, so `user_id` makes one for every user, and the bill follows. Traces are read by many people and kept for long.

## ❌ Bad

```ts
span.setAttribute("user.email", user.email);
```

```ts
httpCounter.inc({ requestId: id });
```

## ✅ Good

```ts
span.setAttribute("email.domain", domain);
```

```ts
httpCounter.inc({ method: "GET", status: "200" });
```

## Details

Refuse span keys that end in personal data or a secret (`user.email`, `api_key`, `url.full`), and metric labels with a value for each user or request (`user_id`, `request_id`). It reads the keys of `setAttribute`, `startSpan({ attributes })` and `span.addEvent` too. A fact about the data passes (`email.domain`, `next_page_token`).
