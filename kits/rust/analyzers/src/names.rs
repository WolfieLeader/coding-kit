//! Says which names hold a secret or personal data.
//!
//! A name is read as words, so `authToken`, `auth_token` and `auth-token` are one name. It holds the data when it
//! ends in a listed word: `user.email` does, and `email.verified`, a fact about it, does not. The lists are those of
//! the Go kit's `sensitive.go`, and `invariants/words.test.ts` keeps them the same.

/// What a name ends in: one word, or two words written as one.
#[rustfmt::skip]
pub const SECRETS: &[&str] = &[
    "password", "passwd", "passphrase", "secret", "token", "accesstoken", "refreshtoken", "sessiontoken",
    "clientsecret", "apikey", "privatekey", "secretkey", "signingkey", "encryptionkey", "authorization", "bearer",
    "jwt", "cookie", "setcookie", "creditcard", "cardnumber", "cvv", "ssn",
];
#[rustfmt::skip]
pub const PERSONAL: &[&str] = &[
    "email", "phone", "iban", "dob", "birthdate", "ipaddress", "clientip", "remoteip", "userip", "clientaddress",
    // A URL's query can hold a secret.
    "urlfull", "urlquery", "httpurl", "fullurl", "rawurl",
];
pub const PASSWORDS: &[&str] = &["password", "passwd", "passphrase"];
/// Whoever has the hash of a password can test a list of guesses against it.
#[rustfmt::skip]
pub const PASSWORD_HASHES: &[&str] = &[
    "passwordhash", "passwdhash", "passphrasehash", "passhash", "pwdhash", "hashedpassword", "hashpassword",
];
/// First words of a text about a password: `reset_password` is a link.
#[rustfmt::skip]
pub const ACTS: &[&str] = &[
    "change", "create", "forgot", "forgotten", "need", "needs", "require", "requires", "reset", "set", "show", "update",
];
/// Last words that still mean the data itself: `phone_number`.
pub const SAME_DATA: &[&str] = &["number", "address", "value", "raw"];
/// First words that leave no secret in it: `has_password` says yes or no, and `hashed_email` is a hash.
pub const HIDDEN: &[&str] = &["has", "is", "hashed", "masked", "redacted", "encrypted"];
/// Words before "token" for a token of a page or of a language model: `next_page_token`, `time_to_first_token`.
#[rustfmt::skip]
pub const OPENS_NOTHING: &[&str] = &[
    "page", "next", "prev", "previous", "cursor", "continuation", "first", "last", "stop", "max", "per",
];
/// They come before an address that is ours, and not a visitor's.
pub const OWN_MACHINES: &[&str] = &["server", "host", "node", "pod"];
/// Last words for how a secret is written, what holds it, who has it, or which one of two it is: `token_bytes`,
/// `secret_val`, `signature_header`, `secret_previous`. Without types, `token_sent` is as likely a flag.
#[rustfmt::skip]
const FORMS: &[&str] = &[
    "bytes", "string", "str", "text", "plain", "plaintext", "hex", "base64", "b64", "raw", "value", "sum", "input",
    "encoded", "decoded", "clear", "utf8", "val", "buf",
    "header", "hdr", "param", "given", "provided", "received", "expected", "stored", "confirm", "confirmation",
    "candidate", "guess", "supplied", "presented", "got", "want", "wanted", "actual", "computed",
    "current", "previous", "prev", "old", "new", "live", "prod", "primary", "secondary",
];
/// They start what a name says of where a secret is from, or what it is for: `token_from_env`, `password_to_check`.
const JOINS: &[&str] = &["from", "for", "to", "of", "by", "with", "in"];
/// What a secret stands in, and what the code does with one. Without types, `in` and `to` count only before these:
/// `token_in_use` is a yes or no, and `token_to_usd` a price.
#[rustfmt::skip]
const STANDS_IN: &[&str] = &[
    "body", "config", "cookie", "env", "form", "header", "headers", "param", "params", "query", "request", "url",
];
#[rustfmt::skip]
const DONE_WITH: &[&str] = &[
    "check", "compare", "hash", "match", "send", "set", "store", "test", "try", "use", "validate", "verify",
];
/// What a person picks, or a code of few digits: whoever has the hash finds it with a list of guesses.
const PICKED: &[&str] = &["password", "passwd", "passphrase", "pin", "otp"];

/// Cuts a name into lower-case words: `user.email`, `userEmail` and `user_email` are all `user`, `email`.
///
/// A name without a word, such as `_`, is its own, so there is always a first and a last.
#[must_use]
pub fn words(name: &str) -> Vec<String> {
    let mut found = Vec::new();
    for part in name.split(['.', '_', '-', ' ']) {
        let letters: Vec<char> = part.chars().collect();
        let mut word = String::new();
        for (i, letter) in letters.iter().enumerate() {
            let is_after_small = i > 0 && !letters[i - 1].is_uppercase();
            let is_before_small = letters.get(i + 1).is_some_and(|next| next.is_lowercase());
            // The P of userPhone, and the T of HTTPToken.
            if !word.is_empty() && letter.is_uppercase() && (is_after_small || is_before_small) {
                found.push(std::mem::take(&mut word));
            }
            word.extend(letter.to_lowercase());
        }
        if !word.is_empty() {
            found.push(word);
        }
    }
    if found.is_empty() {
        found.push(name.to_owned());
    }
    found
}

fn has(listed: &[&str], word: &str) -> bool {
    listed.contains(&word)
}

/// Where the listed name starts, or `None` when the words don't end in one.
fn find(words: &[String], listed: &[&str]) -> Option<usize> {
    if words.first().is_none_or(|first| has(HIDDEN, first)) {
        return None;
    }
    for (last, word) in words.iter().enumerate().rev() {
        if last > 0 && has(listed, &format!("{}{word}", words[last - 1])) {
            return Some(last - 1);
        }
        if has(listed, word) {
            return Some(last);
        }
        if !has(SAME_DATA, word) {
            return None;
        }
    }
    None
}

/// Whether the word at `at` is `word`, and one of `before` stands in front of it.
fn is_after(words: &[String], at: usize, word: &str, before: &[&str]) -> bool {
    words[at] == word && at > 0 && has(before, &words[at - 1])
}

/// Whether a name ends in a listed one. A page's token is none.
#[must_use]
pub fn ends_in(name: &str, listed: &[&str]) -> bool {
    let words = words(name);
    find(&words, listed).is_some_and(|at| !is_after(&words, at, "token", OPENS_NOTHING))
}

/// Whether something with this name holds a secret: `auth_token` does, `token_count` doesn't.
#[must_use]
pub fn is_secret(name: &str) -> bool {
    ends_in(name, SECRETS)
}

/// Whether something with this name holds a password: `user_password` does, `reset_password` doesn't.
#[must_use]
pub fn is_password(name: &str) -> bool {
    let words = words(name);
    find(&words, PASSWORDS).is_some() && !has(ACTS, &words[0])
}

/// Whether something with this name holds the hash of a password, or makes one.
#[must_use]
pub fn is_password_hash(name: &str) -> bool {
    let words = words(name);
    let last = words.len() - 1;
    !has(&["has", "is"], &words[0])
        && (has(PASSWORD_HASHES, &words[last])
            || last > 0 && has(PASSWORD_HASHES, &words[last - 1..].concat()))
}

/// A name without what leaves its secret as it is: a number (`token2`), its form (`token_bytes`), and where it is from
/// (`token_from_env`). What is left is `token`.
///
/// A joining word counts only when a secret stands before it, and something after it: `sign_in_token` is whole, and so
/// is the `token_in` of a swap.
#[must_use]
pub fn core(name: &str, is_secret: impl Fn(&str) -> bool) -> String {
    let words = words(name);
    let last = words.len() - 1;
    let is_join = |at: usize| match words[at].as_str() {
        "in" => has(STANDS_IN, &words[at + 1]),
        "to" => has(DONE_WITH, &words[at + 1]),
        word => has(JOINS, word),
    };
    // `token_to_id` is a vocabulary.
    (1..last)
        .filter(|&at| is_join(at) && words[last] != "id")
        .map(|at| without_form(&words[..at]))
        .find(|before| is_secret(before))
        .unwrap_or_else(|| without_form(&words))
}

fn without_form(mut words: &[String]) -> String {
    let digits = |letter: char| letter.is_ascii_digit();
    while let [rest @ .., last] = words
        && let Some(before) = rest.last()
    {
        let is_form = has(FORMS, last) || last.chars().all(digits);
        if !is_form && (before != "key" || last != "base") || before == "auth" && last == "header" {
            break;
        }
        words = rest;
    }
    words.join("_").trim_end_matches(digits).to_owned()
}

/// Whether a name is that of a hash of one of these: `pin_hash`, `password_digest`, `hashed_pin`.
#[must_use]
pub fn is_hash_of(name: &str, listed: &[&str]) -> bool {
    let words = words(name);
    let (last, before) = (&words[words.len() - 1], &words[..words.len() - 1]);
    let is_hash = has(&["hash", "digest"], last) && before.iter().any(|word| has(listed, word));
    !has(&["has", "is"], &words[0]) && (is_hash || words[0] == "hashed" && has(listed, last))
}

/// Whether something with this name holds the hash of what a person picked, or of a short code: `pin_hash` does, and
/// `token_hash` doesn't.
#[must_use]
pub fn is_picked_hash(name: &str) -> bool {
    is_password_hash(name) || is_hash_of(name, PICKED)
}

/// Whether something with this name holds a secret or personal data.
#[must_use]
pub fn is_personal(name: &str) -> bool {
    let words = words(name);
    is_secret(name)
        || words == ["ip"]
        || find(&words, PERSONAL).is_some_and(|at| !is_after(&words, at, "ip", OWN_MACHINES))
}
