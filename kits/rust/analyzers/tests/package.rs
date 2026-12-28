use std::fs::{self, File};
use std::path::Path;
use std::process::Command;
use std::time::{Duration, SystemTime};

fn copy(from: &Path, to: &Path, changed: SystemTime) {
    if from.is_dir() {
        fs::create_dir_all(to).unwrap();
        for entry in fs::read_dir(from).unwrap() {
            let name = entry.unwrap().file_name();
            copy(&from.join(&name), &to.join(&name), changed);
        }
    } else {
        fs::copy(from, to).unwrap();
        let file = File::options().append(true).open(to).unwrap();
        file.set_modified(changed).unwrap();
    }
}

/// The crate file that cargo makes of a copy of this package in a folder, whose files changed at the given time.
fn package(folder: &str, changed: SystemTime) -> Vec<u8> {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(folder);
    if folder.exists() {
        fs::remove_dir_all(&folder).unwrap();
    }
    fs::create_dir_all(&folder).unwrap();
    for name in [
        "Cargo.toml",
        "Cargo.lock",
        "README.md",
        "CHANGELOG.md",
        "docs",
        "src",
    ] {
        copy(Path::new(name), &folder.join(name), changed);
    }
    let done = Command::new(env!("CARGO"))
        .args(["package", "--locked", "--offline", "--no-verify"])
        .args(["--target-dir", "target"])
        .current_dir(&folder)
        .output()
        .unwrap();
    assert!(
        done.status.success(),
        "{}",
        String::from_utf8_lossy(&done.stderr)
    );
    let name = concat!("cargo-coding-kit-", env!("CARGO_PKG_VERSION"), ".crate");
    fs::read(folder.join("target/package").join(name)).unwrap()
}

/// `release-rust.yml` tests a crate file in one job, and publishes in another only when cargo makes the same bytes there.
#[test]
fn cargo_packs_the_same_bytes_at_another_time_and_in_another_folder() {
    let now = SystemTime::now();
    let first = package("first", now);
    // The time in a gzip header counts whole seconds.
    std::thread::sleep(Duration::from_millis(1100));
    let second = package("second", now - Duration::from_hours(48));
    assert!(first == second, "cargo packed other bytes");
}
