//! The rules about secrets, tokens, cryptography and logs.
//!
//! Each reads one file without its types, so a rule reports only what the file itself shows: a function that
//! answers with a bool, a name that holds a secret, or a call of a known library.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use proc_macro2::{Span, TokenStream, TokenTree};
use quote::ToTokens;
use syn::parse::{ParseStream, Parser as _};
use syn::spanned::Spanned as _;
use syn::visit::{self, Visit};
use syn::{
    Attribute, BinOp, Block, Expr, ExprCall, ExprMethodCall, Fields, FnArg, Item, Lit, Local,
    Macro, Pat, ReturnType, Stmt, Token, Type, UnOp,
};

use crate::macros;
use crate::names::{
    self, ends_in, is_hash_of, is_password, is_password_hash, is_picked_hash, is_secret, words,
};
use crate::scope::{
    Function, branches, full_path, functions, last_name, literal_text, member_name, name_of,
    pattern_name,
};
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

type Names = HashSet<String>;
type Imports = HashMap<String, String>;

// --- Names ---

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
/// Last words that say which secret is meant.
const LABELS: &[&str] = &["name", "type", "kind", "id"];
/// Last words of a key whose value is a place: `APP_SOCKET_PATH`.
const PLACES: &[&str] = &["dir", "file", "path", "url"];
/// What holds the settings of a program.
const OWNERS: &[&str] = &[
    "args", "cfg", "cli", "conf", "config", "env", "options", "opts", "settings",
];
/// Names that a secret shares with a part of a language.
const WORDS: &[&str] = &["signature", "token"];
const PROOFS: &[&str] = &["accesskey", "authheader", "hmac", "hmackey", "signature"];
/// Words before "token" for one that opens nothing.
#[rustfmt::skip]
const OPENS_NOTHING: &[&str] = &[
    "page", "next", "prev", "previous", "continuation", "cursor", "sync", "resume", "scroll", "cancel", "cancellation",
    "abort", "ast", "lex", "lexer", "syntax", "design", "color", "theme", "css", "prompt", "completion", "idempotency",
    "first", "last", "stop", "max", "per", "cur", "known", "special", "suppress", "wildcard", "open", "close", "pad", "bos", "eos",
];
const PASSWORD_WORDS: &[&str] = &["password", "passwd", "passphrase", "pwd", "pw"];
const PASSWORD_FORMS: &[&str] = &[
    "bytes", "input", "plain", "raw", "str", "string", "text", "value",
];
const PROGRAM_PASSWORDS: &[&str] = &[
    "database", "db", "dsn", "mysql", "pg", "postgres", "proxy", "redis", "service", "smtp",
];
const DONE: &[&str] = &["encrypted", "hashed", "masked", "redacted"];
/// First words of a function, and of no value: `remove_password`.
const DOES: &[&str] = &[
    "add", "build", "change", "create", "delete", "disable", "enable", "generate", "get", "make",
    "parse", "remove", "set", "update",
];
const ERRORS: &[&str] = &["error", "errors", "message", "messages", "msg"];

fn has(listed: &[&str], word: &str) -> bool {
    listed.contains(&word)
}

fn has_any(words: &[String], listed: &[&str]) -> bool {
    words.iter().any(|word| has(listed, word))
}

fn strip_number(name: &str) -> &str {
    let base = name.trim_end_matches(|letter: char| letter.is_ascii_digit());
    if base.len() == name.len() {
        name
    } else {
        base.trim_end_matches('_')
    }
}

fn is_yes_or_no(words: &[String]) -> bool {
    has(&["has", "is"], &words[0])
}

/// The last word, and the last two written as one.
fn endings(words: &[String]) -> (&str, String) {
    let last = words.len() - 1;
    (&words[last], words[last.saturating_sub(1)..].concat())
}

/// What signs someone in: `otp`, and each word of `SIGN_IN` before `code`. A `pin` alone is as likely a leg of a chip,
/// and a `security_code` that of a stock.
#[rustfmt::skip]
const CODES: &[&str] = &[
    "otp", "hotp", "totp", "passcode", "access pin", "account pin", "card pin", "login pin", "member pin", "user pin",
];
#[rustfmt::skip]
const SIGN_IN: &[&str] = &[
    "otp", "hotp", "totp", "auth", "backup", "email", "login", "mfa", "one time", "pin", "recovery", "reset", "sms",
    "tfa", "two factor", "verification",
];

fn is_login_code(name: &str) -> bool {
    !name.starts_with(char::is_uppercase) && is_code(&core(name))
}

fn is_code(name: &str) -> bool {
    let words = words(name);
    if is_yes_or_no(&words) {
        return false;
    }
    let text = format!(" {}", words.join(" "));
    let ends_in =
        |all: &[&str], text: &str| all.iter().any(|one| text.ends_with(&format!(" {one}")));
    ends_in(CODES, &text)
        || text
            .strip_suffix(" code")
            .is_some_and(|kind| ends_in(SIGN_IN, kind))
}

fn is_key_pem(name: &str) -> bool {
    let words = words(name);
    words.len() > 1 && words.ends_with(&["pem".to_owned()]) && !has_any(&words, OPEN_PEMS)
}

/// A name without the form of its secret, and without where that is from.
fn core(name: &str) -> String {
    names::core(name, |name| {
        let words = words(name);
        let (last, last_two) = endings(&words);
        is_secret(name)
            || is_code(name)
            || is_secret_hash(name)
            || is_key_pem(name)
            || has(PROOFS, last)
            || has(PROOFS, &last_two)
    })
}

fn is_secret_hash(name: &str) -> bool {
    is_picked_hash(name) || is_hash_of(name, &["signature", "hmac"])
}

fn is_logged_secret(name: &str) -> bool {
    let base = core(name);
    is_secret(&base) || is_picked_hash(&base) || is_login_code(name) || is_key_pem(&base)
}

fn is_compared_secret(name: &str) -> bool {
    let base = core(name);
    let words = words(&base);
    let (last, last_two) = endings(&words);
    let is_long = words.len() > 1;
    if is_yes_or_no(&words)
        || is_long && has(DOES, &words[0])
        || is_long && last == "token" && has(OPENS_NOTHING, &words[words.len() - 2])
    {
        return false;
    }
    if has(PROOFS, last) || has(PROOFS, &last_two) {
        return words[0] != "verify";
    }
    is_secret(&base) || is_login_code(name) || is_secret_hash(&base)
}

/// Whether a person typed what has this name: `password_input` does, and `db_password` is the program's own.
fn is_typed_password(name: &str) -> bool {
    let mut words = words(name);
    if is_yes_or_no(&words) || has_any(&words, DONE) || has_any(&words, PROGRAM_PASSWORDS) {
        return false;
    }
    while words.len() > 1 && has(PASSWORD_FORMS, &words[words.len() - 1]) {
        words.pop();
    }
    has(&["pwd", "pw", "pin", "passcode"], &words[words.len() - 1]) || is_password(&words.join("_"))
}

/// `API_KEY`, the name of a constant.
fn is_constant(name: &str) -> bool {
    name.contains(char::is_uppercase) && !name.contains(char::is_lowercase)
}

// --- Values ---

/// Methods that give back what they are called on, in another form.
#[rustfmt::skip]
const SAME_TEXT: &[&str] = &[
    "as_bytes", "as_deref", "as_mut", "as_ref", "as_slice", "as_str", "as_string", "borrow", "clone", "cloned", "copied",
    "deref", "expect", "expose_secret", "into", "into_bytes", "into_owned", "into_string", "ok", "ok_or", "ok_or_else",
    "to_ascii_lowercase", "to_ascii_uppercase", "to_lowercase", "to_owned", "to_str", "to_string", "to_uppercase",
    "to_vec", "trim", "trim_end", "trim_start", "unwrap", "unwrap_or", "unwrap_or_default", "unwrap_or_else",
];
/// Functions that give back what they get: `Some(token)`, `String::from(token)`.
const COPIES: &[&str] = &["Some", "Ok", "from", "from_utf8", "from_utf8_lossy"];

/// What stands inside `&`, `*`, `(...)`, `?` and `.await`.
fn bare(mut expr: &Expr) -> &Expr {
    loop {
        expr = match expr {
            Expr::Reference(node) => &node.expr,
            Expr::Paren(node) => &node.expr,
            Expr::Group(node) => &node.expr,
            Expr::Try(node) => &node.expr,
            Expr::Await(node) => &node.base,
            Expr::Cast(node) => &node.expr,
            Expr::Unary(node) if matches!(node.op, UnOp::Deref(_)) => &node.expr,
            _ => return expr,
        }
    }
}

/// What a value was before it changed its form: `token` for `Some(token.trim().to_owned())`.
fn plain(mut expr: &Expr) -> &Expr {
    loop {
        expr = match bare(expr) {
            Expr::MethodCall(call) if keeps_text(call) => &call.receiver,
            Expr::Call(call) if call.args.len() == 1 && has(COPIES, &called(call)) => &call.args[0],
            other => return other,
        }
    }
}

fn keeps_text(call: &ExprMethodCall) -> bool {
    let name = name_of(&call.method);
    // `.and_then(|value| value.to_str().ok())` and `.map(String::as_str)`
    has(SAME_TEXT, &name)
        || has(&["and_then", "map"], &name)
            && call.args.first().is_some_and(|with| match with {
                Expr::Path(path) => path
                    .path
                    .segments
                    .last()
                    .is_some_and(|last| has(SAME_TEXT, &name_of(&last.ident))),
                Expr::Closure(closure) => {
                    let given = closure.inputs.first().and_then(pattern_name);
                    given.is_some() && given == variable(plain(&closure.body))
                }
                _ => false,
            })
}

/// The last name of what is called: `digest` for `Sha256::digest(...)`.
fn called(call: &ExprCall) -> String {
    match bare(&call.func) {
        Expr::Path(_) => last_name(bare(&call.func)).unwrap_or_default(),
        _ => String::new(),
    }
}

/// The full path of what is called, and an empty one for `(self.make)()`.
fn called_path(call: &ExprCall, imports: &Imports) -> String {
    match bare(&call.func) {
        Expr::Path(node) => full_path(&node.path, imports),
        _ => String::new(),
    }
}

/// The name of a variable, and none for a path or a field.
fn variable(expr: &Expr) -> Option<String> {
    match bare(expr) {
        Expr::Path(node) => node.path.get_ident().map(name_of),
        _ => None,
    }
}

fn is_literal(expr: &Expr) -> bool {
    matches!(bare(expr), Expr::Lit(_))
}

fn is_bool(expr: &Expr, answer: bool) -> bool {
    matches!(bare(expr), Expr::Lit(node) if matches!(&node.lit, Lit::Bool(one) if one.value == answer))
}

/// The name of what a value holds: `API_KEY` for `env::var("API_KEY")?`, `token` for `form.get("token")`, and
/// `api_key` for `config.api_key()`.
fn held_name(expr: &Expr, imports: &Imports) -> Option<String> {
    match plain(expr) {
        Expr::Call(call) => {
            let path = called_path(call, imports);
            (path.ends_with("env::var") || path.ends_with("env::var_os"))
                .then(|| call.args.first().and_then(literal_text))?
        }
        Expr::MethodCall(call) if call.args.is_empty() => Some(name_of(&call.method)),
        Expr::MethodCall(call) => {
            let owner = words(&last_name(bare(&call.receiver)).unwrap_or_default());
            let asks = has(
                &["get", "remove", "header", "query"],
                &name_of(&call.method),
            );
            if asks && !has_any(&owner, ERRORS) {
                return call.args.first().and_then(literal_text);
            }
            None
        }
        Expr::Macro(node) if has(&["env", "option_env"], &macros::name(&node.mac)) => {
            macros::expressions(&node.mac)
                .first()
                .and_then(literal_text)
        }
        other => last_name(other),
    }
}

/// Whether a test holds for a part that a text is put together from: of `format!("{a}")`, `a + b`, `[a, b].concat()`.
fn any_part(expr: &Expr, test: &mut dyn FnMut(&Expr) -> bool) -> bool {
    match plain(expr) {
        Expr::Macro(node) if has(&["format", "format_args"], &macros::name(&node.mac)) => {
            macros::expressions(&node.mac).iter().any(test)
        }
        Expr::Binary(node) if matches!(node.op, BinOp::Add(_)) => {
            test(&node.left) || test(&node.right)
        }
        Expr::MethodCall(call) if has(&["concat", "join"], &name_of(&call.method)) => {
            matches!(bare(&call.receiver), Expr::Array(list) if list.elems.iter().any(test))
        }
        _ => false,
    }
}

/// Whether this is the whole environment.
fn is_environment(expr: &Expr, imports: &Imports) -> bool {
    match bare(expr) {
        Expr::Call(call) => {
            let path = called_path(call, imports);
            path.ends_with("env::vars") || path.ends_with("env::vars_os")
        }
        Expr::MethodCall(call) => is_environment(&call.receiver, imports),
        _ => false,
    }
}

/// Every name in a piece of code: `Vec` and `User` for `Vec<User>`.
pub(super) fn idents(tokens: TokenStream) -> Vec<String> {
    let mut found = Vec::new();
    for token in tokens {
        match token {
            TokenTree::Ident(name) => found.push(name_of(&name)),
            TokenTree::Group(group) => found.extend(idents(group.stream())),
            _ => {}
        }
    }
    found
}

/// The outer name of a type: `Vec` for `&Vec<User>`.
fn type_name(kind: &Type) -> String {
    match kind {
        Type::Reference(node) => type_name(&node.elem),
        Type::Path(node) => node
            .path
            .segments
            .last()
            .map(|last| name_of(&last.ident))
            .unwrap_or_default(),
        _ => String::new(),
    }
}

/// The name and type of each parameter.
fn parameters<'a>(function: &Function<'a>) -> Vec<(String, &'a Type)> {
    function
        .signature
        .inputs
        .iter()
        .filter_map(|input| match input {
            FnArg::Typed(input) => Some((pattern_name(&input.pat)?, &*input.ty)),
            FnArg::Receiver(_) => None,
        })
        .collect()
}

/// Whether a file talks to the person who runs it, and to nobody else.
fn is_command(source: &Source) -> bool {
    let is_program = source
        .file
        .items
        .iter()
        .any(|item| matches!(item, Item::Fn(node) if node.sig.ident == "main"));
    (reads_arguments(source) || is_program) && !serves(source)
}

fn mentions(source: &Source, hints: &[&str]) -> bool {
    hints.iter().any(|hint| source.text.contains(hint))
}

/// Whether a person starts the program with arguments of their own.
pub(super) fn reads_arguments(source: &Source) -> bool {
    mentions(source, &["clap::", "argh::", "pico_args::", "env::args"])
}

/// Whether a file answers requests.
pub(super) fn serves(source: &Source) -> bool {
    let crates = [
        "actix_web",
        "axum",
        "hyper",
        "poem",
        "rocket",
        "salvo",
        "tonic",
        "tower",
        "warp",
    ];
    mentions(source, &crates)
}

/// The functions to check: a test makes up its secrets.
fn checked_functions(source: &Source) -> Vec<Function<'_>> {
    if source.is_test {
        return Vec::new();
    }
    let mut found = functions(&source.file);
    found.retain(|function| !function.is_test);
    found
}

/// One node of a function.
enum Node<'a> {
    Expr(&'a Expr),
    Local(&'a Local),
    Stmt(&'a Stmt),
}

/// Reads a function in the order that it runs: what is inside a node comes before the node. What stands in a macro
/// is read too, and an item in the function is not.
struct Walk<F>(F);

impl<F: FnMut(Node<'_>)> Visit<'_> for Walk<F> {
    fn visit_expr(&mut self, node: &Expr) {
        visit::visit_expr(self, node);
        (self.0)(Node::Expr(node));
    }

    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        (self.0)(Node::Local(node));
    }

    fn visit_macro(&mut self, node: &Macro) {
        for expr in macros::expressions(node) {
            self.visit_expr(&expr);
        }
    }

    fn visit_stmt(&mut self, node: &Stmt) {
        visit::visit_stmt(self, node);
        (self.0)(Node::Stmt(node));
    }

    fn visit_item(&mut self, _: &Item) {}
}

fn walk(block: &Block, on: impl FnMut(Node<'_>)) {
    Walk(on).visit_block(block);
}

fn walk_expr(expr: &Expr, on: impl FnMut(Node<'_>)) {
    Walk(on).visit_expr(expr);
}

/// The name and value of a `let` that gives one name.
fn binding(local: &Local) -> Option<(String, &Expr)> {
    Some((pattern_name(&local.pat)?, &local.init.as_ref()?.expr))
}

// --- check-answer ---

const CHECK_ANSWER_MESSAGE: &str = "nobody reads the answer of this check, so the code goes on when it fails: \
                                    branch on it, or return its answer";

pub const CHECK_ANSWER: Rule = Rule {
    name: "check-answer",
    says: "a verification or constant-time check whose answer nobody reads",
    check: check_answer,
};

const QUESTIONS: &[&str] = &[
    "is",
    "has",
    "can",
    "may",
    "allow",
    "allowed",
    "allows",
    "authorize",
    "authorized",
    "check",
    "valid",
    "validate",
    "verified",
    "verify",
];

/// Whether a call answers a question, as far as the file shows.
fn answers(expr: &Expr, functions: &[Function<'_>]) -> bool {
    let (name, is_own, takes_bool) = match bare(expr) {
        Expr::MethodCall(call) => {
            let name = name_of(&call.method);
            match name.as_str() {
                "ct_eq" => return true,
                "unwrap_u8" | "into" => return answers(&call.receiver, functions),
                // `verify(token).ok();` hides from the compiler that nobody reads the error.
                "ok" => return is_question(bare(&call.receiver)),
                _ => {}
            }
            let is_own = variable(&call.receiver).is_some_and(|owner| owner == "self");
            (name, is_own, call.args.iter().any(is_literal))
        }
        Expr::Call(call) => {
            let Expr::Path(path) = bare(&call.func) else {
                return false;
            };
            let segments: Vec<String> = path
                .path
                .segments
                .iter()
                .map(|one| name_of(&one.ident))
                .collect();
            let name = called(call);
            if name == "from" && segments[0] == "bool" {
                return call.args.iter().any(|arg| answers(arg, functions));
            }
            if name == "constant_time_eq" || name == "ct_eq" {
                return true;
            }
            (name, segments.len() == 1 || segments[0] == "Self", false)
        }
        _ => return false,
    };
    if !is_question_name(&name) {
        return false;
    }
    let mut known = functions
        .iter()
        .filter(|function| is_own && function.name == name)
        .peekable();
    if known.peek().is_some() {
        return known.all(|function| match &function.signature.output {
            ReturnType::Type(_, kind) => {
                has(&["bool", "Choice", "Option", "Result"], &type_name(kind))
            }
            ReturnType::Default => false,
        });
    }
    // A builder takes its answer: `user.is_admin(true)`.
    has(&["is", "has", "can"], &words(&name)[0]) && name.contains('_') && !takes_bool
}

fn is_question_name(name: &str) -> bool {
    has(QUESTIONS, &words(name)[0]) && !name.contains("_and_")
}

fn is_question(expr: &Expr) -> bool {
    match expr {
        Expr::MethodCall(call) => is_question_name(&name_of(&call.method)),
        Expr::Call(call) => is_question_name(&called(call)),
        _ => false,
    }
}

fn check_answer(source: &Source) -> Vec<Report> {
    let functions = checked_functions(source);
    let mut reports = Vec::new();
    for function in &functions {
        walk(function.body, |node| {
            if let Node::Stmt(Stmt::Expr(expr, Some(_))) = node
                && !matches!(expr, Expr::Try(_))
                && answers(expr, &functions)
            {
                reports.push(Report::at(expr.span(), CHECK_ANSWER_MESSAGE));
            }
        });
    }
    reports
}

// --- cipher-nonce ---

const CIPHER_NONCE_MESSAGE: &str = "reusing a fixed, zeroed or repeated nonce breaks authenticated encryption: \
                                    generate a fresh random nonce for every message";

pub const CIPHER_NONCE: Rule = Rule {
    name: "cipher-nonce",
    says: "a fixed, zeroed or repeated nonce passed to an AEAD cipher",
    check: check_cipher_nonce,
};

/// `Nonce::from_slice(&bytes)` holds the bytes.
const MAKES_NONCE: &[&str] = &[
    "from",
    "from_slice",
    "clone_from_slice",
    "try_from",
    "try_from_slice",
    "assume_unique_for_key",
    "try_assume_unique_for_key",
    "Some",
];
const READS_ONLY: &[&str] = &["len", "is_empty", "iter", "starts_with"];

/// The bytes that a nonce is made from: `bytes` for `Nonce::from_slice(&bytes[..12])`.
fn nonce_bytes(mut expr: &Expr) -> &Expr {
    loop {
        expr = match plain(expr) {
            Expr::Call(call) if call.args.len() == 1 && has(MAKES_NONCE, &called(call)) => {
                &call.args[0]
            }
            Expr::Index(node) if matches!(*node.index, Expr::Range(_)) => &node.expr,
            other => return other,
        }
    }
}

/// The nonce of a call that encrypts, by the number of its arguments: that of RSA has other ones, and a
/// `SealingKey` of `ring` counts its nonces itself.
fn nonce_of(call: &ExprMethodCall) -> Option<&Expr> {
    let takes = nonce_argument(&name_of(&call.method))?;
    call.args.first().filter(|_| call.args.len() == takes)
}

/// How many arguments a method takes that has a nonce as its first one.
fn nonce_argument(method: &str) -> Option<usize> {
    match method {
        "encrypt" => Some(2),
        "encrypt_in_place"
        | "encrypt_in_place_detached"
        | "encrypt_inout_detached"
        | "seal_in_place_append_tag"
        | "seal_in_place_separate_tag" => Some(3),
        _ => None,
    }
}

struct Nonces<'a> {
    imports: &'a Imports,
    fixed: Names,
    /// The cipher and the nonce of each message so far.
    used: HashSet<(String, String)>,
    reports: Vec<Report>,
}

impl Nonces<'_> {
    fn is_fixed(&self, expr: &Expr) -> bool {
        match nonce_bytes(expr) {
            Expr::Lit(node) => {
                // `"fixed".as_bytes()`, but not the name in `vault.encrypt("orders", data)`.
                matches!(node.lit, Lit::ByteStr(_)) || !is_literal(expr)
            }
            Expr::Repeat(node) => is_literal(&node.expr),
            Expr::Array(node) => node.elems.iter().all(is_literal),
            Expr::Macro(node) => match macros::name(&node.mac).as_str() {
                "hex" => true,
                "vec" => macros::expressions(&node.mac).iter().all(is_literal),
                _ => false,
            },
            Expr::Call(call) => call.args.is_empty() && called(call) == "default",
            Expr::Path(node) => {
                let name = node.path.segments.last().map(|last| name_of(&last.ident));
                name.is_some_and(|name| {
                    let is_named = ["nonce", "iv"]
                        .iter()
                        .any(|word| words(&name).iter().any(|one| one == word));
                    self.fixed.contains(&name) || is_constant(&name) && is_named
                })
            }
            _ => false,
        }
    }

    /// Forgets what a name held.
    fn change(&mut self, name: Option<String>) {
        if let Some(name) = name {
            self.fixed.remove(&name);
            self.used.retain(|(_, nonce)| *nonce != name);
        }
    }

    fn encrypts(&mut self, span: Span, cipher: String, nonce: &Expr) {
        let name = variable(nonce_bytes(nonce));
        let is_used = name.is_some_and(|name| !self.used.insert((cipher, name)));
        if self.is_fixed(nonce) || is_used {
            self.reports.push(Report::at(span, CIPHER_NONCE_MESSAGE));
        }
    }

    /// Reads branches of which only one runs.
    fn either<T>(&mut self, arms: impl Iterator<Item = T>, read: impl Fn(&mut Self, T) -> bool) {
        let before = self.used.clone();
        let mut after = before.clone();
        for arm in arms {
            self.used.clone_from(&before);
            if !read(self, arm) {
                after.extend(self.used.drain());
            }
        }
        self.used = after;
    }
}

/// Whether nothing after a block runs.
fn leaves(block: &Block) -> bool {
    block.stmts.last().is_some_and(|last| match last {
        Stmt::Expr(expr, _) => leaves_expr(expr),
        Stmt::Macro(node) => has(
            &[
                "bail",
                "err",
                "panic",
                "todo",
                "unimplemented",
                "unreachable",
            ],
            &macros::name(&node.mac),
        ),
        _ => false,
    })
}

fn leaves_expr(expr: &Expr) -> bool {
    match expr {
        Expr::Return(_) | Expr::Break(_) | Expr::Continue(_) => true,
        Expr::Call(call) => has(&["exit", "abort"], &called(call)),
        Expr::Block(node) => leaves(&node.block),
        Expr::Macro(node) => has(&["bail", "panic", "unreachable"], &macros::name(&node.mac)),
        _ => false,
    }
}

impl Visit<'_> for Nonces<'_> {
    fn visit_expr(&mut self, node: &Expr) {
        match node {
            Expr::If(node) => {
                self.visit_expr(&node.cond);
                let other = node.else_branch.as_ref().map(|(_, other)| &**other);
                self.either(
                    [Ok(&node.then_branch), Err(other)].into_iter(),
                    |nonces, arm| match arm {
                        Ok(block) => {
                            nonces.visit_block(block);
                            leaves(block)
                        }
                        Err(other) => other.is_some_and(|other| {
                            nonces.visit_expr(other);
                            leaves_expr(other)
                        }),
                    },
                );
                return;
            }
            Expr::Match(node) => {
                self.visit_expr(&node.expr);
                self.either(node.arms.iter(), |nonces, arm| {
                    nonces.visit_arm(arm);
                    leaves_expr(&arm.body)
                });
                return;
            }
            // The second round uses what the first one did.
            Expr::ForLoop(_) | Expr::While(_) | Expr::Loop(_) => visit::visit_expr(self, node),
            _ => {}
        }
        visit::visit_expr(self, node);
        match node {
            Expr::Reference(node) if node.mutability.is_some() => {
                self.change(variable(nonce_bytes(&node.expr)));
            }
            Expr::Assign(node) => {
                let is_fixed = self.is_fixed(&node.right);
                let name = variable(match bare(&node.left) {
                    Expr::Index(part) => &part.expr,
                    whole => whole,
                });
                self.change(name.clone());
                if is_fixed && let Some(name) = name.filter(|_| variable(&node.left).is_some()) {
                    self.fixed.insert(name);
                }
            }
            Expr::Binary(node) if !matches!(node.op, BinOp::Eq(_) | BinOp::Ne(_)) => {
                // `nonce[0] += 1`
                if let Expr::Index(part) = bare(&node.left) {
                    self.change(variable(&part.expr));
                }
            }
            Expr::MethodCall(call) => {
                let name = name_of(&call.method);
                if let Some(nonce) = nonce_of(call) {
                    let cipher = call.receiver.to_token_stream().to_string();
                    self.encrypts(call.span(), cipher, nonce);
                } else if !has(SAME_TEXT, &name) && !has(READS_ONLY, &name) {
                    // `nonce.copy_from_slice(...)`
                    self.change(variable(nonce_bytes(&call.receiver)));
                }
            }
            Expr::Call(call) => {
                let path = called_path(call, self.imports);
                let cipher = path.rsplit("::").nth(1).unwrap_or_default();
                let is_cipher = cipher.ends_with("Enc") || cipher.contains("ChaCha20");
                // `Aead::encrypt(&cipher, &nonce, text)`
                let is_method = cipher.starts_with(char::is_uppercase)
                    && nonce_argument(&called(call))
                        .is_some_and(|takes| call.args.len() == takes + 1);
                if is_method {
                    let cipher = bare(&call.args[0]).to_token_stream().to_string();
                    self.encrypts(call.span(), cipher, &call.args[1]);
                }
                let nonce = match called(call).as_str() {
                    "encrypt" | "encrypt_aead" if path.starts_with("openssl::symm::") => {
                        call.args.get(2)
                    }
                    "new" if is_cipher && call.args.len() == 2 => call.args.get(1),
                    _ => None,
                };
                if nonce.is_some_and(|nonce| self.is_fixed(nonce)) {
                    self.reports
                        .push(Report::at(call.span(), CIPHER_NONCE_MESSAGE));
                }
            }
            _ => {}
        }
    }

    fn visit_local(&mut self, node: &Local) {
        if let Some(init) = &node.init {
            self.visit_expr(&init.expr);
            if let Some((_, other)) = &init.diverge {
                self.visit_expr(other);
            }
        }
        self.visit_pat(&node.pat);
        if let Some((name, value)) = binding(node)
            && self.is_fixed(value)
        {
            self.fixed.insert(name);
        }
    }

    fn visit_pat_ident(&mut self, node: &syn::PatIdent) {
        self.change(Some(name_of(&node.ident)));
    }

    fn visit_macro(&mut self, node: &Macro) {
        for expr in macros::expressions(node) {
            self.visit_expr(&expr);
        }
    }

    fn visit_item(&mut self, _: &Item) {}
}

fn check_cipher_nonce(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    for function in checked_functions(source) {
        let mut nonces = Nonces {
            imports: &source.imports,
            fixed: Names::new(),
            used: HashSet::new(),
            reports: Vec::new(),
        };
        nonces.visit_block(function.body);
        reports.extend(nonces.reports);
    }
    let mut seen = HashSet::new();
    reports.retain(|report| seen.insert((report.line, report.column)));
    reports
}

// --- password-hash ---

const PASSWORD_HASH_MESSAGE: &str = "this hash is made to be fast, so a leaked table lets a GPU try billions of \
                                     passwords a second: use Argon2, scrypt, bcrypt or PBKDF2";

pub const PASSWORD_HASH: Rule = Rule {
    name: "password-hash",
    says: "hashing a password with a fast hash instead of Argon2, scrypt, bcrypt or PBKDF2",
    check: check_password_hash,
};

const FAST: &[&str] = &[
    "md4", "md5", "sha1", "sha2", "sha3", "sha5", "blake2", "blake3", "keccak",
];
const SLOW: &[&str] = &["argon2", "bcrypt", "scrypt", "pbkdf2", "hash_password"];
/// A login protocol that the other side has chosen.
const CHALLENGES: &[&str] = &["scramble", "nonce", "challenge"];

type Place = (usize, usize);

fn place(span: Span) -> Place {
    let start = span.start();
    (start.line, start.column)
}

fn is_fast_name(name: &str) -> bool {
    let name = name.to_lowercase();
    FAST.iter().any(|fast| name.starts_with(fast))
}

fn is_fast_path(path: &str) -> bool {
    path.split("::").any(is_fast_name)
}

/// Whether this makes a hasher: `Sha256::new()`, or a longer chain on one.
fn is_hasher(expr: &Expr, imports: &Imports) -> bool {
    match bare(expr) {
        Expr::Call(call) => is_fast_path(&called_path(call, imports)),
        Expr::MethodCall(call) => is_hasher(&call.receiver, imports),
        _ => false,
    }
}

fn names_slow_hash(tokens: &impl ToTokens) -> bool {
    let text = tokens.to_token_stream().to_string().to_lowercase();
    SLOW.iter().any(|slow| text.contains(slow))
}

/// What one function makes sums of, and where the sums go.
#[derive(Default)]
struct Sums {
    passwords: Names,
    hashers: Names,
    /// Each fast sum of a password, and the hasher that makes it.
    found: Vec<(Place, Option<String>, Report)>,
    /// Each name, with the names and the sums that its value is made from.
    made: Vec<(String, Names, HashSet<Place>)>,
    /// The sums that go into a slow hash, or that are made only to compare them.
    right: (Names, HashSet<Place>),
}

impl Sums {
    fn holds_password(&self, expr: &Expr, imports: &Imports) -> bool {
        held_name(expr, imports)
            .is_some_and(|name| self.passwords.contains(&name) || is_typed_password(&name))
            || any_part(expr, &mut |part| self.holds_password(part, imports))
    }

    fn call(&mut self, call: &ExprCall, imports: &Imports) {
        let path = called_path(call, imports);
        if names_slow_hash(&call.func) {
            call.args.iter().for_each(|arg| self.is_right(arg, imports));
            return;
        }
        // `digest(&SHA256, data)` and `hash(MessageDigest::sha256(), data)`
        let is_named_by_argument = has(&["digest", "hash"], &called(call))
            && call.args.first().is_some_and(|arg| match bare(arg) {
                Expr::Path(node) => is_fast_path(&full_path(&node.path, imports)),
                Expr::Call(kind) => is_fast_path(&called_path(kind, imports)),
                _ => false,
            });
        // `Digest::update(&mut hasher, data)`
        let hasher = call
            .args
            .first()
            .and_then(variable)
            .filter(|name| self.hashers.contains(name));
        if (is_fast_path(&path) || is_named_by_argument || hasher.is_some())
            && call
                .args
                .iter()
                .any(|arg| self.holds_password(arg, imports))
        {
            self.add(call.span(), hasher);
        }
    }

    fn method(&mut self, call: &ExprMethodCall, imports: &Imports) {
        let name = name_of(&call.method);
        if SLOW.iter().any(|slow| name.contains(slow)) || names_slow_hash(&call.receiver) {
            call.args.iter().for_each(|arg| self.is_right(arg, imports));
        } else if name == "ct_eq" {
            let other = call.args.first().unwrap_or(&call.receiver);
            if [&call.receiver, other]
                .iter()
                .all(|side| self.is_sum(side, imports))
            {
                self.is_right(&call.receiver, imports);
                self.is_right(other, imports);
            }
        } else if has(&["update", "chain_update", "chain"], &name) {
            let hasher = variable(&call.receiver).filter(|name| self.hashers.contains(name));
            if (hasher.is_some() || is_hasher(&call.receiver, imports))
                && call
                    .args
                    .iter()
                    .any(|arg| self.holds_password(arg, imports))
            {
                self.add(call.method.span(), hasher);
            }
        }
    }

    fn add(&mut self, span: Span, hasher: Option<String>) {
        let report = Report::at(span, PASSWORD_HASH_MESSAGE);
        self.found.push((place(span), hasher, report));
    }

    fn is_sum(&self, expr: &Expr, imports: &Imports) -> bool {
        is_hasher(expr, imports)
            || variable(plain(expr)).is_some_and(|name| {
                self.made
                    .iter()
                    .any(|(made, _, sums)| *made == name && !sums.is_empty())
            })
    }

    fn is_right(&mut self, expr: &Expr, imports: &Imports) {
        let (names, sums) = made_from(expr, imports);
        self.right.0.extend(names);
        self.right.1.extend(sums);
    }

    fn reports(mut self) -> Vec<Report> {
        // What goes into a value that is right, is right too.
        for (name, names, sums) in self.made.iter().rev() {
            if self.right.0.contains(name) {
                self.right.0.extend(names.iter().cloned());
                self.right.1.extend(sums);
            }
        }
        let (names, sums) = &self.right;
        self.found
            .into_iter()
            .filter(|(at, hasher, _)| {
                !sums.contains(at) && !hasher.as_ref().is_some_and(|name| names.contains(name))
            })
            .map(|(_, _, report)| report)
            .collect()
    }
}

/// The names in a value, and the places of the fast sums in it.
fn made_from(expr: &Expr, imports: &Imports) -> (Names, HashSet<Place>) {
    let mut sums = HashSet::new();
    walk_expr(expr, |node| match node {
        Node::Expr(Expr::Call(call)) if is_fast_path(&called_path(call, imports)) => {
            sums.insert(place(call.span()));
        }
        Node::Expr(Expr::MethodCall(call)) if is_hasher(&call.receiver, imports) => {
            sums.insert(place(call.method.span()));
        }
        _ => {}
    });
    (idents(expr.to_token_stream()).into_iter().collect(), sums)
}

fn says_pwned(name: &str) -> bool {
    name.to_lowercase().contains("pwned")
}

/// Whether code has the address of the service that knows leaked passwords in a text.
fn names_pwned_host(tokens: TokenStream) -> bool {
    tokens.into_iter().any(|token| match token {
        TokenTree::Literal(text) => {
            let text = text.to_string();
            text.contains("pwnedpasswords") || text.contains("haveibeenpwned")
        }
        TokenTree::Group(group) => names_pwned_host(group.stream()),
        _ => false,
    })
}

/// The functions that look a password up in Pwned Passwords, which asks for its SHA-1, and those that they call.
fn pwned_lookups(source: &Source, functions: &[Function<'_>]) -> Names {
    let in_client = source.file.items.iter().filter_map(|item| match item {
        Item::Impl(node) if says_pwned(&type_name(&node.self_ty)) => Some(&node.items),
        _ => None,
    });
    let mut found: Names = in_client
        .flatten()
        .filter_map(|item| match item {
            syn::ImplItem::Fn(node) => Some(name_of(&node.sig.ident)),
            _ => None,
        })
        .collect();
    for function in functions {
        if says_pwned(&function.name) || names_pwned_host(function.body.to_token_stream()) {
            found.insert(function.name.clone());
            found.extend(idents(function.body.to_token_stream()));
        }
    }
    found
}

fn check_password_hash(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    let stem = source.path.rsplit('/').next().unwrap_or_default();
    if says_pwned(stem) {
        return reports;
    }
    let functions = checked_functions(source);
    let lookups = pwned_lookups(source, &functions);
    for function in functions {
        let given = parameters(&function);
        let is_challenge = given
            .iter()
            .map(|(name, _)| name)
            .chain([&function.name])
            .any(|name| has_any(&words(name), CHALLENGES));
        if lookups.contains(&function.name) || is_challenge {
            continue;
        }
        let imports = &source.imports;
        let mut sums = Sums::default();
        walk(function.body, |node| match node {
            Node::Local(local) => {
                let Some((name, value)) = binding(local) else {
                    return;
                };
                if sums.holds_password(value, imports) {
                    sums.passwords.insert(name.clone());
                } else {
                    sums.passwords.remove(&name);
                }
                if is_hasher(value, imports) {
                    sums.hashers.insert(name.clone());
                }
                let (names, places) = made_from(value, imports);
                sums.made.push((name, names, places));
            }
            Node::Expr(Expr::Call(call)) => sums.call(call, imports),
            Node::Expr(Expr::MethodCall(call)) => sums.method(call, imports),
            // `Password::Md5 { .. } => ...` does what the server asks for.
            Node::Expr(Expr::Match(node)) => {
                for arm in &node.arms {
                    if let Pat::Struct(pattern) = &arm.pat
                        && let Some(last) = pattern.path.segments.last()
                        && is_fast_name(&name_of(&last.ident))
                    {
                        sums.is_right(&arm.body, imports);
                    }
                }
            }
            _ => {}
        });
        reports.extend(sums.reports());
    }
    reports
}

// --- safe-logs ---

const SAFE_LOGS_MESSAGE: &str = "this log line can write a secret, raw headers, a raw URL or a request body: \
                                 leave it out, or log only the safe fields you need";

pub const SAFE_LOGS: Rule = Rule {
    name: "safe-logs",
    says: "logging a secret, raw headers, a raw URL or a request body",
    check: check_safe_logs,
};

const MASKS: &[&str] = &["mask", "masked", "redact", "redacted"];
const HASHES: &[&str] = &["digest", "hash", "hashed", "sha256"];
const DESCRIBES: &[&str] = &["name", "type", "kind", "id", "len", "length", "count"];
const SECRET_HEADERS: &[&str] = &[
    "authorization",
    "proxy-authorization",
    "cookie",
    "set-cookie",
    "x-api-key",
    "x-auth-token",
    "x-csrf-token",
    "x-session-token",
];
/// They print stars: `SecretString` of the `secrecy` crate.
const HIDES_ITSELF: &[&str] = &[
    "Redacted",
    "Secret",
    "SecretBox",
    "SecretSlice",
    "SecretString",
    "SecretVec",
];
#[rustfmt::skip]
const NUMBERS: &[&str] = &[
    "bool", "char", "u8", "u16", "u32", "u64", "u128", "usize", "i8", "i16", "i32", "i64", "i128", "isize", "f32", "f64",
];

/// Crates whose types carry a request.
const WEB: &[&str] = &[
    "actix_web",
    "axum",
    "axum_core",
    "axum_extra",
    "http",
    "hyper",
    "poem",
    "reqwest",
    "rocket",
    "salvo",
    "tonic",
    "warp",
];
/// Their `Debug` writes the URL and the headers.
const REQUESTS: &[&str] = &["HttpRequest", "Parts", "Request", "ServiceRequest"];
/// A piece of a secret that is no longer than this tells two of them apart, and opens nothing.
const SHORT: u64 = 8;

/// The name of a type that comes from a web framework: `Request` for `axum::extract::Request`.
fn web_type(kind: &Type, imports: &Imports) -> Option<String> {
    match kind {
        Type::Reference(node) => web_type(&node.elem, imports),
        Type::Path(node) => {
            let path = full_path(&node.path, imports);
            let is_web = has(WEB, path.split("::").next()?) && !path.contains("::response::");
            is_web.then(|| type_name(kind))
        }
        _ => None,
    }
}

fn small_number(expr: &Expr) -> Option<u64> {
    match bare(expr) {
        Expr::Lit(node) => match &node.lit {
            Lit::Int(number) => number.base10_parse().ok(),
            _ => None,
        },
        _ => None,
    }
}

/// Whether a range takes only a short piece: `..4`, `4..8`, `len - 4..` and `..text.len().min(4)`, but not `..`.
fn is_short(range: &syn::ExprRange) -> bool {
    let from_end = |start: &Expr| {
        matches!(bare(start), Expr::Binary(node) if matches!(node.op, BinOp::Sub(_))
            && small_number(&node.right).is_some_and(|size| size <= SHORT))
    };
    let start = match &range.start {
        Some(start) => match small_number(start) {
            Some(start) => start,
            None => return from_end(start),
        },
        None => 0,
    };
    let Some(end) = &range.end else { return false };
    let limit = match bare(end) {
        // `.min(4)`
        Expr::MethodCall(call) if call.method == "min" => call.args.first().and_then(small_number),
        // `..PREFIX_LENGTH`
        Expr::Path(_) if last_name(end).is_some_and(|name| is_constant(&name)) => return true,
        other => small_number(other),
    };
    limit.is_some_and(|limit| limit.saturating_sub(start) <= SHORT)
}

/// The header that a call names: `authorization` in `headers.get(header::AUTHORIZATION)`.
fn header_name(call: &ExprMethodCall) -> Option<String> {
    let name = match call.args.first()? {
        Expr::Path(node) => name_of(&node.path.segments.last()?.ident).replace('_', "-"),
        other => literal_text(bare(other))?,
    };
    Some(name.to_lowercase())
}

/// Whether this is one header that lets someone in, or a cookie: `headers.get(AUTHORIZATION)`.
fn is_secret_header(expr: &Expr) -> bool {
    let Expr::MethodCall(call) = plain(expr) else {
        return false;
    };
    name_of(&call.method) == "get"
        && header_name(call).is_some_and(|name| has(SECRET_HEADERS, &name))
}

/// What the names of a function hold.
struct Logged<'a> {
    imports: &'a Imports,
    /// Requests by their type, and their addresses.
    requests: Names,
    urls: Names,
    headers: Names,
    bodies: Names,
    leaking: Names,
    /// A secret that hides itself, or only the name of one.
    safe: Names,
}

impl<'a> Logged<'a> {
    /// What the parameters of a function hold.
    fn new(function: &Function<'_>, imports: &'a Imports) -> Self {
        let mut logged = Self {
            imports,
            requests: Names::new(),
            urls: Names::new(),
            headers: Names::new(),
            bodies: Names::new(),
            leaking: Names::new(),
            safe: Names::new(),
        };
        let is_handler =
            function.signature.asyncness.is_some() && function.signature.receiver().is_none();
        for input in &function.signature.inputs {
            let FnArg::Typed(input) = input else { continue };
            let Some(name) = bound_name(&input.pat) else {
                continue;
            };
            let kind = type_name(&input.ty);
            let from_web = web_type(&input.ty, imports).unwrap_or_default();
            if kind == "HeaderMap" {
                logged.headers.insert(name);
            } else if has(HIDES_ITSELF, &kind) || has(NUMBERS, &kind) {
                logged.safe.insert(name);
            } else if has(REQUESTS, &from_web) {
                logged.requests.insert(name);
            } else if has(&["OriginalUri", "RawQuery"], &from_web)
                || from_web == "Uri" && is_handler
            {
                logged.urls.insert(name);
            }
        }
        logged
    }

    fn is_request(&self, expr: &Expr) -> bool {
        match bare(expr) {
            // `ctx.req`
            Expr::Field(node) => {
                member_name(&node.member).is_some_and(|name| has(&["req", "request"], &name))
            }
            other => variable(other).is_some_and(|name| {
                has(&["req", "request"], &name) || self.requests.contains(&name)
            }),
        }
    }

    /// Whether this is the URL of a request with its query.
    fn is_raw_url(&self, expr: &Expr) -> bool {
        match plain(expr) {
            Expr::MethodCall(call) => match name_of(&call.method).as_str() {
                "uri" => self.is_request(&call.receiver),
                "query" | "path_and_query" => self.is_raw_url(&call.receiver),
                _ => false,
            },
            // `parts.uri`
            Expr::Field(node) => {
                member_name(&node.member).is_some_and(|name| name == "uri")
                    && variable(&node.base).is_some_and(|name| self.requests.contains(&name))
            }
            other => variable(other).is_some_and(|name| self.urls.contains(&name)),
        }
    }

    fn is_headers(&self, expr: &Expr) -> bool {
        match plain(expr) {
            Expr::MethodCall(call) => match name_of(&call.method).as_str() {
                "headers" => self.is_request(&call.receiver),
                "iter" => self.is_headers(&call.receiver),
                _ => false,
            },
            // `parts.headers`
            Expr::Field(node) => {
                member_name(&node.member).is_some_and(|name| name == "headers")
                    && variable(&node.base).is_some_and(|name| self.requests.contains(&name))
            }
            other => variable(other).is_some_and(|name| self.headers.contains(&name)),
        }
    }

    fn is_body(&self, expr: &Expr) -> bool {
        match plain(expr) {
            Expr::MethodCall(call) => {
                has(&["body", "into_body"], &name_of(&call.method))
                    && self.is_request(&call.receiver)
            }
            Expr::Call(call) => {
                let reads = ["from_slice", "from_str", "from_reader", "to_bytes"];
                has(&reads, &called(call)) && call.args.iter().any(|arg| self.is_body(arg))
            }
            other => variable(other).is_some_and(|name| self.bodies.contains(&name)),
        }
    }

    /// Whether a value under the name of a secret gives nothing of it away.
    fn hides(&self, expr: &Expr, is_hash: bool) -> bool {
        let hiding = |name: &str| {
            let words = words(name);
            has_any(&words, MASKS) || !is_hash && has_any(&words, HASHES)
        };
        match bare(expr) {
            Expr::Lit(_) | Expr::Binary(_) | Expr::Unary(_) => true,
            Expr::Index(node) => matches!(&*node.index, Expr::Range(range) if is_short(range)),
            Expr::MethodCall(call) => {
                let name = name_of(&call.method);
                if name != "expose_secret" && keeps_text(call) {
                    return self.hides(&call.receiver, is_hash);
                }
                hiding(&name) || has(&["len", "is_empty"], &name) || name.starts_with("is_")
            }
            Expr::Call(call) => match call.args.first() {
                Some(arg) if has(COPIES, &called(call)) || self.is_field_value(call) => {
                    self.hides(arg, is_hash)
                }
                _ => hiding(&called(call)),
            },
            // A span declares the field, and has no value for it yet.
            Expr::Path(node) if full_path(&node.path, self.imports).ends_with("field::Empty") => {
                true
            }
            other => {
                variable(other).is_some_and(|name| self.safe.contains(&name))
                    || last_name(other).is_some_and(|name| has(DESCRIBES, endings(&words(&name)).0))
            }
        }
    }

    /// `tracing::field::debug(value)` writes the value, as `?value` does.
    fn is_field_value(&self, call: &ExprCall) -> bool {
        let path = called_path(call, self.imports);
        path.ends_with("field::debug") || path.ends_with("field::display")
    }

    fn leaks(&self, expr: &Expr) -> bool {
        if let Expr::Call(call) = bare(expr)
            && self.is_field_value(call)
        {
            return call.args.iter().any(|arg| self.leaks(arg));
        }
        if matches!(bare(expr), Expr::MethodCall(call) if call.method == "expose_secret")
            || self.is_headers(expr)
            || is_secret_header(expr)
            || self.is_raw_url(expr)
            || self.is_body(expr)
            || is_environment(expr, self.imports)
        {
            return true;
        }
        let inner = plain(expr);
        // The `Debug` of a request writes its URL and its headers.
        if variable(inner).is_some_and(|name| self.requests.contains(&name)) {
            return true;
        }
        if let Some(name) = variable(inner).filter(|name| self.leaking.contains(name)) {
            return !self.safe.contains(&name);
        }
        match inner {
            Expr::If(_) | Expr::Match(_) | Expr::Block(_) => {
                return branches(inner)
                    .into_iter()
                    .any(|one| !std::ptr::eq(one, inner) && self.leaks(one));
            }
            Expr::Tuple(node) => return node.elems.iter().any(|one| self.leaks(one)),
            Expr::Array(node) => return node.elems.iter().any(|one| self.leaks(one)),
            Expr::Macro(node) => {
                if let Some(entries) = macros::json(&node.mac) {
                    return entries.iter().any(|entry| {
                        self.entry_leaks(entry.keys.last().map(String::as_str), &entry.value)
                    });
                }
            }
            _ => {}
        }
        any_part(inner, &mut |part| self.leaks(part))
            || !self.hides(expr, false)
                && held_name(inner, self.imports).is_some_and(|name| is_logged_secret(&name))
    }

    /// Whether a value under a key does: `password = anything` does.
    fn entry_leaks(&self, key: Option<&str>, value: &Expr) -> bool {
        key.is_some_and(|key| {
            is_logged_secret(key) && !self.hides(value, is_picked_hash(&core(key)))
        }) || self.leaks(value)
    }

    fn format_leaks(&self, format: macros::Format) -> bool {
        let is_leak = format
            .values
            .iter()
            .any(|(name, value)| self.entry_leaks(name.as_deref(), value));
        is_leak
            || format
                .into_expressions()
                .iter()
                .any(|value| self.leaks(value))
    }

    fn bind(&mut self, name: &str, value: &Expr) {
        let is_request = variable(value).is_some_and(|name| self.requests.contains(&name));
        let is_url = self.is_raw_url(value);
        let is_headers = self.is_headers(value);
        let is_body = self.is_body(value);
        let is_leak = self.leaks(value);
        let is_safe = self.hides(value, false);
        for (names, holds) in [
            (&mut self.requests, is_request),
            (&mut self.urls, is_url),
            (&mut self.headers, is_headers),
            (&mut self.bodies, is_body),
            (&mut self.leaking, is_leak),
            (&mut self.safe, is_safe),
        ] {
            if holds {
                names.insert(name.to_owned());
            } else {
                names.remove(name);
            }
        }
    }

    /// Whether a macro logs a secret. What a program prints goes to the person who runs it.
    fn is_leak(&self, node: &Macro, is_command: bool) -> bool {
        if let Some(log) = macros::log(node) {
            return log
                .fields
                .iter()
                .any(|field| self.entry_leaks(Some(&field.name), &field.value))
                || log.message.is_some_and(|text| self.format_leaks(text));
        }
        if is_command {
            return false;
        }
        match macros::name(node).as_str() {
            "print" | "println" | "eprint" | "eprintln" => {
                macros::format(node).is_some_and(|text| self.format_leaks(text))
            }
            "dbg" => macros::expressions(node)
                .iter()
                .any(|value| self.leaks(value)),
            _ => false,
        }
    }
    /// Whether a macro logs at debug/trace level only (as opposed to info/warn/error/span/event).
    fn is_debug_only_log(node: &Macro) -> bool {
        matches!(macros::name(node).as_str(), "debug" | "trace")
    }
}

/// Whether an `if` condition explicitly and positively gates debug-only logging of tokens, secrets, or headers.
fn is_debug_log_guard(cond: &Expr) -> bool {
    const TARGETS: &[&str] = &[
        "token",
        "tokens",
        "secret",
        "secrets",
        "auth",
        "credential",
        "credentials",
        "header",
        "headers",
    ];
    const NEGATED: &[&str] = &[
        "disable", "disabled", "no", "not", "off", "skip", "suppress", "hide", "redact", "without",
    ];
    let is_positive_debug_name = |name: &str| {
        let parts = words(name);
        has_any(&parts, &["debug"]) && has_any(&parts, TARGETS) && !has_any(&parts, NEGATED)
    };
    match bare(cond) {
        Expr::Unary(u) if matches!(u.op, syn::UnOp::Not(_)) => false,
        Expr::Macro(node) => {
            macros::name(&node.mac) == "cfg" && node.mac.tokens.to_string() == "debug_assertions"
        }
        Expr::MethodCall(call) => is_positive_debug_name(&name_of(&call.method)),
        Expr::Binary(bin) if matches!(bin.op, BinOp::And(_)) => {
            is_debug_log_guard(&bin.left) || is_debug_log_guard(&bin.right)
        }
        Expr::Binary(bin) if matches!(bin.op, BinOp::Eq(_)) => {
            let is_true = |e: &Expr| matches!(bare(e), Expr::Lit(lit) if matches!(&lit.lit, syn::Lit::Bool(b) if b.value));
            (is_true(&bin.right) && is_debug_log_guard(&bin.left))
                || (is_true(&bin.left) && is_debug_log_guard(&bin.right))
        }
        Expr::Path(_) | Expr::Field(_) => {
            last_name(bare(cond)).is_some_and(|name| is_positive_debug_name(&name))
        }
        _ => false,
    }
}

const INSTRUMENT_MESSAGE: &str = "#[instrument] writes every argument on the span, and this one holds a secret, raw \
                                  headers or a raw URL: name it in skip(...), or use skip_all and list safe fields";

/// Every name that a pattern gives, as `#[instrument]` records them.
#[derive(Default)]
struct Given(Vec<syn::Ident>);

impl Visit<'_> for Given {
    fn visit_pat_ident(&mut self, node: &syn::PatIdent) {
        self.0.push(node.ident.clone());
    }
}

/// Reads what `#[tracing::instrument]` writes: its own fields, and each argument that it doesn't skip.
fn check_instrument(function: &Function<'_>, logged: &Logged<'_>) -> Vec<Report> {
    let mut reports = Vec::new();
    let Some(attr) = function
        .attrs
        .iter()
        .find(|attr| full_path(attr.path(), logged.imports) == "tracing::instrument")
    else {
        return reports;
    };
    let mut hidden = Names::new();
    let mut skips_all = false;
    if let syn::Meta::List(list) = &attr.meta {
        let mut last = String::new();
        for token in list.tokens.clone() {
            match token {
                TokenTree::Ident(name) => {
                    last = name_of(&name);
                    skips_all |= last == "skip_all";
                }
                TokenTree::Group(group) if last == "skip" => {
                    hidden.extend(idents(group.stream()));
                }
                TokenTree::Group(group) if last == "fields" => {
                    let fields = group.stream();
                    let log = macros::log(&syn::parse_quote!(info!(#fields)));
                    for field in log.into_iter().flat_map(|log| log.fields) {
                        // `fields(password)` only declares it, for a later `record`.
                        let is_empty = field.sigil.is_none()
                            && field.span.start() == field.value.span().start();
                        if !is_empty && logged.entry_leaks(Some(&field.name), &field.value) {
                            reports.push(Report::at(field.span, SAFE_LOGS_MESSAGE));
                        }
                        // A field takes the place of the argument with its name.
                        hidden.insert(field.name);
                    }
                }
                _ => {}
            }
        }
    }
    if skips_all {
        return reports;
    }
    for input in &function.signature.inputs {
        let FnArg::Typed(input) = input else { continue };
        let names = idents(input.ty.to_token_stream());
        let is_text = has_any(&names, &["String", "str", "u8"]) && !has_any(&names, HIDES_ITSELF);
        let from_web = web_type(&input.ty, logged.imports).unwrap_or_default();
        let holds_login = has(&["CookieJar", "TypedHeader"], &from_web)
            && has_any(&names, &["CookieJar", "Authorization"]);
        let mut given = Given::default();
        given.visit_pat(&input.pat);
        for name in given.0 {
            let text = name_of(&name);
            let leaks = holds_login
                || is_text && is_logged_secret(&text)
                || [&logged.requests, &logged.urls, &logged.headers]
                    .iter()
                    .any(|names| names.contains(&text));
            if leaks && !hidden.contains(&text) {
                reports.push(Report::at(name.span(), INSTRUMENT_MESSAGE));
            }
        }
    }
    reports
}

struct SafeLogWalk<'a> {
    logged: Logged<'a>,
    is_command: bool,
    in_debug_guard: bool,
    /// The header maps that lost `Authorization` or `Cookie`, with the one that they lost.
    without: Vec<(String, String)>,
    reports: Vec<Report>,
}

impl SafeLogWalk<'_> {
    /// Reads branches of which one runs, or none when they are not complete. A map lets nobody in once it lost its
    /// headers on each way.
    fn either<T>(
        &mut self,
        arms: impl Iterator<Item = T>,
        is_complete: bool,
        read: impl Fn(&mut Self, T) -> bool,
    ) {
        let now = |walk: &Self| {
            let logged = &walk.logged;
            (
                logged.headers.clone(),
                logged.leaking.clone(),
                walk.without.clone(),
            )
        };
        let before = now(self);
        let mut ends = if is_complete {
            Vec::new()
        } else {
            vec![before.clone()]
        };
        for arm in arms {
            (self.logged.headers, self.logged.leaking, self.without) = before.clone();
            if !read(self, arm) {
                ends.push(now(self));
            }
        }
        let mut ends = ends.into_iter();
        let (mut headers, mut leaking, mut without) = ends.next().unwrap_or(before);
        for end in ends {
            headers.extend(end.0);
            leaking.extend(end.1);
            without.retain(|one| end.2.contains(one));
        }
        (self.logged.headers, self.logged.leaking, self.without) = (headers, leaking, without);
    }
}

impl Visit<'_> for SafeLogWalk<'_> {
    fn visit_local(&mut self, node: &Local) {
        if let Some((name, value)) = binding(node) {
            self.logged.bind(&name, value);
        }
        visit::visit_local(self, node);
    }

    fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
        if name_of(&node.method) == "remove"
            && let (Some(map), Some(header)) = (variable(&node.receiver), header_name(node))
            && has(&["authorization", "cookie"], &header)
        {
            let other = self.without.iter().any(|(m, h)| *m == map && *h != header);
            if other && self.logged.headers.remove(&map) {
                self.logged.leaking.remove(&map);
            }
            self.without.push((map, header));
        }
        visit::visit_expr_method_call(self, node);
    }

    fn visit_expr_if(&mut self, node: &syn::ExprIf) {
        self.visit_expr(&node.cond);
        let was_debug = self.in_debug_guard;
        if is_debug_log_guard(&node.cond) {
            self.in_debug_guard = true;
        }
        let is_debug = self.in_debug_guard;
        let other = node.else_branch.as_ref().map(|(_, other)| &**other);
        let arms = [Some(Ok(&node.then_branch)), other.map(Err)];
        self.either(
            arms.into_iter().flatten(),
            other.is_some(),
            |walk, arm| match arm {
                Ok(block) => {
                    walk.in_debug_guard = is_debug;
                    walk.visit_block(block);
                    leaves(block)
                }
                Err(other) => {
                    walk.in_debug_guard = was_debug;
                    walk.visit_expr(other);
                    leaves_expr(other)
                }
            },
        );
        self.in_debug_guard = was_debug;
    }

    fn visit_expr_match(&mut self, node: &syn::ExprMatch) {
        self.visit_expr(&node.expr);
        self.either(node.arms.iter(), true, |walk, arm| {
            walk.visit_arm(arm);
            leaves_expr(&arm.body)
        });
    }

    fn visit_expr_while(&mut self, node: &syn::ExprWhile) {
        self.visit_expr(&node.cond);
        self.either(std::iter::once(&node.body), false, |walk, body| {
            walk.visit_block(body);
            false
        });
    }

    fn visit_expr_for_loop(&mut self, node: &syn::ExprForLoop) {
        self.visit_expr(&node.expr);
        self.either(std::iter::once(&node.body), false, |walk, body| {
            walk.visit_block(body);
            false
        });
    }

    fn visit_macro(&mut self, node: &Macro) {
        if !(self.in_debug_guard && Logged::is_debug_only_log(node))
            && self.logged.is_leak(node, self.is_command)
        {
            self.reports
                .push(Report::at(node.span(), SAFE_LOGS_MESSAGE));
        }
        for expr in macros::expressions(node) {
            self.visit_expr(&expr);
        }
    }

    fn visit_item(&mut self, _: &Item) {}
}

fn check_safe_logs(source: &Source) -> Vec<Report> {
    let is_command = is_command(source);
    let mut reports = Vec::new();
    for function in checked_functions(source) {
        // It asks the person at the terminal for something, so what it prints is for them.
        let at_terminal = idents(function.body.to_token_stream())
            .iter()
            .any(|name| has(&["rpassword", "stdin"], name));
        let logged = Logged::new(&function, &source.imports);
        reports.extend(check_instrument(&function, &logged));
        let mut walker = SafeLogWalk {
            logged,
            is_command: is_command || at_terminal,
            in_debug_guard: false,
            without: Vec::new(),
            reports: Vec::new(),
        };
        walker.visit_block(function.body);
        reports.extend(walker.reports);
    }
    reports
}

// --- secret-answer ---

const SECRET_ANSWER_MESSAGE: &str = "this HTTP response sends a secret or password hash to the caller: \
                                     leave it out, or return only the fields the caller needs";

pub const SECRET_ANSWER: Rule = Rule {
    name: "secret-answer",
    says: "sending a password, its hash or a bare secret in an HTTP response",
    check: check_secret_answer,
};

const FOR_THE_PAGE: &[&str] = &["csrf", "nosurf", "public", "publishable", "xsrf"];
/// JSON may give a named token or API key to its owner, and never one of these.
const NEVER_ANSWERED: &[&str] = &[
    "authorization",
    "cookie",
    "jwtsecret",
    "privatekey",
    "resettoken",
    "totpsecret",
];

fn is_never_answered(name: &str) -> bool {
    is_password(name) || is_secret_hash(name) || ends_in(name, NEVER_ANSWERED)
}

/// Whether `serde` leaves a field out of what it writes. `skip_serializing_if` writes it when it is there.
fn is_skipped(attrs: &[Attribute]) -> bool {
    attrs
        .iter()
        .filter(|attr| attr.path().is_ident("serde"))
        .flat_map(|attr| idents(attr.meta.to_token_stream()))
        .any(|word| has(&["skip", "skip_serializing", "serialize_with"], &word))
}

/// The structs of a file that hold what is never answered.
fn leaky_structs(source: &Source) -> Names {
    source
        .file
        .items
        .iter()
        .filter_map(|item| match item {
            Item::Struct(node) => Some(node),
            _ => None,
        })
        .filter(|node| {
            matches!(&node.fields, Fields::Named(fields) if fields.named.iter().any(|field| {
                let name = field.ident.as_ref().map(name_of);
                name.is_some_and(|name| is_never_answered(&name))
                    && !is_skipped(&field.attrs)
                    && !has(HIDES_ITSELF, &type_name(&field.ty))
                    && !has(NUMBERS, &type_name(&field.ty))
            }))
        })
        .map(|node| name_of(&node.ident))
        .collect()
}

/// Whether a value speaks about a secret: `{ "password": errors.message }`.
fn is_said(value: &Expr, name: Option<&str>) -> bool {
    name.is_some_and(|name| {
        name == "null" || name.starts_with("is_") || has_any(&words(name), ERRORS)
    }) || matches!(bare(value), Expr::Lit(_) | Expr::Binary(_) | Expr::Unary(_))
}

struct Answer<'a> {
    imports: &'a Imports,
    leaky: &'a Names,
    /// Whether the file says that a private key is encrypted: `org.private_key = data.encrypted_private_key`.
    is_key_locked: bool,
    /// The names that hold a leaky struct or a `json!` with a secret.
    held: Names,
}

impl Answer<'_> {
    /// Whether a value has something inside that leaks.
    fn holds_leak(&self, expr: &Expr) -> bool {
        match plain(expr) {
            Expr::Macro(node) => match macros::json(&node.mac) {
                Some(entries) => self.entries_leak(&entries),
                None => {
                    macros::name(&node.mac) == "vec"
                        && macros::expressions(&node.mac)
                            .iter()
                            .any(|one| self.json_leaks(one))
                }
            },
            Expr::Struct(node) => {
                let kind = node.path.segments.last();
                kind.is_some_and(|last| self.leaky.contains(&name_of(&last.ident)))
            }
            other => {
                is_environment(other, self.imports)
                    || variable(other).is_some_and(|name| self.held.contains(&name))
            }
        }
    }

    fn json_leaks(&self, expr: &Expr) -> bool {
        self.holds_leak(expr)
            || held_name(expr, self.imports).is_some_and(|name| is_never_answered(&name))
    }

    fn entries_leak(&self, entries: &[macros::Entry]) -> bool {
        let is_key = |entry: &macros::Entry, kind| {
            entry.keys.last().is_some_and(|key| ends_in(key, &[kind]))
        };
        // A new pair of keys goes to its owner, and `kdf` says that a password locks the key.
        let is_owned = self.is_key_locked
            || entries.iter().any(|entry| {
                is_key(entry, "publickey")
                    || entry.keys.last().is_some_and(|key| words(key)[0] == "kdf")
            });
        entries.iter().any(|entry| {
            if self.holds_leak(&entry.value) {
                return true;
            }
            let name = held_name(&entry.value, self.imports);
            let is_done = entry
                .keys
                .last()
                .is_some_and(|key| has_any(&words(key), DONE));
            !is_said(&entry.value, name.as_deref())
                && !is_done
                && !(is_owned && is_key(entry, "privatekey"))
                && entry
                    .keys
                    .last()
                    .into_iter()
                    .chain(&name)
                    .any(|name| is_never_answered(name))
        })
    }

    fn text_leaks(&self, expr: &Expr) -> bool {
        self.json_leaks(expr)
            || any_part(expr, &mut |part| self.text_leaks(part))
            || held_name(expr, self.imports).is_some_and(|name| {
                (is_secret(&name) || is_password_hash(&name))
                    && !has_any(&words(&name), FOR_THE_PAGE)
            })
    }

    fn call_leaks(&self, call: &ExprCall) -> bool {
        let Some(sent) = call.args.first() else {
            return false;
        };
        let path = called_path(call, self.imports);
        match called(call).as_str() {
            "Json" => self.json_leaks(sent),
            "json" => path == "warp::reply::json" && self.json_leaks(sent),
            "Html" => self.text_leaks(sent),
            "new" => path.ends_with("Response::new") && self.text_leaks(sent),
            _ => false,
        }
    }

    fn method_leaks(&self, call: &ExprMethodCall) -> bool {
        let Some(sent) = call.args.first().filter(|_| is_response(&call.receiver)) else {
            return false;
        };
        match name_of(&call.method).as_str() {
            "json" => self.json_leaks(sent),
            "body" => self.text_leaks(sent),
            _ => false,
        }
    }
}

/// Whether a chain builds a response, `HttpResponse::Ok()`, and not a request of `reqwest`.
fn is_response(expr: &Expr) -> bool {
    match bare(expr) {
        Expr::MethodCall(call) => is_response(&call.receiver),
        Expr::Call(call) => matches!(bare(&call.func), Expr::Path(node)
            if node.path.segments.iter().any(|one| name_of(&one.ident).ends_with("Response"))),
        _ => false,
    }
}

fn check_secret_answer(source: &Source) -> Vec<Report> {
    let leaky = leaky_structs(source);
    let holds_leaky = |kind: &Type| {
        idents(kind.to_token_stream())
            .iter()
            .any(|name| leaky.contains(name))
    };
    let mut reports = Vec::new();
    for function in checked_functions(source) {
        let mut answer = Answer {
            imports: &source.imports,
            leaky: &leaky,
            is_key_locked: source.text.contains("encrypted_private_key"),
            held: Names::new(),
        };
        let given = parameters(&function).into_iter();
        answer.held.extend(
            given
                .filter(|(_, kind)| holds_leaky(kind))
                .map(|(name, _)| name),
        );
        walk(function.body, |node| {
            let span = match node {
                Node::Local(local) => {
                    if let Some((name, value)) = binding(local) {
                        let is_typed = matches!(&local.pat, Pat::Type(pat) if holds_leaky(&pat.ty));
                        let is_made = matches!(plain(value), Expr::Macro(_) | Expr::Struct(_));
                        if is_typed || is_made && answer.json_leaks(value) {
                            answer.held.insert(name);
                        } else {
                            answer.held.remove(&name);
                        }
                    }
                    return;
                }
                Node::Expr(Expr::Call(call)) if answer.call_leaks(call) => call.span(),
                Node::Expr(Expr::MethodCall(call)) if answer.method_leaks(call) => call.span(),
                _ => return,
            };
            reports.push(Report::at(span, SECRET_ANSWER_MESSAGE));
        });
    }
    reports
}

// --- secret-compare ---

const SECRET_COMPARE_MESSAGE: &str = "compare secrets in constant time with subtle::ConstantTimeEq: \
                                      == and contains() stop at the first byte that differs, leaking timing information";

pub const SECRET_COMPARE: Rule = Rule {
    name: "secret-compare",
    says: "comparing a secret with ==, != or contains() instead of subtle::ConstantTimeEq",
    check: check_secret_compare,
};

/// They look up a hash, and not the text.
const SETS: &[&str] = &[
    "HashSet", "BTreeSet", "HashMap", "BTreeMap", "IndexMap", "IndexSet",
];
const CUTS_TEXT: &[&str] = &[
    "split",
    "rsplit",
    "splitn",
    "split_whitespace",
    "split_ascii_whitespace",
    "split_terminator",
    "lines",
    "tokenize",
    "chars",
];
/// They give the same items.
const ITERATES: &[&str] = &[
    "iter",
    "into_iter",
    "map",
    "filter",
    "filter_map",
    "collect",
    "skip",
    "take",
    "rev",
    "peekable",
];
/// What a value was before: `client_secret != existing.client_secret`.
const BEFORE: &[&str] = &["existing", "new", "old", "prev", "previous", "prior"];
const STORED: &[&str] = &[
    "row",
    "record",
    "stored",
    "current",
    "saved",
    "persisted",
    "last",
    "next",
    "cache",
    "cached",
];
const EXPECTED: &[&str] = &[
    "actual",
    "computed",
    "configured",
    "correct",
    "expected",
    "stored",
    "valid",
];
const SENT: &[&str] = &[
    "req", "request", "body", "query", "header", "headers", "params", "form",
];
const AGAIN: &[&str] = &[
    "again",
    "confirm",
    "confirmation",
    "confirmed",
    "repeat",
    "repeated",
    "retyped",
    "verify",
];
/// A text that is compared with one of these names is a credential, and not the token of a lexer.
const CREDENTIALS: &[&str] = &[
    "password",
    "passwd",
    "secret",
    "key",
    "authorization",
    "header",
    "bearer",
    "apikey",
];
const PLACEHOLDERS: &[&str] = &[
    "changeme",
    "change-me",
    "change_me",
    "default",
    "dummy",
    "example",
    "placeholder",
    "replace",
    "your",
    "xxx",
];

/// Whether nobody guesses: a form asked for a password twice, or both values are stored.
fn is_two_of_ours(left: &Expr, right: &Expr) -> bool {
    let (left, right) = (plain(left), plain(right));
    let (Some(one), Some(two)) = (last_name(left), last_name(right)) else {
        return false;
    };
    let (first, second) = (words(strip_number(&one)), words(strip_number(&two)));
    let either = |listed| has_any(&first, listed) || has_any(&second, listed);
    let has_password = either(PASSWORD_WORDS);
    if has_password && (one != two && first == second || either(AGAIN)) {
        return true;
    }
    if let (Expr::Field(left), Expr::Field(right)) = (left, right) {
        let owners = [&left.base, &right.base].map(|owner| owner.to_token_stream());
        if owners[0].to_string() == owners[1].to_string() {
            return owners[0].to_string() != "self" && !either(EXPECTED);
        }
        let of = |owner: &TokenStream, listed: &[&str]| {
            idents(owner.clone())
                .iter()
                .any(|name| has_any(&words(name), listed))
        };
        if one == two && !has_password && !owners.iter().any(|owner| of(owner, SENT)) {
            return owners
                .iter()
                .all(|owner| of(owner, STORED) || of(owner, BEFORE));
        }
    }
    let (long, short) = if first.len() > second.len() {
        (first, second)
    } else {
        (second, first)
    };
    !has_password && has(BEFORE, &long[0]) && long[1..] == short
}

/// Whether a type holds no text to guess: a number, or a set that looks up a hash.
fn is_plain_type(kind: &Type) -> bool {
    let names = idents(kind.to_token_stream());
    let inner = names.iter().find(|name| *name != "Option");
    inner.is_some_and(|name| has(NUMBERS, name) || has(SETS, name))
        && !matches!(kind, Type::Array(_) | Type::Slice(_))
        && !matches!(kind, Type::Reference(node) if matches!(*node.elem, Type::Slice(_) | Type::Array(_)))
}

/// The constants and fields of a file that hold a number or a set.
fn plain_names(source: &Source) -> Names {
    let mut found = Names::new();
    for item in &source.file.items {
        match item {
            Item::Const(node) if is_plain_type(&node.ty) => {
                found.insert(name_of(&node.ident));
            }
            Item::Struct(node) => found.extend(
                node.fields
                    .iter()
                    .filter(|field| is_plain_type(&field.ty))
                    .filter_map(|field| field.ident.as_ref().map(name_of)),
            ),
            _ => {}
        }
    }
    found
}

/// Whether the tokens and signatures of a file are those of a language: it is a lexer, or uses one.
fn reads_a_language(source: &Source) -> bool {
    let crates = [
        "zbus",
        "zvariant",
        "logos",
        "proc_macro",
        "proc_macro2",
        "rustc_lexer",
        "sqlparser",
        "syn",
    ];
    let stem = source.path.rsplit('/').next().unwrap_or_default();
    has_any(&words(stem.trim_end_matches(".rs")), &["lexer", "tokenizer", "tokens"])
        || source
            .imports
            .values()
            .any(|path| has(&crates, path.split("::").next().unwrap_or_default()))
        || source.file.items.iter().any(|item| {
            matches!(item, Item::Enum(node) if has(&["Token", "TokenKind"], &name_of(&node.ident)))
        })
}

/// The name that a pattern gives to the whole value: `key` for `Some(key) if key == secret`.
fn bound_name(pattern: &Pat) -> Option<String> {
    match pattern {
        Pat::Guard(node) => bound_name(&node.pat),
        Pat::TupleStruct(node) if node.elems.len() == 1 => bound_name(&node.elems[0]),
        Pat::Reference(node) => bound_name(&node.pat),
        other => pattern_name(other),
    }
}

struct Compared<'a> {
    imports: &'a Imports,
    /// Fields and constants that hold no text.
    numbers: &'a Names,
    lexes: bool,
    /// Whether `.eq()` can be a part of a query: `users::token.eq(token)`.
    asks_database: bool,
    macs: Names,
    lists: Names,
    secrets: Names,
    plain: Names,
    reports: Vec<Report>,
}

impl Compared<'_> {
    fn bind(&mut self, name: Option<String>, value: &Expr) {
        let Some(name) = name else { return };
        let is_mac = self.is_mac(value);
        let is_list = self.is_list(value);
        let is_plain = self.is_plain(value)
            || cuts_text(value)
            || is_set(value)
            || is_own_place(value, self.imports);
        let is_secret = self.is_secret(value);
        for names in [
            &mut self.macs,
            &mut self.lists,
            &mut self.secrets,
            &mut self.plain,
        ] {
            names.remove(&name);
        }
        if is_mac {
            self.macs.insert(name);
        } else if is_list {
            self.lists.insert(name);
        } else if is_plain {
            self.plain.insert(name);
        } else if is_secret {
            self.secrets.insert(name);
        }
    }

    /// `for key in api_keys` gives a secret, and `for token in text.split(' ')` a word.
    fn bind_item(&mut self, name: Option<String>, items: &Expr) {
        let Some(name) = name else { return };
        self.secrets.remove(&name);
        self.plain.remove(&name);
        if self.is_list(items) {
            self.secrets.insert(name);
        } else if cuts_text(items) || self.is_plain(items) {
            self.plain.insert(name);
        }
    }

    fn is_plain(&self, expr: &Expr) -> bool {
        match plain(expr) {
            Expr::Field(node) => {
                member_name(&node.member).is_some_and(|name| self.numbers.contains(&name))
            }
            other => variable(other)
                .is_some_and(|name| self.plain.contains(&name) || self.numbers.contains(&name)),
        }
    }

    fn is_mac(&self, expr: &Expr) -> bool {
        match plain(expr) {
            Expr::Call(call) => {
                called_path(call, self.imports)
                    .to_lowercase()
                    .contains("hmac")
                    || called(call).starts_with("encode")
                        && call.args.iter().any(|arg| self.is_mac(arg))
            }
            Expr::MethodCall(call) => {
                let name = name_of(&call.method);
                name.starts_with("encode") && call.args.iter().any(|arg| self.is_mac(arg))
                    || !has(READS_ONLY, &name) && self.is_mac(&call.receiver)
            }
            other => variable(other).is_some_and(|name| self.macs.contains(&name)),
        }
    }

    /// Whether this is a list of secrets, also one cut from a text: `API_KEYS.split(',')`.
    fn is_list(&self, expr: &Expr) -> bool {
        let named = match plain(expr) {
            Expr::MethodCall(call) if has(ITERATES, &name_of(&call.method)) => {
                return self.is_list(&call.receiver);
            }
            Expr::MethodCall(call) if has(CUTS_TEXT, &name_of(&call.method)) => &call.receiver,
            _ => expr,
        };
        if variable(named).is_some_and(|name| self.lists.contains(&name)) {
            return true;
        }
        !self.is_plain(named)
            && held_name(named, self.imports).is_some_and(|name| {
                let one = name.strip_suffix(['s', 'S']).unwrap_or_default();
                let is_token = self.lexes && one.eq_ignore_ascii_case("token");
                !one.is_empty()
                    && !is_token
                    && endings(&words(&name)).0 != "cookies"
                    && is_compared_secret(one)
            })
    }

    fn is_secret(&self, expr: &Expr) -> bool {
        if self.is_mac(expr)
            || is_secret_header(expr)
            || any_part(expr, &mut |part| self.is_secret(part))
        {
            return true;
        }
        let inner = plain(expr);
        if let Expr::Index(node) = inner {
            return !matches!(*node.index, Expr::Range(_)) && self.is_list(&node.expr)
                || literal_text(&node.index).is_some_and(|name| is_compared_secret(&name));
        }
        if self.is_plain(inner) {
            return false;
        }
        held_name(inner, self.imports).is_some_and(|name| {
            // The token of a lexer, and the signature of a function. A `token_value` is as likely one of a sign-in.
            let is_word =
                self.lexes && (has(WORDS, &name) || has(WORDS, &core(&name)) && !is_secret(&name));
            !is_word && (self.secrets.contains(&name) || is_compared_secret(&name))
        })
    }

    /// Whether a comparison with this gives nothing away.
    fn is_harmless(&self, expr: &Expr, other: &Expr) -> bool {
        match plain(expr) {
            Expr::Lit(node) => match &node.lit {
                Lit::Str(text) => {
                    let name = held_name(other, self.imports).unwrap_or_default();
                    let is_credential =
                        has_any(&words(&name), CREDENTIALS) || is_secret_header(other);
                    is_placeholder(&text.value()) || !is_credential && !is_key_shaped(&text.value())
                }
                // The first bytes of a file.
                Lit::ByteStr(bytes) => bytes.value().len() <= 4,
                _ => true,
            },
            Expr::Array(node) => node.elems.len() <= 8 && node.elems.iter().all(is_literal),
            Expr::Binary(node) => is_literal(&node.right),
            // `Token::Punct('.')`
            Expr::Call(call) => called(call).starts_with(char::is_uppercase),
            Expr::Struct(_) => true,
            inner => {
                let name = held_name(inner, self.imports).unwrap_or_default();
                let words = words(&name);
                // `Kind::Token` and `None`
                let is_variant = matches!(inner, Expr::Path(_))
                    && name.starts_with(char::is_uppercase)
                    && !is_constant(&name);
                // `name == raw::TOKEN` asks what something is called.
                let is_called = name == "TOKEN"
                    && held_name(other, self.imports)
                        .is_some_and(|name| has(&["key", "name"], &name));
                // `ZIP_FILE_SIGNATURE` marks a part of a file.
                let is_mark = is_constant(&name)
                    && (has_any(&words, &["magic", "sig", "signature"]))
                    && !has_any(&words, EXPECTED);
                // `token == END_ELEMENT` asks which kind of token this is.
                let is_kind = is_constant(&name)
                    && held_name(other, self.imports).as_deref() == Some("token")
                    && !self.is_secret(inner)
                    && !has_any(&words, EXPECTED);
                self.is_plain(inner)
                    || is_variant
                    || is_called
                    || is_mark
                    || is_kind
                    || words.len() > 1 && has(LABELS, endings(&words).0)
            }
        }
    }

    fn leaks(&self, left: &Expr, right: &Expr) -> bool {
        (self.is_secret(left) || self.is_secret(right))
            && !self.is_harmless(left, right)
            && !self.is_harmless(right, left)
            && !is_two_of_ours(left, right)
    }

    fn call_leaks(&self, call: &ExprMethodCall) -> bool {
        let Some(given) = call.args.first().filter(|_| call.args.len() == 1) else {
            return false;
        };
        match name_of(&call.method).as_str() {
            "eq" | "ne" => !self.asks_database && self.leaks(&call.receiver, given),
            "eq_ignore_ascii_case" => self.leaks(&call.receiver, given),
            "contains" => match bare(&call.receiver) {
                Expr::Array(list) => list.elems.iter().any(|one| self.leaks(one, given)),
                Expr::Macro(node) if macros::name(&node.mac) == "vec" => {
                    macros::expressions(&node.mac)
                        .iter()
                        .any(|one| self.leaks(one, given))
                }
                list => {
                    let name = held_name(given, self.imports).unwrap_or_default();
                    // `'x'` and `|c| ...` look for something in a text.
                    !is_literal(given)
                        && !matches!(given, Expr::Closure(_))
                        && !has(LABELS, endings(&words(&name)).0)
                        && self.is_list(list)
                }
            },
            _ => false,
        }
    }
}

/// Whether this is the place of a secret, which the owner of the program sets: `env::var("TOKEN_FILE")` and
/// `args.token_file`. The path of a request is what a caller sent, and can hold a guess.
fn is_own_place(expr: &Expr, imports: &Imports) -> bool {
    let owner = match plain(expr) {
        Expr::Field(node) => last_name(&node.base),
        Expr::MethodCall(call) => last_name(&call.receiver),
        Expr::Call(_) | Expr::Macro(_) => Some("env".to_owned()),
        _ => None,
    };
    owner.is_some_and(|name| has_any(&words(&name), OWNERS))
        && held_name(expr, imports).is_some_and(|name| has(PLACES, endings(&words(&name)).0))
}

/// Whether this gives the words of a text: `text.split(' ').map(str::trim)`. One word of it, `.nth(1)`, can be a
/// secret: `Bearer <token>`.
fn cuts_text(expr: &Expr) -> bool {
    matches!(plain(expr), Expr::MethodCall(call) if {
        let name = name_of(&call.method);
        has(CUTS_TEXT, &name) || has(ITERATES, &name) && cuts_text(&call.receiver)
    })
}

/// `HashSet::new()`, and `HashSet::from([...])`.
fn is_set(expr: &Expr) -> bool {
    matches!(bare(expr), Expr::Call(call) if matches!(bare(&call.func), Expr::Path(node)
        if node.path.segments.iter().any(|one| has(SETS, &name_of(&one.ident)))))
}

fn is_placeholder(text: &str) -> bool {
    let text = text.to_lowercase();
    !text.contains(char::is_alphanumeric) || PLACEHOLDERS.iter().any(|word| text.contains(word))
}

fn is_key_shaped(text: &str) -> bool {
    text.len() >= 8
        && text.contains(|letter: char| letter.is_ascii_digit())
        && text.contains(char::is_alphabetic)
        && !text.contains(char::is_whitespace)
}

impl Visit<'_> for Compared<'_> {
    fn visit_expr(&mut self, node: &Expr) {
        match node {
            Expr::Let(node) => {
                self.visit_expr(&node.expr);
                self.bind(bound_name(&node.pat), &node.expr);
            }
            Expr::Match(node) => {
                self.visit_expr(&node.expr);
                for arm in &node.arms {
                    self.bind(bound_name(&arm.pat), &node.expr);
                    self.visit_arm(arm);
                }
            }
            Expr::ForLoop(node) => {
                self.visit_expr(&node.expr);
                self.bind_item(bound_name(&node.pat), &node.expr);
                self.visit_block(&node.body);
            }
            Expr::MethodCall(call) => {
                self.visit_expr(&call.receiver);
                for arg in &call.args {
                    if let Expr::Closure(closure) = arg
                        && let Some(first) = closure.inputs.first()
                    {
                        self.bind_item(bound_name(first), &call.receiver);
                    }
                    self.visit_expr(arg);
                }
                if self.call_leaks(call) {
                    self.reports
                        .push(Report::at(call.span(), SECRET_COMPARE_MESSAGE));
                }
            }
            _ => visit::visit_expr(self, node),
        }
        if let Expr::Binary(node) = node
            && matches!(node.op, BinOp::Eq(_) | BinOp::Ne(_))
            && self.leaks(&node.left, &node.right)
        {
            self.reports
                .push(Report::at(node.op.span(), SECRET_COMPARE_MESSAGE));
        }
    }

    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        let Some(init) = &node.init else { return };
        let name = bound_name(&node.pat);
        self.bind(name.clone(), &init.expr);
        if let (Pat::Type(pattern), Some(name)) = (&node.pat, name)
            && is_plain_type(&pattern.ty)
        {
            self.plain.insert(name);
        }
    }

    fn visit_macro(&mut self, node: &Macro) {
        for expr in macros::expressions(node) {
            self.visit_expr(&expr);
        }
    }

    fn visit_item(&mut self, _: &Item) {}
}

fn check_secret_compare(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    if is_command(source) {
        return reports;
    }
    let numbers = plain_names(source);
    let asks_database = ["diesel", "sea_orm", "sea_query"]
        .iter()
        .any(|name| source.text.contains(name));
    let lexes = reads_a_language(source);
    for function in checked_functions(source) {
        if has(&["eq", "ne", "cmp", "partial_cmp"], &function.name) {
            continue;
        }
        let given = parameters(&function).into_iter();
        let mut compared = Compared {
            imports: &source.imports,
            numbers: &numbers,
            lexes,
            asks_database,
            macs: Names::new(),
            lists: Names::new(),
            secrets: Names::new(),
            plain: given
                .filter(|(_, kind)| is_plain_type(kind))
                .map(|(name, _)| name)
                .collect(),
            reports: Vec::new(),
        };
        compared.visit_block(function.body);
        reports.extend(compared.reports);
    }
    reports
}

// --- token-check ---

const TOKEN_UNVERIFIED: &str = "this reads a JWT without checking its signature or expiration, so anyone can \
                                forge one: verify it with jsonwebtoken::decode and Validation";
const TOKEN_FOR_ANYONE: &str = "this takes a JWT that was made for another service: keep validate_aud on, and name \
                                your own service with set_audience";
const TOKEN_ENDLESS: &str = "this JWT has no expiration claim (exp), so a stolen token works forever: \
                             add an exp timestamp field to the claims";

pub const TOKEN_CHECK: Rule = Rule {
    name: "token-check",
    says: "decoding a JWT without verifying it, or signing one with no expiration",
    check: check_token_check,
};

/// Those of `jsonwebtoken`, in each of its versions. The ones "with validation" don't check the signature either.
const READS_UNVERIFIED: &[&str] = &[
    "insecure_decode",
    "insecure_decode_claims",
    "insecure_decode_with_validation",
    "dangerous_insecure_decode",
    "dangerous_insecure_decode_with_validation",
];

fn says_so(name: &str) -> bool {
    let name = name.to_lowercase();
    ["insecure", "unsafe", "unverified", "without_verif"]
        .iter()
        .any(|word| name.contains(word))
}

/// The structs of a file with named fields, and whether none of these is written as `exp`.
fn claims_structs(source: &Source) -> HashMap<String, bool> {
    source
        .file
        .items
        .iter()
        .filter_map(|item| match item {
            Item::Struct(node) if matches!(node.fields, Fields::Named(_)) => Some(node),
            _ => None,
        })
        .map(|node| {
            let has_exp = node.fields.iter().any(|field| {
                field.ident.as_ref().is_some_and(|name| name == "exp")
                    || field.attrs.iter().any(|attr| {
                        let text = attr.to_token_stream().to_string();
                        text.contains("flatten") || text.contains("\"exp\"")
                    })
            });
            (name_of(&node.ident), !has_exp)
        })
        .collect()
}

/// Whether `Claims::new(...)` gives the claims themselves, as far as the file shows.
fn makes_itself(kind: &str, maker: &str, functions: &[Function<'_>]) -> bool {
    let mut known = functions.iter().filter(|one| one.name == maker).peekable();
    if known.peek().is_none() {
        return maker == "default";
    }
    known.any(|one| match &one.signature.output {
        ReturnType::Type(_, made) => has(&["Self", kind], &type_name(made)),
        ReturnType::Default => false,
    })
}

/// What one function does with its tokens.
struct Tokens<'a> {
    imports: &'a Imports,
    /// The structs of the file, and whether each leaves out `exp`.
    structs: &'a HashMap<String, bool>,
    functions: &'a [Function<'a>],
    verified: Names,
    /// Tokens and claims that a name says it of: `let unverified = ...`.
    honest: HashSet<Place>,
    /// What `decode_header` gave: whoever sent the token wrote it.
    headers: Names,
    /// The `alg` of such a header.
    algorithms: Names,
    /// The code that runs only when it is one that we take.
    allowed: Vec<Range<usize>>,
    endless: Names,
    /// Each `Validation` that checks no signature.
    blind: Names,
}

impl Tokens<'_> {
    fn is_endless(&self, claims: &Expr) -> bool {
        match plain(claims) {
            Expr::Struct(node) => {
                let kind = node.path.segments.last().map(|last| name_of(&last.ident));
                let has_exp = node
                    .fields
                    .iter()
                    .any(|field| member_name(&field.member).is_some_and(|name| name == "exp"));
                // A struct of another file shows only the fields that it gets here.
                kind.is_some_and(|kind| match self.structs.get(&kind) {
                    Some(is_endless) => *is_endless,
                    None => node.rest.is_none() && !has_exp,
                })
            }
            // `Claims::new(user)`
            Expr::Call(call) => {
                let path = called_path(call, self.imports);
                let mut parts = path.rsplit("::");
                let (maker, kind) = (
                    parts.next().unwrap_or_default(),
                    parts.next().unwrap_or_default(),
                );
                self.structs.get(kind) == Some(&true) && makes_itself(kind, maker, self.functions)
            }
            Expr::Macro(node) => macros::json(&node.mac).is_some_and(|entries| {
                !entries.is_empty()
                    && !entries
                        .iter()
                        .any(|entry| entry.keys.first().is_some_and(|key| key == "exp"))
            }),
            other => variable(other).is_some_and(|name| self.endless.contains(&name)),
        }
    }

    fn is_header(&self, expr: &Expr) -> bool {
        match plain(expr) {
            Expr::Call(call) => called(call) == "decode_header",
            other => variable(other).is_some_and(|name| self.headers.contains(&name)),
        }
    }

    /// Whether this is the algorithm that the token itself names: `header.alg`.
    fn is_algorithm(&self, expr: &Expr) -> bool {
        match plain(expr) {
            Expr::Field(field) => {
                member_name(&field.member).is_some_and(|name| name == "alg")
                    && self.is_header(&field.base)
            }
            other => variable(other).is_some_and(|name| self.algorithms.contains(&name)),
        }
    }

    fn note(&mut self, node: &Node<'_>) {
        match node {
            Node::Local(local) => {
                let Some((name, value)) = binding(local) else {
                    return;
                };
                if self.is_header(value) {
                    self.headers.insert(name.clone());
                }
                if self.is_algorithm(value) {
                    self.algorithms.insert(name.clone());
                }
                if says_so(&name) {
                    self.honest.insert(place(plain(value).span()));
                }
                if self.is_endless(value) {
                    self.endless.insert(name);
                } else {
                    self.endless.remove(&name);
                }
            }
            // `claims["exp"] = ...`
            Node::Expr(Expr::Assign(node)) => {
                if let Expr::Index(part) = bare(&node.left)
                    && let Some(name) = variable(&part.expr)
                {
                    self.endless.remove(&name);
                }
            }
            Node::Expr(Expr::MethodCall(call))
                if call.method == "insecure_disable_signature_validation" =>
            {
                self.blind.extend(variable(&call.receiver));
            }
            _ => {}
        }
    }

    fn call_report(&self, call: &ExprCall, is_known: bool) -> Option<&'static str> {
        let path = called_path(call, self.imports);
        let token = call.args.first().and_then(|arg| last_name(plain(arg)));
        if has(READS_UNVERIFIED, &called(call)) {
            let is_known = is_known
                || self.honest.contains(&place(call.span()))
                || token.is_some_and(|token| says_so(&token) || self.verified.contains(&token));
            return (!is_known).then_some(TOKEN_UNVERIFIED);
        }
        if path == "jsonwebtoken::encode" {
            let claims = call.args.get(1)?;
            return self.is_endless(claims).then_some(TOKEN_ENDLESS);
        }
        // `Validation::new(header.alg)` lets the token choose how it is checked.
        let at = call.span().byte_range().start;
        let is_chosen = path.ends_with("Validation::new")
            && !self.allowed.iter().any(|one| one.contains(&at))
            && call
                .args
                .first()
                .is_some_and(|given| self.is_algorithm(given));
        is_chosen.then_some(TOKEN_UNVERIFIED)
    }
}

/// Finds the code that runs only when the `alg` of a header is one that the program takes. A comparison that goes on
/// all the same proves nothing, and so does one that refuses a single algorithm.
struct Allowed<'a> {
    tokens: &'a Tokens<'a>,
    /// `let known = ALLOWED.contains(&header.alg);`
    answers: HashMap<String, Expr>,
    found: Vec<Range<usize>>,
}

impl Allowed<'_> {
    /// Whether the algorithm is one of ours when a condition gives this answer.
    fn says(&self, condition: &Expr, answer: bool) -> bool {
        match bare(condition) {
            Expr::Unary(node) if matches!(node.op, UnOp::Not(_)) => self.says(&node.expr, !answer),
            Expr::Binary(node) => match node.op {
                BinOp::And(_) if answer => {
                    self.says(&node.left, true) || self.says(&node.right, true)
                }
                BinOp::Or(_) if answer => {
                    self.says(&node.left, true) && self.says(&node.right, true)
                }
                BinOp::And(_) => self.says(&node.left, false) && self.says(&node.right, false),
                BinOp::Or(_) => self.says(&node.left, false) || self.says(&node.right, false),
                BinOp::Eq(_) | BinOp::Ne(_) => {
                    matches!(node.op, BinOp::Eq(_)) == answer
                        && (self.tokens.is_algorithm(&node.left)
                            || self.tokens.is_algorithm(&node.right))
                }
                _ => false,
            },
            Expr::MethodCall(call) if call.method == "contains" => {
                answer && call.args.iter().any(|arg| self.tokens.is_algorithm(arg))
            }
            // `ALLOWED.iter().any(|one| *one == header.alg)`
            Expr::MethodCall(call) if call.method == "any" => matches!(
                call.args.first(),
                Some(Expr::Closure(one)) if answer && self.says(&one.body, true)
            ),
            Expr::Let(node) => {
                answer && is_named(&node.pat) && self.tokens.is_algorithm(&node.expr)
            }
            Expr::Macro(node) if macros::name(&node.mac) == "matches" => {
                let parts = |input: ParseStream<'_>| {
                    let value: Expr = input.parse()?;
                    input.parse::<Token![,]>()?;
                    let pattern = Pat::parse_multi_with_leading_vert(input)?;
                    input.parse::<TokenStream>()?;
                    Ok((value, pattern))
                };
                answer
                    && parts
                        .parse2(node.mac.tokens.clone())
                        .is_ok_and(|(value, pattern)| {
                            is_named(&pattern) && self.tokens.is_algorithm(&value)
                        })
            }
            other => variable(other)
                .and_then(|name| self.answers.get(&name))
                .is_some_and(|value| variable(value).is_none() && self.says(value, answer)),
        }
    }

    /// Whether the code goes on after this only when the algorithm is one of ours.
    fn refuses(&self, expr: &Expr) -> bool {
        match bare(expr) {
            Expr::If(node) => {
                let other = node.else_branch.as_ref();
                leaves(&node.then_branch) && self.says(&node.cond, false)
                    || other.is_some_and(|(_, other)| leaves_expr(other))
                        && self.says(&node.cond, true)
            }
            Expr::Match(node) => {
                self.tokens.is_algorithm(&node.expr)
                    && node
                        .arms
                        .iter()
                        .all(|arm| is_named(&arm.pat) || leaves_expr(&arm.body))
            }
            Expr::Macro(node) => self.asserts(&node.mac),
            _ => false,
        }
    }

    fn asserts(&self, node: &Macro) -> bool {
        has(&["assert", "ensure"], &macros::name(node))
            && macros::expressions(node)
                .first()
                .is_some_and(|condition| self.says(condition, true))
    }
}

impl Visit<'_> for Allowed<'_> {
    fn visit_block(&mut self, node: &Block) {
        let end = node.span().byte_range().end;
        for stmt in &node.stmts {
            let refuses = match stmt {
                Stmt::Local(local) => local.init.as_ref().is_some_and(|init| {
                    let is_ours = is_named(&local.pat) && self.tokens.is_algorithm(&init.expr);
                    init.diverge.is_some() && is_ours || self.refuses(&init.expr)
                }),
                Stmt::Expr(expr, _) => self.refuses(expr),
                Stmt::Macro(node) => self.asserts(&node.mac),
                Stmt::Item(_) => false,
            };
            if refuses {
                self.found.push(stmt.span().byte_range().end..end);
            }
            self.visit_stmt(stmt);
            if let Stmt::Local(local) = stmt
                && let Some((name, value)) = binding(local)
            {
                self.answers.insert(name, value.clone());
            }
        }
    }

    fn visit_expr_if(&mut self, node: &syn::ExprIf) {
        if self.says(&node.cond, true) {
            self.found.push(node.then_branch.span().byte_range());
        }
        if let Some((_, other)) = &node.else_branch
            && self.says(&node.cond, false)
        {
            self.found.push(other.span().byte_range());
        }
        visit::visit_expr_if(self, node);
    }

    fn visit_expr_match(&mut self, node: &syn::ExprMatch) {
        if self.tokens.is_algorithm(&node.expr) {
            let ours = node.arms.iter().filter(|arm| is_named(&arm.pat));
            self.found
                .extend(ours.map(|arm| arm.body.span().byte_range()));
        }
        visit::visit_expr_match(self, node);
    }

    fn visit_item(&mut self, _: &Item) {}
}

/// Whether a pattern names what it takes, `Algorithm::RS256 | Algorithm::ES256`, and not `_` or `other`.
fn is_named(pattern: &Pat) -> bool {
    match pattern {
        Pat::Or(node) => node.cases.iter().all(is_named),
        Pat::Paren(node) => is_named(&node.pat),
        Pat::Reference(node) => is_named(&node.pat),
        Pat::Ident(node) => node.ident.to_string().starts_with(char::is_uppercase),
        Pat::Path(_) => true,
        _ => false,
    }
}

/// Whether this changes a `Validation` so that it no longer asks for `exp`.
fn drops_exp(call: &ExprMethodCall) -> bool {
    let is_claims = last_name(&call.receiver).is_some_and(|name| name == "required_spec_claims");
    match name_of(&call.method).as_str() {
        "clear" => is_claims,
        "remove" => {
            is_claims
                && call
                    .args
                    .first()
                    .and_then(|name| literal_text(bare(name)))
                    .is_some_and(|name| name == "exp")
        }
        _ => false,
    }
}

/// What is wrong with a `Validation` that turns a check off.
fn check_off(name: Option<String>, value: &Expr) -> Option<&'static str> {
    if !is_bool(value, false) {
        return None;
    }
    match name?.as_str() {
        "validate_exp" => Some(TOKEN_UNVERIFIED),
        "validate_aud" => Some(TOKEN_FOR_ANYONE),
        _ => None,
    }
}

fn check_token_check(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    if !["jsonwebtoken", "insecure_", "validate_"]
        .iter()
        .any(|hint| source.text.contains(hint))
    {
        return reports;
    }
    let structs = claims_structs(source);
    let stem = source.path.rsplit('/').next().unwrap_or_default();
    let functions = checked_functions(source);
    for function in &functions {
        let endless = parameters(function)
            .into_iter()
            .filter(|(_, kind)| structs.get(&type_name(kind)) == Some(&true))
            .map(|(name, _)| name)
            .collect();
        let mut tokens = Tokens {
            imports: &source.imports,
            structs: &structs,
            functions: &functions,
            verified: Names::new(),
            honest: HashSet::new(),
            headers: Names::new(),
            algorithms: Names::new(),
            allowed: Vec::new(),
            endless,
            blind: Names::new(),
        };
        walk(function.body, |node| tokens.note(&node));
        if !(tokens.headers.is_empty() && tokens.algorithms.is_empty()) {
            let mut allowed = Allowed {
                tokens: &tokens,
                answers: HashMap::new(),
                found: Vec::new(),
            };
            allowed.visit_block(function.body);
            tokens.allowed = allowed.found;
        }
        let mut verified = Names::new();
        walk(function.body, |node| {
            if let Node::Expr(Expr::Call(call)) = node
                && called_path(call, &source.imports) == "jsonwebtoken::decode"
                && let (Some(token), Some(with)) = (call.args.first(), call.args.get(2))
                && !variable(with).is_some_and(|name| tokens.blind.contains(&name))
            {
                verified.extend(last_name(plain(token)));
            }
        });
        tokens.verified = verified;
        let is_known = says_so(&function.name) || says_so(stem);
        walk(function.body, |node| {
            let Node::Expr(expr) = node else { return };
            let message = match expr {
                Expr::Call(call) => tokens.call_report(call, is_known),
                Expr::MethodCall(call) => {
                    let is_blind = call.method == "insecure_disable_signature_validation";
                    ((is_blind || drops_exp(call)) && !is_known).then_some(TOKEN_UNVERIFIED)
                }
                Expr::Assign(node) if !is_known => check_off(last_name(&node.left), &node.right),
                Expr::Struct(node) if !is_known => node
                    .fields
                    .iter()
                    .find_map(|field| check_off(member_name(&field.member), &field.expr)),
                _ => None,
            };
            if let Some(message) = message {
                reports.push(Report::at(expr.span(), message));
            }
        });
    }
    reports
}

// --- fail-open ---

const FAIL_OPEN_MESSAGE: &str = "this security check fails open on an error, letting the caller through when \
                                 verification breaks: return false or reject the request";

pub const FAIL_OPEN: Rule = Rule {
    name: "fail-open",
    says: "an auth, rate-limit or signature check that fails open on an error",
    check: check_fail_open,
};

const RIGHTS: &[&str] = &[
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
    "verified",
    "verify",
];
const GUARDED: &[&str] = &["rate", "limit", "token", "session", "role", "member"];
const DEMANDS: &[&str] = &["require", "enforce", "ensure", "check"];
/// Their yes keeps someone out.
const NEGATED: &[&str] = &[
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
/// What a check protects: `check_permission`, `validate_token`.
const PROTECTED: &[&str] = &[
    "access",
    "auth",
    "credentials",
    "jwt",
    "limit",
    "permission",
    "permissions",
    "role",
    "roles",
    "scope",
    "scopes",
    "session",
    "signature",
    "token",
];
/// Nobody gets in by a mail that isn't sent.
const SENDS: &[&str] = &["email", "mail", "sms"];

/// Whether a function is named for what someone may do.
fn asks_right(name: &str) -> bool {
    let words = words(name);
    !has_any(&words, NEGATED)
        && !has_any(&words, SENDS)
        && (has_any(&words, RIGHTS) || has(DEMANDS, &words[0]) && has_any(&words, GUARDED))
}

/// Whether a no of `is_banned` lets someone in, so that a store that is down must not say it.
fn shuts_out(name: &str) -> bool {
    let words = words(name);
    words[0] == "is"
        && has_any(
            &words,
            &["banned", "blacklisted", "blocked", "denylisted", "revoked"],
        )
}

fn protects(name: &str) -> bool {
    let words = words(name);
    !has_any(&words, SENDS)
        && (has(&["verify", "authorize", "authenticate"], &words[0])
            || has(&["check", "validate", "require", "enforce"], &words[0])
                && has(PROTECTED, endings(&words).0))
}

/// Whether a test holds for the name of a call in a chain: `verify` in `verify(token).await.map_err(...)`.
fn any_called(expr: &Expr, imports: &Imports, test: fn(&str) -> bool) -> bool {
    match bare(expr) {
        Expr::Call(call) => {
            test(&called(call)) || called_path(call, imports) == "jsonwebtoken::decode"
        }
        Expr::MethodCall(call) => {
            test(&name_of(&call.method)) || any_called(&call.receiver, imports, test)
        }
        _ => false,
    }
}

fn is_error_pattern(pattern: &Pat) -> bool {
    matches!(pattern, Pat::TupleStruct(node)
        if node.path.segments.last().is_some_and(|last| last.ident == "Err"))
}

fn is_ok(expr: &Expr) -> Option<&Expr> {
    match bare(expr) {
        Expr::Call(call) if called(call) == "Ok" => call.args.first(),
        _ => None,
    }
}

/// Whether code does nothing about an error but write it down.
fn only_says_so(expr: &Expr) -> bool {
    match expr {
        Expr::Block(node) => is_only_said(&node.block),
        Expr::Tuple(node) => node.elems.is_empty(),
        Expr::Macro(node) => is_said_by(&node.mac),
        _ => false,
    }
}

fn is_only_said(block: &Block) -> bool {
    block.stmts.iter().all(|statement| match statement {
        Stmt::Macro(node) => is_said_by(&node.mac),
        Stmt::Expr(expr, _) => only_says_so(expr),
        _ => false,
    })
}

fn is_said_by(node: &Macro) -> bool {
    has(&["println", "eprintln"], &macros::name(node)) || macros::log(node).is_some()
}

/// `Ok(())`
fn is_done(expr: &Expr) -> bool {
    is_ok(expr)
        .is_some_and(|inner| matches!(bare(inner), Expr::Tuple(node) if node.elems.is_empty()))
}

/// Whether a statement ends the work here with nothing to show for it.
fn refuses(statement: &Stmt) -> bool {
    let is_no = |expr: &Expr| {
        is_bool(expr, false)
            || last_name(expr).is_some_and(|name| name == "None")
            || matches!(bare(expr), Expr::Call(call) if called(call) == "Err")
    };
    match statement {
        Stmt::Expr(Expr::Return(node), _) => node.expr.as_ref().is_none_or(|value| is_no(value)),
        Stmt::Expr(Expr::Break(_) | Expr::Continue(_), _) => true,
        Stmt::Expr(expr, None) => is_no(expr),
        Stmt::Macro(node) => has(&["bail", "panic"], &macros::name(&node.mac)),
        _ => false,
    }
}

struct Guards<'a> {
    imports: &'a Imports,
    given: Names,
    asks: bool,
    shuts_out: bool,
    /// Whether the work goes on after the statement that is read.
    follows: bool,
    reports: Vec<Report>,
}

impl Guards<'_> {
    fn is_check(&self, expr: &Expr) -> bool {
        any_called(expr, self.imports, protects)
    }

    fn report(&mut self, span: Span) {
        self.reports.push(Report::at(span, FAIL_OPEN_MESSAGE));
    }

    /// Whether a value lets the caller in: `true`, `Ok(true)`, or the `Ok(())` of `authorize`.
    fn is_yes(&self, expr: &Expr) -> bool {
        let value = match bare(expr) {
            Expr::Return(node) => match &node.expr {
                Some(value) => value,
                None => return false,
            },
            Expr::Closure(node) => &node.body,
            other => other,
        };
        if self.shuts_out {
            return is_bool(is_ok(value).unwrap_or(value), false);
        }
        is_bool(is_ok(value).unwrap_or(value), true) || self.asks && is_done(value)
    }

    /// The place in some code that lets the caller in.
    fn yes(&self, expr: &Expr) -> Option<Span> {
        match expr {
            Expr::Block(node) => self.block_yes(&node.block),
            _ => self.is_yes(expr).then(|| expr.span()),
        }
    }

    fn block_yes(&self, block: &Block) -> Option<Span> {
        block.stmts.iter().find_map(|statement| match statement {
            Stmt::Expr(expr @ Expr::Return(_), _) | Stmt::Expr(expr, None) => self.yes(expr),
            _ => None,
        })
    }

    /// Whether a value is the program's own secret, that a check can't do without.
    fn is_own_secret(&self, expr: &Expr) -> bool {
        held_name(expr, self.imports)
            .is_some_and(|name| is_compared_secret(&name) && !self.given.contains(&name))
    }

    fn read_if(&mut self, node: &syn::ExprIf) {
        let (failed, is_unset) = match bare(&node.cond) {
            Expr::Let(asked) if is_error_pattern(&asked.pat) => (&asked.expr, false),
            Expr::MethodCall(call) if call.method == "is_err" => (&call.receiver, false),
            Expr::MethodCall(call) if has(&["is_none", "is_empty"], &name_of(&call.method)) => {
                (&call.receiver, true)
            }
            _ => return,
        };
        let is_check = !is_unset && self.is_check(failed);
        let is_asked = if is_unset {
            self.asks && self.is_own_secret(failed)
        } else {
            is_check || self.asks || self.shuts_out
        };
        if let Some(span) = self.block_yes(&node.then_branch).filter(|_| is_asked) {
            self.report(span);
        } else if is_check
            && self.follows
            && node.else_branch.is_none()
            && is_only_said(&node.then_branch)
        {
            self.report(node.span());
        }
    }

    fn read_match(&mut self, node: &syn::ExprMatch) {
        let is_check = self.is_check(&node.expr);
        let is_own_secret = self.is_own_secret(&node.expr);
        for arm in &node.arms {
            let is_error = is_error_pattern(&arm.pat);
            let is_unset =
                is_own_secret && pattern_name(&arm.pat).is_some_and(|name| name == "None");
            let is_asked =
                is_error && (is_check || self.asks || self.shuts_out) || is_unset && self.asks;
            if let Some(span) = self.yes(&arm.body).filter(|_| is_asked) {
                self.report(span);
            } else if is_error
                && is_check
                && self.follows
                && node.arms.iter().all(|arm| only_says_so(&arm.body))
            {
                self.report(arm.body.span());
            }
        }
    }

    fn read_fallback(&mut self, call: &ExprMethodCall) {
        let name = name_of(&call.method);
        let fallback = call.args.first();
        let says = |answer: bool| {
            fallback.is_some_and(|value| match value {
                Expr::Closure(node) => is_bool(&node.body, answer),
                value => is_bool(value, answer),
            })
        };
        let receiver = bare(&call.receiver);
        let is_call = matches!(receiver, Expr::Call(_) | Expr::MethodCall(_));
        let is_fallback = has(
            &["unwrap_or", "unwrap_or_else", "map_or", "map_or_else"],
            &name,
        );
        if is_fallback && says(true) && is_call && (self.asks || self.is_check(receiver)) {
            self.report(call.span());
        }
        // `.get(user).unwrap_or(false)` finds nobody on a list, and only an error says that the list is down.
        let is_error = matches!(&*call.receiver, Expr::Await(_))
            || matches!(fallback, Some(Expr::Closure(node)) if !node.inputs.is_empty());
        if (is_fallback && says(false) || name == "unwrap_or_default")
            && (any_called(receiver, self.imports, shuts_out) || self.shuts_out && is_error)
        {
            self.report(call.span());
        }
    }
}

impl Visit<'_> for Guards<'_> {
    fn visit_block(&mut self, block: &Block) {
        let after = self.follows;
        for (at, statement) in block.stmts.iter().enumerate() {
            // Nothing runs after a last `Ok(())`, but the one of `authorize` lets the caller in.
            self.follows = block.stmts.get(at + 1).map_or(after, |next| {
                !refuses(next)
                    && (self.asks || !matches!(next, Stmt::Expr(expr, None) if is_done(expr)))
            });
            self.visit_stmt(statement);
        }
        self.follows = after;
    }

    fn visit_expr(&mut self, node: &Expr) {
        match node {
            Expr::If(node) => self.read_if(node),
            Expr::Match(node) => self.read_match(node),
            Expr::MethodCall(call) => self.read_fallback(call),
            _ => {}
        }
        let after = self.follows;
        // The next item of a loop is other work.
        self.follows &= !matches!(
            node,
            Expr::ForLoop(_) | Expr::While(_) | Expr::Loop(_) | Expr::Closure(_)
        );
        visit::visit_expr(self, node);
        self.follows = after;
    }

    fn visit_local(&mut self, node: &Local) {
        if let Some(init) = &node.init
            && let Some((_, other)) = &init.diverge
            && (self.is_check(&init.expr) || self.asks && self.is_own_secret(&init.expr))
            && let Some(span) = self.yes(other)
        {
            self.report(span);
        }
        visit::visit_local(self, node);
    }

    fn visit_macro(&mut self, node: &Macro) {
        for expr in macros::expressions(node) {
            self.visit_expr(&expr);
        }
    }

    fn visit_item(&mut self, _: &Item) {}
}

fn check_fail_open(source: &Source) -> Vec<Report> {
    let mut reports = Vec::new();
    for function in checked_functions(source) {
        let shuts_out = shuts_out(&function.name);
        if has_any(&words(&function.name), NEGATED) && !shuts_out {
            continue;
        }
        let mut guards = Guards {
            imports: &source.imports,
            given: parameters(&function)
                .into_iter()
                .map(|(name, _)| name)
                .collect(),
            asks: asks_right(&function.name),
            shuts_out,
            follows: false,
            reports: Vec::new(),
        };
        guards.visit_block(function.body);
        reports.extend(guards.reports);
    }
    reports
}
