//! Every rule. A new one goes into the list of its topic's file, and gets a page in docs.

use crate::source::Rule;

mod guessable_token;
mod invisible_characters;
mod runtime;
mod secrets;
mod sql;
mod web;

/// The rules that run only with `--enable`: on public code, few of their reports were right, since what makes one right
/// is in another file. Their pages have the numbers.
pub const OPTIONAL: &[&str] = &[
    "blocking-in-async",
    "detached-spawn",
    "unbounded-channel",
    "write-needs-where",
];

/// Every rule, in the order that `--help` shows.
pub fn all() -> impl Iterator<Item = &'static Rule> {
    let every_file = &[guessable_token::RULE, invisible_characters::RULE];
    [
        every_file,
        sql::RULES,
        web::RULES,
        secrets::RULES,
        runtime::RULES,
    ]
    .into_iter()
    .flatten()
}
