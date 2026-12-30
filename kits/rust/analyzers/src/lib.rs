//! Finds mistakes in Rust that `rustc` and Clippy accept.
//!
//! This is the inside of the command `cargo coding-kit`, and only the command is stable.

pub mod cli;
pub mod compare;
pub mod macros;
pub mod names;
pub mod rules;
pub mod scope;
pub mod source;
