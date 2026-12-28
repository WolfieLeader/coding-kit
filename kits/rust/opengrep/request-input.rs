use std::time::Duration;

fn clients() -> Result<(), reqwest::Error> {
    // ruleid: rust-unbounded-client
    let _ = reqwest::Client::new();
    // ruleid: rust-unbounded-client
    let _ = reqwest::Client::default();
    // ruleid: rust-unbounded-client
    let _ = reqwest::Client::builder().build()?;
    // ok: rust-unbounded-client
    let _ = reqwest::Client::builder().timeout(Duration::from_secs(5)).build()?;
    // ok: rust-unbounded-client
    let _ = Settings::default();
    Ok(())
}
