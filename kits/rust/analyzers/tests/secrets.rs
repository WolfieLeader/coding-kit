mod common;

use common::Folder;

fn reports(path: &str, code: &str) -> Vec<(usize, String)> {
    let (_, out, err) = Folder::new(&[(path, code)]).run(&[]);
    assert!(err.is_empty(), "{err:?}: {code}");
    out.iter()
        .map(|line| {
            let mut parts = line.split(':');
            let _ = parts.next();
            let line_no = parts.next().unwrap().parse().unwrap();
            let _ = parts.next();
            let rule = parts.next().unwrap().trim().to_owned();
            (line_no, rule)
        })
        .collect()
}

// --- 1. check-answer ---

#[test]
fn check_answer_reports_dropped_checks() {
    for code in [
        "use subtle::ConstantTimeEq as _; fn f(a: &[u8], b: &[u8]) { a.ct_eq(b); }",
        "use subtle::ConstantTimeEq as _; fn f(a: &[u8], b: &[u8]) { bool::from(a.ct_eq(b)); }",
        "use subtle::ConstantTimeEq as _; fn f(a: &[u8], b: &[u8]) { a.ct_eq(b).unwrap_u8(); }",
        "fn f(a: &[u8], b: &[u8]) { constant_time_eq(a, b); }",
        "fn f(a: &[u8], b: &[u8]) { verify_signature(a, b); }",
        "fn f(a: &str) { check_token(a); }",
        "fn f(a: &str) { is_valid_session(a); }",
        "fn f(a: &str) { validate_request(a); }",
        "async fn f(a: &str) { (verify_async(a).await); }",
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found, [(1, "check-answer".to_owned())], "{code}");
    }
}

#[test]
fn check_answer_passes_used_checks() {
    for code in [
        "use subtle::ConstantTimeEq as _; fn f(a: &[u8], b: &[u8]) -> bool { bool::from(a.ct_eq(b)) }",
        "fn f(a: &[u8], b: &[u8]) -> Result<(), ()> { verify_signature(a, b)?; Ok(()) }",
        "fn f(a: &[u8], b: &[u8]) { let ok = verify_signature(a, b); let _ = ok; }",
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

// --- 2. cipher-nonce ---

#[test]
fn cipher_nonce_reports_bad_nonces() {
    for code in [
        "fn f(c: &C, d: &[u8]) { c.encrypt(Nonce::from_slice(b\"fixed-nonce!\"), d); }",
        "fn f(c: &C, d: &[u8]) { let n = [0_u8; 12]; c.encrypt(&n, d); }",
        "fn f(c: &C, d: &[u8]) { let n = [1, 2, 3]; c.encrypt(&n, d); }",
        "fn f(c: &C, d: &[u8]) { let n = vec![0_u8; 12]; c.encrypt(&n, d); }",
        "fn f(c: &C, d: &[u8]) { c.encrypt(Nonce::default(), d); }",
        "const NONCE: [u8; 12] = [0; 12]; fn f(c: &C, d: &[u8]) { c.encrypt(&NONCE, d); }",
        "static NONCE: [u8; 12] = [0; 12]; fn f(c: &C, d: &[u8]) { c.encrypt(&NONCE, d); }",
        "fn f(c: &C, d: &[u8]) { let n = rand::random(); let _ = c.encrypt(&n, d); let _ = c.encrypt(&n, d); }",
        "fn f(c: &C, d: &[u8]) { let n = \"fixed\".as_bytes(); c.encrypt_in_place(Nonce::from_slice(n), d); }",
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "cipher-nonce", "{code}");
    }
}

#[test]
fn cipher_nonce_passes_fresh_nonces() {
    for code in [
        "fn f(c: &C, d: &[u8]) { let mut n = [0_u8; 12]; getrandom::fill(&mut n); c.encrypt(Nonce::from_slice(&n), d); }",
        "fn f(c: &C, d: &[u8], rng: &mut R) { let mut n = [0_u8; 12]; rng.fill_bytes(&mut n); c.encrypt(&n, d); }",
        "fn f(c: &C, d: &[u8], src: &[u8]) { let mut n = [0_u8; 12]; n.copy_from_slice(src); c.encrypt(&n, d); }",
        "fn f(c: &C, s: &[u8]) { c.decrypt(Nonce::from_slice(&s[..12]), &s[12..]); }",
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

// --- 3. password-hash ---

#[test]
fn password_hash_reports_fast_hashes() {
    for code in [
        "use sha2::Sha256; fn f(password: &str) { let _ = Sha256::digest(password.as_bytes()); }",
        "fn f(user_pin: &str) { let _ = blake3::hash(user_pin.as_bytes()); }",
        "fn f(user: &User) { let _ = Sha512::digest(user.password.as_bytes()); }",
        "fn f(password: &str, salt: &str) { let _ = Sha256::digest(format!(\"{salt}{password}\").as_bytes()); }",
        "use sha2::Sha256; fn f(password: &str) { let mut h = Sha256::new(); h.update(password.as_bytes()); }",
        "fn f(password: &str) { let raw = password.as_bytes(); let _ = md5::compute(raw); }",
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "password-hash", "{code}");
    }
}

#[test]
fn password_hash_passes_safe_uses() {
    for code in [
        "use sha2::Sha256; fn f(token: &str) { let _ = Sha256::digest(token.as_bytes()); }",
        "use sha2::Sha256; fn f(db_password: &str) { let _ = Sha256::digest(db_password.as_bytes()); }",
        "use sha2::Sha256; fn f(hashed_password: &str) { let _ = Sha256::digest(hashed_password.as_bytes()); }",
        "use sha2::Sha256; fn f(password: &str, salt: &str) { let pre = Sha256::digest(password.as_bytes()); let _ = argon2.hash_password(&pre, salt); }",
        "use sha2::Sha256; fn f(password: &str) { let pre = Sha256::digest(password.as_bytes()); let _ = bcrypt_hash(&pre); }",
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

// --- 4. safe-logs ---

#[test]
fn safe_logs_reports_leaks() {
    for code in [
        "fn f(password: &str) { println!(\"{password}\"); }",
        "fn f(api_key: &str) { eprintln!(\"key={}\", api_key); }",
        "fn f(password: &str) { log::info!(\"pw={password}\"); }",
        "fn f(user: &User) { tracing::info!(v = user.password.as_str(), \"u\"); }",
        "fn f(password_hash: &str) { tracing::info!(password_hash = hash_it(password_hash), \"u\"); }",
        "fn f(req: &Request<()>) { tracing::info!(q = ?req.uri().query(), \"req\"); }",
        "fn f(password: &str) { tracing::info!(\"p={password}\", password = password); }",
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "safe-logs", "{code}");
    }
}

#[test]
fn safe_logs_passes_safe_calls() {
    for code in [
        "use clap::Parser; fn f(password: &str) { println!(\"{password}\"); }",
        "fn f(password_hash: &str) { tracing::info!(password_hash = redact(password_hash), \"ok\"); }",
        "fn f(secret: &str) { tracing::info!(secret = secret.len(), \"ok\"); }",
        "fn f(secret: &Secret) { tracing::info!(secret = secret.name.as_str(), \"ok\"); }",
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

// --- 5. secret-answer ---

#[test]
fn secret_answer_reports_leaks() {
    for code in [
        "struct User { id: String, password: String } fn me(user: User) -> Json<User> { Json(user) }",
        "fn me(user: &User) { let _ = Json(json!({ \"api_key\": user.api_key })); }",
        "fn me(secret: String) { let _ = Html(secret); }",
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "secret-answer", "{code}");
    }
}

#[test]
fn secret_answer_passes_safe_answers() {
    for code in [
        "struct User { id: String, #[serde(skip)] password: String } fn me(user: User) -> Json<User> { Json(user) }",
        "fn login(access_token: &str) { let _ = Json(json!({ \"access_token\": access_token })); }",
        "fn me() { let _ = Json(json!({ \"password\": \"too short\" })); }",
        "fn me(csrf_token: &str) { let _ = Json(json!({ \"csrf_token\": csrf_token })); }",
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

// --- 6. secret-compare ---

#[test]
fn secret_compare_reports_plain_comparisons() {
    for code in [
        "fn f(webhook_signature: &str, expected: &str) -> bool { webhook_signature != expected }",
        "fn f(token: &str, given: &str) -> bool { vec![token].contains(&given) }",
        "fn f(api_key: &str, given: &str) -> bool { api_key.as_bytes() == given.as_bytes() }",
        "fn f(otp: &str, given: &str) -> bool { otp == given }",
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "secret-compare", "{code}");
    }
}

#[test]
fn secret_compare_exclusions() {
    for code in [
        "fn f(kind: TokenType) -> bool { kind == TokenType::AccessToken }",
        "fn f(sig: &[u8]) -> bool { sig == b\"PK\\x03\\x04\" }",
        "fn f(sig: &[u8]) -> bool { sig == [0x50, 0x4b, 0x03, 0x04] }",
        "fn f(sig: &[u8]) -> bool { sig == ZIP_FILE_SIGNATURE }",
        "fn f(token: Option<&str>) -> bool { token == None }",
        "fn f(given: &str) -> bool { let tokens = HashSet::new(); tokens.contains(given) }",
        "fn f(password: &str, password_confirm: &str) -> bool { password == password_confirm }",
        "fn f(cursor_token: &str, other: &str) -> bool { cursor_token == other }",
        "fn f(token_count: usize, n: usize) -> bool { token_count == n }",
        "fn f(has_signature: bool, flag: bool) -> bool { has_signature == flag }",
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

// --- 7. token-check ---

#[test]
fn token_check_reports_unsafe_jwt() {
    for code in [
        "fn f(v: &mut Validation) { v.insecure_disable_signature_validation(); }",
        "fn f(v: &mut Validation) { v.validate_exp = false; }",
        "fn f(v: &mut Validation) { v.validate_aud = false; }",
        "fn f(h: &Header, k: &EncodingKey) { let c = json!({ \"sub\": \"u\" }); let _ = jsonwebtoken::encode(h, &c, k); }",
        "struct Claims { sub: String } fn f(h: &Header, c: &Claims, k: &EncodingKey) { let _ = jsonwebtoken::encode(h, c, k); }",
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "token-check", "{code}");
    }
}

#[test]
fn token_check_passes_safe_jwt() {
    for code in [
        "fn decode_unverified(t: &str) { let _ = jsonwebtoken::dangerous::insecure_decode::<Claims>(t); }",
        "fn f(h: &Header, k: &EncodingKey) { let c = json!({ \"sub\": \"u\", \"exp\": 999 }); let _ = jsonwebtoken::encode(h, &c, k); }",
        "fn f(v: &mut Validation) { v.validate_exp = true; }",
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

// --- 8. fail-open ---

#[test]
fn fail_open_reports_unsafe_handlers() {
    for code in [
        "fn is_admin(u: &str) -> bool { check_role(u).unwrap_or(true) }",
        "fn is_admin(u: &str) -> bool { check_role(u).unwrap_or_else(|_| true) }",
        "fn is_admin(u: &str) -> bool { check_role(u).map_or(true, |v| v) }",
        "fn check_rate_limit(ip: &str) -> bool { match limiter(ip) { Ok(v) => v, Err(_) => true } }",
        "fn authorize(u: &str) -> Result<bool, ()> { match check_perm(u) { Ok(v) => Ok(v), Err(_) => Ok(true) } }",
        "fn is_admin(u: &str) -> bool { let r = lookup(u); if r.is_err() { return true; } false }",
        "fn is_admin(u: &str) -> bool { if let Err(_) = lookup(u) { return true; } false }",
        "fn handle(sig: &[u8], body: &[u8]) { if let Err(e) = verify_signature(sig, body) { tracing::warn!(?e, \"fail\"); } ship(); }",
        "async fn handle(tok: &str) -> bool { verify_token(tok).await.unwrap_or(true) }",
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "fail-open", "{code}");
    }
}

#[test]
fn fail_open_passes_fail_closed_code() {
    for code in [
        "fn is_admin(u: &str) -> bool { check_role(u).unwrap_or(false) }",
        "fn is_token_expired(t: &str) -> bool { check_exp(t).unwrap_or(true) }",
        "fn handle(sig: &[u8], body: &[u8]) { if let Err(_) = verify_signature(sig, body) { return; } ship(); }",
        "fn load_config() -> bool { read_file().unwrap_or(true) }",
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

#[test]
fn skips_tests_for_all_secret_rules() {
    let code = "
#[test]
fn checks() {
    verify_signature(a, b);
    let _ = Sha256::digest(password.as_bytes());
    println!(\"{password}\");
    let _ = api_key == stored;
}
";
    assert_eq!(reports("src/auth.rs", code), []);
    assert_eq!(
        reports("tests/auth.rs", "fn f(a: &str, b: &str) -> bool { a == b }"),
        []
    );
}
