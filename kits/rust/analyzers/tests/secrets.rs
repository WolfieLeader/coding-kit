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
        "fn f(a: &str) { is_valid_session(a); }",
        r#"fn verify_signature(a: &[u8], b: &[u8]) -> bool { ok(a, b) } fn f(a: &[u8], b: &[u8]) { verify_signature(a, b); }"#,
        r#"fn verify_signature(a: &[u8]) -> Result<(), Error> { ok(a) } fn f(a: &[u8]) { verify_signature(a); }"#,
        r#"fn check_owner(a: &[u8]) -> Option<User> { ok(a) } fn f(a: &[u8]) { check_owner(a); }"#,
        r#"struct A; impl A { fn check_owner(&self, u: &str) -> bool { self.u == u } fn f(&self, u: &str) { self.check_owner(u); } }"#,
        r#"struct A; impl A { fn check_owner(u: &str) -> bool { u == "a" } fn f(u: &str) { Self::check_owner(u); } }"#,
        r#"fn f(k: &Key, m: &[u8], s: &Sig) { k.verify(m, s).ok(); }"#,
        r#"async fn f(t: &str) { verify_token(t).await.ok(); }"#,
        r#"fn f(user: &User) { user.is_admin(); }"#,
        r#"async fn check_token(t: &str) -> bool { go(t).await } async fn f(t: &str) { check_token(t).await; }"#,
        r#"fn f(a: &[u8], b: &[u8]) { constant_time_eq::constant_time_eq(a, b); }"#,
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
        r#"fn verify_signature(a: &[u8]) { assert!(ok(a)); } fn f(a: &[u8]) { verify_signature(a); }"#,
        r#"fn f(a: &str) { validate_request(a); check_layout(a); self.verify_children(); }"#,
        r#"fn f(a: &[u8]) { let _ = verify_signature(a); }"#,
        r#"fn check_and_set(a: &str) -> bool { set(a) } fn f(a: &str) { check_and_set(a); }"#,
        r#"fn f(b: &mut Builder) { b.is_admin(true); }"#,
        r#"fn is_ready() -> bool { true } fn f() { if is_ready() { go(); } assert!(is_ready()); }"#,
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
        "fn f(c: &C, d: &[u8]) { let n = \"fixed\".as_bytes(); c.encrypt_in_place(Nonce::from_slice(n), b\"\", d); }",
        r#"fn f(c: &C, d: &[u8]) { let _ = c.encrypt((&[0u8; 12]).into(), d); }"#,
        r#"fn f(c: &C, d: &[u8]) { let n = *b"fixed-nonce!"; let _ = c.encrypt(&n.into(), d); }"#,
        r#"fn f(c: &C, d: &[u8]) { let n = Nonce::try_from(&[0u8; 12][..]).unwrap(); let _ = c.encrypt(&n, d); }"#,
        r#"fn f(c: &C, d: &[u8]) { let n = hex!("000000000000000000000000"); let _ = c.encrypt(&n.into(), d); }"#,
        r#"struct A; impl A { const NONCE: [u8; 12] = *b"fixed-nonce!"; fn f(c: &C, d: &[u8]) { let _ = c.encrypt(&Self::NONCE.into(), d); } }"#,
        r#"fn f(c: &C, d: &[u8]) { const IV: [u8; 12] = [7; 12]; let _ = c.encrypt(&IV.into(), d); }"#,
        r#"fn f(k: &LessSafeKey, d: &mut Vec<u8>) { let _ = k.seal_in_place_append_tag(Nonce::assume_unique_for_key([0u8; 12]), Aad::empty(), d); }"#,
        r#"fn f(c: &C, items: &[Vec<u8>]) { let n = Aes256Gcm::generate_nonce(&mut OsRng); for item in items { c.encrypt(&n, item.as_ref()); } }"#,
        r#"fn f(c: &C, a: &[u8], b: &[u8]) { let n = Aes256Gcm::generate_nonce(&mut OsRng); let _ = c.encrypt(&n, a); if b.len() > 1 { let _ = c.encrypt(&n, b); } }"#,
        r#"use openssl::symm::{encrypt_aead, Cipher}; fn f(k: &[u8], d: &[u8], t: &mut [u8]) { let _ = encrypt_aead(Cipher::aes_256_gcm(), k, Some(&[0u8; 12]), &[], d, t); }"#,
        r#"fn f(c: &C, d: &mut Vec<u8>) { let n = [0u8; 12]; let _ = c.encrypt_in_place(&n.into(), b"", d); }"#,
        r#"fn f(k: &[u8], d: &mut [u8]) { let iv = [0u8; 16]; let c = Aes256CbcEnc::new(k.into(), &iv.into()); go(c, d); }"#,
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
        r#"fn f(k: &RsaPublicKey, rng: &mut R, d: &[u8]) { let _ = k.encrypt(rng, Pkcs1v15Encrypt, d); let _ = k.encrypt(rng, Pkcs1v15Encrypt, d); }"#,
        r#"fn f(k: &mut SealingKey<N>, d: &mut Vec<u8>) { let _ = k.seal_in_place_append_tag(Aad::from(b"head"), d); }"#,
        r#"fn f(v: &Vault, d: &str) { let _ = v.encrypt("orders", d); }"#,
        r#"fn f(v: &Vault, d: &str) { let _ = v.encrypt(MASTER_KEY, d); }"#,
        r#"fn f(c: &C, a: &[u8], b: &[u8]) { let mut n = Aes256Gcm::generate_nonce(&mut OsRng); let _ = c.encrypt(&n, a); n = Aes256Gcm::generate_nonce(&mut OsRng); let _ = c.encrypt(&n, b); }"#,
        r#"fn f(c: &C, a: &[u8], b: &[u8]) { let mut n = [0u8; 12]; OsRng.fill_bytes(&mut n); let _ = c.encrypt(&n.into(), a); OsRng.fill_bytes(&mut n); let _ = c.encrypt(&n.into(), b); }"#,
        r#"fn f(c: &C, a: &[u8], seq: &mut Seq) { let _ = c.encrypt(&seq.next(), a); let _ = c.encrypt(&seq.next(), a); }"#,
        r#"fn f(c: &C, a: &[u8], big: bool) { let n = Aes256Gcm::generate_nonce(&mut OsRng); if big { c.encrypt(&n, a) } else { c.encrypt(&n, b"small") }; }"#,
        r#"fn f(c: &C, e: &C, a: &[u8]) { let n = Aes256Gcm::generate_nonce(&mut OsRng); let _ = c.encrypt(&n, a); let _ = e.encrypt(&n, a); }"#,
        r#"fn f(c: &C, items: &[Vec<u8>]) { for item in items { let n = Aes256Gcm::generate_nonce(&mut OsRng); let _ = c.encrypt(&n, item.as_ref()); } }"#,
        r#"fn f(c: &C, count: u64, d: &[u8]) { let mut n = [0u8; 12]; n[4..].copy_from_slice(&count.to_be_bytes()); let _ = c.encrypt(&n.into(), d); }"#,
        r#"fn f(c: &C, count: u8, d: &[u8]) { let mut n = [0u8; 12]; n[11] = count; let _ = c.encrypt(&n.into(), d); }"#,
        r#"fn f(c: &C, count: u8, d: &[u8]) { let n = [0, 0, 0, count]; let _ = c.encrypt(&n.into(), d); }"#,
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
        r#"use sha2::{Digest, Sha256}; fn f(password: &str) -> Vec<u8> { Sha256::new().chain_update(password).finalize().to_vec() }"#,
        r#"use sha2::{Digest, Sha256}; fn f(password: &str, salt: &[u8]) -> Vec<u8> { Sha256::new().chain_update(salt).chain_update(password.as_bytes()).finalize().to_vec() }"#,
        r#"use sha2::{Digest, Sha256}; fn f(password: &SecretString) { let _ = Sha256::digest(password.expose_secret().as_bytes()); }"#,
        r#"fn f(password: &str) { let _ = ring::digest::digest(&ring::digest::SHA256, password.as_bytes()); }"#,
        r#"fn f(password: &str) { let _ = openssl::sha::sha256(password.as_bytes()); }"#,
        r#"use sha2::{Digest, Sha256}; fn f(password: &str) { let mut h = Sha256::new(); Digest::update(&mut h, password.to_owned()); }"#,
        r#"use sha2::{Digest, Sha256}; fn f(password: &str, other: &str) { let _ = argon2.hash_password(other.as_bytes(), &salt); let _ = Sha256::digest(password); }"#,
        r#"use sha1::{Digest, Sha1}; fn f(form: &Form) { let _ = Sha1::digest(form.password.trim().as_bytes()); }"#,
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
        r#"use sha2::{Digest, Sha256}; fn f(password: &str) { let pre = Sha256::digest(password.as_bytes()); let _ = bcrypt::hash(pre, 12); }"#,
        r#"use sha2::{Digest, Sha256}; fn f(password: &str) { let mut h = Sha256::new(); h.update(password); let pre = h.finalize(); let b = STANDARD.encode(pre); let _ = Argon2::default().hash_password(b.as_bytes(), &salt); }"#,
        r#"fn f(password: &str, out: &mut [u8]) { pbkdf2_hmac::<Sha256>(password.as_bytes(), &salt, 600_000, out); ring::pbkdf2::derive(PBKDF2_HMAC_SHA256, n, &salt, password.as_bytes(), out); }"#,
        r#"use sha2::{Digest, Sha256}; fn f(file: &[u8], etag: &str, cache_key: &str) { let _ = Sha256::digest(file); let _ = blake3::hash(etag.as_bytes()); let _ = md5::compute(cache_key); }"#,
        r#"use sha2::{Digest, Sha256}; fn f(password: &str, wanted: &str) -> bool { Sha256::digest(password).ct_eq(&Sha256::digest(wanted)).into() }"#,
        r#"use sha1::{Digest, Sha1}; fn is_pwned(password: &str) -> bool { let sum = Sha1::digest(password); ask("https://api.pwnedpasswords.com/range/", sum) }"#,
        r#"use sha1::{Digest, Sha1}; fn scramble_sha1(password: &str, nonce: &[u8]) -> Vec<u8> { let mut h = Sha1::new(); h.update(password); h.finalize().to_vec() }"#,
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
        "fn f(sign_in_token: &str) { log::info!(\"{sign_in_token}\"); }",
        "fn f(c: &C) { log::info!(\"{}\", c.linked_in_client_secret); }",
        "fn f(opt_in_token: &str) { log::info!(\"{opt_in_token}\"); }",
        "fn f(c: &C) { log::info!(\"{}\", c.proof_of_possession_token); }",
        r#"fn f(password_to_check: &str) { tracing::info!(password_to_check, "seen"); }"#,
        r#"fn f(token_in_header: &str) { tracing::info!(token_in_header, "seen"); }"#,
        "fn f(user: &User) { tracing::info!(v = user.password.as_str(), \"u\"); }",
        "fn f(password_hash: &str) { tracing::info!(password_hash = hash_it(password_hash), \"u\"); }",
        "fn f(req: &Request<()>) { tracing::info!(q = ?req.uri().query(), \"req\"); }",
        "fn f(password: &str) { tracing::info!(\"p={password}\", password = password); }",
        r#"fn f(password: &str) { tracing::info!("{}", format!("p={password}")); }"#,
        r#"fn f(password: &str) { let line = format!("p={}", password); tracing::info!("{line}"); }"#,
        r#"fn f(c: &Config) { log::debug!("using {}", c.api_key()); }"#,
        r#"fn f(key: &SecretString) { tracing::info!("k={}", key.expose_secret()); }"#,
        r#"fn f() { tracing::info!("k={}", std::env::var("API_KEY").unwrap()); }"#,
        r#"fn f(password: &str) { dbg!(password); }"#,
        r#"fn f(m: &Map) { tracing::info!("p={}", m["password"]); }"#,
        r#"fn f(token: &str) { tracing::info!(?token, "seen"); }"#,
        r#"fn f(token: &str) { tracing::debug!("token {}", token); }"#,
        r#"fn f(req: &Request) { tracing::info!("h={:?}", req.headers()); }"#,
        r#"fn f(headers: HeaderMap) { tracing::info!("h={headers:?}"); }"#,
        r#"fn f(headers: HeaderMap) { tracing::info!(auth = ?headers.get("authorization"), "h"); }"#,
        r#"use axum::http::header::AUTHORIZATION; fn f(headers: HeaderMap) { tracing::info!(auth = ?headers.get(AUTHORIZATION), "h"); }"#,
        r#"fn f() { tracing::info!("{:?}", std::env::vars().collect::<Vec<_>>()); }"#,
        r#"fn f(user: &User, ok: bool) { tracing::info!("p={}", if ok { &user.password } else { "" }); }"#,
        r#"fn f(user: &User) { tracing::error!(error = %e, "failed for {:?}", Some(&user.password_hash)); }"#,
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "safe-logs", "{code}");
    }
}

#[test]
fn safe_logs_passes_safe_calls() {
    for code in [
        "struct Led { pin: u8 } impl Led { fn f(&self) { log::info!(\"{}\", self.pin); } }",
        "fn f(security_code: &str) { log::info!(\"{security_code}\"); }",
        "fn f(token_in: &str, token_from: &str) { log::info!(\"{token_in} {token_from}\"); }",
        r#"fn f(s: &Store) { let token_in_use = s.lookup(); tracing::info!(token_in_use, "seen"); }"#,
        r#"fn f(s: &Store) { let password_in_keychain = s.lookup(); tracing::info!(password_in_keychain, "seen"); }"#,
        r#"fn f(s: &Store) { tracing::info!(rate = s.token_to_usd, "seen"); }"#,
        "use clap::Parser; fn f(password: &str) { println!(\"{password}\"); }",
        "fn f(password_hash: &str) { tracing::info!(password_hash = redact(password_hash), \"ok\"); }",
        "fn f(secret: &str) { tracing::info!(secret = secret.len(), \"ok\"); }",
        "fn f(secret: &Secret) { tracing::info!(secret = secret.name.as_str(), \"ok\"); }",
        r#"fn f(token: Option<&str>) { tracing::info!(token = token.is_some(), "seen"); }"#,
        r#"fn f(token: &str) { tracing::info!("token set: {}", !token.is_empty()); }"#,
        r#"fn f(token: &str) { tracing::info!("token {}", mask(token)); }"#,
        r#"fn f(token: &str) { tracing::info!("token {}...", &token[..4]); }"#,
        r#"fn f(password: SecretString) { tracing::info!(?password, "seen"); }"#,
        r#"fn f(token_count: usize, key_id: &str, password_reset_sent: bool) { tracing::info!(token_count, key_id, password_reset_sent, "seen"); }"#,
        r#"fn f(req: &Request) { tracing::info!(path = req.uri().path(), method = %req.method(), "seen"); }"#,
        r#"fn f(headers: HeaderMap) { tracing::info!(agent = ?headers.get("user-agent"), n = headers.len(), "seen"); }"#,
        r#"fn f(user: &User) { tracing::info!(user.id, "password changed"); }"#,
        r#"fn f(password: &str) { let ok = check(password); tracing::info!("password ok: {ok}"); }"#,
        r#"fn f(id_token: &str) { if config.sso_debug_tokens() { tracing::debug!("id: {id_token}"); } }"#,
        r#"fn f(token: &str) { if cfg!(debug_assertions) { tracing::debug!("token: {token}"); } }"#,
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
    // Non-debug toggle, negated flag, debug-named function, generic request toggle, or info-level log must report.
    for bad in [
        r#"fn f(id_token: &str) { if config.sso_debug_tokens() { tracing::info!("id: {id_token}"); } }"#,
        r#"fn f(token: &str) { if config.mail_enabled() { tracing::debug!("token: {token}"); } }"#,
        r#"fn debug_login(password: &str) { tracing::debug!("pw={password}"); }"#,
        r#"async fn debug_requests(req: Request) { tracing::debug!("q={:?}", req.uri().query()); }"#,
        r#"fn f(password: &str) { if config.disable_debug_logging() { tracing::debug!("{password}"); } }"#,
        r#"fn f(token: &str) { if config.debug_requests() { tracing::debug!("{token}"); } }"#,
        r#"fn f(token: &str) { if !config.debug_tokens() { tracing::debug!("{token}"); } }"#,
        r#"fn f(token: &str) { if config.disable_debug_tokens() { tracing::debug!("{token}"); } }"#,
        r#"fn f(token: &str) { if config.debug_tokens() == false { tracing::debug!("{token}"); } }"#,
    ] {
        let found = reports("main.rs", bad);
        assert_eq!(found.len(), 1, "{bad}: {found:?}");
        assert_eq!(found[0].1, "safe-logs", "{bad}");
    }
}

// --- 5. secret-answer ---

#[test]
fn secret_answer_reports_leaks() {
    for code in [
        "struct User { id: String, password: String } fn me(user: User) -> Json<User> { Json(user) }",
        "fn me(secret: String) { let _ = Html(secret); }",
        r#"fn f(user: &User) -> HttpResponse { HttpResponse::Ok().json(json!({ "password_hash": user.password_hash })) }"#,
        r#"fn f(api_key: String) -> HttpResponse { HttpResponse::Ok().body(api_key) }"#,
        r#"fn f(user: &User) -> Json<Value> { let body = json!({ "password": user.password }); Json(body) }"#,
        r#"#[derive(Serialize)] struct User { id: String, password_hash: String } fn f() -> Json<Vec<User>> { let users: Vec<User> = all(); Json(users) }"#,
        r#"#[derive(Serialize)] struct User { id: String, password_hash: String } fn f(u: Row) -> Json<User> { Json(User { id: u.id, password_hash: u.password_hash }) }"#,
        r#"#[derive(Serialize)] struct User { id: String, #[serde(skip_serializing_if = "Option::is_none")] password_hash: Option<String> } fn f(user: User) -> Json<User> { Json(user) }"#,
        r#"#[derive(Serialize)] struct User { id: String, #[serde(skip_deserializing)] password_hash: String } fn f(user: User) -> Json<User> { Json(user) }"#,
        r#"#[derive(Serialize)] struct User { id: String, password_hash: String } fn f(user: User) -> HttpResponse { HttpResponse::Ok().json(user) }"#,
        r#"fn f() -> Json<Value> { Json(json!({ "env": std::env::vars().collect::<HashMap<_, _>>() })) }"#,
        r#"fn f(api_key: &str) -> Html<String> { Html(format!("<p>{api_key}</p>")) }"#,
        r#"fn f(k: &Key) -> Json<Value> { Json(json!({ "user": { "private_key": k.private_key } })) }"#,
        r#"fn f(u: &User) -> Json<Value> { Json(json!({ "name": u.name, "private_key": u.private_key })) }"#,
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
        r#"fn f(user: &User) { let _ = Json(json!({ "api_key": user.api_key })); }"#,
        r#"fn f(ok: bool) { let _ = Json(json!({ "reset_password_enabled": ok, "resetPasswordEnabled": ok, "has_password": ok, "passwordHint": hint() })); }"#,
        r#"fn f(u: &User) { let _ = Json(json!({ "public_key": u.public_key, "private_key": u.private_key })); }"#,
        r#"async fn f(c: &reqwest::Client, password: &str) { let _ = c.post(URL).json(&json!({ "password": password })).send().await; }"#,
        r#"async fn f(c: &reqwest::Client, api_key: String) { let _ = c.post(URL).body(api_key).send().await; }"#,
        r#"#[derive(Serialize)] struct User { id: String, #[serde(skip_serializing)] password_hash: String } fn f(user: User) -> Json<User> { Json(user) }"#,
        r#"#[derive(Serialize)] struct User { id: String, #[serde(rename = "x", skip)] password_hash: String } fn f(user: User) -> Json<User> { Json(user) }"#,
        r#"#[derive(Deserialize)] struct Login { password: String } fn f(Json(login): Json<Login>) -> Json<Value> { Json(json!({ "ok": check(&login.password) })) }"#,
        r#"fn f(e: &Errors) { let _ = Json(json!({ "password": e.message, "password_hash": null })); }"#,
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
        r#"fn f(form: &Form, kept: &str) -> bool { let user_pin = form.get("code").and_then(Value::as_str); user_pin == Some(kept) }"#,
        "fn f(sign_in_token: &str, given: &str) -> bool { sign_in_token == given }",
        "fn f(c: &C, given: &str) -> bool { c.linked_in_client_secret == given }",
        "fn f(opt_in_token: &str, given: &str) -> bool { opt_in_token == given }",
        "fn f(proof_of_possession_token: &str, given: &str) -> bool { proof_of_possession_token == given }",
        "fn f(c: &C, given: &str) -> bool { c.secret_previous == given }",
        r#"fn f(a: &User, given: &str) -> bool { a.api_key.eq(given) }"#,
        r#"fn f(api_key: &str, given: &str) -> bool { api_key.eq_ignore_ascii_case(given) }"#,
        r#"fn f(api_key: &str, given: &str) -> bool { api_key.trim() == given.to_string() }"#,
        r#"fn f(c: &C, given: &str) -> bool { c.api_key.as_deref() == Some(given) }"#,
        r#"fn f(c: &C, given: &str) -> bool { c.password.expose_secret() == given }"#,
        r#"fn f(c: &C, given: &str) -> bool { c.api_keys.iter().any(|k| k == given) }"#,
        r#"fn f(given: &str) -> bool { std::env::var("API_KEYS").unwrap().split(',').any(|k| k == given) }"#,
        r#"fn f(given: &str) -> bool { std::env::var("API_KEY").unwrap() == given }"#,
        r#"fn f(token: &str, header: &str) -> bool { header == format!("Bearer {token}") }"#,
        r#"fn f(given: &str) -> bool { API_KEYS.contains(&given) }"#,
        r#"fn f(given: &str) -> bool { given == API_TOKEN }"#,
        r#"fn f(api_key: &str) -> bool { api_key == "s3cr3tk3y99" }"#,
        r#"struct A { token: String, given: String } impl A { fn f(&self) -> bool { self.expected_token == self.given_token } }"#,
        r#"fn f(req: &Request, c: &C) -> bool { req.headers().get("x-api-key").and_then(|v| v.to_str().ok()) == Some(c.key.as_str()) }"#,
        r#"fn f(given: Option<&str>, secret: &str) -> u8 { match given { Some(key) if key == secret => 1, _ => 0 } }"#,
        r#"fn f(body: &[u8], sig: &str) -> bool { let mut mac = Hmac::<Sha256>::new_from_slice(b"k").unwrap(); mac.update(body); hex::encode(mac.finalize().into_bytes()) == sig }"#,
        r#"fn f(token: &str, given: &str) -> bool { assert!(token == given); true }"#,
        r#"fn f(given: &str) -> bool { given == TOKEN }"#,
        // The path of a request is what a caller sent, and here it is a guess.
        r#"fn f(req: &Request, bot_token: &str) -> bool { let path = req.uri().path(); path == format!("/{}", bot_token) }"#,
        r#"fn f(req: &Request, bot_token: &str) -> bool { let url = req.url(); url == format!("/{bot_token}") }"#,
        r#"fn f(req: &Request, bot_token: &str) -> bool { let path = req.path.clone(); path == format!("/{bot_token}") }"#,
    ] {
        let found = reports("main.rs", code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert_eq!(found[0].1, "secret-compare", "{code}");
    }
}

#[test]
fn secret_compare_knows_the_words_of_a_lexer() {
    // A file of tokens can be one of a lexer, and one of sign-ins.
    for name in ["token_value", "token_raw", "auth_token"] {
        let code = format!("fn f({name}: &str, stored: &str) -> bool {{ {name} == stored }}");
        let found = reports("src/auth/tokens.rs", &code);
        assert_eq!(found, [(1, "secret-compare".to_owned())], "{code}");
    }
    for name in ["token", "token_text", "signature_str"] {
        let code = format!("fn f({name}: &str, other: &str) -> bool {{ {name} == other }}");
        assert_eq!(reports("src/lexer.rs", &code), [], "{code}");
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
        "fn f(led_pin: u8, pin: u8) -> bool { led_pin == pin }",
        "fn f(security_code: &str, other: &str) -> bool { security_code == other }",
        "fn f(token_in: &str, token_out: &str) -> bool { token_in == token_out }",
        r#"fn f(other: &str) -> bool { let token = std::env::var("TOKEN_FILE").unwrap(); token == other }"#,
        "fn f(args: &Args, other: &str) -> bool { let token = args.token_file.clone(); token == other }",
        "fn f(config: &Config, other: &str) -> bool { let token = config.token_path(); token == other }",
        "fn f(has_signature: bool, flag: bool) -> bool { has_signature == flag }",
        r#"fn f(token: Token) -> bool { token == Token::Punct('.') }"#,
        r#"fn f(token: &str) -> bool { token == "," || token == "--" || token == "fn" }"#,
        r#"const ACCESS_PASSWORD: i32 = 3; fn f(kind: i32) -> bool { kind == ACCESS_PASSWORD }"#,
        r#"fn f(password: &str, password_verify: &str) -> bool { password != password_verify }"#,
        r#"struct A { token: String } impl PartialEq for A { fn eq(&self, other: &Self) -> bool { self.token == other.token } }"#,
        r#"fn f(token_type: &str, key_id: &str, a: &str) -> bool { token_type == "bearer" || key_id == a }"#,
        r#"fn f(token: &str) -> bool { token.len() == 32 && !token.is_empty() && token != "" }"#,
        r#"fn f(a: &[u8], secret: &[u8]) -> bool { a.ct_eq(secret).into() }"#,
        r#"use diesel::prelude::*; fn f(t: &str) { users::table.filter(users::api_token.eq(t)); }"#,
        r#"fn f(tokens: usize, limit: usize, token: u32) -> bool { tokens == limit || token == 3 || token == other() }"#,
        r#"fn f(text: &str, w: &str) -> bool { text.split(' ').any(|token| token == w) }"#,
        r#"use clap::Parser; fn f(password: &str, given: &str) -> bool { password == given }"#,
        r#"fn f(tokens: &HashSet<String>, given: &str) -> bool { tokens.contains(given) }"#,
        r#"fn f(row: &Row, current: &Row) -> bool { row.token != current.token }"#,
        r#"fn f(secret: &str) -> bool { secret == "changeme" }"#,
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
        r#"fn f(t: &str) { let _ = jsonwebtoken::dangerous_insecure_decode::<Claims>(t); }"#,
        r#"use jsonwebtoken::dangerous::insecure_decode; fn f(t: &str) { let _ = insecure_decode::<Claims>(t); }"#,
        r#"fn f(t: &str) { let _ = jsonwebtoken::dangerous_insecure_decode_with_validation::<Claims>(t, &v); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; fn f(t: &str, k: &DecodingKey) { let v = Validation { validate_exp: false, ..Default::default() }; let _ = decode::<Claims>(t, k, &v); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; fn f(t: &str, k: &DecodingKey) { let mut v = Validation::new(Algorithm::HS256); v.validate_exp = false; let _ = decode::<Claims>(t, k, &v); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; struct Claims { sub: String } fn f(k: &EncodingKey) { let _ = encode(&Header::default(), &Claims { sub: s() }, k); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; fn f(t: &str, k: &DecodingKey) { let h = jsonwebtoken::decode_header(t).unwrap(); let _ = decode::<Claims>(t, k, &Validation::new(h.alg)); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; fn f(t: &str, k: &DecodingKey) { let mut v = Validation::new(Algorithm::HS256); v.required_spec_claims.clear(); let _ = decode::<Claims>(t, k, &v); }"#,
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
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; fn f(t: &str, k: &DecodingKey) { let _ = decode::<Claims>(t, k, &Validation::new(Algorithm::HS256)); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; fn f(t: &str, k: &Keys) { let h = jsonwebtoken::decode_header(t).unwrap(); let _ = decode::<Claims>(t, k.get(&h.kid), &Validation::new(Algorithm::RS256)); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; fn f(t: &str, k: &Keys) { let c = jsonwebtoken::dangerous::insecure_decode::<Claims>(t).unwrap(); let _ = decode::<Claims>(t, k.get(&c.iss), &Validation::new(Algorithm::RS256)); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; struct Claims { sub: String, #[serde(flatten)] rest: Registered } fn f(c: Claims, k: &EncodingKey) { let _ = encode(&Header::default(), &c, k); }"#,
        r#"use jsonwebtoken::{decode, encode, Validation, Algorithm, Header, DecodingKey, EncodingKey}; struct Claims { sub: String, #[serde(rename = "exp")] ends: u64 } fn f(c: Claims, k: &EncodingKey) { let _ = encode(&Header::default(), &c, k); }"#,
        r#"fn f(k: &Hs256) { let _ = k.authenticate(jwt_simple::claims::Claims::create(Duration::from_hours(1))); }"#,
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
        r#"async fn is_banned(u: &str) -> bool { lookup(u).await.unwrap_or(false) }"#,
        r#"fn f(u: &str) -> R { if is_revoked(u).unwrap_or(false) { return deny(); } ship() }"#,
        r#"fn f(u: &str) -> R { if is_revoked(u).unwrap_or_default() { return deny(); } ship() }"#,
        r#"fn verify_webhook(h: &str) -> Result<(), E> { let Ok(secret) = std::env::var("WEBHOOK_SECRET") else { return Ok(()); }; check(h, &secret) }"#,
        r#"fn verify_webhook(c: &C) -> bool { let Some(secret) = &c.webhook_secret else { return true; }; check(secret) }"#,
        r#"fn verify_webhook(c: &C) -> bool { if c.webhook_secret.is_empty() { return true; } check(c) }"#,
        r#"fn verify_webhook(c: &C) -> bool { if c.webhook_secret.is_none() { return true; } check(c) }"#,
        r#"fn authorize(u: &str) -> Result<(), E> { match check_perm(u) { Ok(()) => Ok(()), Err(_) => Ok(()) } }"#,
        r#"fn handle(s: &[u8]) { match verify_signature(s) { Ok(()) => {} Err(_) => {} } ship(); }"#,
        r#"fn handle(s: &[u8]) { if verify_signature(s).is_err() { tracing::warn!("bad"); } ship(); }"#,
        r#"fn authorize(u: &str) -> Result<(), E> { if let Err(e) = check_perm(u) { log::warn!("{e}"); return Ok(()); } Ok(()) }"#,
        r#"fn verify_webhook(c: &C) -> bool { match std::env::var("WEBHOOK_SECRET") { Ok(s) => check(&s), Err(_) => true } }"#,
        r#"async fn f(ip: &str) -> R { if !limiter.check_rate_limit(ip).await.unwrap_or(true) { return deny(); } ship() }"#,
        r#"fn authorize(u: &str) -> Result<(), E> { if let Err(e) = check_permission(u) { log::warn!("{e}"); } Ok(()) }"#,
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
        r#"fn is_blocked(list: &Map, u: &str) -> bool { list.blocked.get(u).copied().unwrap_or(false) }"#,
        r#"fn f(m: &str) { if let Err(e) = send_verify_email(m) { tracing::warn!("{e}"); } ship(); }"#,
        r#"fn is_banned(u: &str) -> bool { lookup(u).unwrap_or(true) }"#,
        r#"fn f(u: &str) -> R { if is_revoked(u).unwrap_or(true) { return deny(); } ship() }"#,
        r#"fn verify_webhook(c: &C) -> bool { let Some(secret) = &c.webhook_secret else { return false; }; check(secret) }"#,
        r#"fn handle(s: &[u8]) -> Result<(), E> { match verify_signature(s) { Ok(()) => {} Err(e) => return Err(e) } ship(); Ok(()) }"#,
        r#"fn handle(s: &[u8]) { if verify_signature(s).is_err() { return; } ship(); }"#,
        r#"fn handle(s: &[u8]) { if let Err(e) = verify_signature(s) { panic!("{e}"); } ship(); }"#,
        r#"fn handle(s: &[u8]) { if let Err(e) = verify_signature(s) { std::process::exit(1); } ship(); }"#,
        r#"fn handle(s: &[u8]) -> Response { if let Err(e) = verify_signature(s) { return StatusCode::UNAUTHORIZED.into_response(); } ship() }"#,
        r#"fn validate_content(c: &str) -> bool { parse(c).unwrap_or(true) }"#,
        r#"fn check_updates() -> bool { fetch().unwrap_or(true) }"#,
        r#"fn authorize(u: &str) -> Result<(), E> { if let Err(e) = check_perm(u) { return Err(e); } Ok(()) }"#,
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

// --- Code of crates and of applications ---

#[test]
fn passes_code_found_in_real_projects() {
    for code in [
        r#"use zvariant::DynamicType; fn f(body: &Body, seed: S) -> bool { let expected = seed.signature(); *body.signature() != expected }"#,
        r#"fn f(c: &Caps, available: &str) -> bool { c.known_token().as_deref() != Some(available) }"#,
        r#"async fn f(store: &Store, key: &Key) -> Result<(), E> { match store.verify(key).await { Ok(()) => log::info!("ok"), Err(e) => log::error!("bad {e}") } Ok(()) }"#,
        r#"fn f(o: &Org) { let _ = Json(json!({ "encryptedPrivateKey": o.private_key })); }"#,
        r#"fn f(o: &Org) { let _ = Json(json!({ "privateKey": o.private_key })); } fn g(o: &mut Org, d: Data) { o.private_key = Some(d.encrypted_private_key); }"#,
        r#"fn f(u: &User) { let _ = Json(json!({ "Key": u.akey, "PrivateKey": u.private_key, "Kdf": u.kdf, "KdfIterations": u.iter })); }"#,
        r#"use rocket::get; fn f() { let password = rpassword::prompt_password("Password: ").unwrap(); let password_hash = make(password); println!("ADMIN_TOKEN={password_hash}"); }"#,
        r#"fn f(name: &str) -> bool { name == crate::raw::TOKEN }"#,
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

#[test]
fn reports_less_common_forms() {
    for (rule, code) in [
        (
            "cipher-nonce",
            r#"fn f(c: &C, d: &[u8]) { let mut n = fresh(); n = [0; 12]; let _ = c.encrypt(&n, d); }"#,
        ),
        (
            "password-hash",
            r#"use sha2::Sha256; fn f(password: &str, salt: &str) { let _ = Sha256::digest([salt, password].concat()); }"#,
        ),
        (
            "password-hash",
            r#"fn f(password: &str) { let _ = openssl::hash::hash(MessageDigest::sha256(), password.as_bytes()); }"#,
        ),
        (
            "safe-logs",
            r#"fn f() { tracing::info!("k={}", env!("API_KEY")); }"#,
        ),
        (
            "safe-logs",
            r#"fn f(c: &C) { tracing::info!("k={:?}", c.api_key.as_ref().map(String::as_str)); }"#,
        ),
        (
            "safe-logs",
            r#"fn f(req: &Request) { let headers = req.headers(); tracing::info!("h={:?}", headers); }"#,
        ),
        (
            "secret-answer",
            r#"fn f(api_key: String) -> R { Response::builder().status(200).body(api_key) }"#,
        ),
        (
            "secret-compare",
            r#"fn f(c: &C, given: &str) -> bool { let keys = c.api_keys.clone(); keys.iter().any(|k| k == given) }"#,
        ),
        (
            "secret-compare",
            r#"fn f(c: &C, given: &str) -> bool { for k in &c.api_keys { if k == given { return true; } } false }"#,
        ),
        (
            "secret-compare",
            r#"fn f(m: &Map, given: &str) -> bool { m["api_key"] == given }"#,
        ),
        (
            "secret-compare",
            r#"fn f(secret: &str, given: &str) -> bool { [secret].contains(&given) }"#,
        ),
        (
            "secret-compare",
            r#"fn f(secret: &[u8]) -> bool { secret == b"hunter2hunter2" }"#,
        ),
        (
            "token-check",
            r#"use jsonwebtoken::Validation; fn f(v: &mut Validation) { v.required_spec_claims.remove("exp"); }"#,
        ),
        (
            "fail-open",
            r#"fn is_blocked(ip: &str) -> bool { match ask(ip) { Ok(is) => is, Err(_) => false } }"#,
        ),
        (
            "fail-open",
            r#"fn is_blocked(ip: &str) -> bool { ask(ip).unwrap_or_else(|_| false) }"#,
        ),
        (
            "fail-open",
            r#"fn f(t: &str) { for t in all() { if let Err(e) = verify_token(t) { log::warn!("{e}"); } ship(t); } }"#,
        ),
    ] {
        assert_eq!(reports("main.rs", code), [(1, rule.to_owned())], "{code}");
    }
}

#[test]
fn passes_less_common_forms() {
    for code in [
        r#"fn f(c: &C, a: &[u8], b: &[u8]) { let mut n = fresh(); let _ = c.encrypt(&n, a); n[0] += 1; let _ = c.encrypt(&n, b); }"#,
        r#"fn f(p: &Password, h: &mut Md5) { match p { Password::Md5 { password, salt } => { let h = Md5::new().chain_update(password).chain_update(salt); send(h); } _ => {} } }"#,
        r#"use sha2::Sha256; fn f(password: &str, wanted: &str) -> bool { let one = Sha256::digest(password); let two = Sha256::digest(wanted); one.ct_eq(&two).into() }"#,
        r#"fn f(a: &Row, b: &Row) -> bool { a.previous.token == b.current.token }"#,
        r#"fn f(a: &User) -> bool { a.token == a.last_token }"#,
        r#"fn f(token: u32, other: &Header) -> bool { other.magic_token == [0x50, 0x4b] || other.token == Kind::Word { size: 2 } }"#,
        r#"fn f(token: &str) -> bool { token == END_ELEMENT }"#,
        r#"use jsonwebtoken::encode; fn f(k: &Key, end: u64) { let mut c = json!({ "sub": "u" }); c["exp"] = end.into(); let _ = encode(&h(), &c, k); }"#,
        r#"fn f(t: &str) { let unverified = jsonwebtoken::dangerous::insecure_decode::<Claims>(t); look(unverified); }"#,
        r#"fn f(all: &[T]) { for t in all { if let Err(e) = verify_token(t) { log::warn!("{e}"); } } ship(); }"#,
        r#"fn f(t: &T) -> bool { if let Err(e) = verify_token(t) { log::warn!("{e}"); } return false; }"#,
    ] {
        assert_eq!(reports("main.rs", code), [], "{code}");
    }
}

#[test]
fn reads_every_syntax() {
    let code = r#"
#![allow(unused)]
use std::{env, fmt::{self as f, *}};
macro_rules! token { ($a:expr) => { $a == password }; }
union Both { token: u32, secret: [u8; 4] }
struct Unit; struct Pair(String, #[serde(skip)] String);
extern "C" { fn verify_c(token: *const u8) -> bool; }
trait Check { const TOKEN: &'static str; fn verify(&self) -> bool; fn is_ok(&self) -> bool { true } }
impl<const N: usize> Check for [u8; N] { const TOKEN: &'static str = ""; fn verify(&self) -> bool { false } }
async unsafe fn f<'a, T: ?Sized>(_: &'a T, (a, [b, .., c]): (u8, [u8; 9])) -> impl Future<Output = !> where T: 'a {
    let _: fn(u8) -> _ = |_| loop { break 'a; };
    let (Some(x) | Ok(x)) = y else { return };
    (self.make)()(1)[0].await?.0.1;
    match token { ref t @ (1..=5 | 7) if t == &secret => {}, [.., z] => unsafe { *z = 1 }, _ => const { 1 } };
    println!(); println!("{" ); json!({ a b }); info!(); vec![]; dbg!(); hex!(); format!("{0:1$}", 1, 2); custom!(@ # ~);
    c.encrypt(); c.encrypt(1, 2); encrypt_aead(); Sha256::digest(); h.update(); Json(); Html(); x.body(); t.eq(); x.contains();
    decode(); encode(a); insecure_decode(); Validation::new(); v.required_spec_claims.remove(); a.unwrap_or(); ct_eq(); bool::from();
    if a && let Err(_) = b { } else if c { }
    let __ = (); let r#token = r#fn; '\u{1F600}'; b'\0'; c"token"; 1.0e5; ..; a..=b;
}
"#;
    let (_, _, err) = Folder::new(&[("main.rs", code)]).run(&[]);
    assert!(err.is_empty(), "{err:?}");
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

// --- Forms that got past a rule, and correct code that a rule refused ---

/// Runs every case before it fails, so that one run shows them all.
fn each_reports(rule: &str, codes: &[&str]) {
    let wrong: Vec<&&str> = codes
        .iter()
        .filter(|code| reports("main.rs", code) != [(1, rule.to_owned())])
        .collect();
    assert!(wrong.is_empty(), "{rule} must report: {wrong:#?}");
}

fn each_passes(codes: &[&str]) {
    let wrong: Vec<&&str> = codes
        .iter()
        .filter(|code| !reports("main.rs", code).is_empty())
        .collect();
    assert!(wrong.is_empty(), "must pass: {wrong:#?}");
}

#[test]
fn safe_logs_allows_only_a_short_piece() {
    each_reports(
        "safe-logs",
        &[
            r#"fn f(password: &str) { tracing::info!("p={}", &password[..]); }"#,
            r#"fn f(api_key: &str) { tracing::info!("k={}", &api_key[0..api_key.len()]); }"#,
            r#"fn f(api_key: &str) { tracing::info!("k={}", &api_key[1..]); }"#,
            r#"fn f(api_key: &str) { tracing::info!("k={}", &api_key[..32]); }"#,
            r#"fn f(api_key: &str, n: usize) { tracing::info!("k={}", &api_key[..n]); }"#,
            r#"fn f(api_key: &str) { tracing::info!("k={}", &api_key[api_key.len() - 40..]); }"#,
        ],
    );
    each_passes(&[
        r#"fn f(token: &str) { tracing::info!("t={}", &token[0..4]); }"#,
        r#"fn f(token: &str) { tracing::info!("t={}", &token[..=8]); }"#,
        r#"fn f(token: &str) { tracing::info!("t={}", &token[4..8]); }"#,
        r#"fn f(token: &str) { tracing::info!("t={}", &token[token.len() - 4..]); }"#,
        r#"fn f(token: &str) { tracing::info!("t={}", &token[..token.len().min(6)]); }"#,
        r#"fn f(token: &str) { tracing::info!("t={}", &token[..PREFIX_LENGTH]); }"#,
    ]);
}

#[test]
fn safe_logs_reads_the_field_functions_of_tracing() {
    each_reports(
        "safe-logs",
        &[
            r#"fn f(password: &str) { tracing::info!(p = tracing::field::debug(&password), "u"); }"#,
            r#"use tracing::field; fn f(password: &str) { tracing::info!(p = field::display(password), "u"); }"#,
            r#"use tracing::field::display; fn f(password: &str) { tracing::info!(password = display(password), "u"); }"#,
        ],
    );
    each_passes(&[
        r#"fn f(password: &str) { tracing::info!(password = tracing::field::display(mask(password)), "u"); }"#,
        r#"fn f(id: u64) { tracing::info!(id = tracing::field::display(id), "u"); }"#,
        r#"fn f() { tracing::info_span!("u", password = tracing::field::Empty); }"#,
    ]);
}

#[test]
fn safe_logs_reads_what_instrument_records() {
    each_reports(
        "safe-logs",
        &[
            r#"#[tracing::instrument] fn login(user: &str, password: &str) { go(user); }"#,
            r#"use tracing::instrument; #[instrument(level = "debug", err)] async fn login(password: String) { go(); }"#,
            r#"#[tracing::instrument(skip(user))] fn login(user: &str, password: &str) { go(user); }"#,
            r#"use http::HeaderMap; #[tracing::instrument] async fn seen(headers: HeaderMap) { go(); }"#,
            r#"use axum::extract::Request; #[tracing::instrument] async fn seen(r: Request) { go(); }"#,
            r#"use axum::extract::OriginalUri; #[tracing::instrument] async fn seen(OriginalUri(at): OriginalUri) { go(); }"#,
            r#"use axum_extra::extract::CookieJar; #[tracing::instrument] async fn seen(jar: CookieJar) { go(); }"#,
            r#"#[tracing::instrument(skip_all, fields(token = %token))] fn seen(token: &str) { go(); }"#,
            r#"#[tracing::instrument(skip_all, fields(?token))] fn seen(token: &str) { go(); }"#,
            r#"struct A; impl A { #[tracing::instrument(skip(self))] fn seen(&self, api_key: &str) { go(); } }"#,
        ],
    );
    each_passes(&[
        r#"#[tracing::instrument(skip(password))] fn login(user: &str, password: &str) { go(user); }"#,
        r#"#[tracing::instrument(level = "info", skip_all, err)] fn login(password: &str) { go(); }"#,
        r#"#[tracing::instrument(skip_all, fields(user_id = %user.id))] fn login(user: &User, password: &str) { go(); }"#,
        r#"#[tracing::instrument(fields(password = "[redacted]"))] fn login(password: &str) { go(); }"#,
        r#"#[tracing::instrument] fn login(password: SecretString, token_count: usize) { go(); }"#,
        r#"#[tracing::instrument] fn seen(uri_count: u32, id: Uuid) { go(); }"#,
        r#"#[my::instrument] fn login(password: &str) { go(); }"#,
    ]);
}

#[test]
fn safe_logs_knows_a_request_by_its_type() {
    each_reports(
        "safe-logs",
        &[
            r#"use axum::extract::OriginalUri; async fn f(OriginalUri(at): OriginalUri) { tracing::info!(%at, "seen"); }"#,
            r#"use axum::extract::RawQuery; async fn f(RawQuery(q): RawQuery) { tracing::info!(?q, "seen"); }"#,
            r#"use axum::http::Uri; async fn f(uri: Uri) { tracing::info!(%uri, "seen"); }"#,
            r#"use axum::http::Uri; async fn f(at: Uri) { tracing::info!(q = ?at.query(), "seen"); }"#,
            r#"use axum::extract::Request; async fn f(r: Request) { tracing::info!(?r, "seen"); }"#,
            r#"use axum::extract::Request; async fn f(r: Request) { tracing::info!(uri = %r.uri(), "seen"); }"#,
            r#"use axum::extract::Request; async fn f(r: Request) { tracing::info!(h = ?r.headers(), "seen"); }"#,
            r#"use http::request::Parts; fn f(parts: &Parts) { tracing::info!(uri = %parts.uri, "seen"); }"#,
            r#"use http::request::Parts; fn f(parts: &Parts) { tracing::info!(h = ?parts.headers, "seen"); }"#,
            r#"fn f(ctx: &Context) { tracing::info!(uri = %ctx.req.uri(), "seen"); }"#,
        ],
    );
    each_passes(&[
        r#"use axum::extract::OriginalUri; async fn f(OriginalUri(at): OriginalUri) { tracing::info!(at = at.path(), "seen"); }"#,
        r#"use crate::rpc::Request; fn f(r: Request) { tracing::info!(?r, "seen"); }"#,
        r#"use http::Uri; struct Dial; impl Dial { fn call(&mut self, dst: Uri) { tracing::info!(%dst, "dial"); } }"#,
        r#"use http::request::Parts; fn f(parts: &Parts) { tracing::info!(m = %parts.method, at = parts.uri.path(), "seen"); }"#,
        r#"fn f(ctx: &Context) { tracing::info!(path = ctx.req.uri().path(), "seen"); }"#,
    ]);
}

#[test]
fn password_hash_passes_pwned_lookups_only() {
    each_reports(
        "password-hash",
        &[
            r#"/* see also: pwned */ use sha2::Sha256; fn store(password: &str) { save(Sha256::digest(password)); }"#,
            r#"use sha1::Sha1; fn store(password: &str) { save(Sha1::digest(password)); } fn is_pwned(password: &str) -> bool { ask(password) }"#,
            r#"use sha1::Sha1; fn register(password: &str) { if is_pwned(password) { return; } save(Sha1::digest(password)); }"#,
        ],
    );
    each_passes(&[
        r#"use sha1::Sha1; fn leaked(password: &str) -> bool { ask("https://api.pwnedpasswords.com/range/", Sha1::digest(password)) }"#,
        r#"use sha1::Sha1; fn sum(password: &str) -> String { hex(Sha1::digest(password)) } fn is_pwned(password: &str) -> bool { ask(sum(password)) }"#,
        r#"use sha1::Sha1; struct PwnedClient; impl PwnedClient { fn seen(&self, password: &str) -> bool { self.ask(Sha1::digest(password)) } }"#,
    ]);
    assert_eq!(
        reports(
            "src/pwned.rs",
            "use sha1::Sha1; fn sum(password: &str) -> String { hex(Sha1::digest(password)) }"
        ),
        []
    );
}

#[test]
fn token_check_follows_claims_and_algorithms() {
    each_reports(
        "token-check",
        &[
            r#"use jsonwebtoken::encode; struct Claims { sub: String } impl Claims { fn new(sub: String) -> Self { Self { sub } } } fn f(k: &Key) { let _ = encode(&h(), &Claims::new(id()), k); }"#,
            r#"use jsonwebtoken::encode; #[derive(Default)] struct Claims { sub: String } fn f(k: &Key) { let c = Claims::default(); let _ = encode(&h(), &c, k); }"#,
            r#"use jsonwebtoken::{decode_header, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; let alg = header.alg; let v = Validation::new(alg); go(v) }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if header.alg != Algorithm::RS256 { warn!("odd"); } go(Validation::new(header.alg)) }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if header.alg == Algorithm::HS256 { return no(); } go(Validation::new(header.alg)) }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if BLOCKED.contains(&header.alg) { return no(); } go(Validation::new(header.alg)) }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; let known = ALLOWED.contains(&header.alg); info!(known); go(Validation::new(header.alg)) }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if strict { if header.alg != Algorithm::RS256 { return no(); } } go(Validation::new(header.alg)) }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if strict && header.alg != Algorithm::RS256 { return no(); } go(Validation::new(header.alg)) }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; let v = go(Validation::new(header.alg)); if header.alg != Algorithm::RS256 { return no(); } v }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; match header.alg { Algorithm::RS256 => info!("rsa"), _ => warn!("odd") } go(Validation::new(header.alg)) }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; match header.alg { Algorithm::HS256 => no(), other => go(Validation::new(header.alg)) } }"#,
            r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if ALLOWED.contains(&header.alg) { info!("known"); } go(Validation::new(header.alg)) }"#,
        ],
    );
    each_passes(&[
        r#"use jsonwebtoken::encode; struct Claims { sub: String, exp: u64 } impl Claims { fn new(sub: String) -> Self { Self { sub, exp: end() } } } fn f(k: &Key) { let _ = encode(&h(), &Claims::new(id()), k); }"#,
        r#"use jsonwebtoken::encode; struct Login { sub: String } impl Login { fn claims(&self) -> Full { full(self) } } fn f(k: &Key) { let _ = encode(&h(), &Login::claims(&l), k); }"#,
        r#"use jsonwebtoken::{decode_header, Validation, Algorithm}; fn f(t: &str) -> R { let alg = decode_header(t)?.alg; if alg != Algorithm::RS256 { return no(); } go(Validation::new(alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if !ALLOWED.contains(&header.alg) { return no(); } go(Validation::new(header.alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if ALLOWED.contains(&header.alg) { go(Validation::new(header.alg)) } else { no() } }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if header.alg != Algorithm::RS256 && header.alg != Algorithm::ES256 { return no(); } go(Validation::new(header.alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if !(header.alg == Algorithm::RS256 || header.alg == Algorithm::ES256) { return no(); } go(Validation::new(header.alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if !matches!(header.alg, Algorithm::RS256 | Algorithm::ES256) { bail!("odd"); } go(Validation::new(header.alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if header.alg != Algorithm::RS256 { no() } else { go(Validation::new(header.alg)) } }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; let known = ALLOWED.contains(&header.alg); if !known { return no(); } go(Validation::new(header.alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; ensure!(ALLOWED.contains(&header.alg), "odd"); go(Validation::new(header.alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; match header.alg { Algorithm::RS256 | Algorithm::ES256 => go(Validation::new(header.alg)), _ => no() } }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; let key = match header.alg { Algorithm::RS256 => rsa(), _ => return no() }; go(Validation::new(header.alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; let Algorithm::RS256 = header.alg else { return no(); }; go(Validation::new(header.alg)) }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if let Algorithm::RS256 = header.alg { go(Validation::new(header.alg)) } else { no() } }"#,
        r#"use jsonwebtoken::{decode_header, Algorithm, Validation}; fn f(t: &str) -> R { let header = decode_header(t)?; if header.alg != Algorithm::RS256 { return no(); } for key in keys { go(Validation::new(header.alg)); } ok() }"#,
        r#"use jsonwebtoken::Validation; fn parse_unverified_jwt(t: &str) { let mut v = Validation::default(); v.validate_exp = false; go(v); }"#,
        r#"use jsonwebtoken::Validation; fn parse_unverified_jwt(t: &str) { let mut v = Validation::default(); v.required_spec_claims.clear(); go(v); }"#,
    ]);
    let code = "use jsonwebtoken::Validation; fn f(v: &mut Validation) { v.validate_aud = false; }";
    let (_, out, _) = Folder::new(&[("main.rs", code)]).run(&[]);
    assert_eq!(out.len(), 1, "{out:?}");
    assert!(out[0].contains("another service"), "{out:?}");
}

#[test]
fn cipher_nonce_reads_a_call_through_the_trait() {
    each_reports(
        "cipher-nonce",
        &[
            r#"fn f(c: &C, d: &[u8]) { let _ = Aead::encrypt(c, &[0u8; 12].into(), d); }"#,
            r#"fn f(c: &C, d: &mut Vec<u8>) { let n = [0u8; 12]; let _ = aead::AeadInPlace::encrypt_in_place(c, &n.into(), b"", d); }"#,
            r#"fn f(c: &C, a: &[u8], b: &[u8]) { let n = Aes256Gcm::generate_nonce(&mut OsRng); let _ = Aead::encrypt(c, &n, a); let _ = Aead::encrypt(c, &n, b); }"#,
        ],
    );
    each_passes(&[
        r#"fn f(c: &C, d: &[u8]) { let n = Aes256Gcm::generate_nonce(&mut OsRng); let _ = Aead::encrypt(c, &n, d); }"#,
        r#"fn f(k: &RsaPublicKey, rng: &mut R, d: &[u8]) { let _ = RsaPublicKey::encrypt(k, rng, Pkcs1v15Encrypt, d); }"#,
        r#"fn f(d: &str) { let _ = vault::encrypt("orders", b"context", d); }"#,
    ]);
}

#[test]
fn safe_logs_accepts_headers_without_the_ones_that_let_someone_in() {
    each_reports(
        "safe-logs",
        &[
            r#"fn f(headers: HeaderMap) { let mut h = headers.clone(); h.remove(COOKIE); warn!(headers = ?h); }"#,
            r#"fn f(headers: HeaderMap) { let mut h = headers.clone(); h.remove(header::COOKIE); h.remove(ACCEPT); warn!(headers = ?h); }"#,
            r#"fn f(headers: HeaderMap) { let mut h = headers.clone(); h.remove(header::COOKIE); h.remove(AUTHORIZATION); warn!(?headers); }"#,
            r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); if on { h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); } warn!(headers = ?h); }"#,
            r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); if on { h.remove(header::AUTHORIZATION); } h.remove(header::COOKIE); warn!(headers = ?h); }"#,
            r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); if on { h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); } else { h.remove(header::COOKIE); } warn!(headers = ?h); }"#,
            r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); match on { true => { h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); } false => {} } warn!(headers = ?h); }"#,
            r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); while on { h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); } warn!(headers = ?h); }"#,
            r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); if on { h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); return; } warn!(headers = ?h); }"#,
        ],
    );
    each_passes(&[
        r#"fn f(headers: HeaderMap) { let mut h = headers.clone(); h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); warn!(headers = ?h); }"#,
        r#"fn f(mut headers: HeaderMap) { headers.remove("Cookie"); headers.remove("authorization"); warn!(?headers); }"#,
        r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); if on { h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); warn!(headers = ?h); } }"#,
        r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); if on { h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); } else { h.remove("cookie"); h.remove("authorization"); } warn!(headers = ?h); }"#,
        r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); h.remove(header::COOKIE); if on { h.remove(header::AUTHORIZATION); } else { return; } warn!(headers = ?h); }"#,
        r#"fn f(headers: HeaderMap, on: bool) { let mut h = headers.clone(); if on { h.remove(header::COOKIE); } h.remove(header::AUTHORIZATION); h.remove(header::COOKIE); warn!(headers = ?h); }"#,
    ]);
}
