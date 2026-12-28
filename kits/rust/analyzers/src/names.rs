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

/// Whether something with this name holds a secret or personal data.
#[must_use]
pub fn is_personal(name: &str) -> bool {
    let words = words(name);
    is_secret(name)
        || words == ["ip"]
        || find(&words, PERSONAL).is_some_and(|at| !is_after(&words, at, "ip", OWN_MACHINES))
}
