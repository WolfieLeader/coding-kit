//! The cases of the Go kit's `sensitive_test.go`, which every kit must answer the same.

use cargo_coding_kit::names::{is_password, is_password_hash, is_personal, is_secret, words};

#[test]
fn cuts_a_name_into_words() {
    for (name, parts) in [
        ("user.email", &["user", "email"][..]),
        ("userEmail", &["user", "email"]),
        ("X-Api-Key", &["x", "api", "key"]),
        ("HTTPToken", &["http", "token"]),
        ("ACCESS_TOKEN", &["access", "token"]),
        ("userID", &["user", "id"]),
        ("_", &["_"]),
        ("", &[""]),
    ] {
        assert_eq!(words(name), parts);
    }
}

#[test]
fn knows_a_secret_and_personal_data() {
    for (name, secret, personal) in [
        ("authToken", true, true),
        ("x-api-key", true, true),
        ("token", true, true),
        ("tokenValue", true, true),
        ("user.email", false, true),
        ("phone_number", false, true),
        ("client.address", false, true),
        ("ip", false, true),
        ("token_count", false, false),
        ("next_page_token", false, false),
        ("last_password", true, true),
        ("server_email", false, true),
        ("time_to_first_token", false, false),
        ("hasPassword", false, false),
        ("hashed_email", false, false),
        ("email.verified", false, false),
        ("server.ip_address", false, false),
        ("zip", false, false),
        ("value", false, false),
        ("", false, false),
    ] {
        assert_eq!(
            (is_secret(name), is_personal(name)),
            (secret, personal),
            "{name}"
        );
    }
}

#[test]
fn knows_a_password() {
    for name in ["password", "newPassword", "db.passwd"] {
        assert!(is_password(name), "{name}");
    }
    for name in [
        "token",
        "reset_password",
        "password_hash",
        "has_password",
        "",
    ] {
        assert!(!is_password(name), "{name}");
    }
}

#[test]
fn knows_the_hash_of_a_password() {
    for name in [
        "password_hash",
        "user.passwordHash",
        "hashedPassword",
        "passwordhash",
        "hashPassword",
    ] {
        assert!(is_password_hash(name), "{name}");
    }
    for name in [
        "commit_hash",
        "hash",
        "password",
        "has_password_hash",
        "password_hash_algorithm",
        "",
    ] {
        assert!(!is_password_hash(name), "{name}");
    }
}
