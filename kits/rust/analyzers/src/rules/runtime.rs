//! The rules about processes, files, tests and speed.

use std::collections::{HashMap, HashSet};
use std::net::IpAddr;

use proc_macro2::{LineColumn, Span, TokenStream, TokenTree};
use quote::ToTokens as _;
use syn::parse::{ParseStream, Parser as _};
use syn::punctuated::Punctuated;
use syn::spanned::Spanned as _;
use syn::visit::{self, Visit};
use syn::{
    BinOp, Block, Expr, ExprCall, ExprMethodCall, ImplItemConst, ImplItemFn, Item, ItemConst,
    ItemFn, ItemMod, ItemStatic, Label, Lit, Local, Macro, Pat, PatIdent, ReturnType, Stmt, Token,
    TraitItemFn, Type, UnOp,
};

use crate::macros;
use crate::names::{is_personal, words};
use crate::scope::{
    full_path, functions, is_for_tests, last_name, literal_text, name_of, pattern_name,
};
use crate::source::{Report, Rule, Source};

pub const RULES: &[Rule] = &[
    Rule {
        name: "blocking-in-async",
        says: "blocking I/O, sleep or sync subprocess inside async code",
        check: blocking_in_async,
    },
    Rule {
        name: "detached-spawn",
        says: "a tokio::spawn JoinHandle dropped without tracking",
        check: detached_spawn,
    },
    Rule {
        name: "failable-tests",
        says: "a test that passes whatever the code does",
        check: failable_tests,
    },
    Rule {
        name: "plain-http",
        says: "a request to another machine over http://",
        check: plain_http,
    },
    Rule {
        name: "stop-signal",
        says: "a service that handles SIGINT and not SIGTERM",
        check: stop_signal,
    },
    Rule {
        name: "telemetry-keys",
        says: "personal data on a span, and an ID in a metric or a name",
        check: telemetry_keys,
    },
    Rule {
        name: "test-clock",
        says: "a test that sleeps for a set time",
        check: test_clock,
    },
    Rule {
        name: "unbounded-channel",
        says: "an unbounded channel that can grow without limit",
        check: unbounded_channel,
    },
];

type Imports = HashMap<String, String>;

/// What the variables and the constants of a file hold, without the ones that get more than one value.
#[derive(Default)]
struct Values {
    constants: HashMap<String, Expr>,
    variables: HashMap<String, Expr>,
}

impl Values {
    fn named(&self, name: &str) -> Option<&Expr> {
        self.variables
            .get(name)
            .or_else(|| self.constants.get(name))
    }

    /// What a variable holds, or the expression itself.
    fn held<'e>(&'e self, expr: &'e Expr) -> &'e Expr {
        let expr = bare(expr);
        match expr {
            Expr::Path(_) => last_name(expr)
                .and_then(|name| self.named(&name))
                .map_or(expr, bare),
            _ => expr,
        }
    }
}

/// An expression without what only passes it on: `&`, `( )`, `?` and `.await`.
fn bare(expr: &Expr) -> &Expr {
    match expr {
        Expr::Reference(node) => bare(&node.expr),
        Expr::Paren(node) => bare(&node.expr),
        Expr::Try(node) => bare(&node.expr),
        Expr::Await(node) => bare(&node.base),
        _ => expr,
    }
}

/// The variables of one function.
#[derive(Default)]
struct Variables {
    times: HashMap<String, usize>,
    found: HashMap<String, Expr>,
}

impl Visit<'_> for Variables {
    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        if let (Some(name), Some(init)) = (pattern_name(&node.pat), &node.init) {
            self.found.insert(name, (*init.expr).clone());
        }
    }

    fn visit_pat_ident(&mut self, node: &PatIdent) {
        // A `mut` one may hold something else later.
        let times = if node.mutability.is_some() { 2 } else { 1 };
        *self.times.entry(name_of(&node.ident)).or_default() += times;
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
}

fn variables(block: &Block) -> HashMap<String, Expr> {
    let mut found = Variables::default();
    found.visit_block(block);
    let Variables { times, mut found } = found;
    found.retain(|name, _| times.get(name) == Some(&1));
    found
}

#[derive(Default)]
struct Constants(HashMap<String, Expr>);

impl Visit<'_> for Constants {
    fn visit_item_const(&mut self, node: &ItemConst) {
        self.0.insert(name_of(&node.ident), (*node.expr).clone());
    }

    fn visit_item_static(&mut self, node: &ItemStatic) {
        self.0.insert(name_of(&node.ident), (*node.expr).clone());
    }

    fn visit_impl_item_const(&mut self, node: &ImplItemConst) {
        self.0.insert(name_of(&node.ident), node.expr.clone());
    }
}

/// What a rule reads of a file.
enum Node<'n> {
    Expr(&'n Expr),
    Macro(&'n Macro),
}

/// Gives a rule every expression and macro of a file, also those in a macro, with what the variables there hold.
struct Walk<F> {
    values: Values,
    reads_tests: bool,
    /// Says whether to read on inside.
    read: F,
}

impl<F: FnMut(Node<'_>, &Values) -> bool> Walk<F> {
    fn file(source: &Source, reads_tests: bool, read: F) {
        let mut constants = Constants::default();
        constants.visit_file(&source.file);
        let values = Values {
            constants: constants.0,
            variables: HashMap::new(),
        };
        let mut walk = Self {
            values,
            reads_tests,
            read,
        };
        walk.visit_file(&source.file);
    }

    fn function(&mut self, attrs: &[syn::Attribute], block: &Block) {
        if self.reads_tests || !is_for_tests(attrs) {
            let outer = std::mem::replace(&mut self.values.variables, variables(block));
            self.visit_block(block);
            self.values.variables = outer;
        }
    }
}

impl<F: FnMut(Node<'_>, &Values) -> bool> Visit<'_> for Walk<F> {
    fn visit_expr(&mut self, node: &Expr) {
        if (self.read)(Node::Expr(node), &self.values) {
            visit::visit_expr(self, node);
        }
    }

    fn visit_macro(&mut self, node: &Macro) {
        if (self.read)(Node::Macro(node), &self.values) {
            for expr in macros::expressions(node) {
                self.visit_expr(&expr);
            }
        }
    }

    fn visit_item_mod(&mut self, node: &ItemMod) {
        if self.reads_tests || !is_for_tests(&node.attrs) {
            visit::visit_item_mod(self, node);
        }
    }

    fn visit_item_fn(&mut self, node: &ItemFn) {
        self.function(&node.attrs, &node.block);
    }

    fn visit_impl_item_fn(&mut self, node: &ImplItemFn) {
        self.function(&node.attrs, &node.block);
    }

    fn visit_trait_item_fn(&mut self, node: &TraitItemFn) {
        if let Some(block) = &node.default {
            self.function(&node.attrs, block);
        }
    }
}

/// The full path of the function that a call names.
fn called(expr: &Expr, imports: &Imports) -> Option<String> {
    match expr {
        Expr::Call(node) => match &*node.func {
            Expr::Path(path) => Some(full_path(&path.path, imports)),
            _ => None,
        },
        _ => None,
    }
}

fn last_part(path: &str) -> &str {
    path.rsplit("::").next().unwrap_or(path)
}

/// The arguments of a macro that takes only expressions.
fn arguments(node: &Macro) -> Vec<Expr> {
    Punctuated::<Expr, Token![,]>::parse_terminated
        .parse2(node.tokens.clone())
        .map(|found| found.into_iter().collect())
        .unwrap_or_default()
}

// ---- failable-tests

/// A function with one of these words in its name checks something: `assert_saved`, `check_user`.
#[rustfmt::skip]
const CHECKS: &[&str] = &[
    "assert", "asserts", "check", "checks", "compare", "ensure", "expect", "expects", "fail", "fails", "must", "pass",
    "should", "unwrap", "validate", "verify",
];
/// Modules whose functions check for the tests: `common::run_case()`.
#[rustfmt::skip]
const HELPERS: &[&str] = &["common", "harness", "helper", "helpers", "support", "test", "testing", "tests"];
/// Macros that check nothing. One with a name that isn't here may, so it counts as a check.
#[rustfmt::skip]
const QUIET: &[&str] = &[
    "concat", "counter", "dbg", "debug", "debug_span", "env", "eprint", "eprintln", "error", "error_span", "event",
    "format", "format_args", "gauge", "histogram", "include_bytes", "include_str", "info", "info_span", "join", "json",
    "log", "print", "println", "select", "span", "stringify", "trace", "trace_span", "vec", "warn", "warn_span",
    "write", "writeln",
];

/// The functions that a runner calls as tests.
#[derive(Default)]
struct Tests<'a>(Vec<&'a ItemFn>);

impl<'a> Visit<'a> for Tests<'a> {
    fn visit_item_fn(&mut self, node: &'a ItemFn) {
        let is_test = node.attrs.iter().any(|attr| {
            let last = attr.path().segments.last();
            last.is_some_and(|last| {
                ["rstest", "test", "test_case", "wasm_bindgen_test"]
                    .iter()
                    .any(|name| last.ident == name)
            })
        });
        // `#[template]` of `rstest_reuse` holds only the cases for other tests.
        if is_test && !has_attribute(node, "template") {
            self.0.push(node);
        }
    }
}

fn tests(source: &Source) -> Vec<&ItemFn> {
    let mut found = Tests::default();
    found.visit_file(&source.file);
    found.0
}

/// Whether a function has an attribute, also in `#[cfg_attr(windows, ignore)]`.
fn has_attribute(node: &ItemFn, name: &str) -> bool {
    node.attrs.iter().any(|attr| {
        let path = attr.path();
        path.is_ident(name) || path.is_ident("cfg_attr") && names(attr.meta.to_token_stream(), name)
    })
}

/// Whether a function with this name checks something. `checkout()` doesn't.
fn is_check_name(name: &str) -> bool {
    let words = words(name);
    words[0] == "test" || words.iter().any(|word| CHECKS.contains(&word.as_str()))
}

fn is_literal(expr: &Expr) -> bool {
    match expr {
        Expr::Lit(_) => true,
        Expr::Unary(node) => is_literal(&node.expr),
        _ => false,
    }
}

/// Whether this is a named constant, compared with a number that says the same again. A named text is a key that
/// others read, so a test may pin it.
fn restates(one: &Expr, other: &Expr) -> bool {
    let is_text =
        matches!(other, Expr::Lit(node) if matches!(node.lit, Lit::Str(_) | Lit::Bool(_)));
    matches!(one, Expr::Path(_))
        && last_name(one).is_some_and(|name| is_constant_name(&name))
        && is_literal(other)
        && !is_text
}

/// Finds what can give another value each time.
#[derive(Default)]
struct Runs(bool);

impl Visit<'_> for Runs {
    fn visit_expr(&mut self, node: &Expr) {
        self.0 |= matches!(
            node,
            Expr::Call(_) | Expr::MethodCall(_) | Expr::Macro(_) | Expr::Await(_)
        );
        visit::visit_expr(self, node);
    }
}

/// Whether two values are always the same: `x` and `x`, `1` and `1`, or `PORT` and `8080`.
fn is_same(left: &Expr, right: &Expr) -> bool {
    if is_literal(left) && is_literal(right) || restates(left, right) || restates(right, left) {
        return true;
    }
    let mut runs = Runs::default();
    runs.visit_expr(left);
    !runs.0 && left.to_token_stream().to_string() == right.to_token_stream().to_string()
}

fn is_always_true(expr: &Expr) -> bool {
    match expr {
        Expr::Lit(node) => matches!(&node.lit, Lit::Bool(value) if value.value),
        Expr::Binary(node) => {
            matches!(node.op, BinOp::Eq(_)) && is_same(bare(&node.left), bare(&node.right))
        }
        _ => false,
    }
}

/// Looks for something that fails a test when the code is wrong.
struct Checks<'a> {
    imports: &'a Imports,
    /// The functions of the file's tests that check something.
    helpers: &'a HashSet<String>,
    found: bool,
}

impl Checks<'_> {
    fn is_in(block: &Block, imports: &Imports, helpers: &HashSet<String>) -> bool {
        let mut checks = Checks {
            imports,
            helpers,
            found: false,
        };
        checks.visit_block(block);
        checks.found
    }

    fn is_check(&self, path: &str) -> bool {
        let (modules, name) = path.rsplit_once("::").unwrap_or(("", path));
        is_check_name(name)
            || self.helpers.contains(name)
            || modules.split("::").any(|part| {
                words(part)
                    .iter()
                    .any(|word| HELPERS.contains(&word.as_str()))
            })
    }
}

impl Visit<'_> for Checks<'_> {
    fn visit_expr(&mut self, node: &Expr) {
        self.found |= match node {
            Expr::Try(_) => true,
            Expr::Call(_) => called(node, self.imports).is_some_and(|path| self.is_check(&path)),
            Expr::MethodCall(node) => {
                let name = name_of(&node.method);
                is_check_name(&name) || self.helpers.contains(&name)
            }
            _ => false,
        };
        if !self.found {
            visit::visit_expr(self, node);
        }
    }

    fn visit_macro(&mut self, node: &Macro) {
        let given = arguments(node);
        self.found |= match (macros::name(node).as_str(), given.as_slice()) {
            ("assert" | "debug_assert", [value, ..]) => !is_always_true(value),
            ("assert_eq" | "debug_assert_eq", [left, right, ..]) => {
                !is_same(bare(left), bare(right))
            }
            (name, _) => !QUIET.contains(&name),
        };
        for expr in macros::expressions(node) {
            self.visit_expr(&expr);
        }
    }
}

/// The functions of a file's tests that check something, also through one another. The code under test stands in the
/// same file, and an `unwrap` of its own is no check.
fn helpers(source: &Source) -> HashSet<String> {
    let functions: Vec<_> = functions(&source.file)
        .into_iter()
        .filter(|one| source.is_test || one.is_test)
        .collect();
    let mut found = HashSet::new();
    loop {
        let more: HashSet<String> = functions
            .iter()
            .filter(|one| {
                // `fn is_send<T: Send>() {}` asks the compiler.
                let asks_compiler =
                    one.body.stmts.is_empty() && !one.signature.generics.params.is_empty();
                asks_compiler || Checks::is_in(one.body, &source.imports, &found)
            })
            .map(|one| one.name.clone())
            .collect();
        if more == found {
            return found;
        }
        found = more;
    }
}

/// What a test without a check does.
#[derive(Default)]
struct Does {
    /// Something that can panic, or that asks the compiler: `type A = B<C>;` and `let _: fn() = a;`.
    runs: bool,
    /// What is left of the assertions can't fail.
    asserts: bool,
}

impl Visit<'_> for Does {
    fn visit_expr(&mut self, node: &Expr) {
        self.runs |= matches!(
            node,
            Expr::Await(_) | Expr::Call(_) | Expr::Index(_) | Expr::MethodCall(_)
        );
        visit::visit_expr(self, node);
    }

    fn visit_macro(&mut self, node: &Macro) {
        self.asserts |= is_check_name(&macros::name(node));
        // A subscriber gets it.
        self.runs |= macros::log(node).is_some();
        for expr in macros::expressions(node) {
            self.visit_expr(&expr);
        }
    }

    fn visit_local(&mut self, node: &Local) {
        self.runs |= matches!(node.pat, Pat::Type(_));
        visit::visit_local(self, node);
    }

    fn visit_item(&mut self, node: &Item) {
        self.runs |= !matches!(node, Item::Use(_));
    }
}

/// Whether a test without a check runs code, and doesn't look as if it checked something.
///
/// On public code most of these show on purpose that nothing panics, or that something compiles. Go's
/// `unfailabletest` draws the same line.
fn only_runs(block: &Block, imports: &Imports) -> bool {
    let mut does = Does::default();
    does.visit_block(block);
    // A pause stands where the check should be, unless the clock is what the test tries out.
    does.runs
        && !does.asserts
        && (is_paused(block.to_token_stream()) || Waits::of(block, imports, None).is_empty())
}

fn failable_tests(source: &Source) -> Vec<Report> {
    let tests = tests(source);
    if tests.is_empty() {
        return Vec::new();
    }
    let helpers = helpers(source);
    tests
        .into_iter()
        .filter(|test| {
            // `-> Result<(), Error>`
            let gives_nothing = match &test.sig.output {
                ReturnType::Default => true,
                ReturnType::Type(_, given) => {
                    matches!(&**given, Type::Tuple(given) if given.elems.is_empty())
                }
            };
            gives_nothing
                && !has_attribute(test, "should_panic")
                && !has_attribute(test, "ignore")
                && !Checks::is_in(&test.block, &source.imports, &helpers)
                && !only_runs(&test.block, &source.imports)
        })
        .map(|test| {
            let name = name_of(&test.sig.ident);
            Report::at(
                test.sig.ident.span(),
                format!(
                    "{name} passes whatever the code does: assert what the code gives back, \
                     or say with #[should_panic] what it refuses"
                ),
            )
        })
        .collect()
}

// ---- plain-http

/// The crates that send a request to the address they get.
#[rustfmt::skip]
const CLIENTS: &[&str] = &[
    "async_tungstenite", "attohttpc", "awc", "hyper_util", "isahc", "minreq", "reqwest", "surf", "tokio_tungstenite", "tungstenite",
    "ureq",
];
#[rustfmt::skip]
const OPENS: &[&str] = &[
    "connect", "connect_async", "delete", "get", "head", "patch", "post", "put", "request", "uri",
];
/// What the variable of a client is called, where the code doesn't show how it is made.
const CLIENT_NAMES: &[&str] = &["agent", "client", "http", "session"];
/// They give a text back as it is, in another type.
#[rustfmt::skip]
const SAME_TEXT: &[&str] = &[
    "as_ref", "as_str", "clone", "expect", "into", "parse", "to_owned", "to_string", "unwrap",
];
/// The last names of hosts inside one machine or one network, a cluster's namespaces included:
/// `prometheus.monitoring`.
#[rustfmt::skip]
const OWN_NAMES: &[&str] = &[
    "arpa", "consul", "corp", "default", "home", "internal", "intranet", "lan", "local", "localdomain", "localhost",
    "logging", "monitoring", "observability", "prod", "production", "staging", "svc", "test",
];
/// A part of a text that the code doesn't show.
const HOLE: char = '\0';
/// `let url = format!("{url}/")` leads back to itself.
const DEEPEST: usize = 8;

/// The text of an expression, with a hole for each part that the code doesn't show.
fn text(expr: &Expr, values: &Values, depth: usize) -> String {
    let hole = || HOLE.to_string();
    if depth == DEEPEST {
        return hole();
    }
    let read = |expr: &Expr| text(expr, values, depth + 1);
    match bare(expr) {
        node @ Expr::Path(_) => match values.held(node) {
            held if std::ptr::eq(held, node) => hole(),
            held => read(held),
        },
        Expr::Binary(node) if matches!(node.op, BinOp::Add(_)) => {
            read(&node.left) + &read(&node.right)
        }
        Expr::MethodCall(node) => match name_of(&node.method).as_str() {
            // `base.join("orders")` of a `Url`
            "join" => read(&node.receiver) + "/",
            name if SAME_TEXT.contains(&name) => read(&node.receiver),
            _ => hole(),
        },
        // `Url::parse("http://...")` and `String::from("http://...")`
        node @ Expr::Call(call) => {
            let name = called(node, &HashMap::new()).unwrap_or_default();
            match (last_part(&name), call.args.first()) {
                ("from" | "from_static" | "from_str" | "parse", Some(first)) => read(first),
                _ => hole(),
            }
        }
        Expr::Macro(node) if macros::name(&node.mac) == "concat" => {
            arguments(&node.mac).iter().map(read).collect()
        }
        Expr::Macro(node) if macros::name(&node.mac) == "format" => {
            macros::format(&node.mac).map_or_else(hole, |format| filled(&format, values, depth + 1))
        }
        node => literal_text(node).unwrap_or_else(hole),
    }
}

/// The text of a `format!`, with its values in it.
fn filled(format: &macros::Format, values: &Values, depth: usize) -> String {
    let form = format.text.value();
    let mut found = String::new();
    let mut next = 0;
    let mut rest = form.as_str();
    while let Some(at) = rest.find('{') {
        found.push_str(&rest[..at]);
        let Some(end) = rest[at..].find('}') else {
            break;
        };
        let field = &rest[at + 1..at + end];
        rest = &rest[at + end + 1..];
        let name = field.split(':').next().unwrap_or_default().trim();
        let given = if name.is_empty() {
            next += 1;
            format.values.get(next - 1).map(|(_, value)| value)
        } else if let Ok(place) = name.parse::<usize>() {
            format.values.get(place).map(|(_, value)| value)
        } else {
            let named = format
                .values
                .iter()
                .find(|(given, _)| given.as_deref() == Some(name));
            named.map(|(_, value)| value).or_else(|| values.named(name))
        };
        match given {
            Some(value) => found.push_str(&text(value, values, depth)),
            None => found.push(HOLE),
        }
    }
    found + rest
}

/// The scheme and the host of an address without encryption, when the host is sure. Its first name may be one that
/// the code doesn't show: `http://{region}.example.com`.
fn plain_address(address: &str) -> Option<(&'static str, String)> {
    let lower = address.to_lowercase();
    let (scheme, rest) = if let Some(rest) = lower.strip_prefix("http://") {
        ("https", rest)
    } else {
        ("wss", lower.strip_prefix("ws://")?)
    };
    let place = rest.split(['/', '?', '#']).next()?;
    let place = place.rsplit('@').next()?;
    let host = if place.starts_with('[') {
        &place[..=place.find(']')?]
    } else {
        place.split(':').next()?
    };
    let shown = host.strip_prefix("\0.").unwrap_or(host);
    (!shown.is_empty() && !shown.contains(HOLE)).then(|| (scheme, host.replace(HOLE, "*")))
}

/// Whether a host is inside one machine or one network.
fn is_inside(host: &str) -> bool {
    match host
        .trim_matches(['[', ']'])
        .parse::<IpAddr>()
        .map(|ip| ip.to_canonical())
    {
        Ok(IpAddr::V4(ip)) => {
            let [first, second, ..] = ip.octets();
            ip.is_loopback()
                || ip.is_private()
                || ip.is_link_local()
                || ip.is_unspecified()
                // What clouds and VPNs use inside.
                || first == 100 && (64..128).contains(&second)
        }
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
        }
        Err(_) => {
            let host = host.strip_suffix('.').unwrap_or(host);
            // No public name ends in one with a hyphen: `billing.my-shop` is a service in a namespace.
            host.rsplit_once('.').is_none_or(|(_, last)| {
                OWN_NAMES.contains(&last) || last.contains('-') && !last.starts_with("xn--")
            })
        }
    }
}

/// Whether this is a client, by how it is made or by its name.
fn is_client(expr: &Expr, values: &Values, imports: &Imports, depth: usize) -> bool {
    let is_name = |name: &str| {
        words(name)
            .last()
            .is_some_and(|last| CLIENT_NAMES.contains(&last.as_str()))
    };
    let expr = bare(expr);
    if last_name(expr).is_some_and(|name| is_name(&name)) {
        return true;
    }
    // `let orders = orders.lock()` leads back to itself.
    if depth == DEEPEST {
        return false;
    }
    let held = values.held(expr);
    match held {
        // `Client::builder().build()?`, and the `client()` of `self.client()`
        Expr::MethodCall(node) => {
            is_name(&name_of(&node.method)) || is_client(&node.receiver, values, imports, depth + 1)
        }
        _ => called(held, imports).is_some_and(|path| {
            path.ends_with("Request::builder")
                || is_name(last_part(&path))
                || path
                    .split("::")
                    .next()
                    .is_some_and(|first| CLIENTS.contains(&first))
        }),
    }
}

fn plain_http(source: &Source) -> Vec<Report> {
    if source.is_test || !source.text.contains("://") {
        return Vec::new();
    }
    let mut found = Vec::new();
    Walk::file(source, false, |node, values| {
        let (opens, owner, args) = match node {
            Node::Expr(Expr::MethodCall(node)) => {
                (name_of(&node.method), &*node.receiver, &node.args)
            }
            Node::Expr(expr @ Expr::Call(node)) => {
                let path = called(expr, &source.imports).unwrap_or_default();
                (last_part(&path).to_owned(), expr, &node.args)
            }
            _ => return true,
        };
        if !OPENS.contains(&opens.as_str()) || !is_client(owner, values, &source.imports, 0) {
            return true;
        }
        // `client.request(Method::POST, url)` has it in the second place.
        let places = if opens == "request" { 2 } else { 1 };
        for address in args.iter().take(places) {
            if let Some((scheme, host)) = plain_address(&text(address, values, 0))
                && !is_inside(&host)
            {
                found.push(Report::at(
                    address.span(),
                    format!(
                        "everyone between here and {host} can read and change this, tokens and card numbers \
                         included: use {scheme}://"
                    ),
                ));
            }
        }
        true
    });
    found
}

// ---- stop-signal

/// They send a signal, and handle none.
const SENDS: &[&str] = &["kill", "killpg", "raise", "send_signal"];

/// Whether the manifest beside a file, or that of its workspace, asks `ctrlc` to handle SIGTERM too.
fn has_termination_feature(path: &str) -> bool {
    std::path::Path::new(path)
        .ancestors()
        .skip(1)
        .any(|folder| {
            std::fs::read_to_string(folder.join("Cargo.toml")).is_ok_and(|manifest| {
                manifest
                    .split_once("ctrlc")
                    .is_some_and(|(_, rest)| rest.contains("\"termination\""))
            })
        })
}

/// Whether a file is a command that a person starts in a terminal, and stops with Ctrl+C: it reads arguments, and
/// prints or asks. One that serves, or works until someone stops it, can read arguments and print too.
fn is_terminal_tool(source: &Source) -> bool {
    #[rustfmt::skip]
    const TALKS: &[&str] = &[
        "print", "println", "eprint", "eprintln", "stdin", "IsTerminal", "dialoguer", "indicatif", "rpassword",
        "crossterm", "ratatui",
    ];
    #[rustfmt::skip]
    const STAYS: &[&str] = &[
        "loop", "spawn", "worker", "workers", "queue", "consumer", "consume", "daemon", "server", "serve", "listen",
        "listener", "subscribe", "subscriber", "poll", "poller", "recv", "job", "jobs", "schedule", "scheduler",
    ];
    if !super::secrets::reads_arguments(source) || super::secrets::serves(source) {
        return false;
    }
    let names = super::secrets::idents(source.file.to_token_stream());
    names.iter().any(|name| TALKS.contains(&name.as_str()))
        && !names
            .iter()
            .flat_map(|name| words(name))
            .any(|word| STAYS.contains(&word.as_str()))
}

fn stop_signal(source: &Source) -> Vec<Report> {
    if source.is_test
        || !["ctrl_c", "ctrlc", "interrupt"]
            .iter()
            .any(|hint| source.text.contains(hint))
        || is_terminal_tool(source)
    {
        return Vec::new();
    }
    let mut first: Option<Span> = None;
    let mut handles_term = false;
    Walk::file(source, false, |node, _| {
        let Node::Expr(expr) = node else { return true };
        if let Expr::Path(node) = expr {
            let path = full_path(&node.path, &source.imports);
            handles_term |=
                path.ends_with("SignalKind::terminate") || last_part(&path) == "SIGTERM";
        }
        if let Expr::MethodCall(node) = expr {
            return !SENDS.contains(&name_of(&node.method).as_str());
        }
        let Some(path) = called(expr, &source.imports) else {
            return true;
        };
        if path == "tokio::signal::ctrl_c" || path.ends_with("SignalKind::interrupt") {
            first.get_or_insert_with(|| expr.span());
        }
        if path == "ctrlc::set_handler" && !has_termination_feature(&source.path) {
            first.get_or_insert_with(|| expr.span());
        }
        !SENDS.contains(&last_part(&path))
    });
    let message = "Kubernetes, Docker and systemd stop a service with SIGTERM, and this file handles only SIGINT: \
                   wait for SignalKind::terminate() too";
    // One handler for SIGTERM mends the file.
    let reported = first.filter(|_| !handles_term);
    reported
        .map(|span| Report::at(span, message))
        .into_iter()
        .collect()
}

// ---- telemetry-keys

/// There is one for each user, request or event. Their IDs belong on a span, and on no metric.
#[rustfmt::skip]
const ENTITIES: &[&str] = &[
    "user", "enduser", "request", "req", "session", "trace", "span", "order", "customer", "account", "device",
    "message", "msg", "event", "transaction", "payment", "correlation", "conversation", "visitor",
];
/// A last word that leaves one value for each ID: `user_id_hash`.
const SAME_ID: &[&str] = &["value", "raw", "hash"];
const VECTORS: &[&str] = &[
    "CounterVec",
    "GaugeVec",
    "HistogramVec",
    "IntCounterVec",
    "IntGaugeVec",
];
const INSTRUMENTS: &[&str] = &["counter", "gauge", "histogram"];

/// Whether a label with this name takes a new value for each user, request or event.
fn is_unbounded(key: &str) -> bool {
    let mut words = words(key);
    while words.len() > 1
        && words
            .last()
            .is_some_and(|last| SAME_ID.contains(&last.as_str()))
    {
        words.pop();
    }
    let is_entity = |word: &str| ENTITIES.contains(&word);
    match words.as_slice() {
        [.., entity, last] if last == "id" || last == "ids" => is_entity(entity),
        [.., last] => last == "uuid" || last.strip_suffix("id").is_some_and(is_entity),
        [] => false,
    }
}

/// Whether this names a constant. It holds one text, whatever its name says: `trace::ENDUSER_ID`.
fn is_constant_name(name: &str) -> bool {
    name.contains(|letter: char| letter.is_uppercase())
        && !name.contains(|letter: char| letter.is_lowercase())
}

/// The variable that makes a name or a key a new one each time: `order_id` in `format!("order {order_id}")`.
/// What a function makes of one is another value.
fn dynamic(expr: &Expr) -> Option<String> {
    let expr = bare(expr);
    let name = match expr {
        Expr::Path(_) => last_name(expr).filter(|name| !is_constant_name(name))?,
        Expr::Field(node) => {
            let name = last_name(expr)?;
            last_name(&node.base).map_or_else(|| name.clone(), |owner| format!("{owner}.{name}"))
        }
        Expr::Binary(node) => return dynamic(&node.left).or_else(|| dynamic(&node.right)),
        Expr::MethodCall(node) if SAME_TEXT.contains(&name_of(&node.method).as_str()) => {
            return dynamic(&node.receiver);
        }
        Expr::Macro(node) => {
            let format = macros::format(&node.mac)?;
            return format.into_expressions().iter().find_map(dynamic);
        }
        _ => return None,
    };
    let is_id = ["id", "self.id", "uuid"].contains(&name.as_str());
    (is_id || is_unbounded(&name) || is_personal(&name)).then_some(name)
}

/// Whether a value is a yes, a no, a count or a text of the code itself, whatever its key is.
fn is_fact(value: &Expr) -> bool {
    match value {
        Expr::Lit(_) => true,
        // `tracing::field::Empty` is filled later, by a `record`.
        Expr::Path(_) => last_name(value).is_some_and(|name| name == "Empty"),
        Expr::Unary(node) => matches!(node.op, UnOp::Not(_)),
        Expr::Cast(node) => is_fact(&node.expr),
        Expr::Binary(node) => matches!(
            node.op,
            BinOp::Eq(_) | BinOp::Ne(_) | BinOp::Lt(_) | BinOp::Le(_) | BinOp::Gt(_) | BinOp::Ge(_)
        ),
        Expr::MethodCall(node) => {
            let name = name_of(&node.method);
            name == "len" || name == "count" || name.starts_with("is_")
        }
        _ => false,
    }
}

/// OpenTelemetry's attribute for the query of a request, which the HTTP instrumentation writes too:
/// <https://opentelemetry.io/docs/specs/semconv/registry/attributes/url/>
const QUERY: &str = "url.query";

/// What the names of one call or macro are for.
#[derive(Clone, Copy, PartialEq)]
enum On {
    Span,
    Metric,
}

struct Telemetry<'a> {
    source: &'a Source,
    found: Vec<Report>,
}

impl Telemetry<'_> {
    fn method_call(&mut self, node: &ExprMethodCall, values: &Values) {
        let method = name_of(&node.method);
        let args: Vec<&Expr> = node.args.iter().collect();
        let owner = owner_word(&node.receiver);
        match (method.as_str(), args.as_slice()) {
            ("start" | "start_with_context" | "span_builder" | "in_span", [name, ..])
                if owner == "tracer" =>
            {
                self.name(name);
            }
            (method, [name, ..])
                if method.split_once('_').is_some_and(|(kind, name)| {
                    ["f64", "i64", "u64"].contains(&kind)
                        && INSTRUMENTS.iter().any(|one| name.ends_with(one))
                }) =>
            {
                self.name(name);
            }
            ("add" | "record" | "observe", [_, labels]) if owner != "span" => {
                self.items(labels, On::Metric, values);
            }
            // `tracing_opentelemetry` takes the key and the value apart.
            ("set_attribute" | "record", [key, value]) if owner == "span" => {
                self.key(key, Some(value), On::Span, values);
            }
            ("set_attribute", [one]) if owner == "span" => self.item(one, On::Span, values),
            ("set_attributes", [list]) | ("add_event", [_, list]) if owner == "span" => {
                self.items(list, On::Span, values);
            }
            ("with_attributes", [list]) if owner == "span_builder" => {
                self.items(list, On::Span, values);
            }
            _ => {}
        }
    }

    fn call(&mut self, expr: &Expr, node: &ExprCall, values: &Values) {
        let Some(path) = called(expr, &self.source.imports) else {
            return;
        };
        let owner = path.rsplit("::").nth(1).unwrap_or_default();
        if !path.ends_with("::new") {
            return;
        }
        if VECTORS.contains(&owner)
            && let Some(labels) = node.args.get(1)
        {
            for key in list(labels, values) {
                self.key(&key, None, On::Metric, values);
            }
        } else if ["HistogramOpts", "Opts"].contains(&owner)
            && let Some(name) = node.args.first()
        {
            self.name(name);
        }
    }

    fn macro_call(&mut self, node: &Macro, values: &Values) {
        let name = macros::name(node);
        if name.starts_with("register_") {
            let args = arguments(node);
            if let Some(name) = args.first() {
                self.name(name);
            }
            if name.contains("_vec")
                && let Some(labels) = args.last()
            {
                for key in list(labels, values) {
                    self.key(&key, None, On::Metric, values);
                }
            }
        } else if INSTRUMENTS.contains(&name.as_str()) {
            // `counter!("orders", "route" => route)` of `metrics`
            let Ok((name, labels)) = labels.parse2(node.tokens.clone()) else {
                return;
            };
            self.name(&name);
            for (key, value) in labels {
                self.key(&key, Some(&value), On::Metric, values);
            }
        } else if name.ends_with("span") {
            for field in macros::log(node).into_iter().flat_map(|log| log.fields) {
                if !is_fact(&field.value) {
                    self.checked(&field.name, field.span, On::Span);
                }
            }
        }
    }

    fn name(&mut self, expr: &Expr) {
        if let Some(name) = dynamic(expr) {
            self.found.push(Report::at(
                expr.span(),
                format!(
                    "{name} makes a new name for each value, so nothing adds up under one: \
                     give it a fixed name, and put the value on the span as an attribute"
                ),
            ));
        }
    }

    fn items(&mut self, expr: &Expr, on: On, values: &Values) {
        for item in list(expr, values) {
            self.item(&item, on, values);
        }
    }

    /// Reads `KeyValue::new("route", route)`.
    fn item(&mut self, expr: &Expr, on: On, values: &Values) {
        let held = values.held(expr);
        if let Expr::Call(node) = held
            && called(held, &self.source.imports)
                .is_some_and(|path| path.ends_with("KeyValue::new"))
            && let Some(key) = node.args.first()
        {
            self.key(key, node.args.get(1), on, values);
        }
    }

    fn key(&mut self, expr: &Expr, value: Option<&Expr>, on: On, values: &Values) {
        let constant = || last_name(expr).filter(|name| is_constant_name(name));
        if let Some(key) = literal_text(values.held(expr)).or_else(constant) {
            if !value.is_some_and(is_fact) {
                self.checked(&key, expr.span(), on);
            }
        } else if let Some(name) = dynamic(expr) {
            self.found.push(Report::at(
                expr.span(),
                format!("{name} makes a new key for each value: give it a fixed key, and put {name} in the value"),
            ));
        }
    }

    fn checked(&mut self, key: &str, span: Span, on: On) {
        let message = if on == On::Metric && is_unbounded(key) {
            format!(
                "the label {key} takes a new value for each user or request, and every value is a new time series: \
                 drop it, and put the ID on the span or in the log"
            )
        } else if is_personal(key) && (on == On::Metric || key != QUERY) {
            let place = if on == On::Metric {
                "a metric"
            } else {
                "a span"
            };
            format!(
                "{key} is personal data or a secret, and more people read {place} than the database: \
                 drop it, or put the user's ID on the span"
            )
        } else {
            return;
        };
        self.found.push(Report::at(span, message));
    }
}

/// What a method is called on: `span` for `current_span`, `cx.span()` and `Span::current()`.
fn owner_word(expr: &Expr) -> String {
    let name = match bare(expr) {
        Expr::MethodCall(node) => {
            let name = name_of(&node.method);
            if name == "span_builder" {
                return name;
            }
            // `tracer.span_builder("a").with_kind(kind)`
            let inner = owner_word(&node.receiver);
            if inner == "span_builder" {
                return inner;
            }
            name
        }
        node @ Expr::Call(_) => {
            let path = called(node, &HashMap::new()).unwrap_or_default();
            path.rsplit("::").nth(1).unwrap_or_default().to_owned()
        }
        node => last_name(node).unwrap_or_default(),
    };
    words(&name).pop().unwrap_or_default()
}

/// The items of `&[a, b]`, `vec![a, b]`, or of a variable that holds one.
fn list(expr: &Expr, values: &Values) -> Vec<Expr> {
    match values.held(expr) {
        Expr::Array(node) => node.elems.iter().cloned().collect(),
        Expr::Macro(node) if macros::name(&node.mac) == "vec" => arguments(&node.mac),
        _ => Vec::new(),
    }
}

/// Reads `"orders", "route" => route, "status" => status`.
fn labels(input: ParseStream<'_>) -> syn::Result<(Expr, Vec<(Expr, Expr)>)> {
    let name = input.parse()?;
    let mut found = Vec::new();
    while input.parse::<Option<Token![,]>>()?.is_some() && !input.is_empty() {
        let key = input.parse()?;
        input.parse::<Token![=>]>()?;
        found.push((key, input.parse()?));
    }
    Ok((name, found))
}

fn telemetry_keys(source: &Source) -> Vec<Report> {
    let hints = [
        "span", "Span", "tracer", "KeyValue", "counter", "Counter", "gauge", "Gauge", "istogram",
        "Opts",
    ];
    if !hints.iter().any(|hint| source.text.contains(hint)) {
        return Vec::new();
    }
    let mut telemetry = Telemetry {
        source,
        found: Vec::new(),
    };
    Walk::file(source, true, |node, values| {
        match node {
            Node::Expr(Expr::MethodCall(node)) => telemetry.method_call(node, values),
            Node::Expr(expr @ Expr::Call(node)) => {
                telemetry.call(expr, node, values);
            }
            Node::Expr(_) => {}
            Node::Macro(node) => telemetry.macro_call(node, values),
        }
        true
    });
    telemetry.found
}

// ---- test-clock

/// These tests drive a real browser or a real service, whose clock nobody can fake.
const REAL: &[&str] = &["e2e", "integration"];

/// Where the last `assert!` or the like of a block stands. A stand-in for slow code asserts nothing after its sleep,
/// and may well have an `unwrap`.
fn last_assert(block: &Block) -> Option<LineColumn> {
    struct Asserts(Option<LineColumn>);
    impl Visit<'_> for Asserts {
        fn visit_macro(&mut self, node: &Macro) {
            let name = macros::name(node);
            if name == "panic" || words(&name).iter().any(|word| word == "assert") {
                self.0 = Some(node.span().start());
            }
        }
    }
    let mut found = Asserts(None);
    found.visit_block(block);
    found.0
}

/// Whether a test runs on a clock of `tokio` that stands still: `start_paused = true`, `.start_paused(true)`, or a call
/// of `pause()` that is no method.
fn is_paused(tokens: TokenStream) -> bool {
    let tokens: Vec<TokenTree> = tokens.into_iter().collect();
    let text = |at: usize| tokens.get(at).map(ToString::to_string).unwrap_or_default();
    tokens.iter().enumerate().any(|(at, token)| match token {
        TokenTree::Ident(name) if name == "start_paused" => {
            text(at + 1) == "=" && text(at + 2) == "true" || text(at + 1) == "(true)"
        }
        TokenTree::Ident(name) if name == "pause" => {
            text(at + 1) == "()" && (at == 0 || text(at - 1) != ".")
        }
        TokenTree::Group(group) => is_paused(group.stream()),
        _ => false,
    })
}

/// Whether this is `0`, `false`, `None`, `Err(Empty)`, `""`, `[]` or `vec![]`.
fn is_nothing(expr: &Expr) -> bool {
    match bare(expr) {
        Expr::Lit(node) => match &node.lit {
            Lit::Bool(value) => !value.value,
            Lit::Int(value) => value.base10_digits() == "0",
            Lit::Str(value) => value.value().is_empty(),
            _ => false,
        },
        Expr::Array(node) => node.elems.is_empty(),
        Expr::Macro(node) => macros::name(&node.mac) == "vec" && node.mac.tokens.is_empty(),
        node @ Expr::Path(_) => last_name(node).is_some_and(|name| name == "None"),
        Expr::Call(node) => last_name(&node.func).is_some_and(|name| name == "Err"),
        _ => false,
    }
}

/// Whether this is `matches!(jobs.try_recv(), Err(_))`.
fn matches_nothing(node: &Macro) -> bool {
    let pattern = |input: ParseStream<'_>| {
        input.parse::<Expr>()?;
        input.parse::<Token![,]>()?;
        input.parse::<TokenStream>()
    };
    macros::name(node) == "matches"
        && pattern.parse2(node.tokens.clone()).is_ok_and(|pattern| {
            let first = pattern.into_iter().next();
            matches!(first, Some(TokenTree::Ident(name)) if name == "Err" || name == "None")
        })
}

/// Whether a statement checks that something didn't happen: no signal says so, and a test has to wait.
fn expects_nothing(statement: &Stmt) -> bool {
    let Stmt::Macro(node) = statement else {
        return false;
    };
    let given = arguments(&node.mac);
    match (macros::name(&node.mac).as_str(), given.as_slice()) {
        ("assert", [value, ..]) => match value {
            Expr::Unary(node) => matches!(node.op, UnOp::Not(_)),
            Expr::MethodCall(node) => {
                let name = name_of(&node.method);
                ["is_empty", "is_err", "is_none", "is_pending"].contains(&name.as_str())
            }
            Expr::Binary(node) => matches!(node.op, BinOp::Eq(_)) && is_nothing(&node.right),
            Expr::Macro(node) => matches_nothing(&node.mac),
            _ => false,
        },
        ("assert_eq", [left, right, ..]) => is_nothing(left) || is_nothing(right),
        _ => false,
    }
}

/// Whether a name stands somewhere in the code.
fn names(tokens: TokenStream, wanted: &str) -> bool {
    tokens.into_iter().any(|token| match token {
        TokenTree::Ident(name) => name == wanted,
        TokenTree::Group(group) => names(group.stream(), wanted),
        _ => false,
    })
}

/// Whether the check after the statement at `at` shows that nothing came, or that nothing changed.
fn shows_nothing(block: &Block, at: usize) -> bool {
    let (before, rest) = block.stmts.split_at(at + 1);
    let Some(mut check) = rest.first() else {
        return false;
    };
    let is_assert =
        matches!(check, Stmt::Macro(node) if macros::name(&node.mac).starts_with("assert"));
    let text = |node: &Stmt| node.to_token_stream().to_string();
    // The same check stands before the wait too.
    if is_assert && before.iter().any(|node| text(node) == text(check)) {
        return true;
    }
    // `let queued = !writer.is_finished();` observes that a spawned task is still blocked.
    if let Stmt::Local(node) = check
        && let Some(init) = &node.init
        && let Expr::Unary(unary) = bare(&init.expr)
        && matches!(unary.op, UnOp::Not(_))
        && matches!(bare(&unary.expr), Expr::MethodCall(call) if name_of(&call.method) == "is_finished")
    {
        return true;
    }
    // `let rows = load();` looks, and the next statement about `rows` checks.
    if let Stmt::Local(node) = check
        && let Some(name) = pattern_name(&node.pat)
    {
        let about = |node: &&Stmt| names(node.to_token_stream(), &name);
        check = rest[1..].iter().find(about).unwrap_or(check);
    }
    expects_nothing(check) || compares_with_before(check, before, rest)
}

/// Whether a check holds what is there now against what the same call gave before the wait:
/// `let before = rows(); sleep(...); assert_eq!(rows(), before);`.
fn compares_with_before(check: &Stmt, before: &[Stmt], after: &[Stmt]) -> bool {
    let Stmt::Macro(node) = check else {
        return false;
    };
    let given = arguments(&node.mac);
    let [left, right, ..] = given.as_slice() else {
        return false;
    };
    let value = |name: &Expr, block: &[Stmt]| {
        let name = last_name(name).filter(|_| matches!(name, Expr::Path(_)))?;
        block.iter().rev().find_map(|statement| match statement {
            Stmt::Local(node) if pattern_name(&node.pat).as_ref() == Some(&name) => {
                let value = &node.init.as_ref()?.expr;
                // A number that the test wrote down says what it waits for.
                (!is_literal(value)).then(|| value.to_token_stream().to_string())
            }
            _ => None,
        })
    };
    let now = |expr: &Expr| value(expr, after).unwrap_or(expr.to_token_stream().to_string());
    macros::name(&node.mac) == "assert_eq"
        && [(left, right), (right, left)]
            .iter()
            .any(|(old, new)| value(old, before).is_some_and(|old| old == now(new)))
}

/// Whether a sleep sits immediately between acquiring a lock + spawning a task and releasing that lock,
/// with no assertion before release and a short duration (< 500ms), letting the task queue behind the lock.
fn holds_lock_across_sleep(block: &Block, at: usize, duration: Option<&Expr>) -> bool {
    if !is_short_lock_wait(duration) {
        return false;
    }
    let (before, after_inc) = block.stmts.split_at(at);
    let after = &after_inc[1..];
    if before.is_empty() || after.is_empty() {
        return false;
    }
    let mut lock_vars = HashSet::new();
    let mut has_sql_lock = false;
    let mut has_spawn = false;
    for stmt in before {
        let code = stmt.to_token_stream().to_string();
        if code.contains("spawn") {
            has_spawn = true;
        }
        if code.contains("BEGIN IMMEDIATE") || code.contains("BEGIN EXCLUSIVE") {
            has_sql_lock = true;
        }
        if let Stmt::Local(local) = stmt
            && let Some(name) = pattern_name(&local.pat)
            && let Some(init) = &local.init
            && acquires_lock(&init.expr)
        {
            lock_vars.insert(name);
        }
    }
    if !has_spawn || (lock_vars.is_empty() && !has_sql_lock) {
        return false;
    }
    let releases = |stmt: &Stmt| {
        let code = stmt.to_token_stream().to_string();
        (has_sql_lock && (code.contains("COMMIT") || code.contains("ROLLBACK")))
            || lock_vars.iter().any(|var| {
                code.contains(&format!("drop ({var})"))
                    || code.contains(&format!("{var} . release"))
                    || code.contains(&format!("{var} . unlock"))
            })
    };
    let Some(release_pos) = after.iter().position(releases) else {
        return false;
    };
    // Any assertion before the lock is released means the sleep is waiting for a side effect, not lock queueing.
    !after[..release_pos]
        .iter()
        .any(|stmt| stmt.to_token_stream().to_string().contains("assert"))
}

fn is_short_lock_wait(duration: Option<&Expr>) -> bool {
    let Some(expr) = duration else {
        return false;
    };
    let Expr::Call(call) = bare(expr) else {
        return false;
    };
    let Some(name) = last_name(&call.func) else {
        return false;
    };
    let first = call.args.first().and_then(uint_literal);
    match name.as_str() {
        "from_millis" => first.is_some_and(|ms| ms < 500),
        "from_micros" => first.is_some_and(|us| us < 500_000),
        "from_nanos" => first.is_some_and(|ns| ns < 500_000_000),
        "new" => {
            let second = call.args.iter().nth(1).and_then(uint_literal);
            first == Some(0) && second.is_some_and(|ns| ns < 500_000_000)
        }
        _ => false,
    }
}

fn uint_literal(expr: &Expr) -> Option<u64> {
    match bare(expr) {
        Expr::Lit(syn::ExprLit {
            lit: Lit::Int(n), ..
        }) => n.base10_parse::<u64>().ok(),
        _ => None,
    }
}

fn acquires_lock(expr: &Expr) -> bool {
    struct LockCall(bool);
    impl Visit<'_> for LockCall {
        fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
            let name = name_of(&node.method);
            let parts = words(&name);
            let is_rw_write = name == "write"
                && node.args.is_empty()
                && !last_name(&node.receiver).is_some_and(|r| {
                    words(&r).iter().any(|w| {
                        matches!(
                            w.as_str(),
                            "file"
                                | "writer"
                                | "buf"
                                | "stream"
                                | "out"
                                | "stdout"
                                | "stderr"
                                | "socket"
                        )
                    })
                });
            let is_mutex_lock = (matches!(name.as_str(), "lock" | "try_lock")
                || parts.first().is_some_and(|w| w == "lock"))
                && node.args.is_empty();
            if is_rw_write || is_mutex_lock {
                self.0 = true;
            }
            visit::visit_expr_method_call(self, node);
        }
    }
    let mut found = LockCall(false);
    found.visit_expr(expr);
    found.0
}

/// Whether a sleep inside a loop computes bounded sub-millisecond jitter
/// (`Duration::from_micros(trial * 97 % 2000)` or `Duration::from_nanos(x & 0xfff)`).
fn is_computed_subms_jitter(duration: &Expr, in_loop: bool) -> bool {
    if !in_loop {
        return false;
    }
    let Expr::Call(call) = bare(duration) else {
        return false;
    };
    let max_bound = match last_name(&call.func).as_deref() {
        Some("from_micros") => 5_000_u64,
        Some("from_nanos") => 5_000_000_u64,
        _ => return false,
    };
    call.args
        .first()
        .is_some_and(|arg| is_bounded_expr(arg, max_bound))
}

fn is_bounded_expr(expr: &Expr, max_bound: u64) -> bool {
    match bare(expr) {
        Expr::Binary(bin) if matches!(bin.op, BinOp::Rem(_) | BinOp::BitAnd(_)) => {
            !is_literal(&bin.left)
                && uint_literal(&bin.right).is_some_and(|bound| bound <= max_bound)
        }
        Expr::MethodCall(call) if call.method == "min" && call.args.len() == 1 => {
            !is_literal(&call.receiver)
                && call
                    .args
                    .first()
                    .and_then(uint_literal)
                    .is_some_and(|bound| bound <= max_bound)
        }
        _ => false,
    }
}

/// Whether a sleep lasts no time: `Duration::ZERO` and `Duration::from_millis(0)`.
fn is_zero(duration: &Expr) -> bool {
    match duration {
        Expr::Path(_) => last_name(duration).is_some_and(|name| name == "ZERO"),
        Expr::Call(node) => node.args.first().is_none_or(is_nothing),
        _ => false,
    }
}

/// Finds the sleeps of a function that wait for a set time and for nothing else.
struct Waits<'a> {
    imports: &'a Imports,
    loops: Vec<&'a Expr>,
    /// The block that is read, and the place in it.
    place: Option<(&'a Block, usize)>,
    /// In a function that no runner calls, where its last assertion stands. A sleep after it is no wait.
    until: Option<LineColumn>,
    found: Vec<(Span, &'static str)>,
}

impl<'a> Waits<'a> {
    fn of(
        block: &'a Block,
        imports: &'a Imports,
        until: Option<LineColumn>,
    ) -> Vec<(Span, &'static str)> {
        let mut waits = Self {
            imports,
            loops: Vec::new(),
            place: None,
            until,
            found: Vec::new(),
        };
        waits.visit_block(block);
        waits.found
    }

    /// Reads code that runs beside the test.
    fn inner(&mut self, block: &'a Block) {
        if let Some(last) = last_assert(block) {
            let outer = self.until.replace(last);
            self.visit_block(block);
            self.until = outer;
        }
    }

    fn sleep(&mut self, expr: &Expr, wanted: &'static str) {
        if let Expr::Call(node) = expr
            && called(expr, self.imports).is_some_and(|path| path == wanted)
            && !node.args.first().is_none_or(is_zero)
            && !node
                .args
                .first()
                .is_some_and(|arg| is_computed_subms_jitter(arg, !self.loops.is_empty()))
            && self.until.is_none_or(|until| expr.span().start() < until)
            && !self.place.is_some_and(|(block, at)| {
                shows_nothing(block, at) || holds_lock_across_sleep(block, at, node.args.first())
            })
            && !self.loops.iter().any(|one| Polling::new(one).polls())
        {
            self.found.push((expr.span(), wanted));
        }
    }
}

impl<'a> Visit<'a> for Waits<'a> {
    fn visit_block(&mut self, node: &'a Block) {
        let outer = self.place;
        for (at, statement) in node.stmts.iter().enumerate() {
            self.place = Some((node, at));
            self.visit_stmt(statement);
        }
        self.place = outer;
    }

    fn visit_expr(&mut self, node: &'a Expr) {
        match node {
            // `timeout(limit, sleep(long)).await` waits for no sleep.
            Expr::Await(node) => {
                self.sleep(&node.base, "tokio::time::sleep");
                self.sleep(&node.base, "tokio::time::sleep_until");
            }
            Expr::Call(_) => self.sleep(node, "std::thread::sleep"),
            // A closure that sleeps and then asserts nothing stands in for slow code.
            Expr::Closure(closure) => {
                if let Expr::Block(body) = &*closure.body {
                    self.inner(&body.block);
                }
                return;
            }
            Expr::Async(body) => {
                self.inner(&body.block);
                return;
            }
            // `runtime.block_on(async { ... })` is the test itself.
            Expr::MethodCall(call) if call.method == "block_on" => {
                if let Some(Expr::Async(body)) = call.args.first() {
                    self.visit_block(&body.block);
                    return;
                }
            }
            _ => {}
        }
        let is_loop = matches!(node, Expr::ForLoop(_) | Expr::Loop(_) | Expr::While(_));
        if is_loop {
            self.loops.push(node);
        }
        visit::visit_expr(self, node);
        if is_loop {
            self.loops.pop();
        }
    }

    // `functions` gives each function that stands in another.
    fn visit_item_fn(&mut self, _: &'a ItemFn) {}
}

/// A loop around a pause. It polls when it ends because what it looks at has changed.
///
/// A loop that looks only at the clock, at its own count or at the row of a table is a fixed wait. Go's `testclock`
/// draws the same line, and `invariants/test-clock.md` holds the cases.
struct Polling<'a> {
    node: &'a Expr,
    /// The names that the loop itself moves on: its rows, and its count.
    own: HashSet<String>,
    /// What each variable gets in the loop.
    given: Vec<(String, &'a Expr)>,
    /// What `&mut` lends to something else.
    lent: HashSet<String>,
}

impl<'a> Polling<'a> {
    fn new(node: &'a Expr) -> Self {
        let mut found = Self {
            node,
            own: HashSet::new(),
            given: Vec::new(),
            lent: HashSet::new(),
        };
        if let Expr::ForLoop(node) = node {
            let mut names = Variables::default();
            names.visit_pat(&node.pat);
            found.own.extend(names.times.into_keys());
        }
        found.visit_expr(node);
        found
    }

    fn polls(&self) -> bool {
        let (body, label) = match self.node {
            Expr::While(node) if self.can_change(&node.cond, 0) => return true,
            Expr::While(node) => (&node.body, &node.label),
            Expr::Loop(node) => (&node.body, &node.label),
            Expr::ForLoop(node) => (&node.body, &node.label),
            _ => return false,
        };
        let mut exits = Exits {
            polling: self,
            label: label.as_ref(),
            is_inner: false,
            is_answer: false,
            found: false,
        };
        exits.visit_block(body);
        exits.found
    }

    /// Whether this is the clock, the loop's own count, or a sum with one of them.
    fn counts(&self, expr: &Expr) -> bool {
        match expr {
            Expr::Binary(node) => self.counts(&node.left) || self.counts(&node.right),
            Expr::Call(_) => called(expr, &HashMap::new()).is_some_and(|path| {
                path.ends_with("Instant::now") || path.ends_with("SystemTime::now")
            }),
            Expr::MethodCall(node) => {
                node.method == "elapsed"
                    || node.method == "duration_since"
                    || self.counts(&node.receiver)
            }
            Expr::Field(node) => self.counts(&node.base),
            Expr::Index(node) => self.counts(&node.expr),
            Expr::Cast(node) => self.counts(&node.expr),
            Expr::Paren(node) => self.counts(&node.expr),
            Expr::Reference(node) => self.counts(&node.expr),
            Expr::Path(_) => last_name(expr).is_some_and(|name| self.own.contains(&name)),
            _ => false,
        }
    }

    /// Whether a value can be another one after a pause, for a reason other than time or the count.
    fn can_change(&self, expr: &Expr, depth: usize) -> bool {
        let is_joined =
            matches!(expr, Expr::Binary(node) if matches!(node.op, BinOp::And(_) | BinOp::Or(_)));
        if !is_joined && self.counts(expr) || depth == DEEPEST {
            return false;
        }
        match expr {
            Expr::Path(_) => {
                let name = last_name(expr).unwrap_or_default();
                self.lent.contains(&name)
                    || self
                        .given
                        .iter()
                        .any(|(given, value)| *given == name && self.can_change(value, depth + 1))
            }
            Expr::Binary(node) => {
                self.can_change(&node.left, depth) || self.can_change(&node.right, depth)
            }
            Expr::Unary(node) => {
                matches!(node.op, UnOp::Deref(_)) || self.can_change(&node.expr, depth)
            }
            Expr::Let(node) => self.can_change(&node.expr, depth),
            Expr::Paren(node) => self.can_change(&node.expr, depth),
            Expr::Reference(node) => self.can_change(&node.expr, depth),
            Expr::Cast(node) => self.can_change(&node.expr, depth),
            Expr::Tuple(node) => node.elems.iter().any(|one| self.can_change(one, depth)),
            // `matches!(state, State::Ready)`
            Expr::Macro(node) => {
                let given = macros::expressions(&node.mac);
                given.is_empty() || given.iter().any(|one| self.can_change(one, depth))
            }
            Expr::Lit(_) => false,
            _ => true,
        }
    }
}

impl<'a> Visit<'a> for Polling<'a> {
    fn visit_expr(&mut self, node: &'a Expr) {
        match node {
            Expr::Assign(node) => {
                self.given
                    .extend(last_name(&node.left).map(|name| (name, &*node.right)));
            }
            Expr::Binary(node) if matches!(node.op, BinOp::AddAssign(_) | BinOp::SubAssign(_)) => {
                if let Some(name) = last_name(&node.left) {
                    if is_literal(&node.right) {
                        self.own.insert(name);
                    } else {
                        self.given.push((name, &node.right));
                    }
                }
            }
            Expr::Reference(node) if node.mutability.is_some() => {
                self.lent.extend(last_name(&node.expr));
            }
            _ => {}
        }
        visit::visit_expr(self, node);
    }

    fn visit_local(&mut self, node: &'a Local) {
        if let (Some(name), Some(init)) = (pattern_name(&node.pat), &node.init) {
            self.given.push((name, &init.expr));
        }
        visit::visit_local(self, node);
    }
}

/// Looks for a `return`, or a `break` that is the loop's own, which is taken because something changed.
struct Exits<'a> {
    polling: &'a Polling<'a>,
    label: Option<&'a Label>,
    is_inner: bool,
    /// Whether something that can change decided that the code comes here.
    is_answer: bool,
    found: bool,
}

impl Exits<'_> {
    fn within(&mut self, is_answer: bool, read: impl FnOnce(&mut Self)) {
        let before = self.is_answer;
        self.is_answer |= is_answer;
        read(self);
        self.is_answer = before;
    }
}

impl Visit<'_> for Exits<'_> {
    fn visit_block(&mut self, node: &Block) {
        let before = self.is_answer;
        for statement in &node.stmts {
            self.visit_stmt(statement);
            // `let Ok(state) = load() else { continue };` and `if !is_ready() { continue; }` decide on what follows.
            let decides = match statement {
                Stmt::Local(node) => node
                    .init
                    .as_ref()
                    .filter(|init| init.diverge.is_some())
                    .map(|init| &*init.expr),
                Stmt::Expr(Expr::If(node), _) if skips(&node.then_branch) => Some(&*node.cond),
                _ => None,
            };
            self.is_answer |= decides.is_some_and(|expr| self.polling.can_change(expr, 0));
        }
        self.is_answer = before;
    }

    fn visit_expr(&mut self, node: &Expr) {
        match node {
            Expr::Return(_) => self.found |= self.is_answer,
            Expr::Break(node) => {
                let is_own = match (&node.label, self.label) {
                    (Some(label), Some(own)) => label.ident == own.name.ident,
                    (Some(_), None) => false,
                    (None, _) => !self.is_inner,
                };
                self.found |= is_own && self.is_answer;
            }
            Expr::If(node) => {
                let is_answer = self.polling.can_change(&node.cond, 0);
                self.within(is_answer, |exits| visit::visit_expr_if(exits, node));
            }
            Expr::Match(node) => {
                let is_answer = self.polling.can_change(&node.expr, 0);
                self.within(is_answer, |exits| visit::visit_expr_match(exits, node));
            }
            Expr::ForLoop(_) | Expr::Loop(_) | Expr::While(_) => {
                let outer = std::mem::replace(&mut self.is_inner, true);
                visit::visit_expr(self, node);
                self.is_inner = outer;
            }
            Expr::Closure(_) | Expr::Async(_) => {}
            _ => visit::visit_expr(self, node),
        }
    }

    fn visit_item_fn(&mut self, _: &ItemFn) {}
}

/// Whether a block ends in `continue`.
fn skips(block: &Block) -> bool {
    matches!(block.stmts.last(), Some(Stmt::Expr(Expr::Continue(_), _)))
}

fn test_clock(source: &Source) -> Vec<Report> {
    let mut parts = source.path.trim_end_matches(".rs").split(['/', '_', '-']);
    if !source.text.contains("sleep") || parts.any(|part| REAL.contains(&part)) {
        return Vec::new();
    }
    let tests = tests(source);
    let mut found = Vec::new();
    for function in functions(&source.file) {
        let test = tests
            .iter()
            .find(|test| std::ptr::eq(&raw const *test.block, function.body));
        let is_helper = test.is_none() && (source.is_test || function.is_test);
        let until = is_helper.then(|| last_assert(function.body)).flatten();
        let tokens = test.map_or_else(
            || function.body.to_token_stream(),
            |test| test.to_token_stream(),
        );
        if test.is_none() && until.is_none() || is_paused(tokens) {
            continue;
        }
        for (span, name) in Waits::of(function.body, &source.imports, until) {
            let instead = if name.starts_with("tokio::") {
                "or run the test with start_paused = true"
            } else {
                "or give the code a clock that the test moves"
            };
            found.push(Report::at(
                span,
                format!(
                    "{name} is too short on a busy machine and too long on every other one: \
                     wait for the thing itself, {instead}"
                ),
            ));
        }
    }
    found
}

// ---- blocking-in-async

const BLOCKING_IN_ASYNC: &str = "blocking I/O or sleep inside async code parks a worker thread and stalls other tasks: \
                                 use the async equivalent or offload to tokio::task::spawn_blocking";

const BLOCKING_FS_FUNCS: &[&str] = &[
    "std::fs::read",
    "std::fs::read_to_string",
    "std::fs::write",
    "std::fs::copy",
    "std::fs::rename",
    "std::fs::remove_file",
    "std::fs::remove_dir",
    "std::fs::remove_dir_all",
    "std::fs::create_dir",
    "std::fs::create_dir_all",
    "std::fs::read_dir",
    "std::fs::metadata",
    "std::fs::symlink_metadata",
    "std::fs::canonicalize",
    "std::fs::hard_link",
    "std::fs::soft_link",
    "std::fs::read_link",
    "std::fs::set_permissions",
    "std::fs::exists",
    "std::fs::try_exists",
    "std::fs::File::open",
    "std::fs::File::create",
    "std::fs::File::create_new",
];

fn is_blocking_call_path(path: &str) -> bool {
    path == "std::thread::sleep"
        || BLOCKING_FS_FUNCS.contains(&path)
        || path.starts_with("reqwest::blocking::")
}

fn is_std_command_new(expr: &Expr, imports: &Imports) -> bool {
    matches!(
        bare(expr),
        Expr::Call(call)
            if called(bare(expr), imports).is_some_and(|p| p == "std::process::Command::new")
                && !call.args.is_empty()
    )
}

fn is_std_open_options(expr: &Expr, imports: &Imports) -> bool {
    called(bare(expr), imports).is_some_and(|p| {
        matches!(
            p.as_str(),
            "std::fs::OpenOptions::new" | "std::fs::File::options"
        )
    })
}

fn is_thread_builder(expr: &Expr, imports: &Imports) -> bool {
    called(bare(expr), imports).is_some_and(|p| p == "std::thread::Builder::new")
}

fn is_offload_call(expr: &Expr, imports: &Imports) -> bool {
    let Some(path) = called(expr, imports) else {
        return false;
    };
    let last = path.rsplit("::").next().unwrap_or("");
    matches!(last, "spawn_blocking" | "block_in_place")
        || path.ends_with("thread::spawn")
        || path.ends_with("rayon::spawn")
        || path.ends_with("rayon::spawn_fifo")
        || path.ends_with("web::block")
        || path.ends_with("blocking::unblock")
}

fn is_async_main(attrs: &[syn::Attribute], name: &str, is_async: bool) -> bool {
    is_async
        && (name == "main"
            || attrs.iter().any(|attr| {
                attr.path()
                    .segments
                    .last()
                    .is_some_and(|s| s.ident == "main")
            }))
}

fn stmt_starts_async_work(stmt: &Stmt) -> bool {
    struct HasAsync(bool);
    impl Visit<'_> for HasAsync {
        fn visit_expr(&mut self, node: &Expr) {
            match node {
                Expr::Await(_)
                | Expr::Async(_)
                | Expr::Loop(_)
                | Expr::While(_)
                | Expr::ForLoop(_) => {
                    self.0 = true;
                    return;
                }
                Expr::Call(call)
                    if last_name(&call.func)
                        .is_some_and(|n| matches!(n.as_str(), "spawn" | "spawn_local")) =>
                {
                    self.0 = true;
                    return;
                }
                Expr::MethodCall(call)
                    if matches!(name_of(&call.method).as_str(), "spawn" | "spawn_local") =>
                {
                    self.0 = true;
                    return;
                }
                _ => {}
            }
            visit::visit_expr(self, node);
        }
        fn visit_item(&mut self, _: &Item) {}
    }
    let mut check = HasAsync(false);
    check.visit_stmt(stmt);
    check.0
}

struct BlockingInAsync<'a> {
    imports: &'a Imports,
    in_async: bool,
    std_commands: HashSet<String>,
    open_options: HashSet<String>,
    thread_builders: HashSet<String>,
    found: Vec<Report>,
}

impl BlockingInAsync<'_> {
    fn is_std_command_chain(&self, expr: &Expr) -> bool {
        match bare(expr) {
            Expr::MethodCall(call) => self.is_std_command_chain(&call.receiver),
            Expr::Path(_) => last_name(expr).is_some_and(|name| self.std_commands.contains(&name)),
            other => is_std_command_new(other, self.imports),
        }
    }

    fn is_open_options_chain(&self, expr: &Expr) -> bool {
        match bare(expr) {
            Expr::MethodCall(call) => self.is_open_options_chain(&call.receiver),
            Expr::Path(_) => last_name(expr).is_some_and(|name| self.open_options.contains(&name)),
            other => is_std_open_options(other, self.imports),
        }
    }

    fn is_thread_builder_chain(&self, expr: &Expr) -> bool {
        match bare(expr) {
            Expr::MethodCall(call) => self.is_thread_builder_chain(&call.receiver),
            Expr::Path(_) => {
                last_name(expr).is_some_and(|name| self.thread_builders.contains(&name))
            }
            other => is_thread_builder(other, self.imports),
        }
    }

    fn is_offload_method(&self, call: &ExprMethodCall) -> bool {
        let method = name_of(&call.method);
        if method == "spawn_blocking" {
            return true;
        }
        if method == "spawn" && self.is_thread_builder_chain(&call.receiver) {
            return true;
        }
        // A thread pool: `pool.spawn(|| ...)`, `pool.spawn_fifo(|| ...)` and `pool.install(|| ...)` of Rayon, and
        // `pool.run(|| ...)` of the program's own.
        if matches!(method.as_str(), "spawn" | "spawn_fifo" | "install" | "run")
            && call
                .args
                .first()
                .is_some_and(|arg| matches!(bare(arg), Expr::Closure(_)))
            && last_name(&call.receiver).is_some_and(|recv| {
                words(&recv)
                    .iter()
                    .any(|w| matches!(w.as_str(), "pool" | "rayon"))
            })
        {
            return true;
        }
        false
    }
}

impl Visit<'_> for BlockingInAsync<'_> {
    fn visit_local(&mut self, node: &Local) {
        if let (Some(name), Some(init)) = (pattern_name(&node.pat), &node.init) {
            if self.is_std_command_chain(&init.expr) {
                self.std_commands.insert(name.clone());
            } else {
                self.std_commands.remove(&name);
            }
            if self.is_open_options_chain(&init.expr) {
                self.open_options.insert(name.clone());
            } else {
                self.open_options.remove(&name);
            }
            if self.is_thread_builder_chain(&init.expr) {
                self.thread_builders.insert(name);
            } else {
                self.thread_builders.remove(&name);
            }
        }
        visit::visit_local(self, node);
    }

    fn visit_expr(&mut self, node: &Expr) {
        match node {
            Expr::Async(async_block) => {
                let before = self.in_async;
                self.in_async = true;
                self.visit_block(&async_block.block);
                self.in_async = before;
                return;
            }
            Expr::Call(call) => {
                if is_offload_call(node, self.imports) {
                    let before = self.in_async;
                    self.in_async = false;
                    for arg in &call.args {
                        self.visit_expr(arg);
                    }
                    self.in_async = before;
                    return;
                }
                if self.in_async
                    && let Some(path) = called(node, self.imports)
                    && is_blocking_call_path(&path)
                {
                    self.found.push(Report::at(call.span(), BLOCKING_IN_ASYNC));
                }
            }
            Expr::MethodCall(call) => {
                if self.is_offload_method(call) {
                    self.visit_expr(&call.receiver);
                    let before = self.in_async;
                    self.in_async = false;
                    for arg in &call.args {
                        self.visit_expr(arg);
                    }
                    self.in_async = before;
                    return;
                }
                if self.in_async {
                    let method = name_of(&call.method);
                    let is_blocking_cmd = matches!(method.as_str(), "output" | "status")
                        && self.is_std_command_chain(&call.receiver);
                    let is_blocking_open =
                        method == "open" && self.is_open_options_chain(&call.receiver);
                    if is_blocking_cmd || is_blocking_open {
                        self.found.push(Report::at(call.span(), BLOCKING_IN_ASYNC));
                    }
                }
            }
            _ => {}
        }
        visit::visit_expr(self, node);
    }

    // Nested functions are visited separately by `functions(&source.file)`.
    fn visit_item_fn(&mut self, _: &ItemFn) {}
}

fn blocking_in_async(source: &Source) -> Vec<Report> {
    if source.is_test || !source.text.contains("async") {
        return Vec::new();
    }
    let mut found = Vec::new();
    for function in functions(&source.file) {
        if function.is_test {
            continue;
        }
        let is_async = function.signature.asyncness.is_some();
        let mut checker = BlockingInAsync {
            imports: &source.imports,
            in_async: is_async,
            std_commands: HashSet::new(),
            open_options: HashSet::new(),
            thread_builders: HashSet::new(),
            found: Vec::new(),
        };
        if is_async_main(function.attrs, &function.name, is_async) {
            // Top-of-`#[tokio::main]` startup reads before the first `.await` or spawn run before concurrent tasks start.
            let mut started_async = false;
            for stmt in &function.body.stmts {
                if !started_async && stmt_starts_async_work(stmt) {
                    started_async = true;
                }
                checker.in_async = started_async;
                checker.visit_stmt(stmt);
            }
        } else {
            checker.visit_block(function.body);
        }
        found.extend(checker.found);
    }
    found
}

// ---- unbounded-channel

const UNBOUNDED_CHANNEL: &str = "an unbounded channel can grow without limit under backpressure: \
                                 use a bounded channel with an explicit capacity";

fn is_unbounded_channel_path(path: &str) -> bool {
    matches!(
        path,
        "tokio::sync::mpsc::unbounded_channel"
            | "mpsc::unbounded_channel"
            | "flume::unbounded"
            | "crossbeam_channel::unbounded"
            | "crossbeam::channel::unbounded"
            | "async_channel::unbounded"
            | "futures::channel::mpsc::unbounded"
            | "futures_channel::mpsc::unbounded"
    )
}

fn is_sync_cli_entrypoint(source: &Source) -> bool {
    let mentions = |hints: &[&str]| hints.iter().any(|hint| source.text.contains(hint));
    let reads_cli = mentions(&["clap::", "argh::", "pico_args::", "env::args"]);
    let has_sync_main = source
        .file
        .items
        .iter()
        .any(|item| matches!(item, Item::Fn(node) if node.sig.ident == "main" && node.sig.asyncness.is_none()));
    let is_async_or_server = mentions(&[
        "async ",
        "tokio::",
        "actix_web",
        "axum",
        "hyper",
        "poem",
        "rocket",
        "salvo",
        "tonic",
        "warp",
    ]);
    reads_cli && has_sync_main && !is_async_or_server
}

fn unbounded_channel(source: &Source) -> Vec<Report> {
    if source.is_test || !source.text.contains("unbounded") || is_sync_cli_entrypoint(source) {
        return Vec::new();
    }
    struct Finder<'a> {
        imports: &'a Imports,
        found: Vec<Report>,
    }
    impl Visit<'_> for Finder<'_> {
        fn visit_expr_call(&mut self, node: &ExprCall) {
            if let Some(path) = called(&Expr::Call(node.clone()), self.imports)
                && is_unbounded_channel_path(&path)
            {
                self.found.push(Report::at(node.span(), UNBOUNDED_CHANNEL));
            }
            visit::visit_expr_call(self, node);
        }

        fn visit_item_fn(&mut self, _: &ItemFn) {}
    }
    let mut found = Vec::new();
    for function in functions(&source.file) {
        if function.is_test {
            continue;
        }
        let mut finder = Finder {
            imports: &source.imports,
            found: Vec::new(),
        };
        finder.visit_block(function.body);
        found.extend(finder.found);
    }
    found
}

// ---- detached-spawn

const DETACHED_SPAWN: &str = "dropping a tokio::spawn JoinHandle detaches the task and silently loses panics and shutdown: \
                              track it in a JoinSet or TaskTracker, or use drop(tokio::spawn(...)) with a comment";

fn is_tokio_spawn(mut expr: &Expr, imports: &Imports) -> bool {
    while let Expr::Paren(p) = expr {
        expr = &p.expr;
    }
    matches!(
        expr,
        Expr::Call(_)
            if called(expr, imports)
                .is_some_and(|p| matches!(p.as_str(), "tokio::spawn" | "tokio::task::spawn"))
    )
}

fn has_comment_near(lines: &[&str], line_1: usize) -> bool {
    let cur = line_1.saturating_sub(1);
    if lines.get(cur).is_some_and(|l| l.contains("//")) {
        return true;
    }
    cur > 0
        && lines
            .get(cur - 1)
            .is_some_and(|l| l.trim_start().starts_with("//"))
}

fn is_supervisor_fn(name: &str) -> bool {
    const SUPERVISORS: &[&str] = &[
        "serve",
        "listen",
        "accept",
        "supervise",
        "supervisor",
        "background",
    ];
    words(name)
        .iter()
        .any(|word| SUPERVISORS.contains(&word.as_str()))
}

fn detached_spawn(source: &Source) -> Vec<Report> {
    if source.is_test || !source.text.contains("spawn") {
        return Vec::new();
    }
    let lines: Vec<&str> = source.text.lines().collect();
    struct Finder<'a> {
        imports: &'a Imports,
        lines: &'a [&'a str],
        is_supervisor: bool,
        found: Vec<Report>,
    }
    impl Visit<'_> for Finder<'_> {
        fn visit_stmt(&mut self, node: &Stmt) {
            // Bare `tokio::spawn(...);` statement drops the JoinHandle (Clippy's `let_underscore_future`
            // already rejects `let _ = tokio::spawn(...)`).
            if let Stmt::Expr(expr, Some(_)) = node
                && is_tokio_spawn(expr, self.imports)
            {
                let line = expr.span().start().line;
                if !(self.is_supervisor && has_comment_near(self.lines, line)) {
                    self.found.push(Report::at(expr.span(), DETACHED_SPAWN));
                }
            }
            visit::visit_stmt(self, node);
        }

        fn visit_item_fn(&mut self, _: &ItemFn) {}
    }
    let mut found = Vec::new();
    for function in functions(&source.file) {
        if function.is_test {
            continue;
        }
        let mut finder = Finder {
            imports: &source.imports,
            lines: &lines,
            is_supervisor: is_supervisor_fn(&function.name),
            found: Vec::new(),
        };
        finder.visit_block(function.body);
        found.extend(finder.found);
    }
    found
}
