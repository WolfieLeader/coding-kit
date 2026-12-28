use std::process::Command;

use axum::{Path, Query};

pub fn sql_injection(name: &str) -> sqlx::Query {
    let query = format!("DELETE FROM users WHERE name = '{name}'");
    sqlx::query(&query) // want rust-sql-injection
}

pub fn command_injection(dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("sh")
        .arg("-c")
        .arg(format!("ls {dir}")) // want rust-command-injection
        .output()
}

pub async fn ssrf(Query(target): Query<String>, client: reqwest::Client) -> Result<reqwest::Response, String> {
    client.get(target).send().await // want rust-ssrf
}

pub async fn path_traversal(Path(name): Path<String>) -> std::io::Result<String> {
    std::fs::read_to_string(name) // want rust-path-traversal
}

pub fn tls_verify_off() -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder().timeout(std::time::Duration::from_secs(5));
    builder.danger_accept_invalid_certs(true).build() // want rust-tls-verify-off
}

pub fn unbounded_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().build() // want rust-unbounded-client
}
