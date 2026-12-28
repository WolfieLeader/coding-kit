//! The rules about secrets, tokens, cryptography and logs.

use std::collections::{HashMap, HashSet};

use proc_macro2::Span;
use syn::spanned::Spanned as _;
use syn::visit::{self, Visit};
use syn::{
    BinOp, Block, Expr, ExprAssign, ExprBinary, ExprCall, ExprIf, ExprMatch, ExprMethodCall,
    ExprReturn, FnArg, Item, ItemFn, ItemImpl, ItemMod, Lit, Local, Macro, Pat, Stmt, Type,
};

use crate::macros;
use crate::names::{is_password, is_password_hash, is_secret, words};
use crate::scope::{Function, full_path, functions, last_name, member_name, name_of, pattern_name};
use crate::source::{Report, Rule, Source};

pub const RULES: &[Rule] = &[
    CHECK_ANSWER,
    CIPHER_NONCE,
    PASSWORD_HASH,
    SAFE_LOGS,
    SECRET_ANSWER,
    SECRET_COMPARE,
    TOKEN_CHECK,
    FAIL_OPEN,
];

// --- Shared name helpers ---

const OPEN_PEMS: &[&str] = &[
    "ca",
    "cert",
    "certificate",
    "chain",
    "crt",
    "csr",
    "public",
    "root",
];
const LABEL_WORDS: &[&str] = &["name", "type", "kind", "id"];
const LAST_LABEL_WORDS: &[&str] = &[
    "usage",
    "count",
    "limit",
    "path",
    "url",
    "endpoint",
    "env",
    "file",
    "prefix",
    "hash",
    "fingerprint",
    "parameter",
];
const HASHED_SECRETS: &[&str] = &[
    "signature",
    "hmac",
    "password",
    "passwd",
    "passphrase",
    "pin",
    "otp",
];
const PROOFS: &[&str] = &["accesskey", "authheader", "hmac", "signature"];
const NON_SECRET_TOKEN_QUALIFIERS: &[&str] = &[
    "page",
    "next",
    "prev",
    "previous",
    "continuation",
    "cursor",
    "sync",
    "resume",
    "scroll",
    "cancel",
    "cancellation",
    "abort",
    "ast",
    "lex",
    "lexer",
    "syntax",
    "design",
    "color",
    "theme",
    "css",
    "prompt",
    "completion",
    "idempotency",
    "first",
    "last",
    "stop",
    "max",
    "per",
];
const PASSWORD_WORDS: &[&str] = &["password", "passwd", "passphrase", "pwd", "pw"];
const PASSWORD_FORM_WORDS: &[&str] = &[
    "bytes", "input", "plain", "raw", "str", "string", "text", "value",
];
const PROGRAM_PASSWORD_PREFIXES: &[&str] = &[
    "database", "db", "dsn", "mysql", "pg", "postgres", "proxy", "redis", "service", "smtp",
];
const DONE_WORDS: &[&str] = &["encrypted", "hashed", "masked", "redacted"];
const HIDES_LOG: &[&str] = &[
    "redact", "redacted", "mask", "masked", "hash", "hashed", "digest", "sha256",
];
const MASKS_ONLY: &[&str] = &["redact", "redacted", "mask", "masked"];
const DESCRIBES_VALUE: &[&str] = &["name", "id", "type", "kind", "len", "length", "count"];
const FOR_THE_PAGE: &[&str] = &["csrf", "nosurf", "public", "publishable", "xsrf"];
const NEVER_ANSWERED: &[&str] = &[
    "authorization",
    "cookie",
    "encryptionkey",
    "jwtsecret",
    "passphrase",
    "passwd",
    "password",
    "privatekey",
    "resettoken",
    "secretkey",
    "signingkey",
    "totpsecret",
];
const TOKEN_ISSUE_WORDS: &[&str] = &[
    "auth",
    "authenticate",
    "create",
    "grant",
    "issue",
    "login",
    "mint",
    "oauth",
    "refresh",
    "rotate",
    "signin",
    "token",
];
const STORED_WORDS: &[&str] = &[
    "row",
    "record",
    "stored",
    "existing",
    "current",
    "saved",
    "persisted",
    "previous",
    "prev",
    "prior",
    "old",
    "last",
    "next",
    "cache",
    "cached",
];
const REQUEST_WORDS: &[&str] = &[
    "req", "request", "body", "query", "header", "headers", "params", "form",
];
const AGAIN_WORDS: &[&str] = &[
    "confirm",
    "confirmed",
    "confirmation",
    "repeat",
    "repeated",
    "again",
    "retyped",
];
const SENSITIVE_HEADERS: &[&str] = &[
    "authorization",
    "proxy-authorization",
    "cookie",
    "set-cookie",
    "x-api-key",
    "x-auth-token",
    "x-csrf-token",
    "x-session-token",
];

fn has_word(list: &[&str], word: &str) -> bool {
    list.contains(&word)
}

fn strip_number(name: &str) -> &str {
    name.trim_end_matches(|ch: char| ch.is_ascii_digit())
        .trim_end_matches('_')
}

fn is_login_code(name: &str) -> bool {
    if name.starts_with(|ch: char| ch.is_uppercase()) {
        return false;
    }
    let parts = words(strip_number(name));
    if matches!(parts.first().map(String::as_str), Some("has" | "is")) {
        return false;
    }
    let joined = parts.join(" ");
    let ends_with_code = parts.last().is_some_and(|w| w == "code");
    if matches!(
        parts.last().map(String::as_str),
        Some("otp" | "hotp" | "totp" | "passcode")
    ) {
        return true;
    }
    if !ends_with_code || parts.len() < 2 {
        return false;
    }
    let prefix = &parts[..parts.len() - 1];
    matches!(
        prefix.last().map(String::as_str),
        Some("otp" | "hotp" | "totp" | "recovery" | "reset" | "verification")
    ) || joined.ends_with("one time code")
        || joined.ends_with("two factor code")
}

fn is_key_pem(name: &str) -> bool {
    let parts = words(name);
    parts.len() > 1
        && parts.last().is_some_and(|w| w == "pem")
        && !parts.iter().any(|w| has_word(OPEN_PEMS, w))
}

fn is_secret_hash(name: &str) -> bool {
    if is_password_hash(name) {
        return true;
    }
    let parts = words(strip_number(name));
    parts.len() > 1
        && !matches!(parts.first().map(String::as_str), Some("has" | "is"))
        && parts.last().is_some_and(|w| w == "hash")
        && parts[..parts.len() - 1]
            .iter()
            .any(|w| has_word(HASHED_SECRETS, w))
}

fn log_secret_name(name: &str) -> bool {
    is_secret(name) || is_password_hash(name) || is_login_code(name) || is_key_pem(name)
}

fn compare_secret_name(name: &str) -> bool {
    let base = strip_number(name);
    if base.is_empty() {
        return false;
    }
    let parts = words(base);
    let len = parts.len();
    if parts[len - 1] == "token"
        && len > 1
        && has_word(NON_SECRET_TOKEN_QUALIFIERS, &parts[len - 2])
    {
        return false;
    }
    if len > 1 && has_word(LAST_LABEL_WORDS, &parts[len - 1]) {
        return is_secret_hash(base);
    }
    let last_two = if len >= 2 {
        format!("{}{}", parts[len - 2], parts[len - 1])
    } else {
        String::new()
    };
    if has_word(PROOFS, &parts[len - 1]) || has_word(PROOFS, &last_two) {
        return !matches!(parts[0].as_str(), "has" | "is");
    }
    if len >= 2 && has_word(LABEL_WORDS, &parts[len - 1]) {
        return false;
    }
    is_secret(base) || is_login_code(base) || is_secret_hash(base)
}

fn is_password_input_name(name: &str) -> bool {
    let mut parts = words(name);
    if parts.is_empty() || matches!(parts[0].as_str(), "has" | "is") {
        return false;
    }
    if parts
        .iter()
        .any(|w| has_word(DONE_WORDS, w) || has_word(PROGRAM_PASSWORD_PREFIXES, w))
    {
        return false;
    }
    while parts.len() > 1 && has_word(PASSWORD_FORM_WORDS, &parts[parts.len() - 1]) {
        parts.pop();
    }
    let last = &parts[parts.len() - 1];
    has_word(PASSWORD_WORDS, last)
        || matches!(last.as_str(), "pin" | "passcode")
        || is_password(&parts.join("_"))
}

fn unwrap_refs(mut expr: &Expr) -> &Expr {
    loop {
        match expr {
            Expr::Reference(node) => expr = &node.expr,
            Expr::Paren(node) => expr = &node.expr,
            Expr::Group(node) => expr = &node.expr,
            _ => return expr,
        }
    }
}

fn lit_str(expr: &Expr) -> Option<String> {
    match unwrap_refs(expr) {
        Expr::Lit(syn::ExprLit {
            lit: Lit::Str(text),
            ..
        }) => Some(text.value()),
        _ => None,
    }
}

fn call_last_ident(expr: &Expr) -> Option<String> {
    match unwrap_refs(expr) {
        Expr::Path(path) => path.path.segments.last().map(|seg| name_of(&seg.ident)),
        _ => None,
    }
}

fn type_last_ident(ty: &Type) -> Option<String> {
    match ty {
        Type::Reference(node) => type_last_ident(&node.elem),
        Type::Path(node) => node.path.segments.last().map(|seg| name_of(&seg.ident)),
        _ => None,
    }
}

fn non_test_functions(source: &Source) -> Vec<Function<'_>> {
    if source.is_test {
        return Vec::new();
    }
    functions(&source.file)
        .into_iter()
        .filter(|func| !func.is_test)
        .collect()
}

// --- Rule 1: check-answer ---

const CHECK_ANSWER_MSG: &str = "nobody reads the answer of this check, so the code goes on when it fails: \
                                branch on it, or return its answer";

pub const CHECK_ANSWER: Rule = Rule {
    name: "check-answer",
    says: "a verification or constant-time check whose answer nobody reads",
    check: check_answer,
};

fn is_check_name(name: &str) -> bool {
    matches!(name, "ct_eq" | "constant_time_eq" | "is_valid")
        || name.starts_with("verify_")
        || name.starts_with("check_")
        || name.starts_with("is_valid_")
        || name.starts_with("validate_")
}

fn is_dropped_check_expr(expr: &Expr, imports: &HashMap<String, String>) -> bool {
    match expr {
        Expr::Paren(node) => is_dropped_check_expr(&node.expr, imports),
        Expr::Await(node) => is_dropped_check_expr(&node.base, imports),
        Expr::MethodCall(call) => {
            let name = name_of(&call.method);
            if is_check_name(&name) {
                return true;
            }
            name == "unwrap_u8" && is_dropped_check_expr(&call.receiver, imports)
        }
        Expr::Call(call) => {
            let Expr::Path(func) = &*call.func else {
                return false;
            };
            let full = full_path(&func.path, imports);
            if full == "bool::from" {
                return call
                    .args
                    .first()
                    .is_some_and(|arg| is_dropped_check_expr(arg, imports));
            }
            let last = full.rsplit("::").next().unwrap_or_default();
            is_check_name(last)
        }
        _ => false,
    }
}

struct CheckAnswerVisitor<'a> {
    imports: &'a HashMap<String, String>,
    reports: Vec<Report>,
}

impl Visit<'_> for CheckAnswerVisitor<'_> {
    fn visit_stmt(&mut self, stmt: &Stmt) {
        if let Stmt::Expr(expr, Some(_)) = stmt
            && is_dropped_check_expr(expr, self.imports)
        {
            self.reports.push(Report::at(expr.span(), CHECK_ANSWER_MSG));
        }
        visit::visit_stmt(self, stmt);
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn check_answer(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    for func in non_test_functions(source) {
        let mut visitor = CheckAnswerVisitor {
            imports: &source.imports,
            reports: Vec::new(),
        };
        visitor.visit_block(func.body);
        reports.extend(visitor.reports);
    }
    reports
}

// --- Rule 2: cipher-nonce ---

const CIPHER_NONCE_MSG: &str = "reusing a fixed, zeroed or repeated nonce breaks authenticated encryption: \
                                generate a fresh random nonce for every message";

pub const CIPHER_NONCE: Rule = Rule {
    name: "cipher-nonce",
    says: "a fixed, zeroed or repeated nonce passed to an AEAD cipher",
    check: check_cipher_nonce,
};

const ENCRYPT_METHODS: &[&str] = &[
    "encrypt",
    "encrypt_in_place",
    "encrypt_in_place_detached",
    "seal_in_place_append_tag",
    "seal_in_place_separate_tag",
];
const FILL_METHODS: &[&str] = &["fill", "fill_bytes", "try_fill_bytes", "copy_from_slice"];

fn is_fixed_nonce(expr: &Expr, fixed_vars: &HashSet<String>) -> bool {
    match unwrap_refs(expr) {
        Expr::Lit(syn::ExprLit {
            lit: Lit::ByteStr(_) | Lit::Str(_),
            ..
        }) => true,
        Expr::Repeat(node) => matches!(unwrap_refs(&node.expr), Expr::Lit(_)),
        Expr::Array(node) => {
            !node.elems.is_empty()
                && node
                    .elems
                    .iter()
                    .all(|elem| matches!(unwrap_refs(elem), Expr::Lit(_)))
        }
        Expr::Macro(node) if macros::name(&node.mac) == "vec" => {
            let exprs = macros::expressions(&node.mac);
            !exprs.is_empty()
                && exprs
                    .iter()
                    .all(|elem| matches!(unwrap_refs(elem), Expr::Lit(_)))
        }
        Expr::Path(node) => node
            .path
            .segments
            .last()
            .is_some_and(|seg| fixed_vars.contains(&name_of(&seg.ident))),
        Expr::Try(node) => is_fixed_nonce(&node.expr, fixed_vars),
        Expr::MethodCall(call) => {
            let method = name_of(&call.method);
            matches!(
                method.as_str(),
                "as_bytes" | "as_slice" | "into" | "clone" | "to_vec"
            ) && is_fixed_nonce(&call.receiver, fixed_vars)
        }
        Expr::Call(call) => {
            let Some(last) = call_last_ident(&call.func) else {
                return false;
            };
            if last == "default" {
                return true;
            }
            matches!(
                last.as_str(),
                "from_slice" | "from" | "assume_unique_for_key"
            ) && call
                .args
                .first()
                .is_some_and(|arg| is_fixed_nonce(arg, fixed_vars))
        }
        _ => false,
    }
}

fn nonce_root_var(expr: &Expr) -> Option<String> {
    match unwrap_refs(expr) {
        Expr::Path(node) => node.path.get_ident().map(name_of),
        Expr::Call(call) => {
            let last = call_last_ident(&call.func)?;
            if matches!(
                last.as_str(),
                "from_slice" | "from" | "assume_unique_for_key"
            ) {
                call.args.first().and_then(nonce_root_var)
            } else {
                None
            }
        }
        Expr::MethodCall(call) => nonce_root_var(&call.receiver),
        _ => None,
    }
}

struct CipherNonceVisitor {
    fixed_vars: HashSet<String>,
    used_nonces: HashSet<String>,
    reports: Vec<Report>,
}

impl Visit<'_> for CipherNonceVisitor {
    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        let Some(init) = &node.init else { return };
        let Some(name) = pattern_name(&node.pat) else {
            return;
        };
        if is_fixed_nonce(&init.expr, &self.fixed_vars) {
            self.fixed_vars.insert(name.clone());
        } else {
            self.fixed_vars.remove(&name);
        }
        self.used_nonces.remove(&name);
    }

    fn visit_expr_call(&mut self, node: &ExprCall) {
        visit::visit_expr_call(self, node);
        if let Some(last) = call_last_ident(&node.func)
            && has_word(FILL_METHODS, &last)
            && let Some(target) = node.args.first().and_then(last_name)
        {
            self.fixed_vars.remove(&target);
            self.used_nonces.remove(&target);
        }
    }

    fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
        visit::visit_expr_method_call(self, node);
        let method = name_of(&node.method);
        if has_word(FILL_METHODS, &method) {
            let target = if method == "copy_from_slice" {
                last_name(&node.receiver)
            } else {
                node.args.first().and_then(last_name)
            };
            if let Some(target) = target {
                self.fixed_vars.remove(&target);
                self.used_nonces.remove(&target);
            }
            return;
        }
        if !has_word(ENCRYPT_METHODS, &method) {
            return;
        }
        let Some(nonce) = node.args.first() else {
            return;
        };
        let root = nonce_root_var(nonce);
        let reused = root
            .as_ref()
            .is_some_and(|name| self.used_nonces.contains(name));
        if is_fixed_nonce(nonce, &self.fixed_vars) || reused {
            self.reports.push(Report::at(node.span(), CIPHER_NONCE_MSG));
        } else if let Some(name) = root {
            self.used_nonces.insert(name);
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn check_cipher_nonce(source: &Source) -> Vec<Report> {
    let mut const_items = HashSet::new();
    for item in &source.file.items {
        match item {
            Item::Const(node) => {
                const_items.insert(name_of(&node.ident));
            }
            Item::Static(node) => {
                const_items.insert(name_of(&node.ident));
            }
            _ => {}
        }
    }
    let mut reports = Vec::new();
    for func in non_test_functions(source) {
        let mut visitor = CipherNonceVisitor {
            fixed_vars: const_items.clone(),
            used_nonces: HashSet::new(),
            reports: Vec::new(),
        };
        visitor.visit_block(func.body);
        reports.extend(visitor.reports);
    }
    reports
}

// --- Rule 3: password-hash ---

const PASSWORD_HASH_MSG: &str = "this hash is made to be fast, so a leaked table lets a GPU try billions of \
                                 passwords a second: use Argon2, scrypt, bcrypt or PBKDF2";

pub const PASSWORD_HASH: Rule = Rule {
    name: "password-hash",
    says: "hashing a password with a fast hash instead of Argon2, scrypt, bcrypt or PBKDF2",
    check: check_password_hash,
};

const FAST_HASH_TYPES: &[&str] = &[
    "Sha256",
    "Sha512",
    "Sha384",
    "Sha224",
    "Sha3_256",
    "Sha3_512",
    "Sha3_384",
    "Sha1",
    "Md5",
    "Blake2b",
    "Blake2s",
    "Blake2b512",
    "Blake2s256",
    "blake3",
    "md5",
];

fn is_fast_hash_path(path: &str) -> bool {
    let last = path.rsplit("::").next().unwrap_or_default();
    if matches!(last, "digest" | "compute" | "hash") {
        return path
            .split("::")
            .any(|seg| FAST_HASH_TYPES.iter().any(|t| seg.starts_with(t)));
    }
    false
}

fn is_fast_hash_ctor_path(path: &str) -> bool {
    let last = path.rsplit("::").next().unwrap_or_default();
    matches!(last, "new" | "default")
        && path
            .split("::")
            .any(|seg| FAST_HASH_TYPES.iter().any(|t| seg.starts_with(t)))
}

fn expr_holds_password(expr: &Expr, pw_vars: &HashSet<String>) -> bool {
    match unwrap_refs(expr) {
        Expr::Path(node) => node.path.segments.last().is_some_and(|seg| {
            let name = name_of(&seg.ident);
            pw_vars.contains(&name) || is_password_input_name(&name)
        }),
        Expr::Field(node) => {
            member_name(&node.member).is_some_and(|name| is_password_input_name(&name))
        }
        Expr::MethodCall(call) => {
            let method = name_of(&call.method);
            matches!(
                method.as_str(),
                "as_bytes"
                    | "into_bytes"
                    | "as_str"
                    | "trim"
                    | "to_lowercase"
                    | "to_uppercase"
                    | "clone"
            ) && expr_holds_password(&call.receiver, pw_vars)
        }
        Expr::Macro(node) => macros::format(&node.mac).is_some_and(|fmt| {
            fmt.captures
                .iter()
                .any(|cap| pw_vars.contains(cap) || is_password_input_name(cap))
                || fmt
                    .values
                    .iter()
                    .any(|(_, val)| expr_holds_password(val, pw_vars))
        }),
        _ => false,
    }
}

struct SlowHashFinder(bool);

impl Visit<'_> for SlowHashFinder {
    fn visit_expr_call(&mut self, node: &ExprCall) {
        if let Some(last) = call_last_ident(&node.func) {
            let low = last.to_lowercase();
            if ["argon2", "bcrypt", "scrypt", "pbkdf2", "hash_password"]
                .iter()
                .any(|kdf| low.contains(kdf))
            {
                self.0 = true;
            }
        }
        visit::visit_expr_call(self, node);
    }

    fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
        let low = name_of(&node.method).to_lowercase();
        if ["argon2", "bcrypt", "scrypt", "pbkdf2", "hash_password"]
            .iter()
            .any(|kdf| low.contains(kdf))
        {
            self.0 = true;
        }
        visit::visit_expr_method_call(self, node);
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

struct PasswordHashVisitor<'a> {
    imports: &'a HashMap<String, String>,
    pw_vars: HashSet<String>,
    hashers: HashSet<String>,
    reports: Vec<Report>,
}

impl Visit<'_> for PasswordHashVisitor<'_> {
    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        let Some(init) = &node.init else { return };
        let Some(name) = pattern_name(&node.pat) else {
            return;
        };
        if expr_holds_password(&init.expr, &self.pw_vars) {
            self.pw_vars.insert(name.clone());
        } else {
            self.pw_vars.remove(&name);
        }
        if let Expr::Call(call) = unwrap_refs(&init.expr)
            && let Expr::Path(path) = &*call.func
            && is_fast_hash_ctor_path(&full_path(&path.path, self.imports))
        {
            self.hashers.insert(name);
        } else {
            self.hashers.remove(&name);
        }
    }

    fn visit_expr_call(&mut self, node: &ExprCall) {
        visit::visit_expr_call(self, node);
        if let Expr::Path(path) = &*node.func {
            let full = full_path(&path.path, self.imports);
            if is_fast_hash_path(&full)
                && node
                    .args
                    .iter()
                    .any(|arg| expr_holds_password(arg, &self.pw_vars))
            {
                self.reports
                    .push(Report::at(node.span(), PASSWORD_HASH_MSG));
            }
        }
    }

    fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
        visit::visit_expr_method_call(self, node);
        if name_of(&node.method) == "update"
            && last_name(&node.receiver).is_some_and(|name| self.hashers.contains(&name))
            && node
                .args
                .iter()
                .any(|arg| expr_holds_password(arg, &self.pw_vars))
        {
            self.reports
                .push(Report::at(node.span(), PASSWORD_HASH_MSG));
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn check_password_hash(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    for func in non_test_functions(source) {
        let mut slow = SlowHashFinder(false);
        slow.visit_block(func.body);
        if slow.0 {
            continue;
        }
        let mut visitor = PasswordHashVisitor {
            imports: &source.imports,
            pw_vars: HashSet::new(),
            hashers: HashSet::new(),
            reports: Vec::new(),
        };
        visitor.visit_block(func.body);
        reports.extend(visitor.reports);
    }
    reports
}

// --- Rule 4: safe-logs ---

const SAFE_LOGS_MSG: &str = "this log line can write a secret, raw headers, a raw URL or a request body: \
                             leave it out, or log only the safe fields you need";

pub const SAFE_LOGS: Rule = Rule {
    name: "safe-logs",
    says: "logging a secret, raw headers, a raw URL or a request body",
    check: check_safe_logs,
};

fn is_cli_rust_file(source: &Source) -> bool {
    ["clap::", "argh::", "pico_args::", "std::env::args"]
        .iter()
        .any(|hint| source.text.contains(hint))
}

fn is_request_var(expr: &Expr) -> bool {
    last_name(expr).is_some_and(|name| matches!(name.as_str(), "req" | "request"))
}

fn is_whole_headers_expr(expr: &Expr) -> bool {
    match unwrap_refs(expr) {
        Expr::MethodCall(call) => {
            let method = name_of(&call.method);
            (method == "headers" && is_request_var(&call.receiver))
                || (matches!(method.as_str(), "clone" | "iter")
                    && is_whole_headers_expr(&call.receiver))
        }
        _ => false,
    }
}

fn is_sensitive_header_expr(expr: &Expr) -> bool {
    match unwrap_refs(expr) {
        Expr::MethodCall(call) => {
            let method = name_of(&call.method);
            if method == "get"
                && is_whole_headers_expr(&call.receiver)
                && let Some(header) = call.args.first().and_then(lit_str)
            {
                let low = header.to_lowercase();
                return has_word(SENSITIVE_HEADERS, &low) || is_secret(&low);
            }
            matches!(
                method.as_str(),
                "and_then"
                    | "map"
                    | "unwrap_or"
                    | "unwrap_or_default"
                    | "to_str"
                    | "ok"
                    | "as_deref"
            ) && is_sensitive_header_expr(&call.receiver)
        }
        _ => false,
    }
}

fn is_raw_uri_expr(expr: &Expr) -> bool {
    match unwrap_refs(expr) {
        Expr::MethodCall(call) => {
            let method = name_of(&call.method);
            (method == "uri" && is_request_var(&call.receiver))
                || (matches!(method.as_str(), "to_string" | "query" | "path_and_query")
                    && is_raw_uri_expr(&call.receiver))
        }
        _ => false,
    }
}

fn is_body_expr(expr: &Expr, body_vars: &HashSet<String>) -> bool {
    match unwrap_refs(expr) {
        Expr::MethodCall(call) => {
            let method = name_of(&call.method);
            (matches!(method.as_str(), "body" | "into_body") && is_request_var(&call.receiver))
                || (matches!(
                    method.as_str(),
                    "unwrap_or_default" | "unwrap_or" | "clone" | "as_slice"
                ) && is_body_expr(&call.receiver, body_vars))
        }
        Expr::Call(call) => {
            let Some(last) = call_last_ident(&call.func) else {
                return false;
            };
            matches!(
                last.as_str(),
                "from_slice" | "from_str" | "from_reader" | "to_bytes"
            ) && call.args.iter().any(|arg| {
                is_body_expr(arg, body_vars)
                    || last_name(arg).is_some_and(|name| body_vars.contains(&name))
            })
        }
        Expr::Try(node) => is_body_expr(&node.expr, body_vars),
        Expr::Await(node) => is_body_expr(&node.base, body_vars),
        _ => false,
    }
}

fn is_env_vars_expr(expr: &Expr, imports: &HashMap<String, String>) -> bool {
    match unwrap_refs(expr) {
        Expr::Call(call) => {
            if let Expr::Path(path) = &*call.func {
                let full = full_path(&path.path, imports);
                return full.ends_with("env::vars") || full.ends_with("env::vars_os");
            }
            false
        }
        Expr::MethodCall(call) => is_env_vars_expr(&call.receiver, imports),
        _ => false,
    }
}

fn hides_in_log(expr: &Expr, is_pw_hash: bool) -> bool {
    match unwrap_refs(expr) {
        Expr::Lit(_) => true,
        Expr::Field(field) => {
            member_name(&field.member).is_some_and(|name| has_word(DESCRIBES_VALUE, &name))
        }
        Expr::MethodCall(call) => {
            let method = name_of(&call.method);
            if matches!(method.as_str(), "len" | "is_empty") {
                return true;
            }
            if matches!(
                method.as_str(),
                "as_str" | "as_deref" | "to_string" | "clone"
            ) {
                return hides_in_log(&call.receiver, is_pw_hash);
            }
            let hiding = if is_pw_hash { MASKS_ONLY } else { HIDES_LOG };
            words(&method).iter().any(|w| has_word(hiding, w))
        }
        Expr::Call(call) => {
            let Some(last) = call_last_ident(&call.func) else {
                return false;
            };
            let hiding = if is_pw_hash { MASKS_ONLY } else { HIDES_LOG };
            words(&last).iter().any(|w| has_word(hiding, w))
        }
        _ => false,
    }
}

fn value_leaks_in_log(
    expr: &Expr,
    imports: &HashMap<String, String>,
    secret_vars: &HashSet<String>,
    body_vars: &HashSet<String>,
    env_vars: &HashSet<String>,
) -> bool {
    if is_whole_headers_expr(expr)
        || is_sensitive_header_expr(expr)
        || is_raw_uri_expr(expr)
        || is_body_expr(expr, body_vars)
        || is_env_vars_expr(expr, imports)
    {
        return true;
    }
    match unwrap_refs(expr) {
        Expr::Path(node) => {
            let Some(ident) = node.path.get_ident() else {
                return false;
            };
            let name = name_of(ident);
            body_vars.contains(&name)
                || env_vars.contains(&name)
                || secret_vars.contains(&name)
                || (name.to_lowercase() != "token" && log_secret_name(&name))
        }
        Expr::Field(field) => {
            let Some(name) = member_name(&field.member) else {
                return false;
            };
            !has_word(DESCRIBES_VALUE, &name)
                && name.to_lowercase() != "token"
                && log_secret_name(&name)
        }
        Expr::MethodCall(call) => {
            if hides_in_log(expr, false) {
                return false;
            }
            let method = name_of(&call.method);
            if matches!(
                method.as_str(),
                "as_str" | "as_bytes" | "to_string" | "clone" | "as_deref"
            ) {
                return value_leaks_in_log(
                    &call.receiver,
                    imports,
                    secret_vars,
                    body_vars,
                    env_vars,
                );
            }
            false
        }
        Expr::Call(call) => {
            if hides_in_log(expr, false) {
                return false;
            }
            call.args
                .iter()
                .any(|arg| value_leaks_in_log(arg, imports, secret_vars, body_vars, env_vars))
        }
        _ => false,
    }
}

struct SafeLogsVisitor<'a> {
    imports: &'a HashMap<String, String>,
    is_cli: bool,
    secret_vars: HashSet<String>,
    body_vars: HashSet<String>,
    env_vars: HashSet<String>,
    reports: Vec<Report>,
}

impl SafeLogsVisitor<'_> {
    fn format_leaks(&self, fmt: &macros::Format) -> bool {
        let cap_leaks = fmt.captures.iter().any(|cap| {
            self.secret_vars.contains(cap)
                || self.body_vars.contains(cap)
                || self.env_vars.contains(cap)
                || (cap.to_lowercase() != "token" && log_secret_name(cap))
        });
        cap_leaks
            || fmt.values.iter().any(|(name, val)| {
                let key_leaks = name
                    .as_deref()
                    .is_some_and(|k| log_secret_name(k) && !hides_in_log(val, is_password_hash(k)));
                key_leaks
                    || value_leaks_in_log(
                        val,
                        self.imports,
                        &self.secret_vars,
                        &self.body_vars,
                        &self.env_vars,
                    )
            })
    }
}

impl Visit<'_> for SafeLogsVisitor<'_> {
    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        let Some(init) = &node.init else { return };
        let Some(name) = pattern_name(&node.pat) else {
            return;
        };
        if is_body_expr(&init.expr, &self.body_vars) {
            self.body_vars.insert(name.clone());
        } else {
            self.body_vars.remove(&name);
        }
        if is_env_vars_expr(&init.expr, self.imports) {
            self.env_vars.insert(name.clone());
        } else {
            self.env_vars.remove(&name);
        }
        let empty = HashSet::new();
        if value_leaks_in_log(&init.expr, self.imports, &self.secret_vars, &empty, &empty) {
            self.secret_vars.insert(name);
        } else {
            self.secret_vars.remove(&name);
        }
    }

    fn visit_macro(&mut self, node: &Macro) {
        if let Some(log) = macros::log(node) {
            let field_leaks = log.fields.iter().any(|field| {
                let key_leaks = log_secret_name(&field.name)
                    && !hides_in_log(&field.value, is_password_hash(&field.name));
                key_leaks
                    || value_leaks_in_log(
                        &field.value,
                        self.imports,
                        &self.secret_vars,
                        &self.body_vars,
                        &self.env_vars,
                    )
            });
            let msg_leaks = log
                .message
                .as_ref()
                .is_some_and(|fmt| self.format_leaks(fmt));
            if field_leaks || msg_leaks {
                self.reports.push(Report::at(node.span(), SAFE_LOGS_MSG));
            }
            return;
        }
        if !self.is_cli
            && matches!(
                macros::name(node).as_str(),
                "println" | "eprintln" | "print" | "eprint"
            )
            && let Some(fmt) = macros::format(node)
            && self.format_leaks(&fmt)
        {
            self.reports.push(Report::at(node.span(), SAFE_LOGS_MSG));
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn check_safe_logs(source: &Source) -> Vec<Report> {
    let is_cli = is_cli_rust_file(source);
    let mut reports = Vec::new();
    for func in non_test_functions(source) {
        let mut visitor = SafeLogsVisitor {
            imports: &source.imports,
            is_cli,
            secret_vars: HashSet::new(),
            body_vars: HashSet::new(),
            env_vars: HashSet::new(),
            reports: Vec::new(),
        };
        visitor.visit_block(func.body);
        reports.extend(visitor.reports);
    }
    reports
}

// --- Rule 5: secret-answer ---

const SECRET_ANSWER_MSG: &str = "this HTTP response sends a secret or password hash to the caller: \
                                 leave it out, or return only the fields the caller needs";

pub const SECRET_ANSWER: Rule = Rule {
    name: "secret-answer",
    says: "sending a password, its hash or a bare secret in an HTTP response",
    check: check_secret_answer,
};

fn is_for_the_page(name: &str) -> bool {
    words(name).iter().any(|w| has_word(FOR_THE_PAGE, w))
}

fn is_never_answered(name: &str) -> bool {
    if is_password(name) || is_password_hash(name) || is_secret_hash(name) {
        return true;
    }
    let parts = words(name);
    let last_two = if parts.len() >= 2 {
        format!("{}{}", parts[parts.len() - 2], parts[parts.len() - 1])
    } else {
        String::new()
    };
    parts.iter().any(|w| has_word(NEVER_ANSWERED, w)) || has_word(NEVER_ANSWERED, &last_two)
}

fn field_has_serde_skip(attrs: &[syn::Attribute]) -> bool {
    attrs.iter().any(|attr| {
        attr.path().is_ident("serde") && {
            let text = quote::ToTokens::to_token_stream(attr).to_string();
            text.contains("skip")
        }
    })
}

fn leaky_structs(source: &Source) -> HashSet<String> {
    let mut found = HashSet::new();
    for item in &source.file.items {
        if let Item::Struct(st) = item
            && let syn::Fields::Named(fields) = &st.fields
        {
            let leaks = fields.named.iter().any(|field| {
                !field_has_serde_skip(&field.attrs)
                    && field
                        .ident
                        .as_ref()
                        .is_some_and(|id| is_never_answered(&name_of(id)))
            });
            if leaks {
                found.insert(name_of(&st.ident));
            }
        }
    }
    found
}

fn json_macro_leaks(entries: &[macros::Entry], allow_issued_token: bool) -> bool {
    let has_token_type = entries.iter().any(|entry| {
        entry
            .keys
            .last()
            .is_some_and(|k| matches!(k.as_str(), "token_type" | "tokenType"))
    });
    let allow_token = allow_issued_token || has_token_type;
    for entry in entries {
        if matches!(unwrap_refs(&entry.value), Expr::Lit(_)) {
            continue;
        }
        let val_name = last_name(&entry.value);
        for candidate in [entry.keys.last().map(String::as_str), val_name.as_deref()]
            .into_iter()
            .flatten()
        {
            if is_for_the_page(candidate) {
                continue;
            }
            if is_never_answered(candidate) {
                return true;
            }
            if is_secret(candidate) && !allow_token {
                return true;
            }
        }
    }
    false
}

struct SecretAnswerVisitor {
    allow_token: bool,
    leaky_vars: HashSet<String>,
    reports: Vec<Report>,
}

impl Visit<'_> for SecretAnswerVisitor {
    fn visit_expr_call(&mut self, node: &ExprCall) {
        visit::visit_expr_call(self, node);
        let Expr::Path(path) = &*node.func else {
            return;
        };
        let segs: Vec<String> = path
            .path
            .segments
            .iter()
            .map(|seg| name_of(&seg.ident))
            .collect();
        let last = segs.last().map(String::as_str).unwrap_or_default();
        let prev = segs
            .len()
            .checked_sub(2)
            .and_then(|i| segs.get(i))
            .map(String::as_str);

        if last == "Json"
            && let Some(arg) = node.args.first()
        {
            if let Expr::Macro(mac) = unwrap_refs(arg)
                && let Some(entries) = macros::json(&mac.mac)
                && json_macro_leaks(&entries, self.allow_token)
            {
                self.reports
                    .push(Report::at(node.span(), SECRET_ANSWER_MSG));
            } else if last_name(arg).is_some_and(|name| self.leaky_vars.contains(&name)) {
                self.reports
                    .push(Report::at(node.span(), SECRET_ANSWER_MSG));
            }
        } else if ((last == "new" && prev == Some("Response")) || last == "Html")
            && let Some(arg) = node.args.first()
            && !matches!(unwrap_refs(arg), Expr::Lit(_))
            && let Some(name) = last_name(arg)
            && !is_for_the_page(&name)
            && (is_secret(&name) || is_password(&name) || is_password_hash(&name))
        {
            self.reports
                .push(Report::at(node.span(), SECRET_ANSWER_MSG));
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn check_secret_answer(source: &Source) -> Vec<Report> {
    let leaky = leaky_structs(source);
    let mut reports = Vec::new();
    for func in non_test_functions(source) {
        let allow_token = words(&func.name)
            .iter()
            .any(|w| has_word(TOKEN_ISSUE_WORDS, w));
        let mut leaky_vars = HashSet::new();
        for input in &func.signature.inputs {
            if let FnArg::Typed(pat_ty) = input
                && type_last_ident(&pat_ty.ty).is_some_and(|ty| leaky.contains(&ty))
                && let Some(name) = pattern_name(&pat_ty.pat)
            {
                leaky_vars.insert(name);
            }
        }
        let mut visitor = SecretAnswerVisitor {
            allow_token,
            leaky_vars,
            reports: Vec::new(),
        };
        visitor.visit_block(func.body);
        reports.extend(visitor.reports);
    }
    reports
}

// --- Rule 6: secret-compare ---

const SECRET_COMPARE_MSG: &str = "compare secrets in constant time with subtle::ConstantTimeEq: \
                                  == and contains() stop at the first byte that differs, leaking timing information";

pub const SECRET_COMPARE: Rule = Rule {
    name: "secret-compare",
    says: "comparing a secret with ==, != or contains() instead of subtle::ConstantTimeEq",
    check: check_secret_compare,
};

const SET_TYPES: &[&str] = &["HashSet", "BTreeSet", "HashMap", "BTreeMap"];
const CUTS_TEXT_METHODS: &[&str] = &[
    "split",
    "rsplit",
    "split_whitespace",
    "split_ascii_whitespace",
    "lines",
    "tokenize",
];

fn unwrap_option_some(expr: &Expr) -> &Expr {
    let inner = unwrap_refs(expr);
    if let Expr::Call(call) = inner
        && call_last_ident(&call.func).as_deref() == Some("Some")
        && call.args.len() == 1
    {
        return unwrap_refs(&call.args[0]);
    }
    inner
}

fn is_none_or_empty_or_magic(expr: &Expr) -> bool {
    let inner = unwrap_refs(expr);
    if let Expr::Call(call) = inner
        && call_last_ident(&call.func).as_deref() == Some("Some")
        && let Some(first) = call.args.first()
    {
        return is_none_or_empty_or_magic(first);
    }
    match inner {
        Expr::Lit(syn::ExprLit { lit, .. }) => match lit {
            Lit::Str(s) => s.value().is_empty(),
            Lit::ByteStr(b) => b.value().len() <= 4,
            Lit::Bool(_) | Lit::Int(_) | Lit::Float(_) | Lit::Char(_) | Lit::Byte(_) => true,
            _ => false,
        },
        Expr::Array(arr) => {
            arr.elems.len() <= 8
                && arr
                    .elems
                    .iter()
                    .all(|elem| matches!(unwrap_refs(elem), Expr::Lit(_)))
        }
        Expr::Path(path) => {
            let segs: Vec<String> = path
                .path
                .segments
                .iter()
                .map(|seg| name_of(&seg.ident))
                .collect();
            if segs.last().map(String::as_str) == Some("None") {
                return true;
            }
            if segs.last().is_some_and(|name| {
                name.ends_with("_SIGNATURE")
                    && ["FILE", "MAGIC", "ZIP", "PNG", "PDF", "ELF", "HEADER"]
                        .iter()
                        .any(|tag| name.contains(tag))
            }) {
                return true;
            }
            // Enum variant like `TokenType::AccessToken`
            segs.len() >= 2
                && segs[segs.len() - 2].starts_with(|ch: char| ch.is_uppercase())
                && segs[segs.len() - 1].starts_with(|ch: char| ch.is_uppercase())
        }
        _ => false,
    }
}

fn is_hmac_expr(
    expr: &Expr,
    imports: &HashMap<String, String>,
    hmac_vars: &HashSet<String>,
) -> bool {
    match unwrap_refs(expr) {
        Expr::Path(node) => node
            .path
            .get_ident()
            .is_some_and(|id| hmac_vars.contains(&name_of(id))),
        Expr::Call(call) => {
            if let Expr::Path(path) = &*call.func {
                let full = full_path(&path.path, imports);
                if full.to_lowercase().contains("hmac") {
                    return true;
                }
                if matches!(
                    full.rsplit("::").next(),
                    Some("encode" | "to_string" | "from")
                ) {
                    return call
                        .args
                        .iter()
                        .any(|arg| is_hmac_expr(arg, imports, hmac_vars));
                }
            }
            false
        }
        Expr::MethodCall(call) => is_hmac_expr(&call.receiver, imports, hmac_vars),
        Expr::Try(node) => is_hmac_expr(&node.expr, imports, hmac_vars),
        _ => false,
    }
}

fn is_cut_from_text_expr(expr: &Expr) -> bool {
    match unwrap_refs(expr) {
        Expr::MethodCall(call) => {
            has_word(CUTS_TEXT_METHODS, &name_of(&call.method))
                || is_cut_from_text_expr(&call.receiver)
        }
        _ => false,
    }
}

fn is_set_init_expr(expr: &Expr) -> bool {
    match unwrap_refs(expr) {
        Expr::Call(call) => {
            if let Expr::Path(path) = &*call.func {
                return path
                    .path
                    .segments
                    .iter()
                    .any(|seg| has_word(SET_TYPES, &name_of(&seg.ident)));
            }
            false
        }
        _ => false,
    }
}

fn list_secret_singular(
    expr: &Expr,
    cut_vars: &HashSet<String>,
    set_vars: &HashSet<String>,
) -> Option<String> {
    let name = last_name(expr)?;
    if cut_vars.contains(&name) || set_vars.contains(&name) {
        return None;
    }
    let singular = name.strip_suffix('s')?;
    compare_secret_name(singular).then(|| singular.to_owned())
}

fn is_same_object_fields(left: &Expr, right: &Expr) -> bool {
    let (Expr::Field(a), Expr::Field(b)) = (unwrap_refs(left), unwrap_refs(right)) else {
        return false;
    };
    quote::ToTokens::to_token_stream(&a.base).to_string()
        == quote::ToTokens::to_token_stream(&b.base).to_string()
}

fn is_typed_twice(left: &Expr, right: &Expr) -> bool {
    let (Expr::Path(a), Expr::Path(b)) = (unwrap_refs(left), unwrap_refs(right)) else {
        return false;
    };
    let (Some(a_id), Some(b_id)) = (a.path.get_ident(), b.path.get_ident()) else {
        return false;
    };
    let (na, nb) = (name_of(a_id), name_of(b_id));
    if na != nb
        && strip_number(&na) == strip_number(&nb)
        && words(strip_number(&na))
            .iter()
            .any(|w| has_word(PASSWORD_WORDS, w))
    {
        return true;
    }
    let mut both = words(&na);
    both.extend(words(&nb));
    both.iter().any(|w| has_word(PASSWORD_WORDS, w))
        && both.iter().any(|w| has_word(AGAIN_WORDS, w))
}

fn is_stored_pair(left: &Expr, right: &Expr) -> bool {
    let (Expr::Field(a), Expr::Field(b)) = (unwrap_refs(left), unwrap_refs(right)) else {
        return false;
    };
    let (Some(fa), Some(fb)) = (member_name(&a.member), member_name(&b.member)) else {
        return false;
    };
    if fa != fb || words(&fa).iter().any(|w| has_word(PASSWORD_WORDS, w)) {
        return false;
    }
    let oa = words(&last_name(&a.base).unwrap_or_default());
    let ob = words(&last_name(&b.base).unwrap_or_default());
    if oa
        .iter()
        .chain(ob.iter())
        .any(|w| has_word(REQUEST_WORDS, w))
    {
        return false;
    }
    oa.iter().any(|w| has_word(STORED_WORDS, w)) && ob.iter().any(|w| has_word(STORED_WORDS, w))
}

fn operand_is_secret(
    expr: &Expr,
    imports: &HashMap<String, String>,
    hmac_vars: &HashSet<String>,
    cut_vars: &HashSet<String>,
    set_vars: &HashSet<String>,
    aliases: &HashMap<String, String>,
) -> bool {
    let inner = unwrap_option_some(expr);
    if is_hmac_expr(inner, imports, hmac_vars) || is_sensitive_header_expr(inner) {
        return true;
    }
    if let Expr::Index(idx) = inner
        && list_secret_singular(&idx.expr, cut_vars, set_vars).is_some()
    {
        return true;
    }
    if let Expr::MethodCall(call) = inner {
        let method = name_of(&call.method);
        if matches!(method.as_str(), "as_bytes" | "as_str" | "as_ref") {
            return operand_is_secret(
                &call.receiver,
                imports,
                hmac_vars,
                cut_vars,
                set_vars,
                aliases,
            );
        }
    }
    if let Expr::Path(path) = inner
        && let Some(id) = path.path.get_ident()
        && let Some(alias) = aliases.get(&name_of(id))
    {
        return compare_secret_name(alias);
    }
    last_name(inner).is_some_and(|name| compare_secret_name(&name))
}

struct SecretCompareVisitor<'a> {
    imports: &'a HashMap<String, String>,
    hmac_vars: HashSet<String>,
    cut_vars: HashSet<String>,
    set_vars: HashSet<String>,
    aliases: HashMap<String, String>,
    reports: Vec<Report>,
}

impl Visit<'_> for SecretCompareVisitor<'_> {
    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        let Some(init) = &node.init else { return };
        let pat_name = match &node.pat {
            Pat::TupleStruct(ts) if ts.elems.len() == 1 => pattern_name(&ts.elems[0]),
            other => pattern_name(other),
        };
        let Some(name) = pat_name else { return };
        if is_hmac_expr(&init.expr, self.imports, &self.hmac_vars) {
            self.hmac_vars.insert(name.clone());
        } else {
            self.hmac_vars.remove(&name);
        }
        if is_cut_from_text_expr(&init.expr) {
            self.cut_vars.insert(name.clone());
        } else {
            self.cut_vars.remove(&name);
        }
        if is_set_init_expr(&init.expr) {
            self.set_vars.insert(name);
        } else {
            self.set_vars.remove(&name);
        }
    }

    fn visit_expr_match(&mut self, node: &ExprMatch) {
        if let Some(subj_name) = last_name(&node.expr) {
            for arm in &node.arms {
                let inner_pat = match &arm.pat {
                    Pat::Guard(guard) => &*guard.pat,
                    other => other,
                };
                let bound = match inner_pat {
                    Pat::Path(p) => p.path.get_ident().map(name_of),
                    other => pattern_name(other),
                };
                if let Some(bound) = bound {
                    self.aliases.insert(bound, subj_name.clone());
                }
            }
        }
        visit::visit_expr_match(self, node);
    }

    fn visit_expr_binary(&mut self, node: &ExprBinary) {
        visit::visit_expr_binary(self, node);
        if !matches!(node.op, BinOp::Eq(_) | BinOp::Ne(_)) {
            return;
        }
        if is_none_or_empty_or_magic(&node.left)
            || is_none_or_empty_or_magic(&node.right)
            || is_same_object_fields(&node.left, &node.right)
            || is_typed_twice(&node.left, &node.right)
            || is_stored_pair(&node.left, &node.right)
        {
            return;
        }
        if operand_is_secret(
            &node.left,
            self.imports,
            &self.hmac_vars,
            &self.cut_vars,
            &self.set_vars,
            &self.aliases,
        ) || operand_is_secret(
            &node.right,
            self.imports,
            &self.hmac_vars,
            &self.cut_vars,
            &self.set_vars,
            &self.aliases,
        ) {
            self.reports
                .push(Report::at(node.op.span(), SECRET_COMPARE_MSG));
        }
    }

    fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
        visit::visit_expr_method_call(self, node);
        if name_of(&node.method) != "contains" {
            return;
        }
        let Some(arg) = node.args.first() else {
            return;
        };
        if is_none_or_empty_or_magic(arg) {
            return;
        }
        if let Some(sought_name) = last_name(arg) {
            let sought_words = words(&sought_name);
            if sought_words
                .last()
                .is_some_and(|w| has_word(LABEL_WORDS, w))
            {
                return;
            }
        }
        let recv = unwrap_refs(&node.receiver);
        let leaks = match recv {
            Expr::Array(arr) => arr.elems.iter().any(|elem| {
                operand_is_secret(
                    elem,
                    self.imports,
                    &self.hmac_vars,
                    &self.cut_vars,
                    &self.set_vars,
                    &self.aliases,
                )
            }),
            Expr::Macro(mac) if macros::name(&mac.mac) == "vec" => {
                macros::expressions(&mac.mac).iter().any(|elem| {
                    operand_is_secret(
                        elem,
                        self.imports,
                        &self.hmac_vars,
                        &self.cut_vars,
                        &self.set_vars,
                        &self.aliases,
                    )
                })
            }
            _ => list_secret_singular(recv, &self.cut_vars, &self.set_vars).is_some(),
        };
        if leaks {
            self.reports
                .push(Report::at(node.span(), SECRET_COMPARE_MSG));
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn check_secret_compare(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    for func in non_test_functions(source) {
        let mut set_vars = HashSet::new();
        for input in &func.signature.inputs {
            if let FnArg::Typed(pat_ty) = input
                && type_last_ident(&pat_ty.ty).is_some_and(|ty| has_word(SET_TYPES, &ty))
                && let Some(name) = pattern_name(&pat_ty.pat)
            {
                set_vars.insert(name);
            }
        }
        let mut visitor = SecretCompareVisitor {
            imports: &source.imports,
            hmac_vars: HashSet::new(),
            cut_vars: HashSet::new(),
            set_vars,
            aliases: HashMap::new(),
            reports: Vec::new(),
        };
        visitor.visit_block(func.body);
        reports.extend(visitor.reports);
    }
    reports
}

// --- Rule 7: token-check ---

const TOKEN_UNVERIFIED_MSG: &str = "this reads a JWT without checking its signature or expiration, so anyone can \
                                    forge one: verify it with jsonwebtoken::decode and Validation";
const TOKEN_ENDLESS_MSG: &str = "this JWT has no expiration claim (exp), so a stolen token works forever: \
                                 add an exp timestamp field to the claims";

pub const TOKEN_CHECK: Rule = Rule {
    name: "token-check",
    says: "decoding a JWT without verifying it, or signing one with no expiration",
    check: check_token_check,
};

fn is_unverified_fn_name(name: &str) -> bool {
    let low = name.to_lowercase();
    ["insecure", "unsafe", "unverified", "without_verif"]
        .iter()
        .any(|word| low.contains(word))
}

fn struct_exp_map(source: &Source) -> HashMap<String, bool> {
    let mut map = HashMap::new();
    for item in &source.file.items {
        if let Item::Struct(st) = item
            && let syn::Fields::Named(fields) = &st.fields
        {
            let has_exp = fields
                .named
                .iter()
                .any(|f| f.ident.as_ref().is_some_and(|id| name_of(id) == "exp"));
            map.insert(name_of(&st.ident), has_exp);
        }
    }
    map
}

fn is_jwt_decode_path(path: &str) -> bool {
    path == "jsonwebtoken::decode"
}

fn is_jwt_insecure_decode_path(path: &str) -> bool {
    matches!(
        path.rsplit("::").next(),
        Some("insecure_decode" | "insecure_decode_with_validation")
    )
}

fn is_jwt_encode_path(path: &str) -> bool {
    path == "jsonwebtoken::encode"
}

struct VerifiedTokenFinder<'a> {
    imports: &'a HashMap<String, String>,
    verified: HashSet<String>,
    endless_vars: HashSet<String>,
}

impl Visit<'_> for VerifiedTokenFinder<'_> {
    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        let Some(init) = &node.init else { return };
        let Some(name) = pattern_name(&node.pat) else {
            return;
        };
        if claims_missing_exp(&init.expr, &self.endless_vars) {
            self.endless_vars.insert(name);
        } else {
            self.endless_vars.remove(&name);
        }
    }

    fn visit_expr_call(&mut self, node: &ExprCall) {
        visit::visit_expr_call(self, node);
        if let Expr::Path(path) = &*node.func
            && is_jwt_decode_path(&full_path(&path.path, self.imports))
            && let Some(tok) = node.args.first().and_then(last_name)
        {
            self.verified.insert(tok);
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn claims_missing_exp(expr: &Expr, endless_vars: &HashSet<String>) -> bool {
    match unwrap_refs(expr) {
        Expr::Struct(st) => {
            st.rest.is_none()
                && !st
                    .fields
                    .iter()
                    .any(|f| member_name(&f.member).as_deref() == Some("exp"))
        }
        Expr::Macro(mac) => macros::json(&mac.mac).is_some_and(|entries| {
            !entries
                .iter()
                .any(|entry| entry.keys.first().map(String::as_str) == Some("exp"))
        }),
        Expr::Path(path) => path
            .path
            .get_ident()
            .is_some_and(|id| endless_vars.contains(&name_of(id))),
        _ => false,
    }
}

struct TokenCheckVisitor<'a> {
    imports: &'a HashMap<String, String>,
    says_unverified: bool,
    verified_tokens: &'a HashSet<String>,
    endless_vars: &'a HashSet<String>,
    reports: Vec<Report>,
}

impl Visit<'_> for TokenCheckVisitor<'_> {
    fn visit_expr_call(&mut self, node: &ExprCall) {
        visit::visit_expr_call(self, node);
        let Expr::Path(path) = &*node.func else {
            return;
        };
        let full = full_path(&path.path, self.imports);
        if is_jwt_insecure_decode_path(&full) {
            let tok = node.args.first().and_then(last_name);
            let verified_later = tok
                .as_ref()
                .is_some_and(|name| self.verified_tokens.contains(name));
            if !self.says_unverified && !verified_later {
                self.reports
                    .push(Report::at(node.span(), TOKEN_UNVERIFIED_MSG));
            }
        } else if is_jwt_encode_path(&full)
            && let Some(claims) = node.args.get(1)
            && claims_missing_exp(claims, self.endless_vars)
        {
            self.reports
                .push(Report::at(node.span(), TOKEN_ENDLESS_MSG));
        }
    }

    fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
        visit::visit_expr_method_call(self, node);
        if name_of(&node.method) == "insecure_disable_signature_validation" {
            self.reports
                .push(Report::at(node.span(), TOKEN_UNVERIFIED_MSG));
        }
    }

    fn visit_expr_assign(&mut self, node: &ExprAssign) {
        visit::visit_expr_assign(self, node);
        if let Expr::Field(field) = unwrap_refs(&node.left)
            && matches!(
                member_name(&field.member).as_deref(),
                Some("validate_exp" | "validate_aud")
            )
            && matches!(
                unwrap_refs(&node.right),
                Expr::Lit(syn::ExprLit {
                    lit: Lit::Bool(b),
                    ..
                }) if !b.value
            )
        {
            self.reports
                .push(Report::at(node.span(), TOKEN_UNVERIFIED_MSG));
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn check_token_check(source: &Source) -> Vec<Report> {
    if ![
        "jsonwebtoken",
        "insecure_decode",
        "insecure_disable_signature_validation",
        "validate_exp",
        "validate_aud",
    ]
    .iter()
    .any(|hint| source.text.contains(hint))
    {
        return Vec::new();
    }
    let exp_structs = struct_exp_map(source);
    let mut reports = Vec::new();
    for func in non_test_functions(source) {
        let mut finder = VerifiedTokenFinder {
            imports: &source.imports,
            verified: HashSet::new(),
            endless_vars: HashSet::new(),
        };
        for input in &func.signature.inputs {
            if let FnArg::Typed(pat_ty) = input
                && let Some(ty) = type_last_ident(&pat_ty.ty)
                && exp_structs.get(&ty) == Some(&false)
                && let Some(name) = pattern_name(&pat_ty.pat)
            {
                finder.endless_vars.insert(name);
            }
        }
        finder.visit_block(func.body);
        let mut visitor = TokenCheckVisitor {
            imports: &source.imports,
            says_unverified: is_unverified_fn_name(&func.name),
            verified_tokens: &finder.verified,
            endless_vars: &finder.endless_vars,
            reports: Vec::new(),
        };
        visitor.visit_block(func.body);
        reports.extend(visitor.reports);
    }
    reports
}

// --- Rule 8: fail-open ---

const FAIL_OPEN_MSG: &str = "this security check fails open on an error, letting the caller through when \
                             verification breaks: return false or reject the request";

pub const FAIL_OPEN: Rule = Rule {
    name: "fail-open",
    says: "an auth, rate-limit or signature check that fails open on an error",
    check: check_fail_open,
};

const SECURITY_FN_WORDS: &[&str] = &[
    "access",
    "admin",
    "allow",
    "allowed",
    "allows",
    "auth",
    "authenticate",
    "authenticated",
    "authorize",
    "authorized",
    "permission",
    "permissions",
    "permit",
    "permitted",
    "signature",
    "trusted",
    "validate",
    "verified",
    "verify",
];
const NEGATED_FN_WORDS: &[&str] = &[
    "blocked",
    "denied",
    "deny",
    "disabled",
    "expired",
    "forbidden",
    "invalid",
    "locked",
    "missing",
    "needs",
    "not",
    "refused",
    "rejected",
    "revoked",
    "unauthenticated",
    "unauthorized",
    "untrusted",
];

fn is_security_fn_name(name: &str) -> bool {
    let parts = words(name);
    if parts.iter().any(|w| has_word(NEGATED_FN_WORDS, w)) {
        return false;
    }
    parts.iter().any(|w| has_word(SECURITY_FN_WORDS, w))
        || (matches!(
            parts.first().map(String::as_str),
            Some("require" | "enforce" | "ensure" | "check")
        ) && parts.iter().any(|w| {
            matches!(
                w.as_str(),
                "rate" | "limit" | "token" | "session" | "role" | "member"
            )
        }))
}

fn expr_is_security_call(expr: &Expr) -> bool {
    match unwrap_refs(expr) {
        Expr::Call(call) => call_last_ident(&call.func).is_some_and(|name| {
            name.starts_with("verify_")
                || name.starts_with("check_")
                || name.starts_with("validate_")
                || name.starts_with("authorize_")
                || name.starts_with("authenticate_")
                || matches!(name.as_str(), "verify" | "decode")
        }),
        Expr::MethodCall(call) => {
            let method = name_of(&call.method);
            method.starts_with("verify_")
                || method.starts_with("check_")
                || method.starts_with("validate_")
                || method == "verify"
                || expr_is_security_call(&call.receiver)
        }
        Expr::Await(node) => expr_is_security_call(&node.base),
        _ => false,
    }
}

fn is_bool_true(expr: &Expr) -> bool {
    match unwrap_refs(expr) {
        Expr::Lit(syn::ExprLit {
            lit: Lit::Bool(b), ..
        }) => b.value,
        Expr::Return(ExprReturn {
            expr: Some(inner), ..
        }) => is_bool_true(inner),
        Expr::Call(call)
            if call_last_ident(&call.func).as_deref() == Some("Ok") && call.args.len() == 1 =>
        {
            is_bool_true(&call.args[0])
        }
        Expr::Closure(closure) => is_bool_true(&closure.body),
        Expr::Block(block) => block_returns_true(&block.block).is_some(),
        _ => false,
    }
}

fn block_returns_true(block: &Block) -> Option<Span> {
    for stmt in &block.stmts {
        match stmt {
            Stmt::Expr(expr, _) if is_bool_true(expr) => return Some(expr.span()),
            _ => {}
        }
    }
    None
}

fn block_diverges(block: &Block) -> bool {
    block.stmts.iter().any(|stmt| match stmt {
        Stmt::Expr(Expr::Return(_) | Expr::Break(_) | Expr::Continue(_) | Expr::Try(_), _) => true,
        Stmt::Macro(m) => matches!(
            macros::name(&m.mac).as_str(),
            "panic" | "bail" | "unreachable" | "return"
        ),
        _ => false,
    })
}

fn is_err_pat(pat: &Pat) -> bool {
    match pat {
        Pat::TupleStruct(ts) => ts
            .path
            .segments
            .last()
            .is_some_and(|seg| name_of(&seg.ident) == "Err"),
        _ => false,
    }
}

struct FailOpenVisitor {
    in_security_fn: bool,
    reports: Vec<Report>,
}

impl Visit<'_> for FailOpenVisitor {
    fn visit_block(&mut self, block: &Block) {
        for (idx, stmt) in block.stmts.iter().enumerate() {
            let has_after = idx + 1 < block.stmts.len();
            if let Stmt::Expr(Expr::If(if_expr), _) = stmt
                && let Expr::Let(expr_let) = unwrap_refs(&if_expr.cond)
                && is_err_pat(&expr_let.pat)
            {
                let sec_check = self.in_security_fn || expr_is_security_call(&expr_let.expr);
                if sec_check {
                    if let Some(span) = block_returns_true(&if_expr.then_branch) {
                        self.reports.push(Report::at(span, FAIL_OPEN_MSG));
                    } else if has_after && !block_diverges(&if_expr.then_branch) {
                        self.reports.push(Report::at(if_expr.span(), FAIL_OPEN_MSG));
                    }
                }
            }
            visit::visit_stmt(self, stmt);
        }
    }

    fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
        visit::visit_expr_method_call(self, node);
        let method = name_of(&node.method);
        let is_fallback_true = match method.as_str() {
            "unwrap_or" | "unwrap_or_else" | "map_or" | "map_or_else" => {
                node.args.first().is_some_and(is_bool_true)
            }
            _ => false,
        };
        if is_fallback_true && (self.in_security_fn || expr_is_security_call(&node.receiver)) {
            self.reports.push(Report::at(node.span(), FAIL_OPEN_MSG));
        }
    }

    fn visit_expr_match(&mut self, node: &ExprMatch) {
        visit::visit_expr_match(self, node);
        let sec_check = self.in_security_fn || expr_is_security_call(&node.expr);
        if !sec_check {
            return;
        }
        for arm in &node.arms {
            if is_err_pat(&arm.pat) && is_bool_true(&arm.body) {
                self.reports
                    .push(Report::at(arm.body.span(), FAIL_OPEN_MSG));
            }
        }
    }

    fn visit_expr_if(&mut self, node: &ExprIf) {
        visit::visit_expr_if(self, node);
        if self.in_security_fn
            && let Expr::MethodCall(call) = unwrap_refs(&node.cond)
            && name_of(&call.method) == "is_err"
            && let Some(span) = block_returns_true(&node.then_branch)
        {
            self.reports.push(Report::at(span, FAIL_OPEN_MSG));
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

fn check_fail_open(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    for func in non_test_functions(source) {
        if words(&func.name)
            .iter()
            .any(|w| has_word(NEGATED_FN_WORDS, w))
        {
            continue;
        }
        let mut visitor = FailOpenVisitor {
            in_security_fn: is_security_fn_name(&func.name),
            reports: Vec::new(),
        };
        visitor.visit_block(func.body);
        reports.extend(visitor.reports);
    }
    reports
}
