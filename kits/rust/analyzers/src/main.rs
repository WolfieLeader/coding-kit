//! The command `cargo coding-kit`.

use std::io;
use std::process::ExitCode;

fn main() -> ExitCode {
    let arguments = std::env::args_os().skip(1);
    // Nobody can read the answer when the output is gone, so it is no clean one.
    let answer = cargo_coding_kit::cli::run(arguments, &mut io::stdout(), &mut io::stderr());
    ExitCode::from(answer.unwrap_or(2))
}
