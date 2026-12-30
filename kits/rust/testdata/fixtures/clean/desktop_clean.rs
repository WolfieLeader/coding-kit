use std::time::Duration;

/// Demonstrates clean code under the `desktop` profile:
/// - allows `println!` for headless CLI output (`--list-scenes`, `--tree`),
/// - allows `std::thread::sleep` on dedicated background worker threads,
/// - permits tightly scoped FFI leaf `unsafe` with `#[expect(..., reason = "...")]` + `// SAFETY:`,
/// - still enforces panic-free production code and strict `allow_attributes` with reasons.
pub fn print_scenes(scenes: &[&str]) {
    for scene in scenes {
        println!("{scene}");
    }
}

pub fn background_poll_step() {
    std::thread::sleep(Duration::from_millis(1));
}

#[expect(unsafe_code, reason = "FFI leaf reads a validated aligned value")]
pub fn read_aligned_word(value: &u32) -> u32 {
    let ptr = std::ptr::from_ref(value);
    // SAFETY: `ptr` originates from a valid, aligned shared reference `&u32`.
    unsafe { ptr.read() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_helpers_work() {
        print_scenes(&["default"]);
        background_poll_step();
        let word = 42_u32;
        assert_eq!(read_aligned_word(&word), 42);
    }
}
