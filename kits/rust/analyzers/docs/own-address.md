# own-address

Take the address of your site from the settings, not from the request.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

Whoever sends a request also writes its `Host` header. A stranger asks for a new password for someone else and sends `Host: evil.example`. The mail then links to `https://evil.example/reset?token=…`, and one click hands over the account.

## ❌ Bad

```rust
use axum_extra::extract::Host;

async fn forgot(Host(host): Host, user: User, mailer: Mailer) {
    let token = user.new_reset_token();
    let link = format!("https://{host}/reset?token={token}");
    mailer.send(&user.email, &link).await;
}
```

## ✅ Good

```rust
async fn forgot(State(app): State<App>, user: User, mailer: Mailer) {
    let token = user.new_reset_token();
    let link = format!("{}/reset?token={token}", app.settings.site);
    mailer.send(&user.email, &link).await;
}
```

## Details

A link that starts with the `Host` or `X-Forwarded-Host` header, axum-extra's `Host` extractor or actix-web's `connection_info().host()`, when it opens something: it has a token or a code in it, its path is one of `reset`, `verify`, `confirm`, `magic`, `invite`, `activate` or `callback`, or it goes into a function named for a mail or a message. The rule follows the host through variables, `format!`, `+`, `push_str` and `write!`, and through a function of the same file that reads the header. It reports a link once.

It passes on the lines that run only after a check of the host against a list, a fixed value or the end of your own domain (`.example.com`). So does a link back to the sender without a token, such as a redirect to `https`.
