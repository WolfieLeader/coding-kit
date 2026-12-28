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

✅ Static SQL literal with bound parameter:

```rust
fn remove(name: &str) {
    let _ = sqlx::query("DELETE FROM users WHERE name = $1").bind(name);
}
```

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

## rust-path-traversal

**Severity:** 🟠 High

Passing request input directly into filesystem calls lets `../` segments read or overwrite files outside the intended directory. Strip directory components with `file_name()` or canonicalize and check `starts_with(root)` before opening.

❌ Request path parameter opened directly:

```rust
async fn read_report(Path(name): Path<String>) {
    let _ = std::fs::read_to_string(name);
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
