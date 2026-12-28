//! Every rule. A new one goes into the list of its topic's file, and gets a page in docs.

use crate::source::Rule;

mod guessable_token;
mod invisible_characters;
mod runtime;
mod secrets;
mod sql;
mod web;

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
