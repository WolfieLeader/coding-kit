use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use axum::{Path, Query};

pub fn parameterized_sql(name: &str) -> sqlx::Query {
    sqlx::query("DELETE FROM users WHERE name = $1").bind(name)
}

pub fn safe_command(dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("ls").arg("--").arg(dir).output()
}

pub fn static_shell_script() -> std::io::Result<std::process::Output> {
    Command::new("sh").args(["-c", "ls | wc -l"]).output()
}

pub fn bounded_client(cert: reqwest::Certificate) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(10))
        .add_root_certificate(cert)
        .build()
}

pub async fn fixed_origin_fetch(
    Query(id): Query<String>,
    client: reqwest::Client,
) -> Result<reqwest::Response, String> {
    let url = format!("https://api.example.com/orders/{id}");
    client.get(url).send().await
}

pub fn safe_read_file(Path(name): Path<String>) -> std::io::Result<Option<String>> {
    let Some(base) = std::path::Path::new(&name).file_name() else {
        return Ok(None);
    };
    let content = std::fs::read_to_string(base)?;
    Ok(Some(content))
}

pub fn hash_login_code(key: &[u8], code: &[u8]) -> Result<[u8; 32], String> {
    let mut mac = hmac::Hmac::<sha2::Sha256>::new_from_slice(key)?;
    mac.update(code);
    Ok(mac.finalize())
}

pub fn count_requests(counter: &AtomicUsize) -> usize {
    counter.fetch_add(1, Ordering::Relaxed)
}

pub fn share_config(cfg: &Arc<String>) -> Arc<String> {
    Arc::clone(cfg)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tests_may_use_unwrap_and_expect() {
        let client = bounded_client(reqwest::Certificate).expect("client builds");
        let _ = client;
        let digest = hash_login_code(b"secret-key", b"123456").unwrap();
        assert_eq!(digest.len(), 32);
        println!("digest: {digest:?}");
        eprintln!("done");
    }
}
