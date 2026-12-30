use std::sync::{Arc, Mutex};
use std::time::Duration;

async fn noop() {}

pub async fn holding_lock(lock: &Mutex<u64>) -> u64 {
    if let Ok(g) = lock.lock() { // want clippy::await_holding_lock
        noop().await;
        return *g;
    }
    0
}

pub fn unwrap_in_prod(val: Option<u32>) -> u32 {
    val.unwrap() // want clippy::unwrap_used
}

pub fn expect_in_prod(val: Option<u32>) -> u32 {
    val.expect("must exist") // want clippy::expect_used
}

pub fn panic_in_prod() {
    panic!("boom"); // want clippy::panic
}

pub fn dbg_in_prod(x: u32) -> u32 {
    dbg!(x) // want clippy::dbg_macro
}

pub fn todo_in_prod() -> u32 {
    todo!("implement") // want clippy::todo
}

pub fn needless_collect_perf(items: &[u32]) -> usize {
    let collected: Vec<_> = items.iter().copied().collect(); // want clippy::needless_collect
    collected.len()
}

pub fn or_fun_call_perf(val: Option<String>) -> String {
    val.unwrap_or(String::from("default")) // want clippy::or_fun_call
}

pub fn mutex_atomic_perf() -> Mutex<bool> {
    let _ = Mutex::new(false); // want clippy::mutex_atomic
    Mutex::new(true)
}

pub fn clone_ref_ptr_perf(shared: &Arc<String>) -> Arc<String> {
    shared.clone() // want clippy::clone_on_ref_ptr
}

pub fn disallowed_http_new() -> reqwest::Client {
    reqwest::Client::new() // want clippy::disallowed_methods
}

pub async fn disallowed_http_get(url: &str) -> Result<reqwest::Response, String> {
    reqwest::get(url).await // want clippy::disallowed_methods
}

pub fn disallowed_tls_off() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .danger_accept_invalid_certs(true) // want clippy::disallowed_methods
        .build()
}

pub fn disallowed_tls_off_renamed() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .tls_danger_accept_invalid_certs(true) // want clippy::disallowed_methods
        .tls_danger_accept_invalid_hostnames(true) // want clippy::disallowed_methods
        .build()
}

pub fn disallowed_tls_off_blocking() -> reqwest::blocking::ClientBuilder {
    reqwest::blocking::Client::builder()
        .danger_accept_invalid_certs(true) // want clippy::disallowed_methods
        .danger_accept_invalid_hostnames(true) // want clippy::disallowed_methods
        .tls_danger_accept_invalid_certs(true) // want clippy::disallowed_methods
        .tls_danger_accept_invalid_hostnames(true) // want clippy::disallowed_methods
}

pub fn disallowed_raw_sql() -> sqlx::Query {
    sqlx::raw_sql("VACUUM") // want clippy::disallowed_methods
}

pub fn disallowed_assert_sql_safe(query: String) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(query)) // want clippy::disallowed_methods
}

pub fn exit_in_service() {
    std::process::exit(1); // want clippy::exit
}

pub fn disallowed_thread_sleep() {
    std::thread::sleep(Duration::from_millis(10)); // want clippy::disallowed_methods
}

pub fn disallowed_md5(input: &[u8]) -> [u8; 16] {
    md5::Md5::digest(input) // want clippy::disallowed_types
}

pub fn disallowed_sha1(input: &[u8]) -> [u8; 20] {
    sha1::Sha1::digest(input) // want clippy::disallowed_types
}

pub fn print_in_service() {
    println!("hello"); // want clippy::print_stdout
}

pub fn eprint_in_service() {
    eprintln!("hello"); // want clippy::print_stderr
}

pub fn unsafe_block_forbidden() -> usize {
    // SAFETY: pointer is never dereferenced.
    unsafe { std::mem::size_of::<usize>() } // want unsafe_code
}
