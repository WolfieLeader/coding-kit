# plain-http

Call other machines over `https://` and `wss://`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

Everyone between you and the other machine can read and change what goes over `http://`: a Wi-Fi network, a provider, a proxy. That includes the token in the header and the card number in the body.

## ❌ Bad

```rust
async fn charge(client: &reqwest::Client, amount: String) -> Result<reqwest::Response, reqwest::Error> {
    client.post("http://payments.example.com/charge").body(amount).send().await
}
```

```rust
const PAYMENTS: &str = "http://payments.example.com";

async fn charge(client: &reqwest::Client, id: u64) -> Result<reqwest::Response, reqwest::Error> {
    client.post(format!("{PAYMENTS}/charge/{id}")).send().await
}
```

## ✅ Good

```rust
async fn charge(client: &reqwest::Client, amount: String) -> Result<reqwest::Response, reqwest::Error> {
    client.post("https://payments.example.com/charge").body(amount).send().await
}
```

```rust
async fn is_up(client: &reqwest::Client) -> bool {
    client.get("http://localhost:8080/health").send().await.is_ok()
}
```

## Details

Reads an address that is written in the code, whole or up to the end of its host, and goes into a call of `reqwest`, `ureq`, `surf`, `isahc`, `tungstenite`, `hyper-util` and the like, into `Request::builder().uri()`, or into a client that is made with one or is named `client`, `http`, `agent` or `session`. It follows constants, a variable with one value, `+`, `format!`, `concat!`, `Url::parse()` and `join()`, and reports `format!("http://{region}.example.com")` too: every name under it is on the internet.

These pass: `localhost`, a name without a dot (`http://billing:8080`), private, link-local and carrier addresses, and names under `.internal`, `.local`, `.svc`, `.test` and the like. So do an address from the config, which is the choice of whoever runs the program, and one that no request goes to, such as an XML namespace.
