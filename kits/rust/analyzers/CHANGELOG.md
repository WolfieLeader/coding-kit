# Changelog

All notable changes to the crate `cargo-coding-kit` are documented in this file.

## Unreleased

### Added
- **The command `cargo coding-kit`:** it reads the Rust files that git doesn't ignore, prints `file:line:column: rule: message`, and exits with 0, 1 or 2.
- **Exceptions with a reason:** `// coding-kit: allow[rule] -- reason` in the code, or `--allow rule` and `--allow rule:path`. An exception that has nothing to excuse is a finding.
- **`guessable-token`** reports a token, a password or a one-time code that is made with a fast generator.
- **`invisible-characters`** reports characters that nobody can see.
