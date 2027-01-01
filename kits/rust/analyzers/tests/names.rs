//! The cases of the Go kit's `sensitive_test.go`, which every kit must answer the same.

use coding_kit::names::{
    core, is_password, is_password_hash, is_personal, is_picked_hash, is_secret, words,
};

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

#[test]
fn takes_a_name_to_its_secret() {
    for (name, left) in [
        ("token", "token"),
        ("token2", "token"),
        ("api_key_2", "api_key"),
        ("tokenBytes", "token"),
        ("signatureHexHeader", "signature"),
        ("secretB64", "secret"),
        ("authHeader", "auth_header"),
        ("tokenFromEnv", "token"),
        ("passwordToCheck", "password"),
        ("fromToken", "from_token"),
        ("tokenCount", "token_count"),
        ("value", "value"),
        ("2", ""),
        ("", ""),
        ("_", "_"),
        // A joining word in the middle of a name that holds the secret at its end, and one that nothing follows.
        ("signInToken", "sign_in_token"),
        ("linkedInClientSecret", "linked_in_client_secret"),
        ("optInToken", "opt_in_token"),
        ("proofOfPossessionToken", "proof_of_possession_token"),
        ("signInTokenFromEnv", "sign_in_token"),
        ("tokenIn", "token_in"),
        ("token_from", "token_from"),
        ("tokenToId", "token_to_id"),
        // A yes or no, and a price.
        ("token_in_use", "token_in_use"),
        ("password_in_keychain", "password_in_keychain"),
        ("token_to_usd", "token_to_usd"),
        ("token_in_header", "token"),
        ("token_to_use", "token"),
        // Which one of two it is, and how old.
        ("secretCurrent", "secret"),
        ("secretPrevious", "secret"),
        ("apiKeyProd", "api_key"),
        ("tokenSupplied", "token"),
        ("passwordOld", "password"),
        ("passwordUtf8", "password"),
        // A variable that holds it, and what the program made to compare with.
        ("secretVal", "secret"),
        ("tokenVal", "token"),
        ("tokenBuf", "token"),
        ("tokenHdr", "token"),
        ("signatureComputed", "signature"),
        ("hmacComputed", "hmac"),
        ("secretKeyBase", "secret_key"),
        ("tokenBase", "token_base"),
    ] {
        assert_eq!(core(name, is_secret), left, "{name}");
    }
}

#[test]
fn knows_the_hash_of_what_a_person_picked() {
    for name in ["password_hash", "pinHash", "hashedPin", "passwordDigest"] {
        assert!(is_picked_hash(name), "{name}");
    }
    for name in ["tokenHash", "hash", "hasPinHash", ""] {
        assert!(!is_picked_hash(name), "{name}");
    }
}
