# Rust rules

Each check of [`opengrep/request-input.yaml`](opengrep/request-input.yaml): its [severity](../README.md#severity), why it is there, what it reports, and what to write instead. [Rules of other tools](#rules-of-other-tools) (`rustc`, Clippy, and `cargo-deny`) are at the end.

`go test ./kits/rust/` runs every example below against Opengrep 2.2.0 and fails unless every bad example triggers its own rule alone and every good example stays silent.

## rust-sql-injection

**Severity:** 🔴 Critical

Interpolating or concatenating values into SQL text allows an attacker to change what the query does, read unrelated tables, or delete every row. Pass a static query literal and bind parameters instead.

❌ Value interpolated into SQL text:

```rust
fn remove(name: &str) {
    let query = format!("DELETE FROM users WHERE name = '{name}'");
    let _ = sqlx::query(&query);
}
```

❌ Value appended to the text of a typed query:

```rust
fn sorted(order: &str) {
    let mut query = String::from("SELECT id FROM users ORDER BY ");
    query.push_str(order);
    let _ = sqlx::query_as::<_, User>(&query);
}
```

✅ Static SQL literal with bound parameter:

```rust
fn remove(name: &str) {
    let _ = sqlx::query("DELETE FROM users WHERE name = $1").bind(name);
}
```

✅ Value built from parts and bound beside the text:

```rust
async fn search(pool: &PgPool, name: &str) {
    let _ = sqlx::query("SELECT id FROM users WHERE name LIKE $1")
        .bind(format!("%{name}%"))
        .fetch_all(pool)
        .await;
}
```

A receiver's name tells a database (`pool`, `conn`, `tx`, `db`, `client`) from a cache or a search index, which have the same `query` and `execute` methods.

## rust-command-injection

**Severity:** 🔴 Critical

Passing a formatted or concatenated string to `sh -c` turns untrusted input into shell commands. Run the program directly and pass the value as an argument after `--`.

❌ Dynamic script executed through `sh -c`:

```rust
use std::process::Command;

fn list(dir: &str) {
    let _ = Command::new("sh")
        .arg("-c")
        .arg(format!("ls {dir}"))
        .output();
}
```

❌ The same in separate calls, with the flag in a group:

```rust
use std::process::Command;

fn list(dir: &str) {
    let mut cmd = Command::new("bash");
    cmd.arg("-lc");
    cmd.arg(format!("ls {dir}"));
    let _ = cmd.output();
}
```

✅ Direct binary execution with `--` separating arguments:

```rust
use std::process::Command;

fn list(dir: &str) {
    let _ = Command::new("ls").arg("--").arg(dir).output();
}
```

## rust-ssrf

**Severity:** 🟠 High

Letting request input choose the destination URL of an outbound HTTP client exposes internal services and cloud metadata endpoints. Keep the origin fixed in code or verify the parsed host against an allowlist first.

❌ Request query parameter passed straight to `client.get`:

```rust
async fn proxy(Query(target): Query<String>, client: reqwest::Client) {
    let _ = client.get(target).send().await;
}
```

✅ Fixed origin with request input only in the path:

```rust
async fn fetch_order(Query(id): Query<String>, client: reqwest::Client) {
    let url = format!("https://api.example.com/orders/{id}");
    let _ = client.get(url).send().await;
}
```

✅ A cache with a `get` of its own:

```rust
async fn cached_order(Path(id): Path<String>, cache: Cache) {
    let _ = cache.get(&id);
}
```

The rule reports a call that ends in `.send()`, and a call on a receiver that is named as an HTTP client (`client`, `http`, `reqwest`).

## rust-path-traversal

**Severity:** 🟠 High

Passing request input directly into filesystem calls lets `../` segments read or overwrite files outside the intended directory. Strip directory components with `file_name()` or canonicalize and check `starts_with(root)` before opening. The check alone is not enough: `/srv/files/../../etc` starts with `/srv/files`.

❌ Request path parameter opened directly:

```rust
async fn read_report(Path(name): Path<String>) {
    let _ = std::fs::read_to_string(name);
}
```

❌ Request path parameter captured in a format string:

```rust
async fn read_upload(Path(name): Path<String>) {
    let _ = std::fs::read(format!("uploads/{name}"));
}
```

✅ Filename extracted with `file_name()` before reading:

```rust
async fn read_report(Path(name): Path<String>) {
    if let Some(base) = std::path::Path::new(&name).file_name() {
        let _ = std::fs::read_to_string(base);
    }
}
```

## rust-tls-verify-off

**Severity:** 🔴 Critical

Disabling TLS certificate or hostname verification lets any network attacker intercept or tamper with requests. Trust private certificate authorities with `add_root_certificate` instead.

❌ Certificate verification switched off:

```rust
fn insecure_client() {
    let _ = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .danger_accept_invalid_certs(true)
        .build();
}
```

❌ The same under its name since reqwest 0.13:

```rust
fn insecure_client() {
    let _ = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .tls_danger_accept_invalid_certs(true)
        .build();
}
```

✅ Private CA trusted explicitly with verification intact:

```rust
fn private_ca_client(cert: reqwest::Certificate) {
    let _ = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .add_root_certificate(cert)
        .build();
}
```

## rust-unbounded-client

**Severity:** 🟠 High

An outbound HTTP client with no timeout can hold Tokio tasks, sockets, and file descriptors open indefinitely when a remote host stalls. Always build a shared client with an explicit `.timeout(...)`.

❌ Client built with no timeout:

```rust
fn build_client() {
    let _ = reqwest::Client::builder().build();
}
```

✅ Client built with an explicit timeout:

```rust
fn build_client() {
    let _ = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build();
}
```

## Rules of other tools

- **`rustc` lints** (258 lints decided in [`rustc-lints.yaml`](rustc-lints.yaml)): documented in [The rustc book — Lint listing](https://doc.rust-lang.org/rustc/lints/listing/index.html).
- **Clippy lints** (841 lints decided in [`clippy.yaml`](clippy.yaml)): documented in the [Clippy Lint List](https://rust-lang.github.io/rust-clippy/master/index.html).
- **`cargo-deny` checks** (bans, licenses, sources, advisories rendered from [`picks.yaml`](picks.yaml)): documented in the [cargo-deny book](https://embarkstudios.github.io/cargo-deny/).
