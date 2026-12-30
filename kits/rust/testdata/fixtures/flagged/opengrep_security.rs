use std::process::Command;

use axum::{Path, Query};

pub fn sql_injection(name: &str) -> sqlx::Query {
    let query = format!("DELETE FROM users WHERE name = '{name}'");
    sqlx::query(sqlx::AssertSqlSafe(query)) // want rust-sql-injection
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

pub fn default_client() -> reqwest::Client {
    reqwest::Client::default() // want rust-unbounded-client
}

pub fn typed_query(order: &str) -> sqlx::Query {
    let query = format!("SELECT id FROM users ORDER BY {order}");
    sqlx::query_as::<_, User>(sqlx::AssertSqlSafe(query)) // want rust-sql-injection
}

pub fn typed_scalar(table: &str) -> sqlx::Query {
    sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!("SELECT count(*) FROM {table}"))) // want rust-sql-injection
}

pub fn asserted_safe(name: &str) -> sqlx::Query {
    sqlx::query::<sqlx::Postgres>(sqlx::AssertSqlSafe(format!("SELECT id FROM users WHERE name = '{name}'"))) // want rust-sql-injection
}

pub fn appended_sql(order: &str) -> sqlx::Query {
    let mut query = String::from("SELECT id FROM users ORDER BY ");
    query.push_str(order);
    sqlx::query(sqlx::AssertSqlSafe(query)) // want rust-sql-injection
}

pub async fn driver_query(pool: &sqlx::Pool, name: &str) {
    let query = format!("DELETE FROM users WHERE name = '{name}'");
    pool.execute(query.as_str()).await; // want rust-sql-injection
}

pub async fn field_client_query(state: &State, name: &str) {
    let query = format!("SELECT id FROM users WHERE name = '{name}'");
    state.pg_client.query(&query, &[]).await; // want rust-sql-injection
}

pub fn split_shell_args(dir: &str) -> std::io::Result<std::process::Output> {
    let mut cmd = Command::new("sh");
    cmd.arg("-c");
    cmd.arg(format!("ls {dir}")); // want rust-command-injection
    cmd.output()
}

pub fn login_shell(dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("bash")
        .arg("-lc")
        .arg(format!("ls {dir}")) // want rust-command-injection
        .output()
}

pub fn shell_in_folder(root: &str, dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("/bin/sh")
        .current_dir(root)
        .env("LANG", "C")
        .arg("-c")
        .arg(format!("ls {dir}")) // want rust-command-injection
        .output()
}

pub fn shell_args_in_folder(root: &str, dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("sh")
        .current_dir(root)
        .args(["-ec", &format!("ls {dir}")]) // want rust-command-injection
        .output()
}

pub fn split_shell_in_folder(root: &str, dir: &str) -> std::io::Result<std::process::Output> {
    let mut cmd = Command::new("sh");
    cmd.current_dir(root).arg("-c").arg(format!("ls {dir}")); // want rust-command-injection
    cmd.output()
}

pub fn appended_script(dir: &str) -> std::io::Result<std::process::Output> {
    let mut script = String::from("ls ");
    script.push_str(dir);
    Command::new("sh").arg("-c").arg(&script).output() // want rust-command-injection
}

pub async fn ssrf_field(State(state): State<App>, Json(hook): Json<Hook>) {
    state.http.post(&hook.url).send().await; // want rust-ssrf
}

pub async fn ssrf_any_name(Query(target): Query<String>, outbound: Outbound) {
    outbound.get(&target).header("accept", "*/*").send().await; // want rust-ssrf
}

pub async fn ssrf_inline_host(Path(host): Path<String>, client: reqwest::Client) {
    let url = format!("https://{host}/status");
    client.get(&url).send().await; // want rust-ssrf
}

pub async fn path_inline_capture(Path(n): Path<String>) -> std::io::Result<Vec<u8>> {
    std::fs::read(format!("uploads/{n}")) // want rust-path-traversal
}

pub async fn path_inline_variable(Path(n): Path<String>) -> std::io::Result<Vec<u8>> {
    let path = format!("uploads/{n}.txt");
    tokio::fs::read(&path).await // want rust-path-traversal
}

pub async fn path_positional(Path(n): Path<String>) -> std::io::Result<Vec<u8>> {
    std::fs::read(format!("uploads/{}", n)) // want rust-path-traversal
}

pub async fn path_appended(Path(n): Path<String>) -> std::io::Result<Vec<u8>> {
    let mut path = String::from("uploads/");
    path.push_str(&n);
    std::fs::read(path) // want rust-path-traversal
}

pub async fn path_joined(Path(n): Path<String>) -> std::io::Result<Vec<u8>> {
    std::fs::read(std::path::Path::new("uploads").join(&n)) // want rust-path-traversal
}

pub fn tls_verify_off_renamed() -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder().timeout(std::time::Duration::from_secs(5));
    builder.tls_danger_accept_invalid_certs(true).build() // want rust-tls-verify-off
}

pub fn tls_hostname_off_renamed() -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder().timeout(std::time::Duration::from_secs(5));
    builder.tls_danger_accept_invalid_hostnames(true).build() // want rust-tls-verify-off
}

pub fn split_shell_later(dir: &str) -> std::io::Result<std::process::Output> {
    let mut cmd = tokio::process::Command::new("sh");
    cmd.arg("-c");
    let script = format!("ls {dir}");
    cmd.arg(&script); // want rust-command-injection
    cmd.output()
}

pub async fn transaction_query(tx: &mut Transaction, name: &str) {
    let query = "DELETE FROM users WHERE name = ".to_owned() + name;
    (&mut *tx).execute(query.as_str()).await; // want rust-sql-injection
}

pub async fn path_inline_derived(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    let base = name.trim();
    let day = today();
    std::fs::read(format!("uploads/{day}/{base:?}.txt")) // want rust-path-traversal
}

pub async fn path_same_name_unchecked(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    let name = name.trim();
    std::fs::read(format!("uploads/{name}")) // want rust-path-traversal
}

pub async fn ssrf_same_name_unchecked(Query(url): Query<String>, client: reqwest::Client) {
    let url = url.trim();
    client.get(url).send().await; // want rust-ssrf
}

pub async fn path_two_captures(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    let day = today();
    std::fs::read(format!("uploads/{day}/{name}")) // want rust-path-traversal
}

pub async fn path_optional_part(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    if let Some(stem) = name.strip_suffix(".txt") {
        return std::fs::read(format!("uploads/{stem}")); // want rust-path-traversal
    }
    Ok(Vec::new())
}

pub async fn path_joined_and_not_resolved(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    let path = std::path::Path::new("/srv/files").join(&name);
    if !path.starts_with("/srv/files") {
        return Ok(Vec::new());
    }
    std::fs::read(path) // want rust-path-traversal
}
