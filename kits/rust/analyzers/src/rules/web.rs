//! The rules about requests, answers and outbound calls.
//!
//! Most of them follow one kind of value, such as what a request sends, to a place where it does harm. `Flow` does
//! that, in the order that the code runs, and a `Follow` says what the value is and where it may not go. The others
//! look at one call, and at what else its function reads.

use std::collections::{BTreeSet, HashMap, HashSet};

use proc_macro2::{Delimiter, Span, TokenStream, TokenTree};
use syn::parse::{ParseStream, Parser as _};
use syn::spanned::Spanned as _;
use syn::visit::{self, Visit};
use syn::{
    Attribute, BinOp, Block, Expr, ExprCall, ExprClosure, ExprIf, ExprMacro, ExprMatch,
    ExprMethodCall, Fields, FnArg, GenericArgument, GenericParam, Ident, ItemConst, ItemEnum,
    ItemFn, ItemImpl, ItemMod, ItemStatic, ItemStruct, Lit, Local, Macro, Member, Pat,
    PathArguments, Signature, Stmt, Token, Type, TypeParamBound, UnOp, WherePredicate,
};

use crate::macros;
use crate::names::{is_secret, words};
use crate::scope::{
    Function, branches, full_path, functions, is_for_tests, last_name, literal_text, member_name,
    name_of, pattern_name,
};
use crate::source::{Report, Rule, Source};

pub const RULES: &[Rule] = &[
    Rule {
        name: "bounded-read",
        says: "a request's body or unpacked data that is read with no limit",
        check: |source| {
            let hints = &[
                "Deco",
                "deco",
                "to_bytes",
                "BodyExt",
                "BodyLimit",
                "PayloadConfig",
                "JsonConfig",
                "FormConfig",
                "ZipArchive",
            ];
            check(source, hints, |facts| follow(facts, &UNPACKED))
        },
    },
    Rule {
        name: "code-from-input",
        says: "a library, a template or a script that a request picks",
        check: |source| {
            check(
                source,
                &["libloading", "render", "template", "lua"],
                |facts| follow(facts, &CODE),
            )
        },
    },
    Rule {
        name: "error-text",
        says: "the text of an internal error in an answer",
        check: |source| check(source, SERVER_ERRORS, |facts| follow(facts, &ERRORS)),
    },
    Rule {
        name: "known-origin",
        says: "a check of an origin that another site passes",
        check: |source| {
            check(
                source,
                &["rigin", "ORIGIN", "refer", "host", "domain", "Cors"],
                |facts| follow(facts, &ORIGINS),
            )
        },
    },
    Rule {
        name: "own-address",
        says: "a link that starts with the request's Host header",
        check: |source| {
            check(source, &["host", "HOST", "Host"], |facts| {
                follow(facts, &LINKS)
            })
        },
    },
    Rule {
        name: "redirect-target",
        says: "a redirect to an address that a request picks",
        check: |source| {
            check(source, &["edirect", "ocation", "LOCATION"], |facts| {
                follow(facts, &REDIRECTS)
            })
        },
    },
    Rule {
        name: "server-html",
        says: "a value in a page's HTML that nothing escapes",
        check: |source| {
            check(source, &["Html", "PreEscaped", "html"], |facts| {
                follow(facts, &PAGES)
            })
        },
    },
    Rule {
        name: "session-cookie",
        says: "a session cookie without its protections",
        check: |source| check(source, &["Cookie", "cookie", "COOKIE"], session_cookie),
    },
    Rule {
        name: "shared-cache",
        says: "an answer for one visitor that a shared cache keeps",
        check: |source| check(source, &["public", "s-maxage", "max-age"], shared_cache),
    },
    Rule {
        name: "websocket-origin",
        says: "a WebSocket with a visitor's cookie that any page can open",
        check: |source| check(source, &["on_upgrade", "ws::"], websocket_origin),
    },
];

/// Runs a rule on a file that is no test and has a word that the rule needs.
fn check(
    source: &Source,
    hints: &[&str],
    rule: impl FnOnce(&Facts<'_>) -> BTreeSet<Report>,
) -> Vec<Report> {
    if source.is_test || !hints.iter().any(|hint| source.text.contains(hint)) {
        return Vec::new();
    }
    rule(&Facts::new(source)).into_iter().collect()
}

// What a file says of itself.

/// Types that hold no text that a caller writes.
#[rustfmt::skip]
const PLAIN: &[&str] = &[
    "u8", "u16", "u32", "u64", "u128", "usize", "i8", "i16", "i32", "i64", "i128", "isize", "f32", "f64", "bool",
    "char", "Uuid", "DateTime", "Utc", "Local", "NaiveDate", "NaiveDateTime", "Date", "OffsetDateTime", "Duration",
    "Decimal", "IpAddr", "SocketAddr", "StatusCode", "Option", "Vec",
];

/// A line and a column.
type Place = (usize, usize);

struct Facts<'a> {
    source: &'a Source,
    functions: Vec<Function<'a>>,
    /// The texts of constants, and the patterns of `Regex::new` in them.
    texts: HashMap<String, String>,
    /// The fields of each struct and of each variant of an enum. A tuple has `0`, `1`.
    types: HashMap<String, Vec<(String, &'a Type)>>,
    /// The type that the `impl` around a function is for, by the place of its name.
    owners: HashMap<(usize, usize), String>,
    /// Names of fields that never hold a text in this file.
    plain_fields: HashSet<String>,
    /// Each struct, and each variant of an enum, of a type: what is written above it, and its fields.
    parts: HashMap<String, Vec<Part<'a>>>,
    /// The `impl Display` of a type.
    displays: HashMap<String, &'a ItemImpl>,
}

/// A variant of an enum, or a whole struct under its own name.
struct Part<'a> {
    name: String,
    attrs: &'a [Attribute],
    fields: &'a Fields,
}

impl<'a> Facts<'a> {
    fn new(source: &'a Source) -> Self {
        let mut facts = Self {
            source,
            functions: functions(&source.file)
                .into_iter()
                .filter(|one| !one.is_test)
                .collect(),
            texts: HashMap::new(),
            types: HashMap::new(),
            owners: HashMap::new(),
            plain_fields: HashSet::new(),
            parts: HashMap::new(),
            displays: HashMap::new(),
        };
        facts.visit_file(&source.file);
        let fields: Vec<(String, bool)> = facts
            .types
            .values()
            .flatten()
            .map(|(name, kind)| (name.clone(), facts.is_plain(kind)))
            .collect();
        facts.plain_fields = fields.iter().map(|(name, _)| name.clone()).collect();
        for (name, _) in fields.iter().filter(|(_, is_plain)| !is_plain) {
            facts.plain_fields.remove(name);
        }
        facts
    }

    fn add_fields(&mut self, name: &Ident, fields: &'a Fields) {
        let fields = fields.iter().enumerate().map(|(at, field)| {
            let name = field.ident.as_ref().map_or_else(|| at.to_string(), name_of);
            (name, &field.ty)
        });
        self.types.insert(name_of(name), fields.collect());
    }

    /// Whether a type holds numbers, dates and IDs only.
    fn is_plain(&self, kind: &Type) -> bool {
        let names = names_in(kind);
        !names.is_empty()
            && names.iter().all(|name| {
                PLAIN.contains(&name.as_str())
                    || name.ends_with("Id")
                    || self.types.get(name).is_some_and(Vec::is_empty)
            })
    }

    /// Whether a type is an error of another crate, whose text this project didn't write.
    ///
    /// Pure in-memory serialization errors (`serde_json::Error`, `serde_html_form::ser::Error`,
    /// `serde_urlencoded::ser::Error`, `prost::EncodeError`) are excluded per path, so a mixed
    /// type like `(serde_json::Error, sqlx::Error)` still counts as a foreign error.
    fn is_foreign_error(&self, kind: &Type) -> bool {
        struct Foreign<'a> {
            facts: &'a Facts<'a>,
            found: bool,
        }
        impl Visit<'_> for Foreign<'_> {
            fn visit_type_path(&mut self, node: &syn::TypePath) {
                if let Some(last) = node.path.segments.last() {
                    let name = name_of(&last.ident);
                    if self.facts.is_foreign_error_name(&name)
                        && !self.facts.is_serialization_error_path(&node.path)
                        || is_report(&self.facts.path(&node.path))
                    {
                        self.found = true;
                    }
                }
                visit::visit_type_path(self, node);
            }
        }
        let mut check = Foreign {
            facts: self,
            found: false,
        };
        check.visit_type(kind);
        check.found
    }

    fn is_serialization_error_path(&self, path: &syn::Path) -> bool {
        let full = self.path(path);
        matches!(
            full.as_str(),
            "serde_json::Result"
                | "serde_json::Error"
                | "serde_html_form::ser::Error"
                | "serde_urlencoded::ser::Error"
                | "prost::EncodeError"
        ) || full.ends_with("::serde_json::Result")
            || full.ends_with("::serde_json::Error")
            || full.ends_with("::ser::Error")
            || full.ends_with("::EncodeError")
    }

    /// Whether a type is strictly a pure in-memory serialization/encoding error or `Result`
    /// with no other foreign error type mixed in.
    fn is_serialization_error(&self, kind: &Type) -> bool {
        if matches!(kind, Type::Tuple(_)) || self.is_foreign_error(kind) {
            return false;
        }
        struct Ser<'a> {
            facts: &'a Facts<'a>,
            found: bool,
        }
        impl Visit<'_> for Ser<'_> {
            fn visit_type_path(&mut self, node: &syn::TypePath) {
                self.found |= self.facts.is_serialization_error_path(&node.path);
                visit::visit_type_path(self, node);
            }
        }
        let mut ser = Ser {
            facts: self,
            found: false,
        };
        ser.visit_type(kind);
        ser.found
    }

    fn is_foreign_error_name(&self, name: &str) -> bool {
        let is_own = self.types.contains_key(name)
            || self.source.imports.get(name).is_some_and(|path| {
                ["crate::", "self::", "super::"]
                    .iter()
                    .any(|start| path.starts_with(start))
            });
        name.ends_with("Error") && !is_own
    }

    /// The function that a path without a type names: `is_ours`, or `Self::is_ours`.
    fn function(&self, name: &str) -> Option<&Function<'a>> {
        self.functions.iter().find(|one| one.name == name)
    }

    fn path(&self, path: &syn::Path) -> String {
        full_path(path, &self.source.imports)
    }
}

impl<'a> Visit<'a> for Facts<'a> {
    fn visit_item_const(&mut self, node: &'a ItemConst) {
        self.texts
            .extend(constant(&node.expr).map(|text| (name_of(&node.ident), text)));
    }

    fn visit_item_static(&mut self, node: &'a ItemStatic) {
        self.texts
            .extend(constant(&node.expr).map(|text| (name_of(&node.ident), text)));
    }

    fn visit_item_struct(&mut self, node: &'a ItemStruct) {
        let part = Part {
            name: name_of(&node.ident),
            attrs: &node.attrs,
            fields: &node.fields,
        };
        self.parts.insert(part.name.clone(), vec![part]);
        self.add_fields(&node.ident, &node.fields);
    }

    fn visit_item_enum(&mut self, node: &'a ItemEnum) {
        // An enum with no text in it is a fixed list, and so has no field here.
        let fields = node.variants.iter().flat_map(|variant| &variant.fields);
        self.types.insert(
            name_of(&node.ident),
            fields.map(|field| (String::new(), &field.ty)).collect(),
        );
        let parts = node.variants.iter().map(|variant| Part {
            name: name_of(&variant.ident),
            attrs: &variant.attrs,
            fields: &variant.fields,
        });
        self.parts.insert(name_of(&node.ident), parts.collect());
        for variant in &node.variants {
            self.add_fields(&variant.ident, &variant.fields);
        }
    }

    fn visit_item_impl(&mut self, node: &'a ItemImpl) {
        if let Type::Path(owner) = &*node.self_ty
            && let Some(owner) = owner.path.segments.last()
        {
            if let Some((shown, _)) = &node.trait_
                && shown
                    .segments
                    .last()
                    .is_some_and(|last| last.ident == "Display")
            {
                self.displays.insert(name_of(&owner.ident), node);
            }
            for item in &node.items {
                if let syn::ImplItem::Fn(item) = item {
                    self.owners
                        .insert(place(item.sig.ident.span()), name_of(&owner.ident));
                }
            }
        }
        visit::visit_item_impl(self, node);
    }

    fn visit_item_mod(&mut self, node: &'a ItemMod) {
        if !is_for_tests(&node.attrs) {
            visit::visit_item_mod(self, node);
        }
    }
}

/// The error of a crate that holds any other one, and whose name says nothing of it.
fn is_report(path: &str) -> bool {
    ["eyre::Report", "color_eyre::Report", "miette::Report"].contains(&path)
        || ["::eyre::Report", "::miette::Report"]
            .iter()
            .any(|end| path.ends_with(end))
}

fn place(span: Span) -> Place {
    (span.start().line, span.start().column)
}

fn end_place(span: Span) -> Place {
    (span.end().line, span.end().column)
}

/// The text of a constant, or that of the pattern in `LazyLock::new(|| Regex::new("...").unwrap())`.
fn constant(expr: &Expr) -> Option<String> {
    struct Pattern(Option<String>);
    impl Visit<'_> for Pattern {
        fn visit_expr_call(&mut self, node: &ExprCall) {
            if let Expr::Path(path) = &*node.func
                && path.path.segments.iter().any(|part| part.ident == "Regex")
            {
                self.0 = node.args.first().and_then(text);
            }
            visit::visit_expr_call(self, node);
        }
    }
    text(expr).or_else(|| {
        let mut found = Pattern(None);
        found.visit_expr(expr);
        found.0
    })
}

/// A text that is written out, also as bytes or as one letter.
fn text(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Lit(node) => match &node.lit {
            Lit::ByteStr(text) => String::from_utf8(text.value()).ok(),
            Lit::Char(letter) => Some(letter.value().to_string()),
            Lit::Byte(letter) => Some(char::from(letter.value()).to_string()),
            _ => literal_text(expr),
        },
        Expr::Reference(node) => text(&node.expr),
        _ => None,
    }
}

/// Every name in a type: `Option`, `Query` and `Back` for `Option<Query<Back>>`.
fn names_in(kind: &Type) -> Vec<String> {
    struct Names(Vec<String>);
    impl Visit<'_> for Names {
        fn visit_path_segment(&mut self, node: &syn::PathSegment) {
            self.0.push(name_of(&node.ident));
            visit::visit_path_segment(self, node);
        }
    }
    let mut names = Names(Vec::new());
    names.visit_type(kind);
    // `std::error::Error` and `web::Query` also have the names of their modules.
    names.0.retain(|name| {
        name.starts_with(char::is_uppercase) || PLAIN.contains(&name.as_str()) || name == "str"
    });
    names.0
}

/// The type in a wrapper: `Back` of `Query<Back>`.
fn inner(segment: &syn::PathSegment) -> Option<&Type> {
    match &segment.arguments {
        PathArguments::AngleBracketed(found) => found.args.iter().find_map(|one| match one {
            GenericArgument::Type(kind) => Some(kind),
            _ => None,
        }),
        _ => None,
    }
}

/// Finds an extractor, also in another one: `Query<Back>` in `Option<Query<Back>>`.
fn extractor<'t>(kind: &'t Type, names: &[&str]) -> Option<&'t Type> {
    let Type::Path(node) = kind else { return None };
    let last = node.path.segments.last()?;
    let inner = inner(last);
    let name = name_of(&last.ident);
    // `std::path::Path` has nothing in it.
    if names.contains(&name.as_str()) && (inner.is_some() || name != "Path") {
        return Some(inner.unwrap_or(kind));
    }
    inner.and_then(|inner| extractor(inner, names))
}

// The value that a rule follows.

/// A value has the name of the place that it was read from, `q.next`, and one that is built from two has both.
type Taint = BTreeSet<String>;

/// In a text that is built, beside the names: it is a link.
const LINK: &str = "://";

/// The name of every error, whose text only our own log may have.
const ERROR: &str = "error";

fn named(name: impl Into<String>) -> Taint {
    BTreeSet::from([name.into()])
}

/// What is known when an answer is yes, or when it is no.
#[derive(Clone, Default)]
struct Proof {
    names: Taint,
    /// The answer is never this one: `true` is never no, and says nothing of any value.
    is_never: bool,
}

impl Proof {
    fn of(names: Taint) -> Self {
        Self {
            names,
            is_never: false,
        }
    }

    const NEVER: Self = Self {
        names: BTreeSet::new(),
        is_never: true,
    };

    /// Both of them hold.
    fn and(mut self, other: &Self) -> Self {
        self.names.extend(other.names.iter().cloned());
        self.is_never |= other.is_never;
        self
    }

    /// One of them holds.
    fn or(self, other: &Self) -> Self {
        if self.is_never {
            return other.clone();
        }
        if other.is_never {
            return self;
        }
        Self::of(self.names.intersection(&other.names).cloned().collect())
    }
}

/// How much of what it was read from a value still is.
#[derive(Clone, Copy, Default, PartialEq)]
enum Shape {
    #[default]
    Whole,
    /// Its first letter, or its path: what is known of it says nothing of the rest.
    Part,
    /// The host of an address, whose end says whose it is.
    Host,
    /// Several parts, one of which can be all of it.
    List,
}

/// What an expression gives.
#[derive(Clone, Default)]
struct Value {
    taint: Taint,
    /// What is proven to be ours when this is true, `Some` or `Ok`, and when it isn't.
    yes: Proof,
    no: Proof,
    shape: Shape,
    /// The text that it is known to start with.
    start: String,
    /// The start is all of it.
    is_written: bool,
    /// Its error always has the same text: `HeaderValue::from_str(name)`.
    has_fixed_error: bool,
}

impl Value {
    fn of(taint: Taint) -> Self {
        Self {
            taint,
            ..Self::default()
        }
    }

    fn written(text: impl Into<String>) -> Self {
        Self {
            start: text.into(),
            is_written: true,
            ..Self::default()
        }
    }

    fn answer(yes: Taint) -> Self {
        Self {
            yes: Proof::of(yes),
            ..Self::default()
        }
    }

    fn always(is_yes: bool) -> Self {
        let mut value = Self::default();
        *(if is_yes {
            &mut value.no
        } else {
            &mut value.yes
        }) = Proof::NEVER;
        value
    }

    /// What a block that ends the function gives.
    fn none() -> Self {
        Self {
            yes: Proof::NEVER,
            no: Proof::NEVER,
            ..Self::default()
        }
    }

    fn not(mut self) -> Self {
        std::mem::swap(&mut self.yes, &mut self.no);
        self
    }

    fn with(self, shape: Shape) -> Self {
        Self { shape, ..self }
    }

    /// The same value in other letters.
    fn changed(self) -> Self {
        Self {
            start: String::new(),
            is_written: false,
            ..self
        }
    }

    /// One of the two, and nobody knows which.
    fn or(mut self, other: &Self) -> Self {
        self.taint.extend(other.taint.iter().cloned());
        self.yes = self.yes.or(&other.yes);
        self.no = self.no.or(&other.no);
        self.has_fixed_error &= other.has_fixed_error;
        if self.start != other.start || self.is_written != other.is_written {
            self = self.changed();
        }
        self
    }

    /// Its field or its item gets its own name, so that a check of `q.id` says nothing about `q.next`.
    fn inside(&self, name: &str) -> Self {
        let names = self.taint.iter().filter(|one| *one != LINK);
        Self::of(names.map(|one| format!("{one}.{name}")).collect())
    }

    /// No text, or nothing at all: `None`, `""` and `Some("")`.
    fn is_nothing(&self) -> bool {
        self.is_written && self.start.is_empty()
    }
}

fn all(values: &[Value]) -> Taint {
    values
        .iter()
        .flat_map(|value| value.taint.iter().cloned())
        .collect()
}

/// A part of a text that is built, with the name of the variable that it comes from.
struct Piece {
    value: Value,
    name: Option<String>,
}

/// What a rule can look at, when it runs.
enum Event<'e> {
    /// `io::copy(&mut unpacked, out)`, by its full path.
    Call {
        path: &'e str,
        node: Option<&'e ExprCall>,
        args: &'e [Value],
        places: &'e [Span],
        span: Span,
    },
    Method {
        whole: &'e Expr,
        node: &'e ExprMethodCall,
        receiver: &'e Value,
        args: &'e [Value],
    },
    /// A header that an answer gets.
    Header {
        name: &'e str,
        value: &'e Value,
        span: Span,
    },
    /// The items of `(StatusCode::OK, text)`.
    Tuple {
        whole: &'e Expr,
        node: &'e syn::ExprTuple,
        items: &'e [Value],
    },
}

/// What a rule follows, and where it may not go.
struct Follow {
    /// The names of a value that is read here.
    source: fn(&Flow<'_>, &Expr) -> Taint,
    /// Whether a parameter of this type holds the value, and the type of what it holds.
    given: for<'t> fn(&Flow<'_>, &'t Type) -> Option<&'t Type>,
    /// The names in a text that is built.
    joined: fn(&mut Flow<'_>, &[Piece], Span) -> Taint,
    sink: fn(&mut Flow<'_>, &Event<'_>),
    /// It follows the error of an `Err(e)` and of a `map_err(|e| ...)`.
    is_error: bool,
    /// The value is the name of a site, so that its end can prove whose it is.
    is_host: bool,
}

/// The parts that most rules don't need.
const REQUEST: Follow = Follow {
    source: request,
    given: |_, kind| extracted(kind),
    joined: |_, pieces, _| {
        pieces
            .iter()
            .flat_map(|piece| piece.value.taint.clone())
            .collect()
    },
    sink: |_, _| {},
    is_error: false,
    is_host: false,
};

fn follow(facts: &Facts<'_>, rule: &Follow) -> BTreeSet<Report> {
    let mut flow = Flow::new(facts, rule);
    for function in &facts.functions {
        flow.function(function);
    }
    flow.found
}

/// The functions that it is asked about are never nested this deep, and the stack is not endless.
const DEEPEST: usize = 256;

/// What is checked where a branch starts, and what it runs.
type Branch<'b, 'a> = (Taint, &'b mut dyn FnMut(&mut Flow<'a>) -> Value);

/// What is known at one place in a function, beside what its names hold.
#[derive(Clone, Default)]
struct State {
    checked: Taint,
    /// The names that stand for the headers of a request, for a request, and for a caller request body.
    headers: HashSet<String>,
    requests: HashSet<String>,
    caller_bodies: HashSet<String>,
}

/// Names, with what each one holds, or `None` when it stands for nothing.
type Names = HashMap<String, Option<Value>>;

/// Where a branch ends: the names that it changed, and what is known there.
struct End {
    changed: Names,
    state: State,
}

/// Follows one kind of value through a function.
///
/// A check such as `if !PAGES.contains(&next) { return }` takes the value's name out, wherever it is held, on the
/// lines that run only after it. A check of how a text is written, `next.starts_with('/')`, proves nothing.
struct Flow<'a> {
    facts: &'a Facts<'a>,
    rule: &'a Follow,
    signature: Option<&'a Signature>,
    body: Option<&'a Block>,
    held: HashMap<String, Value>,
    /// What the names that a branch changed held before it, for each branch that is open. A copy of every name for
    /// each branch would make a long function slow.
    before: Vec<Names>,
    state: State,
    /// What the names of a block held before it.
    shadowed: Vec<(String, Option<Value>)>,
    /// What a function gives back, at each place where it ends.
    results: Vec<Value>,
    /// The variables that hold a status of 500 to 599.
    failures: HashSet<String>,
    /// The variants that `self` can be in this arm of a `match self`, and those that an arm above has answered.
    is_one_of: Option<HashSet<String>>,
    is_none_of: HashSet<String>,
    /// The next line never runs.
    has_ended: bool,
    is_quiet: bool,
    depth: usize,
    /// Something was held against the value.
    has_asked: bool,
    /// The value went to a function that this file doesn't show.
    is_sent: bool,
    asking: HashSet<String>,
    answers: HashMap<String, Answer>,
    told: Taint,
    found: BTreeSet<Report>,
}

/// What a function of this file says of the values that it gets, by the names of its parameters.
#[derive(Clone, Default)]
struct Answer {
    value: Value,
    has_asked: bool,
}

/// They give back what they get, in another form.
#[rustfmt::skip]
const SAME: &[&str] = &[
    "as_str", "as_ref", "as_mut", "as_deref", "as_deref_mut", "as_bytes", "to_str", "to_string", "to_owned", "clone",
    "cloned", "copied", "into", "try_into", "into_inner", "into_string", "into_owned", "to_vec", "into_bytes",
    "into_boxed_str", "ok", "unwrap", "expect", "ok_or", "ok_or_else", "map_err", "inspect", "inspect_err", "context",
    "with_context", "wrap_err", "iter", "into_iter", "iter_mut", "collect", "peekable", "rev", "by_ref", "borrow",
    "deref", "display", "to_string_lossy", "source", "root_cause", "message", "description", "chain",
    "as_slice", "into_response", "as_os_str", "as_path", "next", "last", "nth", "first",
];
#[rustfmt::skip]
const CHANGED: &[&str] = &[
    "trim", "trim_start", "trim_end", "trim_matches", "trim_start_matches", "trim_end_matches", "strip_prefix",
    "strip_suffix", "replace", "replacen", "to_lowercase", "to_uppercase", "to_ascii_lowercase", "to_ascii_uppercase",
    "repeat", "skip", "take_while", "skip_while", "percent_decode_str", "decode_utf8", "decode_utf8_lossy",
];
const LISTS: &[&str] = &[
    "split",
    "rsplit",
    "splitn",
    "rsplitn",
    "split_once",
    "rsplit_once",
    "lines",
    "split_whitespace",
];
#[rustfmt::skip]
const PARTS: &[&str] = &[
    "chars", "bytes", "char_indices", "path", "scheme", "scheme_str", "query", "fragment", "port",
    "port_or_known_default", "username", "password", "path_segments", "query_pairs",
];
const HOSTS: &[&str] = &[
    "host_str",
    "host",
    "domain",
    "authority",
    "origin",
    "hostname",
];
/// They ask about the letters of a text.
#[rustfmt::skip]
const LETTERS: &[&str] = &[
    "is_ascii_alphanumeric", "is_alphanumeric", "is_ascii_alphabetic", "is_alphabetic", "is_ascii_digit",
    "is_ascii_hexdigit", "is_ascii_lowercase", "is_ascii_uppercase", "is_numeric",
];
/// The functions of a type that give back what they get, and those types.
#[rustfmt::skip]
const FORMS: &[&str] = &[
    "Some", "Ok", "Json", "Borrowed", "Owned", "Body", "Full", "decode", "from_utf8", "from_utf8_lossy", "to_value",
    "to_string_pretty", "to_vec", "identity", "to_string", "to_owned", "clone", "to_str", "as_str", "as_ref",
];
#[rustfmt::skip]
const HOLDERS: &[&str] = &[
    "String", "str", "Cow", "Box", "Arc", "Rc", "Body", "Full", "Bytes", "HeaderValue", "HeaderName", "Url", "Uri",
    "PathBuf", "Path", "OsString", "Regex", "BufReader", "Cursor", "Some", "Vec", "Value", "ByteString",
];
/// They answer something about a text, and send it nowhere.
#[rustfmt::skip]
const LOOKS: &[&str] = &["len", "is_empty", "eq", "ne", "cmp", "count", "find", "contains", "starts_with", "ends_with"];
/// What a function is named for, when it holds a value against something of our own: `is_safe_url(next)`.
#[rustfmt::skip]
const OURS: &[&str] = &[
    "safe", "allow", "allowed", "known", "trusted", "our", "ours", "own", "same", "local", "internal", "permitted",
    "registered", "supported", "redirect", "target", "host", "origin",
];

fn is_ours(name: &str) -> bool {
    words(name).iter().any(|word| OURS.contains(&word.as_str()))
}

/// The one variable that an expression is: `url` for `&mut url`.
fn variable(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Path(node) => node.path.get_ident().map(name_of),
        Expr::Reference(node) => variable(&node.expr),
        Expr::Paren(node) => variable(&node.expr),
        Expr::Unary(node) if matches!(node.op, UnOp::Deref(_)) => variable(&node.expr),
        Expr::Field(node) => Some(format!(
            "{}.{}",
            variable(&node.base)?,
            member_name(&node.member)?
        )),
        _ => None,
    }
}

/// Whether a pattern is a fixed value: `"a" | "b"` and `Some(PAGE)`.
fn is_value(pattern: &Pat) -> bool {
    match pattern {
        Pat::Lit(_) | Pat::Path(_) => true,
        Pat::Ident(node) => name_of(&node.ident).starts_with(char::is_uppercase),
        Pat::Or(node) => node.cases.iter().all(is_value),
        Pat::Paren(node) => is_value(&node.pat),
        Pat::Reference(node) => is_value(&node.pat),
        Pat::TupleStruct(node) => node.elems.iter().all(is_value),
        Pat::Tuple(node) => node.elems.iter().all(is_value),
        _ => false,
    }
}

/// The pattern and the condition of `Some(next) if is_ours(next)`.
fn guarded(pattern: &Pat) -> (&Pat, Option<&Expr>) {
    match pattern {
        Pat::Guard(node) => (&node.pat, Some(&node.guard)),
        _ => (pattern, None),
    }
}

impl<'a> Flow<'a> {
    fn new(facts: &'a Facts<'a>, rule: &'a Follow) -> Self {
        Self {
            facts,
            rule,
            signature: None,
            body: None,
            held: HashMap::new(),
            before: Vec::new(),
            state: State::default(),
            shadowed: Vec::new(),
            results: Vec::new(),
            failures: HashSet::new(),
            is_one_of: None,
            is_none_of: HashSet::new(),
            has_ended: false,
            is_quiet: false,
            depth: 0,
            has_asked: false,
            is_sent: false,
            asking: HashSet::new(),
            answers: HashMap::new(),
            told: Taint::new(),
            found: BTreeSet::new(),
        }
    }

    fn report(&mut self, span: Span, message: &str) {
        if !self.is_quiet {
            self.found.insert(Report::at(span, message));
        }
    }

    fn function(&mut self, function: &Function<'a>) {
        self.signature = Some(function.signature);
        self.body = Some(function.body);
        self.held.clear();
        self.before.clear();
        self.state = State::default();
        self.has_asked = false;
        self.told.clear();
        self.results.clear();
        self.is_one_of = None;
        self.is_none_of.clear();
        self.failures = if self.rule.is_error {
            failures(function.body)
        } else {
            HashSet::new()
        };
        self.has_ended = false;
        for input in &function.signature.inputs {
            if let FnArg::Typed(input) = input {
                self.parameter(&input.pat, &input.ty);
            }
        }
        self.block(function.body);
    }

    /// The type that `self` is.
    fn owner(&self) -> Option<&str> {
        let place = place(self.signature?.ident.span());
        self.facts.owners.get(&place).map(String::as_str)
    }

    fn parameter(&mut self, pattern: &Pat, kind: &Type) {
        let initial = if self.rule.is_error && self.facts.is_serialization_error(kind) {
            Value {
                has_fixed_error: true,
                ..Value::default()
            }
        } else {
            Value::default()
        };
        self.bind(pattern, &initial);
        for name in names_in(kind) {
            let known = match name.as_str() {
                "HeaderMap" => &mut self.state.headers,
                "Request" | "HttpRequest" | "ServiceRequest" | "Parts" | "RequestHead" => {
                    &mut self.state.requests
                }
                "Body" | "Incoming" => &mut self.state.caller_bodies,
                _ => continue,
            };
            known.extend(names_of(pattern));
        }
        if let Some(kind) = (self.rule.given)(self, kind) {
            self.given(pattern, kind);
        }
    }

    /// Names the values of a parameter, but for its numbers.
    fn given(&mut self, pattern: &Pat, kind: &Type) {
        if self.facts.is_plain(kind) {
            return;
        }
        match (pattern, kind) {
            (Pat::Type(pattern), _) => self.given(&pattern.pat, kind),
            (Pat::TupleStruct(pattern), _) if pattern.elems.len() == 1 => {
                self.given(&pattern.elems[0], kind)
            }
            (Pat::Tuple(pattern), Type::Tuple(kind)) => {
                for (pattern, kind) in pattern.elems.iter().zip(&kind.elems) {
                    self.given(pattern, kind);
                }
            }
            _ => {
                for name in names_of(pattern) {
                    if !self.facts.plain_fields.contains(&name) {
                        let value = if self.rule.is_error {
                            self.error()
                        } else {
                            Value::of(named(&name))
                        };
                        self.hold(name, value);
                    }
                }
            }
        }
    }

    // What the names hold.

    fn hold(&mut self, name: String, value: Value) {
        let before = self.set(name.clone(), Some(value));
        self.shadowed.push((name, before));
    }

    /// Gives a name its value, and gives back the one that it had.
    fn set(&mut self, name: String, value: Option<Value>) -> Option<Value> {
        let before = match value {
            Some(value) => self.held.insert(name.clone(), value),
            None => self.held.remove(&name),
        };
        if let Some(changed) = self.before.last_mut() {
            changed.entry(name).or_insert_with(|| before.clone());
        }
        before
    }

    /// Runs a branch, gives the names back what they held before it, and gives what it changed.
    fn branch<T>(&mut self, run: impl FnOnce(&mut Self) -> T) -> (T, End) {
        let start = self.state.clone();
        self.before.push(Names::new());
        let found = run(self);
        let mut changed = self.before.pop().unwrap_or_default();
        for (name, value) in &mut changed {
            let after = match value.take() {
                Some(before) => self.held.insert(name.clone(), before),
                None => self.held.remove(name),
            };
            *value = after;
        }
        let state = std::mem::replace(&mut self.state, start);
        (found, End { changed, state })
    }

    /// Runs a block, and gives the names in it back what they held before.
    fn scoped<T>(&mut self, run: impl FnOnce(&mut Self) -> T) -> T {
        let start = self.shadowed.len();
        let found = run(self);
        while self.shadowed.len() > start {
            let Some((name, before)) = self.shadowed.pop() else {
                break;
            };
            self.set(name, before);
        }
        found
    }

    fn error(&self) -> Value {
        Value::of(if self.rule.is_error {
            named(ERROR)
        } else {
            Taint::new()
        })
    }

    /// The error of a value that is a `Result`.
    fn error_of(&self, value: &Value) -> Value {
        if value.has_fixed_error {
            Value::default()
        } else {
            self.error()
        }
    }

    /// Gives the names of a pattern what they stand for.
    fn bind(&mut self, pattern: &Pat, value: &Value) {
        match pattern {
            Pat::Ident(node) => {
                self.hold(name_of(&node.ident), value.clone());
                if let Some((_, inner)) = &node.subpat {
                    self.bind(inner, value);
                }
            }
            Pat::Type(node) if self.facts.is_plain(&node.ty) => {
                self.bind(&node.pat, &Value::default())
            }
            Pat::Type(node) => self.bind(&node.pat, value),
            Pat::Paren(node) => self.bind(&node.pat, value),
            Pat::Reference(node) => self.bind(&node.pat, value),
            Pat::Tuple(node) => node.elems.iter().for_each(|one| self.bind(one, value)),
            Pat::Slice(node) => node.elems.iter().for_each(|one| self.bind(one, value)),
            Pat::Or(node) => node.cases.iter().for_each(|one| self.bind(one, value)),
            Pat::TupleStruct(node) => {
                let name = node
                    .path
                    .segments
                    .last()
                    .map(|last| name_of(&last.ident))
                    .unwrap_or_default();
                for (at, one) in node.elems.iter().enumerate() {
                    let value = if name == "Err" {
                        self.error_of(value)
                    } else {
                        self.field(&name, &at.to_string(), value)
                    };
                    self.bind(one, &value);
                }
            }
            Pat::Struct(node) => {
                let name = node
                    .path
                    .segments
                    .last()
                    .map(|last| name_of(&last.ident))
                    .unwrap_or_default();
                for field in &node.fields {
                    let member = member_name(&field.member).unwrap_or_default();
                    let value = if self.facts.plain_fields.contains(&member) {
                        Value::default()
                    } else {
                        self.field(&name, &member, &value.inside(&member))
                    };
                    self.bind(&field.pat, &value);
                }
            }
            _ => {}
        }
    }

    /// A field of a type of this file. Of an error's fields, only another crate's error has a text that we didn't write.
    fn field(&self, owner: &str, name: &str, value: &Value) -> Value {
        if !self.rule.is_error {
            return value.clone();
        }
        let fields = self.facts.types.get(owner);
        match fields.and_then(|fields| fields.iter().find(|(field, _)| field == name)) {
            Some((_, kind)) if self.facts.is_foreign_error(kind) => self.error(),
            Some(_) => Value::default(),
            None => value.clone(),
        }
    }

    // The order that the code runs in.

    fn block(&mut self, block: &Block) -> Value {
        self.scoped(|flow| {
            let mut found = Value::default();
            for (at, statement) in block.stmts.iter().enumerate() {
                if flow.has_ended {
                    // Nothing comes out of it.
                    return Value::none();
                }
                let is_last = at + 1 == block.stmts.len();
                match statement {
                    Stmt::Local(node) => flow.local(node),
                    Stmt::Expr(node, end) => {
                        let value = flow.eval(node);
                        // `require_known_host(&host)?;` ends the function.
                        if matches!(node, Expr::Try(_)) {
                            flow.state.checked.extend(value.yes.names.iter().cloned());
                        }
                        if is_last && end.is_none() {
                            found = value;
                        }
                    }
                    Stmt::Macro(node) => {
                        let value = flow.expand(&node.mac, node.mac.path.span());
                        if is_last && node.semi_token.is_none() {
                            found = value;
                        }
                    }
                    Stmt::Item(_) => {}
                }
            }
            if flow.has_ended {
                return Value::none();
            }
            found.yes.names.extend(flow.state.checked.iter().cloned());
            found.no.names.extend(flow.state.checked.iter().cloned());
            found
        })
    }

    fn local(&mut self, node: &Local) {
        let Some(init) = &node.init else {
            return self.bind(&node.pat, &Value::default());
        };
        if let (Pat::Tuple(names), Expr::Tuple(values)) = (&node.pat, &*init.expr) {
            let values: Vec<Value> = values.elems.iter().map(|one| self.eval(one)).collect();
            for (name, value) in names.elems.iter().zip(&values) {
                self.bind(name, value);
            }
            return;
        }
        let value = self.eval(&init.expr);
        if let Some((_, other)) = &init.diverge {
            self.branches(vec![(Taint::new(), &mut |flow| flow.eval(other))]);
            self.has_ended = false;
        }
        if self.is_headers(&init.expr) {
            self.state.headers.extend(pattern_name(&node.pat));
        }
        // Track caller request body extracted via `request.into_parts()` or `request.into_body()`.
        for bound in names_of(&node.pat) {
            self.state.caller_bodies.remove(&bound);
        }
        if let Expr::MethodCall(call) = &*init.expr
            && variable(&call.receiver).is_some_and(|req| self.state.requests.contains(&req))
        {
            match name_of(&call.method).as_str() {
                "into_body" | "body" | "body_mut" => {
                    self.state.caller_bodies.extend(names_of(&node.pat));
                }
                "into_parts" => {
                    if let Pat::Tuple(tuple) = &node.pat {
                        if let Some(parts_pat) = tuple.elems.first() {
                            self.state.requests.extend(names_of(parts_pat));
                        }
                        if let Some(body_pat) = tuple.elems.iter().nth(1) {
                            self.state.caller_bodies.extend(names_of(body_pat));
                        }
                    }
                }
                _ => {}
            }
        }
        self.bind(&node.pat, &value);
    }

    /// Runs each branch from the same start. What was checked in all of those that come out is checked after them.
    fn branches(&mut self, options: Vec<Branch<'_, 'a>>) -> Value {
        let mut ends: Vec<End> = Vec::new();
        let mut found: Option<Value> = None;
        for (proved, run) in options {
            let (mut value, end) = self.branch(|flow| {
                flow.state.checked.extend(proved);
                flow.scoped(run)
            });
            if std::mem::take(&mut self.has_ended) {
                continue;
            }
            value.yes.names.extend(end.state.checked.iter().cloned());
            value.no.names.extend(end.state.checked.iter().cloned());
            found = Some(match found {
                Some(before) => before.or(&value),
                None => value,
            });
            ends.push(end);
        }
        // A name that no branch changed keeps its value, and `eval` takes out what all of them checked.
        let names: BTreeSet<&String> = ends.iter().flat_map(|end| end.changed.keys()).collect();
        let merged: Vec<(String, Option<Value>)> = names
            .into_iter()
            .map(|name| {
                let each = ends.iter().filter_map(|end| {
                    let value = match end.changed.get(name) {
                        Some(value) => value.as_ref(),
                        None => self.held.get(name),
                    };
                    let mut value = value?.clone();
                    value.taint.retain(|one| !end.state.checked.contains(one));
                    Some(value)
                });
                (name.clone(), each.reduce(|before, value| before.or(&value)))
            })
            .collect();
        for (name, value) in merged {
            self.set(name, value);
        }
        let states = ends.into_iter().map(|end| end.state);
        let Some(state) = states.reduce(|mut first, end| {
            first.checked.retain(|name| end.checked.contains(name));
            first
        }) else {
            self.has_ended = true;
            return Value::none();
        };
        self.state = state;
        found.unwrap_or_default()
    }

    /// Gives what an expression holds, and shows the rule each part of it on the way.
    fn eval(&mut self, expr: &Expr) -> Value {
        if self.depth > DEEPEST {
            return Value::default();
        }
        self.depth += 1;
        let mut value = self.natural(expr);
        self.depth -= 1;
        let source = (self.rule.source)(self, expr);
        if value.taint.is_empty() && !source.is_empty() {
            value.shape = Shape::Whole;
        }
        value.taint.extend(source);
        // Whoever turned debugging on reads their own errors.
        if self.rule.is_error && asks_for_debug(expr) {
            value.yes.names.insert(ERROR.to_owned());
        }
        value
            .taint
            .retain(|name| !self.state.checked.contains(name));
        value
    }

    fn natural(&mut self, expr: &Expr) -> Value {
        match expr {
            Expr::Lit(node) => match &node.lit {
                Lit::Bool(node) => Value::always(node.value),
                _ => text(expr).map(Value::written).unwrap_or_default(),
            },
            Expr::Path(node) => {
                let name = node
                    .path
                    .segments
                    .last()
                    .map(|last| name_of(&last.ident))
                    .unwrap_or_default();
                if let Some(held) = self
                    .held
                    .get(&name)
                    .filter(|_| node.path.segments.len() == 1)
                {
                    held.clone()
                } else if name == "None" {
                    Value {
                        yes: Proof::NEVER,
                        ..Value::written("")
                    }
                } else {
                    self.facts
                        .texts
                        .get(&name)
                        .map(Value::written)
                        .unwrap_or_default()
                }
            }
            Expr::Field(node) => {
                let base = self.eval(&node.base);
                if let Some(held) = variable(expr).and_then(|name| self.held.get(&name)) {
                    return held.clone();
                }
                if self.rule.is_error
                    && variable(&node.base).is_some_and(|name| name == "self")
                    && let Some(owner) = self.owner()
                    && let Some(fields) = self.facts.types.get(owner)
                {
                    let member = match &node.member {
                        Member::Named(name) => name_of(name),
                        Member::Unnamed(at) => at.index.to_string(),
                    };
                    if fields
                        .iter()
                        .any(|(f, ty)| *f == member && self.facts.is_serialization_error(ty))
                    {
                        return Value {
                            has_fixed_error: true,
                            ..Value::default()
                        };
                    }
                }
                match &node.member {
                    Member::Named(name) if self.facts.plain_fields.contains(&name_of(name)) => {
                        Value::default()
                    }
                    Member::Named(name) if self.rule.is_error => {
                        if ERROR_TEXTS.contains(&name_of(name).as_str()) {
                            base
                        } else {
                            Value::default()
                        }
                    }
                    Member::Named(name) => base.inside(&name_of(name)),
                    Member::Unnamed(_) => base,
                }
            }
            Expr::Index(node) => {
                let base = self.eval(&node.expr);
                self.eval(&node.index);
                match text(&node.index) {
                    Some(name) => base.inside(&name),
                    None if base.shape == Shape::List => base.with(Shape::Whole),
                    None => base.with(Shape::Part),
                }
            }
            Expr::Reference(node) => self.eval(&node.expr),
            Expr::Paren(node) => self.eval(&node.expr),
            Expr::Group(node) => self.eval(&node.expr),
            Expr::Try(node) => self.eval(&node.expr),
            Expr::Await(node) => self.eval(&node.base),
            Expr::Cast(node) => {
                let value = self.eval(&node.expr);
                if self.facts.is_plain(&node.ty) {
                    Value::default()
                } else {
                    value
                }
            }
            Expr::Unary(node) => {
                let value = self.eval(&node.expr);
                if matches!(node.op, UnOp::Not(_)) {
                    value.not()
                } else {
                    value
                }
            }
            Expr::Binary(_) => self.binary(expr),
            Expr::Block(node) => self.block(&node.block),
            Expr::Unsafe(node) => self.block(&node.block),
            Expr::Async(node) => self.apart(|flow| flow.block(&node.block)),
            Expr::Closure(node) => self.closure(node, &Value::default()),
            Expr::If(node) => self.choice(node),
            Expr::Match(node) => self.matched(node),
            Expr::Let(node) => {
                let value = self.eval(&node.expr);
                self.bind(&node.pat, &value);
                // `if let Some(page) = PAGES.get(&next)`
                let is_lookup =
                    matches!(&*node.expr, Expr::MethodCall(call) if call.method == "get");
                if is_value(&node.pat) && value.shape != Shape::Part {
                    Value::answer(self.proven(&value))
                } else if is_lookup {
                    Value {
                        yes: value.yes,
                        ..Value::default()
                    }
                } else {
                    Value::default()
                }
            }
            Expr::While(node) => {
                self.scoped(|flow| {
                    let test = flow.eval(&node.cond);
                    let body = &node.body;
                    flow.branches(vec![
                        (test.yes.names, &mut |flow| flow.block(body)),
                        (Taint::new(), &mut |_| Value::default()),
                    ]);
                });
                Value::default()
            }
            Expr::ForLoop(node) => {
                let value = self.eval(&node.expr);
                self.branches(vec![
                    (Taint::new(), &mut |flow| {
                        flow.bind(&node.pat, &value);
                        flow.block(&node.body)
                    }),
                    (Taint::new(), &mut |_| Value::default()),
                ]);
                Value::default()
            }
            Expr::Loop(node) => {
                self.block(&node.body);
                self.has_ended = false;
                Value::default()
            }
            Expr::Return(node) => {
                let mut value = node
                    .expr
                    .as_ref()
                    .map(|value| self.eval(value))
                    .unwrap_or_default();
                value.yes.names.extend(self.state.checked.iter().cloned());
                value.no.names.extend(self.state.checked.iter().cloned());
                self.results.push(value);
                self.has_ended = true;
                Value::default()
            }
            Expr::Break(node) => {
                if let Some(value) = &node.expr {
                    self.eval(value);
                }
                self.has_ended = true;
                Value::default()
            }
            Expr::Continue(_) => {
                self.has_ended = true;
                Value::default()
            }
            Expr::Assign(node) => {
                let value = self.eval(&node.right);
                if let Some(name) = variable(&node.left) {
                    self.set(name, Some(value));
                }
                Value::default()
            }
            Expr::Array(node) => self.list(node.elems.iter()),
            Expr::Repeat(node) => self.list([&*node.expr]),
            Expr::Range(node) => self.list(node.start.iter().chain(&node.end).map(|one| &**one)),
            Expr::Struct(node) => self.list(
                node.fields
                    .iter()
                    .map(|field| &field.expr)
                    .chain(node.rest.iter().map(|one| &**one)),
            ),
            Expr::Tuple(node) => {
                let items: Vec<Value> = node.elems.iter().map(|one| self.eval(one)).collect();
                self.headers(expr);
                self.show(&Event::Tuple {
                    whole: expr,
                    node,
                    items: &items,
                });
                Value::of(all(&items))
            }
            Expr::Macro(ExprMacro { mac, .. }) => self.expand(mac, mac.path.span()),
            Expr::Call(node) => self.call(node),
            Expr::MethodCall(node) => self.method(expr, node),
            _ => Value::default(),
        }
    }

    fn list<'e>(&mut self, items: impl IntoIterator<Item = &'e Expr>) -> Value {
        let items: Vec<Value> = items.into_iter().map(|one| self.eval(one)).collect();
        Value::of(all(&items))
    }

    fn show(&mut self, event: &Event<'_>) {
        if !self.is_quiet {
            (self.rule.sink)(self, event);
        }
    }

    /// Shows the rule each header that an expression sets on an answer.
    fn headers(&mut self, expr: &Expr) {
        if self.is_quiet {
            return;
        }
        for (name, value) in headers_set(expr) {
            self.is_quiet = true;
            let given = self.eval(value);
            self.is_quiet = false;
            self.show(&Event::Header {
                name: &name,
                value: &given,
                span: value.span(),
            });
        }
    }

    /// Runs what may run later, or never, so that nothing after it can rest on it.
    fn apart(&mut self, run: impl FnOnce(&mut Self) -> Value) -> Value {
        let results = std::mem::take(&mut self.results);
        let has_ended = std::mem::take(&mut self.has_ended);
        let (value, _) = self.branch(|flow| flow.scoped(run));
        let value = self.result(value);
        self.results = results;
        self.has_ended = has_ended;
        value
    }

    /// What a function gives back, from the value of its body and those of each `return`.
    fn result(&mut self, last: Value) -> Value {
        let has_ended = std::mem::take(&mut self.has_ended);
        let results = std::mem::take(&mut self.results).into_iter();
        let mut results = results.chain((!has_ended).then_some(last));
        let first = results.next().unwrap_or_default();
        results.fold(first, |found, one| found.or(&one))
    }

    fn closure(&mut self, node: &ExprClosure, input: &Value) -> Value {
        self.apart(|flow| {
            for one in &node.inputs {
                match one {
                    Pat::Type(one) => {
                        // `|e: AppError|` is an error that the project wrote.
                        let is_own = flow.rule.is_error && !flow.facts.is_foreign_error(&one.ty);
                        flow.parameter(&one.pat, &one.ty);
                        if !input.taint.is_empty() && !is_own {
                            flow.bind(&one.pat, input);
                        }
                    }
                    _ => flow.bind(one, input),
                }
            }
            flow.eval(&node.body)
        })
    }

    fn choice(&mut self, node: &ExprIf) -> Value {
        self.scoped(|flow| {
            let (test, mut bound) = flow.branch(|flow| flow.eval(&node.cond));
            flow.branches(vec![
                (test.yes.names, &mut |flow| {
                    // The condition can name what it finds: `if let Some(next) = q.next`.
                    for (name, value) in std::mem::take(&mut bound.changed) {
                        flow.set(name, value);
                    }
                    let checked = std::mem::take(&mut flow.state.checked);
                    flow.state = std::mem::take(&mut bound.state);
                    flow.state.checked.extend(checked);
                    flow.block(&node.then_branch)
                }),
                (test.no.names, &mut |flow| match &node.else_branch {
                    Some((_, other)) => flow.eval(other),
                    None => Value::default(),
                }),
            ])
        })
    }

    fn matched(&mut self, node: &ExprMatch) -> Value {
        let subject = self.eval(&node.expr);
        let proven = if subject.shape == Shape::Part {
            Taint::new()
        } else {
            self.proven(&subject)
        };
        let is_self = self.rule.is_error && variable(&node.expr).is_some_and(|name| name == "self");
        let mut answered = HashSet::new();
        let mut arms: Vec<_> = node
            .arms
            .iter()
            .map(|arm| {
                let subject = &subject;
                let (pattern, guard) = guarded(&arm.pat);
                let variants = variants_of(pattern);
                let above = answered.clone();
                if guard.is_none() {
                    answered.extend(variants.iter().flatten().cloned());
                }
                let proven = if is_value(pattern) {
                    proven.clone()
                } else {
                    Taint::new()
                };
                let run = move |flow: &mut Self| {
                    flow.bind(pattern, subject);
                    if let Some(guard) = guard {
                        let test = flow.eval(guard);
                        flow.state.checked.extend(test.yes.names);
                    }
                    if !is_self {
                        return flow.eval(&arm.body);
                    }
                    let one_of = std::mem::replace(&mut flow.is_one_of, variants.clone());
                    let none_of = std::mem::replace(&mut flow.is_none_of, above.clone());
                    let found = flow.eval(&arm.body);
                    flow.is_one_of = one_of;
                    flow.is_none_of = none_of;
                    found
                };
                (proven, run)
            })
            .collect();
        let options = arms
            .iter_mut()
            .map(|(proven, run)| {
                (
                    std::mem::take(proven),
                    run as &mut dyn FnMut(&mut Self) -> Value,
                )
            })
            .collect();
        self.branches(options)
    }

    fn binary(&mut self, expr: &Expr) -> Value {
        // A text of a thousand parts is as many pairs, each in the left side of the next.
        let mut sides = Vec::new();
        let mut first = expr;
        while let Expr::Binary(node) = first
            && matches!(node.op, BinOp::Add(_))
        {
            sides.push(&*node.right);
            first = &node.left;
        }
        if !sides.is_empty() {
            let span = expr.span();
            let mut whole = Piece {
                value: self.eval(first),
                name: last_name(first),
            };
            for side in sides.into_iter().rev() {
                let next = Piece {
                    value: self.eval(side),
                    name: last_name(side),
                };
                whole = Piece {
                    value: self.join(&[whole, next], span),
                    name: None,
                };
            }
            return whole.value;
        }
        let Expr::Binary(node) = expr else {
            return Value::default();
        };
        match &node.op {
            BinOp::And(_) | BinOp::Or(_) => {
                let is_and = matches!(node.op, BinOp::And(_));
                let left = self.eval(&node.left);
                let checked = self.state.checked.clone();
                let known = if is_and { &left.yes } else { &left.no };
                self.state.checked.extend(known.names.iter().cloned());
                let right = self.eval(&node.right);
                self.state.checked = checked;
                let (yes, no) = if is_and {
                    (left.yes.and(&right.yes), left.no.or(&right.no))
                } else {
                    (left.yes.or(&right.yes), left.no.and(&right.no))
                };
                Value {
                    yes,
                    no,
                    ..Value::default()
                }
            }
            op => {
                let left = self.eval(&node.left);
                let right = self.eval(&node.right);
                match op {
                    BinOp::Eq(_) => self.equal(&left, &right),
                    BinOp::Ne(_) => self.equal(&left, &right).not(),
                    BinOp::AddAssign(_) => {
                        self.push(
                            &node.left,
                            left,
                            vec![Piece {
                                value: right,
                                name: last_name(&node.right),
                            }],
                            expr.span(),
                        );
                        Value::default()
                    }
                    _ => Value::default(),
                }
            }
        }
    }

    // What a check proves.

    /// The names of a value that is held against something of our own.
    fn proven(&mut self, value: &Value) -> Taint {
        self.has_asked |= !value.taint.is_empty();
        value
            .taint
            .iter()
            .filter(|name| *name != LINK)
            .cloned()
            .collect()
    }

    fn equal(&mut self, left: &Value, right: &Value) -> Value {
        let (value, other) = if left.taint.is_empty() {
            (right, left)
        } else {
            (left, right)
        };
        let is_open = !other.taint.is_empty()
            || value.shape == Shape::Part
            // An address with no host can still lead away.
            || value.shape == Shape::Host && other.is_nothing();
        if is_open {
            return Value::default();
        }
        let has_asked = self.has_asked;
        let names = self.proven(value);
        // `headers.get("origin") == None` only asks if there is one.
        if other.is_nothing() {
            self.has_asked = has_asked;
        }
        Value::answer(names)
    }

    /// Whether the start or the end of a text can only be ours. A text from the settings is.
    fn proves(&self, method: &str, value: &Value, other: &Value, is_text: bool) -> bool {
        if method == "ends_with" && value.shape != Shape::Host && !self.rule.is_host {
            return false;
        }
        if !other.is_written {
            return is_text && other.start.is_empty();
        }
        if method == "ends_with" {
            other
                .start
                .strip_prefix('.')
                .is_some_and(|rest| rest.starts_with(is_word))
        } else {
            has_whole_site(&other.start)
        }
    }

    /// What a function of this file says, or `None` when there is none.
    fn answer(&mut self, name: &str) -> Option<Answer> {
        if let Some(known) = self.answers.get(name) {
            return Some(known.clone());
        }
        let facts = self.facts;
        let function = facts.function(name)?;
        if self.depth > DEEPEST || !self.asking.insert(name.to_owned()) {
            return Some(Answer::default());
        }
        let state = std::mem::take(&mut self.state);
        let held = std::mem::take(&mut self.held);
        let before = std::mem::take(&mut self.before);
        let shadowed = std::mem::take(&mut self.shadowed);
        let results = std::mem::take(&mut self.results);
        let signature = self.signature.replace(function.signature);
        let has_ended = std::mem::take(&mut self.has_ended);
        let has_asked = std::mem::take(&mut self.has_asked);
        let is_sent = std::mem::take(&mut self.is_sent);
        let is_quiet = std::mem::replace(&mut self.is_quiet, true);
        let mut parameters = Vec::new();
        for input in &function.signature.inputs {
            if let FnArg::Typed(input) = input {
                self.parameter(&input.pat, &input.ty);
                for name in names_of(&input.pat) {
                    if self.state.headers.contains(&name) || self.state.requests.contains(&name) {
                        continue;
                    }
                    self.hold(name.clone(), Value::of(named(&name)));
                    parameters.push(name);
                }
            }
        }
        let last = self.block(function.body);
        let mut value = self.result(last);
        // It asks something that this file doesn't show, such as a database.
        if self.is_sent && is_ours(name) && value.yes.names.is_empty() && value.no.names.is_empty()
        {
            value.yes.names.extend(parameters);
        }
        let answer = Answer {
            value,
            has_asked: self.has_asked,
        };
        self.state = state;
        self.held = held;
        self.before = before;
        self.shadowed = shadowed;
        self.results = results;
        self.signature = signature;
        self.has_ended = has_ended;
        self.has_asked = has_asked;
        self.is_sent = is_sent;
        self.is_quiet = is_quiet;
        self.asking.remove(name);
        self.answers.insert(name.to_owned(), answer.clone());
        Some(answer)
    }

    /// What a call of a function of this file proves of the values that it gets.
    fn ask(&mut self, name: &str, args: &[Value]) -> Option<Value> {
        let answer = self.answer(name)?;
        self.has_asked |= answer.has_asked;
        let function = self.facts.function(name)?;
        let inputs = function
            .signature
            .inputs
            .iter()
            .filter_map(|input| match input {
                FnArg::Typed(input) => Some(names_of(&input.pat)),
                FnArg::Receiver(_) => None,
            });
        let given: Vec<(Vec<String>, &Value)> = inputs.zip(args).collect();
        let of = |proof: &Proof| Proof {
            names: given
                .iter()
                .filter(|(names, _)| {
                    let parts = proof.names.iter().filter_map(|one| one.split('.').next());
                    parts
                        .into_iter()
                        .any(|one| names.iter().any(|name| name == one))
                })
                .flat_map(|(_, value)| value.taint.iter().filter(|name| *name != LINK).cloned())
                .collect(),
            is_never: proof.is_never,
        };
        // What it reads from the request itself, and not from its parameters.
        let is_read = |name: &&String| {
            let start = name.split(['.', '[']).next().unwrap_or_default();
            !function.signature.inputs.iter().any(|input| {
                matches!(input, FnArg::Typed(input) if names_of(&input.pat).iter().any(|one| one == start))
            }) || name.contains('[')
        };
        let taint = answer.value.taint.iter().filter(is_read).cloned().collect();
        Some(Value {
            taint,
            yes: of(&answer.value.yes),
            no: of(&answer.value.no),
            ..Value::default()
        })
    }

    /// What a function that this file doesn't show says: only its name can tell.
    fn unknown(&mut self, name: &str, taint: Taint) -> Value {
        let value = Value::of(taint);
        self.is_sent |= !value.taint.is_empty() && !LOOKS.contains(&name);
        if !is_ours(name) {
            return Value::default();
        }
        if words(name).iter().any(|word| word == "origin") {
            self.has_asked = true;
        }
        Value::answer(self.proven(&value))
    }

    // What a call gives.

    fn call(&mut self, node: &ExprCall) -> Value {
        let args: Vec<Value> = node.args.iter().map(|one| self.eval(one)).collect();
        let places: Vec<Span> = node.args.iter().map(syn::spanned::Spanned::span).collect();
        if let Expr::Path(path) = &*node.func {
            self.called(&path.path, Some(node), args, &places, node.span())
        } else {
            self.eval(&node.func);
            Value::default()
        }
    }

    fn called(
        &mut self,
        path: &syn::Path,
        node: Option<&ExprCall>,
        args: Vec<Value>,
        places: &[Span],
        span: Span,
    ) -> Value {
        let path = self.facts.path(path);
        self.show(&Event::Call {
            path: &path,
            node,
            args: &args,
            places,
            span,
        });
        let mut parts = path.rsplit("::");
        let name = parts.next().unwrap_or_default();
        let owner = parts.next().unwrap_or_default();
        let is_form = FORMS.contains(&name) && !path.contains("urlencoded")
            || HOLDERS.contains(&owner)
                && [
                    "new",
                    "from",
                    "parse",
                    "from_str",
                    "from_static",
                    "from_bytes",
                    "try_from",
                    "from_maybe_shared",
                ]
                .contains(&name);
        match name {
            "Err" => {
                return Value {
                    taint: all(&args),
                    ..Value::always(false)
                };
            }
            "Ok" if args
                .first()
                .is_some_and(|one| one.no.is_never || one.yes.is_never) => {}
            // `Ok(())` and `Ok(next)`
            "Ok" if args
                .first()
                .is_some_and(|one| one.yes.names.is_empty() && one.no.names.is_empty()) =>
            {
                return Value {
                    no: Proof::NEVER,
                    ..args.into_iter().next().unwrap_or_default()
                };
            }
            _ => {}
        }
        // axum's own rejections and pure in-memory serialization errors never leak internal host/DB details.
        let has_fixed_error = ["HeaderValue", "HeaderName"].contains(&owner)
            || ["from_request", "from_request_parts"].contains(&name)
            || matches!(
                path.as_str(),
                "serde_json::to_vec"
                    | "serde_json::to_vec_pretty"
                    | "serde_json::to_string"
                    | "serde_json::to_string_pretty"
                    | "serde_html_form::to_string"
                    | "serde_urlencoded::to_string"
            );
        if is_form {
            let taint = all(&args);
            return Value {
                taint,
                has_fixed_error,
                ..args.into_iter().next().unwrap_or_default()
            };
        }
        if has_fixed_error {
            return Value {
                has_fixed_error,
                ..Value::default()
            };
        }
        if ["process::exit", "process::abort"]
            .iter()
            .any(|one| path.ends_with(one))
        {
            self.has_ended = true;
            return Value::default();
        }
        let is_here = owner.is_empty() || owner == "Self" || self.facts.types.contains_key(owner);
        if is_here && let Some(found) = self.ask(name, &args) {
            return found;
        }
        self.unknown(name, all(&args))
    }

    fn method(&mut self, expr: &Expr, node: &ExprMethodCall) -> Value {
        let name = name_of(&node.method);
        let name = name.as_str();
        // `["/users/", id].concat()`
        if let ("concat" | "join", Expr::Array(items)) = (name, &*node.receiver) {
            let pieces: Vec<Piece> = items
                .elems
                .iter()
                .map(|one| Piece {
                    value: self.eval(one),
                    name: last_name(one),
                })
                .collect();
            return self.join(&pieces, node.span());
        }
        let receiver = self.eval(&node.receiver);
        let mut args = Vec::new();
        for (at, arg) in node.args.iter().enumerate() {
            let input = match name {
                "map_err" | "unwrap_or_else" | "or_else" | "inspect_err" | "is_err_and" => {
                    self.error_of(&receiver)
                }
                "map_or_else" if at == 0 => self.error_of(&receiver),
                "map" | "and_then" | "filter" | "any" | "all" | "is_some_and" | "is_ok_and"
                | "is_none_or" | "map_or" | "map_or_else" | "flat_map" | "filter_map" | "find"
                | "find_map" | "for_each" | "inspect" | "position" => Value {
                    shape: if receiver.shape == Shape::Host {
                        Shape::Host
                    } else {
                        Shape::Whole
                    },
                    ..Value::of(receiver.taint.clone())
                },
                _ => Value::default(),
            };
            args.push(match arg {
                Expr::Closure(arg) => self.closure(arg, &input),
                // `.map_err(ErrorInternalServerError)`
                Expr::Path(path)
                    if !input.taint.is_empty()
                        && !self.held.contains_key(&name_of_path(&path.path)) =>
                {
                    let is_method = SAME.contains(&name_of_path(&path.path).as_str());
                    let found = self.called(
                        &path.path,
                        None,
                        vec![input.clone()],
                        &[arg.span()],
                        arg.span(),
                    );
                    if is_method { input } else { found }
                }
                _ => self.eval(arg),
            });
        }
        self.headers(expr);
        self.show(&Event::Method {
            whole: expr,
            node,
            receiver: &receiver,
            args: &args,
        });
        self.method_value(node, name, receiver, args)
    }

    fn method_value(
        &mut self,
        node: &ExprMethodCall,
        name: &str,
        receiver: Value,
        args: Vec<Value>,
    ) -> Value {
        let is_ours_receiver = receiver.taint.is_empty();
        let first = args.first().cloned().unwrap_or_default();
        match name {
            "eq" | "eq_ignore_ascii_case" => self.equal(&receiver, &first),
            "ne" => self.equal(&receiver, &first).not(),
            "contains" | "contains_key" | "binary_search" | "get" if is_ours_receiver => {
                // A text of our own also has every part of it in it.
                if receiver.is_written || first.shape == Shape::Part {
                    Value::default()
                } else {
                    Value::answer(self.proven(&first))
                }
            }
            "get" => match node.args.first().and_then(text) {
                Some(name) => receiver.inside(&name),
                None => receiver.with(Shape::Part),
            },
            "starts_with" | "ends_with" if !is_ours_receiver => {
                self.has_asked = true;
                let is_text = node
                    .args
                    .first()
                    .is_some_and(|one| !matches!(one, Expr::Closure(_) | Expr::Array(_)));
                if first.taint.is_empty() && self.proves(name, &receiver, &first, is_text) {
                    Value::answer(self.proven(&receiver))
                } else {
                    Value::default()
                }
            }
            "contains" => {
                self.has_asked = true;
                Value::default()
            }
            "is_match" => {
                self.has_asked |= !first.taint.is_empty();
                let is_whole = receiver.start.starts_with(['^']) && receiver.start.ends_with('$')
                    || receiver.start.starts_with(r"\A") && receiver.start.ends_with(r"\z");
                if is_whole {
                    Value::answer(self.proven(&first))
                } else {
                    Value::default()
                }
            }
            "any" if is_ours_receiver => Value::always(false).or(&Value {
                taint: Taint::new(),
                ..first
            }),
            "any" => Value {
                no: Proof::of(first.no.names),
                ..Value::default()
            },
            "all" if !is_ours_receiver => Value::answer(first.yes.names),
            "is_some_and" | "is_ok_and" => Value::always(false).or(&first),
            "is_none_or" => Value::always(true).or(&first),
            "map_or" | "map_or_else" => first.or(&args.get(1).cloned().unwrap_or_default()),
            "is_some" | "is_ok" => Value {
                yes: receiver.yes,
                no: receiver.no,
                ..Value::default()
            },
            "is_none" | "is_err" => Value {
                yes: receiver.no,
                no: receiver.yes,
                ..Value::default()
            },
            "filter" => {
                let mut receiver = receiver;
                receiver
                    .taint
                    .retain(|name| !first.yes.names.contains(name));
                receiver
            }
            "map" | "and_then" | "flat_map" | "filter_map" | "find_map" => first,
            "unwrap_or" | "or" | "or_else" | "unwrap_or_else" => receiver.or(&first),
            "unwrap_or_default" => receiver.or(&Value {
                taint: Taint::new(),
                ..Value::always(false)
            }),
            "then" | "then_some" => {
                let mut value = first;
                value
                    .taint
                    .retain(|name| !receiver.yes.names.contains(name));
                value
            }
            "push_str" | "push" | "insert_str" | "extend" => {
                let last = node.args.last();
                let name = last.and_then(last_name);
                let value = args.into_iter().last().unwrap_or_default();
                self.push(
                    &node.receiver,
                    receiver,
                    vec![Piece { value, name }],
                    node.span(),
                );
                Value::default()
            }
            "concat" | "join" => {
                let mut taint = receiver.taint;
                taint.extend(first.taint);
                Value::of(taint)
            }
            "decode" if is_ours_receiver => Value::of(first.taint),
            "parse" => {
                let is_plain = node.turbofish.as_ref().is_some_and(|found| {
                    found.args.iter().any(|one| matches!(one, GenericArgument::Type(kind) if self.facts.is_plain(kind)))
                });
                if is_plain { Value::default() } else { receiver }
            }
            "take" if args.is_empty() => receiver,
            // The `http` crate builds an answer, and fails when a header can't be one.
            "body" if args.len() == 1 && self.rule.is_error => Value {
                has_fixed_error: true,
                ..Value::default()
            },
            // Encoding our own outgoing value into a buffer (`prost::Message::encode(&mut buf)`).
            "encode"
                if self.rule.is_error
                    && node.args.first().is_some_and(
                        |arg| matches!(arg, Expr::Reference(r) if r.mutability.is_some()),
                    ) =>
            {
                Value {
                    has_fixed_error: true,
                    ..Value::default()
                }
            }
            // Collecting the caller's own HTTP body stream (`body.collect().await` or `req.into_body().collect().await`).
            "collect"
                if self.rule.is_error && args.is_empty() && self.is_caller_body(&node.receiver) =>
            {
                Value {
                    has_fixed_error: true,
                    ..Value::default()
                }
            }
            name if LETTERS.contains(&name) => Value::answer(receiver.taint),
            name if HOSTS.contains(&name) && !is_ours_receiver => {
                receiver.changed().with(Shape::Host)
            }
            name if PARTS.contains(&name) => receiver.changed().with(Shape::Part),
            name if LISTS.contains(&name) => {
                let shape = if receiver.shape == Shape::Part {
                    Shape::Part
                } else {
                    Shape::List
                };
                receiver.changed().with(shape)
            }
            "next" | "last" | "nth" | "first" if receiver.shape == Shape::List => {
                receiver.with(Shape::Whole)
            }
            name if CHANGED.contains(&name) => receiver.changed(),
            name if SAME.contains(&name) => receiver,
            _ => {
                if variable(&node.receiver).is_some_and(|owner| owner == "self")
                    && let Some(found) = self.ask(name, &args)
                {
                    return found;
                }
                let mut taint = all(&args);
                if is_ours(name) {
                    taint.extend(receiver.taint);
                }
                self.unknown(name, taint)
            }
        }
    }

    // A text that is built.

    fn join(&mut self, pieces: &[Piece], span: Span) -> Value {
        let mut taint = (self.rule.joined)(self, pieces, span);
        taint.retain(|name| !self.state.checked.contains(name));
        let mut value = Value::of(taint);
        value.is_written = true;
        for piece in pieces {
            value.start.push_str(&piece.value.start);
            if !piece.value.is_written {
                value.is_written = false;
                break;
            }
        }
        value
    }

    /// Adds to the end of a text that a name holds.
    fn push(&mut self, target: &Expr, before: Value, mut added: Vec<Piece>, span: Span) {
        let Some(name) = variable(target) else { return };
        added.insert(
            0,
            Piece {
                value: before,
                name: None,
            },
        );
        let value = self.join(&added, span);
        self.set(name, Some(value));
    }

    fn expand(&mut self, node: &Macro, span: Span) -> Value {
        let name = macros::name(node);
        match name.as_str() {
            "matches" => return self.matches(node),
            "assert" | "debug_assert" | "ensure" => {
                let mut values = macros::expressions(node).into_iter();
                if let Some(test) = values.next() {
                    let test = self.eval(&test);
                    self.state.checked.extend(test.yes.names);
                }
                values.for_each(|one| drop(self.eval(&one)));
                return Value::default();
            }
            "cfg" => return Value::default(),
            _ => {}
        }
        let ends = ["panic", "todo", "unimplemented", "unreachable", "bail"];
        let Some(format) = macros::format(node) else {
            let values: Vec<Value> = macros::expressions(node)
                .iter()
                .map(|one| self.eval(one))
                .collect();
            if values.is_empty() {
                self.escapes(node.tokens.clone());
            }
            // `bail!(MyError::Gone)` and `panic!()`
            self.has_ended |= ends.contains(&name.as_str());
            // A line of a log gives nothing back.
            return if macros::log(node).is_some() {
                Value::default()
            } else {
                Value::of(all(&values))
            };
        };
        let mut pieces = Vec::new();
        for piece in format_pieces(&format) {
            pieces.push(match piece {
                Ok(text) => Piece {
                    value: Value::written(text),
                    name: None,
                },
                // `{self}` is `self.to_string()`.
                Err(value) if self.rule.is_error && code_of(&value) == "self" => Piece {
                    value: self.eval(&syn::parse_quote!(self.to_string())),
                    name: None,
                },
                Err(value) => Piece {
                    value: self.eval(&value),
                    name: last_name(&value),
                },
            });
        }
        match name.as_str() {
            "format" | "format_args" | "anyhow" => self.join(&pieces, span),
            "write" | "writeln" => {
                if let Some(target) = format.before.first() {
                    let before = self.eval(target);
                    self.push(target, before, pieces, span);
                }
                Value::default()
            }
            name if ends.contains(&name) => {
                self.has_ended = true;
                Value::default()
            }
            _ => Value::default(),
        }
    }

    fn matches(&mut self, node: &Macro) -> Value {
        let read = |input: ParseStream<'_>| {
            let value: Expr = input.parse()?;
            input.parse::<Token![,]>()?;
            let pattern = input.call(Pat::parse_multi_with_leading_vert)?;
            let guard = if input.parse::<Option<Token![if]>>()?.is_some() {
                Some(input.parse::<Expr>()?)
            } else {
                None
            };
            input.parse::<Option<Token![,]>>()?;
            Ok((value, pattern, guard))
        };
        let Ok((value, pattern, guard)) = read.parse2(node.tokens.clone()) else {
            return Value::default();
        };
        let value = self.eval(&value);
        self.scoped(|flow| {
            flow.bind(&pattern, &value);
            let mut found = guard.map(|guard| flow.eval(&guard)).unwrap_or_default();
            if is_value(&pattern) && value.shape != Shape::Part {
                found.yes.names.extend(flow.proven(&value));
            }
            Value {
                yes: found.yes,
                ..Value::default()
            }
        })
    }

    /// Reads the calls of `PreEscaped` in a `html!`, which is no Rust.
    fn escapes(&mut self, tokens: TokenStream) {
        let mut is_escape = false;
        for token in tokens {
            match token {
                TokenTree::Group(group) => {
                    if is_escape && group.delimiter() == Delimiter::Parenthesis {
                        if let Ok(value) = syn::parse2::<Expr>(group.stream()) {
                            let args = [self.eval(&value)];
                            let span = group.span_open();
                            self.show(&Event::Call {
                                path: "maud::PreEscaped",
                                node: None,
                                args: &args,
                                places: &[span],
                                span,
                            });
                        }
                    } else {
                        self.escapes(group.stream());
                    }
                    is_escape = false;
                }
                TokenTree::Ident(name) => is_escape = name == "PreEscaped",
                _ => is_escape = false,
            }
        }
    }

    // What is read from a request.

    /// Whether this is the body of a request: `body: Incoming`, or `request.into_body()`.
    fn is_caller_body(&self, expr: &Expr) -> bool {
        variable(expr).is_some_and(|name| self.state.caller_bodies.contains(&name))
            || matches!(expr, Expr::MethodCall(node) if node.method == "into_body"
                && variable(&node.receiver).is_some_and(|name| self.state.requests.contains(&name)))
    }

    /// The value that a variable got in the last `let` before this place.
    fn given_before(&self, name: &str, before: (usize, usize)) -> Option<&'a Expr> {
        let mut lets = Lets(Vec::new());
        lets.visit_block(self.body?);
        let found = lets.0.into_iter().rev();
        found
            .filter(|(one, value)| one == name && end_place(value.span()) < before)
            .map(|(_, value)| value)
            .next()
    }

    fn is_request(&self, expr: &Expr) -> bool {
        last_name(expr).is_some_and(|name| {
            ["req", "request", "parts"].contains(&name.as_str())
                || self.state.requests.contains(&name)
        })
    }

    /// Whether this is the headers of a request, and not those of an answer.
    fn is_headers(&self, expr: &Expr) -> bool {
        match expr {
            Expr::MethodCall(node) => node.method == "headers" && self.is_request(&node.receiver),
            Expr::Field(node) => {
                member_name(&node.member).is_some_and(|name| name == "headers")
                    && self.is_request(&node.base)
            }
            Expr::Path(_) => variable(expr).is_some_and(|name| self.state.headers.contains(&name)),
            Expr::Reference(node) => self.is_headers(&node.expr),
            Expr::Paren(node) => self.is_headers(&node.expr),
            _ => false,
        }
    }

    /// The name of the header that is read here, in lower case.
    fn header_read(&self, expr: &Expr) -> Option<String> {
        match expr {
            Expr::MethodCall(node)
                if (node.method == "get" || node.method == "get_all")
                    && self.is_headers(&node.receiver) =>
            {
                header_name(node.args.first()?, &self.facts.texts)
            }
            Expr::Index(node) if self.is_headers(&node.expr) => {
                header_name(&node.index, &self.facts.texts)
            }
            _ => None,
        }
    }
}

fn name_of_path(path: &syn::Path) -> String {
    path.segments
        .last()
        .map(|last| name_of(&last.ident))
        .unwrap_or_default()
}

/// Every name that a pattern gives.
fn names_of(pattern: &Pat) -> Vec<String> {
    struct Names(Vec<String>);
    impl Visit<'_> for Names {
        fn visit_pat_ident(&mut self, node: &syn::PatIdent) {
            self.0.push(name_of(&node.ident));
            visit::visit_pat_ident(self, node);
        }
    }
    let mut names = Names(Vec::new());
    names.visit_pat(pattern);
    names.0
}

/// A name of a header in lower case: `"Location"`, `header::LOCATION` or `HeaderName::from_static("location")`.
fn header_name(expr: &Expr, texts: &HashMap<String, String>) -> Option<String> {
    match expr {
        Expr::Path(node) => {
            let name = name_of_path(&node.path);
            let is_constant = name.chars().all(|letter| !letter.is_lowercase());
            let text = texts.get(&name).cloned();
            text.or_else(|| is_constant.then(|| name.replace('_', "-")))
                .map(|name| name.to_lowercase())
        }
        Expr::Call(node) => header_name(node.args.first()?, texts),
        Expr::Reference(node) => header_name(&node.expr, texts),
        _ => text(expr).map(|name| name.to_lowercase()),
    }
}

/// Each header that an expression sets on an answer, by its name in lower case, with its value.
fn headers_set(expr: &Expr) -> Vec<(String, &Expr)> {
    fn pairs<'e>(expr: &'e Expr, found: &mut Vec<(String, &'e Expr)>) {
        match expr {
            Expr::Array(node) => node.elems.iter().for_each(|one| pairs(one, found)),
            Expr::Tuple(node) if node.elems.len() == 2 => {
                if let Some(name) = header_name(&node.elems[0], &HashMap::new()) {
                    found.push((name, &node.elems[1]));
                }
            }
            // `AppendHeaders([("location", next)])`
            Expr::Call(node) if node.args.len() == 1 => pairs(&node.args[0], found),
            _ => {}
        }
    }
    let mut found = Vec::new();
    match expr {
        // `(StatusCode::FOUND, [("location", next)])`
        Expr::Tuple(node) => {
            for one in &node.elems {
                let is_append = matches!(one, Expr::Call(call) if last_name(&call.func).is_some_and(|name| name == "AppendHeaders"));
                if is_append || matches!(one, Expr::Array(_)) {
                    pairs(one, &mut found);
                }
            }
        }
        Expr::MethodCall(node) => {
            let name = name_of(&node.method);
            match (name.as_str(), node.args.len()) {
                ("insert_header" | "append_header", 1) => pairs(&node.args[0], &mut found),
                ("into_response", 0) if matches!(&*node.receiver, Expr::Array(_)) => {
                    pairs(&node.receiver, &mut found)
                }
                ("header" | "insert" | "append" | "set_header", 2) => {
                    let is_headers = name.ends_with("header")
                        || match &*node.receiver {
                            Expr::MethodCall(owner) => owner.method == "headers_mut",
                            owner => {
                                last_name(owner).is_some_and(|owner| owner.ends_with("headers"))
                            }
                        };
                    if is_headers && let Some(name) = header_name(&node.args[0], &HashMap::new()) {
                        found.push((name, &node.args[1]));
                    }
                }
                _ => {}
            }
        }
        _ => {}
    }
    found
}

/// Cuts a format into what is written in it, and the values between.
fn format_pieces(format: &macros::Format) -> Vec<Result<String, Expr>> {
    let mut found = Vec::new();
    let text = format.text.value();
    let mut rest = text.as_str();
    let mut written = String::new();
    let mut next = 0;
    while let Some(at) = rest.find(['{', '}']) {
        written.push_str(&rest[..at]);
        let bracket = &rest[at..=at];
        rest = &rest[at + 1..];
        if let Some(after) = rest.strip_prefix(bracket) {
            written.push_str(bracket);
            rest = after;
            continue;
        }
        let Some((argument, after)) = rest.split_once('}') else {
            break;
        };
        rest = after;
        let name = argument.split(':').next().unwrap_or_default().trim();
        let place = if name.is_empty() {
            next += 1;
            Some(next - 1)
        } else {
            name.parse().ok().or_else(|| {
                format
                    .values
                    .iter()
                    .position(|(one, _)| one.as_deref() == Some(name))
            })
        };
        let value = match place {
            Some(place) => format.values.get(place).map(|(_, value)| value.clone()),
            // No name of its own to `syn`.
            None if name == "self" => Some(syn::parse_quote!(self)),
            None => syn::parse_str::<Ident>(name).ok().map(|name| {
                let name = Ident::new(&name.to_string(), format.text.span());
                syn::parse_quote!(#name)
            }),
        };
        if let Some(value) = value {
            found.push(Ok(std::mem::take(&mut written)));
            found.push(Err(value));
        }
    }
    written.push_str(rest);
    found.push(Ok(written));
    found.retain(|piece| !matches!(piece, Ok(text) if text.is_empty()));
    found
}

/// Shows each expression of a function, also those in a macro, and whether it stands in an `if` or a `match`.
fn each(body: &Block, look: &mut dyn FnMut(&Expr, bool)) {
    struct Each<'l> {
        look: &'l mut dyn FnMut(&Expr, bool),
        is_branch: bool,
    }
    impl Visit<'_> for Each<'_> {
        fn visit_expr(&mut self, node: &Expr) {
            (self.look)(node, self.is_branch);
            let before = self.is_branch;
            self.is_branch |= matches!(node, Expr::If(_) | Expr::Match(_));
            visit::visit_expr(self, node);
            self.is_branch = before;
        }

        fn visit_macro(&mut self, node: &Macro) {
            for expr in macros::expressions(node) {
                self.visit_expr(&expr);
            }
        }

        // `scope::functions` gives each function that stands in another.
        fn visit_item_fn(&mut self, _: &ItemFn) {}
        fn visit_item_impl(&mut self, _: &ItemImpl) {}
        fn visit_item_mod(&mut self, _: &ItemMod) {}
    }
    Each {
        look,
        is_branch: false,
    }
    .visit_block(body);
}

/// The calls on what an expression starts with, the last one first: `body`, `status` and `Response::builder()` for
/// `Response::builder().status(500).body(text)`.
fn chain(expr: &Expr) -> (Vec<&ExprMethodCall>, &Expr) {
    let mut calls = Vec::new();
    let mut first = expr;
    while let Expr::MethodCall(node) = first {
        calls.push(node);
        first = &node.receiver;
    }
    (calls, first)
}

/// What is written of a text, with a `?` for each value: `s-maxage=?` for `format!("s-maxage={ttl}")`.
fn written(expr: &Expr, texts: &HashMap<String, String>) -> String {
    let unknown = || "?".to_owned();
    match expr {
        Expr::Path(node) => texts
            .get(&name_of_path(&node.path))
            .cloned()
            .unwrap_or_else(unknown),
        Expr::Reference(node) => written(&node.expr, texts),
        Expr::Paren(node) => written(&node.expr, texts),
        Expr::Try(node) => written(&node.expr, texts),
        Expr::Binary(node) if matches!(node.op, BinOp::Add(_)) => {
            written(&node.left, texts) + &written(&node.right, texts)
        }
        Expr::Macro(node) if macros::name(&node.mac) == "format" => macros::format(&node.mac)
            .map_or_else(unknown, |format| {
                let pieces = format_pieces(&format).into_iter();
                pieces
                    .map(|piece| piece.unwrap_or_else(|value| written(&value, texts)))
                    .collect()
            }),
        // `HeaderValue::from_str(&text)`
        Expr::Call(node) if node.args.len() == 1 => written(&node.args[0], texts),
        Expr::MethodCall(node)
            if node.method == "parse" || SAME.contains(&name_of(&node.method).as_str()) =>
        {
            written(&node.receiver, texts)
        }
        _ => text(expr).unwrap_or_else(unknown),
    }
}

/// The code of an expression in lower case, without spaces: `contenttype::html()`.
fn code_of(expr: &Expr) -> String {
    quote::ToTokens::to_token_stream(expr)
        .to_string()
        .replace(' ', "")
        .to_lowercase()
}

fn ends_in(path: &str, listed: &[&str]) -> bool {
    listed.iter().any(|one| {
        path.strip_suffix(one)
            .is_some_and(|start| start.is_empty() || start.ends_with("::"))
    })
}

// What a request sends.

const EXTRACTORS: &[&str] = &[
    "Query",
    "OptionalQuery",
    "Form",
    "Json",
    "Path",
    "RawQuery",
    "RawForm",
];
/// A link can't change what a browser writes in these.
const BROWSERS_OWN: &[&str] = &["host", "origin", "referer"];

fn extracted(kind: &Type) -> Option<&Type> {
    extractor(kind, EXTRACTORS)
}

fn request(flow: &Flow<'_>, expr: &Expr) -> Taint {
    if let Some(name) = flow.header_read(expr) {
        return if BROWSERS_OWN.contains(&name.as_str()) {
            Taint::new()
        } else {
            named(format!("headers[{name}]"))
        };
    }
    match expr {
        Expr::MethodCall(node) => {
            let method = name_of(&node.method);
            let is_uri = last_name(&node.receiver).is_some_and(|name| name == "uri")
                || matches!(&*node.receiver, Expr::MethodCall(owner) if owner.method == "uri");
            let is_input = ["query_string", "match_info"].contains(&method.as_str())
                && flow.is_request(&node.receiver)
                || method == "query" && is_uri;
            if is_input {
                named(format!("request[{method}]"))
            } else {
                Taint::new()
            }
        }
        _ => Taint::new(),
    }
}

// bounded-read

const UNPACK_MESSAGE: &str = "a few kilobytes can unpack to gigabytes and take all the memory: \
                              read it through .take(LIMIT + 1), and refuse what reaches the limit";
const COLLECT_MESSAGE: &str = "a caller can send as much as they like, and this keeps all of it in memory: \
                               collect Limited::new(body, LIMIT) instead";
const BODY_MESSAGE: &str = "a caller can send as much as they like, and this keeps all of it in memory: \
                            give to_bytes() the largest size that you accept";
#[rustfmt::skip]
const LAYER_MESSAGE: &str = "a caller can send as much as they like, and an extractor keeps all of it in memory: set \
                             the largest size that you accept, or add RequestBodyLimitLayer::new(LIMIT) beside it";
#[rustfmt::skip]
const UNPACKERS: &[&str] = &[
    "GzDecoder", "MultiGzDecoder", "DeflateDecoder", "ZlibDecoder", "BzDecoder", "MultiBzDecoder", "XzDecoder",
    "GzipDecoder", "BrotliDecoder", "ZstdDecoder", "FrameDecoder", "brotli::Decompressor",
];
/// Data that is still packed in a value, and data that mostly only we can have packed: a file that a path names, and
/// what our key decrypts.
const PACKED: &str = "unpacked";
const OURS_ALONE: &str = "ours";
/// A file in a zip, and a decoder that writes what it unpacks into a `Vec`.
const ZIPPED: &str = "zipped";
const WRITES: &str = "writes";
/// They unpack all that they get, and take no limit.
#[rustfmt::skip]
const UNPACKS: &[&str] = &[
    "zstd::decode_all", "zstd::stream::decode_all", "inflate::decompress_to_vec", "inflate::decompress_to_vec_zlib",
];
/// What a file says when it limits a body, without its underscores.
#[rustfmt::skip]
const LIMITS: &[&str] = &[
    "content-length", "contentlength", "sizehint", "maxbody", "maxupload", "maxcontent", "maxfile", "bodylimit",
    "uploadlimit", "sizelimit", "limitbody", "limitupload", "limitsize",
];

const UNPACKED: Follow = Follow {
    source: |flow, expr| {
        let node = match expr {
            Expr::Call(node) => node,
            Expr::MethodCall(node) if is_decryption(&name_of(&node.method)) => {
                return named(OURS_ALONE);
            }
            // `archive.by_index(0)?`
            Expr::MethodCall(node)
                if ["by_index", "by_name", "by_index_decrypt", "by_name_decrypt"]
                    .contains(&name_of(&node.method).as_str())
                    && variable(&node.receiver)
                        .and_then(|name| flow.held.get(&name))
                        .is_some_and(|held| held.taint.contains(ZIPPED)) =>
            {
                return named(ZIPPED);
            }
            _ => return Taint::new(),
        };
        if is_our_file(flow, node) {
            return named(OURS_ALONE);
        }
        let Expr::Path(path) = &*node.func else {
            return Taint::new();
        };
        if is_decryption(&name_of_path(&path.path)) {
            return named(OURS_ALONE);
        }
        let path = flow.facts.path(&path.path);
        let is_unpacker = path.strip_suffix("::new").is_some_and(|start| {
            ends_in(start, UNPACKERS) || start.starts_with("zstd::") && ends_in(start, &["Decoder"])
        });
        let first = node.args.first();
        if is_unpacker && path.contains("::write::") {
            return if first.is_some_and(|out| is_new_list(flow, out)) {
                named(WRITES)
            } else {
                Taint::new()
            };
        }
        let is_ours = first.is_some_and(|one| is_our_data(flow, one));
        if is_unpacker && !is_ours {
            named(PACKED)
        } else if ends_in(&path, &["ZipArchive::new"]) && !is_ours {
            named(ZIPPED)
        } else {
            Taint::new()
        }
    },
    // The whole type, because the bytes in `GzDecoder<&[u8]>` alone would pass for numbers.
    given: |_, kind| extractor(kind, UNPACKERS).map(|_| kind),
    sink: |flow, event| match event {
        Event::Method {
            whole,
            node,
            receiver,
            args,
        } => match name_of(&node.method).as_str() {
            "read_to_end" | "read_to_string" if is_packed(receiver) => {
                unpacked(flow, receiver, node.span());
            }
            "write_all"
                if receiver.taint.contains(WRITES)
                    && !node.args.iter().any(|one| is_our_data(flow, one))
                    && !args.iter().any(|one| one.taint.contains(OURS_ALONE)) =>
            {
                unpacked(flow, receiver, node.span());
            }
            // actix: `PayloadConfig::default().limit(usize::MAX)`
            "limit"
                if node.args.first().is_some_and(is_endless)
                    && ["payloadconfig", "jsonconfig", "formconfig"]
                        .iter()
                        .any(|config| code_of(chain(whole).1).contains(config)) =>
            {
                flow.report(node.span(), LAYER_MESSAGE);
            }
            "collect"
                if node.args.is_empty()
                    && is_whole_body(flow, &node.receiver)
                    && !has_limit(flow) =>
            {
                flow.report(node.span(), COLLECT_MESSAGE);
            }
            _ => {}
        },
        Event::Call {
            path,
            node,
            args,
            span,
            ..
        } => {
            if ends_in(path, &["body::to_bytes"])
                && node.is_some_and(takes_any_size)
                && !has_limit(flow)
            {
                flow.report(*span, BODY_MESSAGE);
            }
            let takes_all = ends_in(path, &["DefaultBodyLimit::max", "PayloadConfig::new"])
                && node.is_some_and(|node| node.args.first().is_some_and(is_endless));
            if (takes_all || ends_in(path, &["DefaultBodyLimit::disable"]))
                && !has_limit_layer(flow.facts)
            {
                flow.report(*span, LAYER_MESSAGE);
            }
            let Some(first) = args.first() else { return };
            if let ("io::copy", Some(out)) = (&path[path.len().saturating_sub(8)..], args.get(1))
                && out.taint.contains(WRITES)
                && !first.taint.contains(OURS_ALONE)
            {
                unpacked(flow, out, *span);
            }
            let is_copy = ends_in(path, &["io::copy", "io::copy_buf", "io::read_to_string"]);
            let is_ours = first.is_written || first.taint.contains(OURS_ALONE);
            if is_copy && is_packed(first) || ends_in(path, UNPACKS) && !is_ours {
                unpacked(flow, first, *span);
            }
        }
        _ => {}
    },
    ..REQUEST
};

fn is_packed(value: &Value) -> bool {
    value
        .taint
        .iter()
        .any(|name| name != OURS_ALONE && name != WRITES)
}

/// Whether this is an empty `Vec`, which grows with all that it gets.
fn is_new_list(flow: &Flow<'_>, expr: &Expr) -> bool {
    let is_new = |expr: &Expr| {
        let code = code_of(expr);
        code == "vec::new()" || code == "vec![]" || code.starts_with("vec::with_capacity(")
    };
    is_new(expr)
        || variable(expr)
            .and_then(|name| flow.given_before(&name, place(expr.span())))
            .is_some_and(is_new)
}

/// Code in lower case, without its spaces, underscores and comments.
fn squeezed(code: &impl quote::ToTokens) -> String {
    let code = code.to_token_stream().to_string().to_lowercase();
    code.replace([' ', '\n', '_'], "")
}

/// Whether a layer of the file limits each body, also the one that `into_body()` gives.
fn has_limit_layer(facts: &Facts<'_>) -> bool {
    let code = squeezed(&facts.source.file);
    code.contains("requestbodylimitlayer::new(")
        && !code.contains("requestbodylimitlayer::new(usize::max")
}

/// Whether something limits the body that this function reads: the function, one of the file that it calls, a
/// middleware, or a layer. `DefaultBodyLimit` is for the extractors, and does nothing for a body that code reads.
fn has_limit(flow: &Flow<'_>) -> bool {
    let limits = |code: &str| {
        let code = code.replace("defaultbodylimit", "");
        LIMITS.iter().any(|word| code.contains(word))
    };
    let (Some(signature), Some(body)) = (flow.signature, flow.body) else {
        return false;
    };
    let code = squeezed(signature) + &squeezed(body);
    limits(&code)
        || flow.facts.functions.iter().any(|one| {
            let is_middleware = one.signature.inputs.iter().any(
                |input| matches!(input, FnArg::Typed(input) if names_in(&input.ty) == ["Next"]),
            );
            let is_called =
                code.contains(&format!("{}(", one.name.replace('_', "").to_lowercase()));
            (is_middleware || is_called) && limits(&squeezed(one.body))
        })
        || has_limit_layer(flow.facts)
}

/// Whether a function holds a size against a limit of its own: `file.size() > MAX_ENTRY`.
fn names_a_limit(flow: &Flow<'_>) -> bool {
    struct Limits(bool);
    impl Visit<'_> for Limits {
        fn visit_ident(&mut self, node: &Ident) {
            let words = words(&name_of(node));
            self.0 |= words.len() > 1 && words.iter().any(|word| word == "max" || word == "limit");
        }
    }
    let mut limits = Limits(false);
    if let Some(body) = flow.body {
        limits.visit_block(body);
    }
    limits.0
}

/// Whether this is a request's body with nothing around it that counts its bytes.
fn is_whole_body(flow: &Flow<'_>, expr: &Expr) -> bool {
    let is_request = variable(expr).is_some_and(|name| flow.state.requests.contains(&name));
    // hyper gives a client the same type for what a server answers.
    let is_answer = || squeezed(&flow.facts.source.file).contains("response<incoming>");
    let is_named = matches!(expr, Expr::Path(_));
    is_request || flow.is_caller_body(expr) && !(is_named && is_answer())
}

/// `File::open(path)`: a path mostly names a file of our own.
fn is_our_file(flow: &Flow<'_>, node: &ExprCall) -> bool {
    matches!(&*node.func, Expr::Path(path) if ends_in(&flow.facts.path(&path.path), &["File::open"]))
}

fn is_decryption(name: &str) -> bool {
    words(name).contains(&"decrypt".to_owned())
}

fn unpacked(flow: &mut Flow<'_>, value: &Value, span: Span) {
    // A zip says how large each file is, and a decoder can be asked how much it has written.
    let is_measured = [ZIPPED, WRITES]
        .iter()
        .any(|one| value.taint.contains(*one));
    if !reads_its_own_format(flow) && !(is_measured && names_a_limit(flow)) {
        flow.report(span, UNPACK_MESSAGE);
    }
}

/// Whether the type that this function is for also packs, in a file that has nothing to do with HTTP: a record that
/// the program writes and reads back.
fn reads_its_own_format(flow: &Flow<'_>) -> bool {
    let facts = flow.facts;
    let text = facts.source.text.to_lowercase();
    let is_web = ["http", "hyper", "axum", "actix", "content-encoding"]
        .iter()
        .any(|word| text.contains(word));
    let Some(owner) = flow.owner().filter(|_| !is_web) else {
        return false;
    };
    facts.functions.iter().any(|one| {
        let is_sibling = facts
            .owners
            .get(&place(one.signature.ident.span()))
            .is_some_and(|other| other == owner);
        let code = quote::ToTokens::to_token_stream(one.body)
            .to_string()
            .replace(' ', "");
        is_sibling
            && ["::compress(", "encode_all(", "Encoder::new("]
                .iter()
                .any(|call| code.contains(call))
    })
}

/// Whether data is a part of the program, `include_bytes!("words.gz")`, a constant or a field that is `&'static`, or
/// mostly only we can have packed it.
fn is_our_data(flow: &Flow<'_>, expr: &Expr) -> bool {
    match expr {
        Expr::Reference(node) => is_our_data(flow, &node.expr),
        Expr::Index(node) => is_our_data(flow, &node.expr),
        Expr::Try(node) => is_our_data(flow, &node.expr),
        Expr::MethodCall(node) => is_our_data(flow, &node.receiver),
        // `BufReader::new(File::open(path)?)`
        Expr::Call(node) => {
            is_our_file(flow, node) || node.args.first().is_some_and(|one| is_our_data(flow, one))
        }
        Expr::Macro(node) => macros::name(&node.mac) == "include_bytes",
        Expr::Path(node) => {
            let name = name_of_path(&node.path);
            !name.contains(char::is_lowercase)
                || flow
                    .held
                    .get(&name)
                    .is_some_and(|held| held.taint.contains(OURS_ALONE))
        }
        Expr::Field(node) => {
            let fields = flow
                .owner()
                .filter(|_| variable(&node.base).is_some_and(|name| name == "self"))
                .and_then(|owner| flow.facts.types.get(owner));
            let name = member_name(&node.member);
            fields.into_iter().flatten().any(|(field, kind)| {
                Some(field) == name.as_ref()
                    && matches!(kind, Type::Reference(kind) if kind.lifetime.as_ref().is_some_and(|one| one.ident == "static"))
            })
        }
        _ => text(expr).is_some(),
    }
}

/// `usize::MAX` and `u32::MAX as usize`. `usize::max(a, b)` is another one.
fn is_endless(limit: &Expr) -> bool {
    let limit = code_of(limit);
    ["size::max", "u32::max", "u64::max"].iter().any(|most| {
        limit
            .split_once(most)
            .is_some_and(|(_, rest)| !rest.starts_with('('))
    })
}

/// Whether this reads all of a request's body: `to_bytes(body, usize::MAX)`.
fn takes_any_size(node: &ExprCall) -> bool {
    let Some((body, limit)) = node.args.first().zip(node.args.get(1)) else {
        return false;
    };
    let body = code_of(body);
    is_endless(limit)
        && !["res.", "resp.", "response", "limited"]
            .iter()
            .any(|word| body.contains(word))
}

// code-from-input

const CODE_MESSAGE: &str = "a request picks the code that runs here, as our server: pick it from a list of our own, \
                            and give the request's text to a template as a value";

const CODE: Follow = Follow {
    sink: |flow, event| match event {
        Event::Call {
            path, args, span, ..
        } => {
            let is_library =
                path.contains("libloading") && ends_in(path, &["Library::new", "Library::open"]);
            if is_library || ends_in(path, &["Tera::one_off"]) {
                code(flow, args.first(), *span);
            }
        }
        Event::Method { node, args, .. } => {
            let at = match name_of(&node.method).as_str() {
                "render_str" | "template_from_str" | "render_template" => 0,
                "render_named_str"
                | "template_from_named_str"
                | "add_template"
                | "add_template_owned"
                | "add_raw_template"
                | "register_template_string" => 1,
                "load"
                    if last_name(&node.receiver)
                        .is_some_and(|name| words(&name).contains(&"lua".to_owned())) =>
                {
                    0
                }
                _ => return,
            };
            code(flow, args.get(at), node.span());
        }
        _ => {}
    },
    ..REQUEST
};

fn code(flow: &mut Flow<'_>, value: Option<&Value>, span: Span) {
    if value.is_some_and(|value| !value.taint.is_empty()) {
        flow.report(span, CODE_MESSAGE);
    }
}

// error-text

const ERROR_MESSAGE: &str = "an internal error's text can name hosts, tables and values, and the caller reads it: \
                             log the error, and answer with a fixed text";
#[rustfmt::skip]
const SERVER_ERRORS: &[&str] = &[
    "INTERNAL_SERVER_ERROR", "NOT_IMPLEMENTED", "BAD_GATEWAY", "SERVICE_UNAVAILABLE", "GATEWAY_TIMEOUT",
    "InternalServerError", "NotImplemented", "BadGateway", "ServiceUnavailable", "GatewayTimeout", "status(5",
    "from_u16(5",
];
/// The fields of an error that hold a text of it. The others say what kind it is.
#[rustfmt::skip]
const ERROR_TEXTS: &[&str] = &["message", "msg", "reason", "detail", "details", "source", "description", "stderr", "error"];

const ERRORS: Follow = Follow {
    source: |flow, expr| {
        // `self.to_string()`, when that is the text of an error of another crate.
        if let Expr::MethodCall(node) = expr
            && node.method == "to_string"
            && variable(&node.receiver).is_some_and(|name| name == "self")
            && passes_an_error_on(flow)
        {
            return named(ERROR);
        }
        // `struct AppError(anyhow::Error)`, whose `self.0` another crate wrote.
        let Expr::Field(node) = expr else {
            return Taint::new();
        };
        let is_self = variable(&node.base).is_some_and(|name| name == "self");
        let name = match &node.member {
            Member::Named(name) => name_of(name),
            Member::Unnamed(at) => at.index.to_string(),
        };
        let fields = flow
            .owner()
            .filter(|_| is_self)
            .and_then(|owner| flow.facts.types.get(owner));
        let is_foreign = fields
            .into_iter()
            .flatten()
            .any(|(field, kind)| *field == name && flow.facts.is_foreign_error(kind));
        if is_foreign {
            named(ERROR)
        } else {
            Taint::new()
        }
    },
    given: |flow, kind| {
        let is_bound = match (kind, flow.signature) {
            (Type::ImplTrait(kind), _) => names_an_error(flow.facts, &kind.bounds),
            (Type::Path(kind), Some(signature)) => kind
                .path
                .get_ident()
                .is_some_and(|name| is_error_parameter(flow.facts, signature, name)),
            _ => false,
        };
        (is_bound || flow.facts.is_foreign_error(kind)).then_some(kind)
    },
    sink: |flow, event| match event {
        Event::Tuple { node, items, .. } => {
            let is_error = node
                .elems
                .first()
                .is_some_and(|status| is_server_error(status, &flow.failures));
            if is_error && items.iter().skip(1).any(|item| !item.taint.is_empty()) {
                flow.report(node.span(), ERROR_MESSAGE);
            }
        }
        Event::Call {
            path, args, span, ..
        } => {
            let name = path.rsplit("::").next().unwrap_or_default();
            let is_error = name
                .strip_prefix("Error")
                .is_some_and(|name| SERVER_ERRORS.contains(&name));
            if is_error && args.iter().any(|one| !one.taint.is_empty()) {
                flow.report(*span, ERROR_MESSAGE);
            }
        }
        Event::Method { node, args, .. } => {
            let is_body = ["body", "json", "content", "message_body"]
                .contains(&name_of(&node.method).as_str());
            if is_body
                && args.iter().any(|one| !one.taint.is_empty())
                && answers_with_server_error(&node.receiver, &flow.failures)
            {
                flow.report(node.span(), ERROR_MESSAGE);
            }
        }
        Event::Header { .. } => {}
    },
    is_error: true,
    ..REQUEST
};

fn names_an_error<'b>(
    facts: &Facts<'_>,
    bounds: impl IntoIterator<Item = &'b TypeParamBound>,
) -> bool {
    bounds.into_iter().any(|bound| match bound {
        TypeParamBound::Trait(bound) => facts.is_foreign_error_name(&name_of_path(&bound.path)),
        _ => false,
    })
}

/// Whether a type is a parameter that is bound to be an error: `fn fail<E: std::error::Error>(error: E)`.
fn is_error_parameter(facts: &Facts<'_>, signature: &Signature, name: &Ident) -> bool {
    let is_bound = signature.generics.params.iter().any(|one| {
        matches!(one, GenericParam::Type(one) if one.ident == *name && names_an_error(facts, &one.bounds))
    });
    let clause = signature
        .generics
        .where_clause
        .iter()
        .flat_map(|clause| &clause.predicates);
    is_bound
        || clause.into_iter().any(|one| match one {
            WherePredicate::Type(one) => {
                matches!(&one.bounded_ty, Type::Path(kind) if kind.path.is_ident(name))
                    && names_an_error(facts, &one.bounds)
            }
            _ => false,
        })
}

/// The parts of a type whose own text has the text of another crate's error in it.
fn leaking_parts(facts: &Facts<'_>, owner: &str) -> Vec<String> {
    let parts = facts.parts.get(owner).into_iter().flatten();
    let leaks = parts.filter(|part| {
        part.fields.iter().enumerate().any(|(at, field)| {
            let name = field.ident.as_ref().map_or_else(|| at.to_string(), name_of);
            facts.is_foreign_error(&field.ty) && shows_field(facts, owner, part, &name)
        })
    });
    leaks.map(|part| part.name.clone()).collect()
}

/// Whether the text of an error names a field: `#[error("failed: {0}")]`, `#[error(transparent)]`, or an
/// `impl Display` that gives the field a name.
fn shows_field(facts: &Facts<'_>, owner: &str, part: &Part<'_>, field: &str) -> bool {
    let attr = part.attrs.iter().find(|attr| attr.path().is_ident("error"));
    if let Some(syn::Meta::List(list)) = attr.map(|attr| &attr.meta) {
        let mut tokens = list.tokens.clone().into_iter();
        return match tokens.next() {
            Some(TokenTree::Ident(name)) => name == "transparent",
            Some(TokenTree::Literal(text)) => {
                let text = text.to_string();
                let values = tokens.collect::<TokenStream>().to_string().replace(' ', "");
                text.contains(&format!("{{{field}}}"))
                    || text.contains(&format!("{{{field}:"))
                    || values.contains(&format!(".{field}"))
            }
            _ => false,
        };
    }
    facts.displays.get(owner).is_some_and(|display| {
        let mut shown = Shown {
            part: &part.name,
            field,
            found: false,
        };
        shown.visit_item_impl(display);
        shown.found
    })
}

/// Whether an `impl Display` reads a field: `self.0`, or `Self::Database(error) => ...`.
struct Shown<'s> {
    part: &'s str,
    field: &'s str,
    found: bool,
}

impl Visit<'_> for Shown<'_> {
    fn visit_expr_field(&mut self, node: &syn::ExprField) {
        self.found |= code_of(&Expr::Field(node.clone())) == format!("self.{}", self.field);
        visit::visit_expr_field(self, node);
    }

    fn visit_pat_tuple_struct(&mut self, node: &syn::PatTupleStruct) {
        let is_named = node.elems.iter().any(|one| !names_of(one).is_empty());
        self.found |= name_of_path(&node.path) == self.part && is_named;
        visit::visit_pat_tuple_struct(self, node);
    }

    fn visit_pat_struct(&mut self, node: &syn::PatStruct) {
        let is_named = node.fields.iter().any(|one| {
            member_name(&one.member).is_some_and(|name| name == self.field)
                && !names_of(&one.pat).is_empty()
        });
        self.found |= name_of_path(&node.path) == self.part && is_named;
        visit::visit_pat_struct(self, node);
    }
}

/// Whether `self` can be, in this place, an error whose text another crate wrote.
fn passes_an_error_on(flow: &Flow<'_>) -> bool {
    let Some(owner) = flow.owner() else {
        return false;
    };
    leaking_parts(flow.facts, owner).iter().any(|part| {
        !flow.is_none_of.contains(part)
            && flow
                .is_one_of
                .as_ref()
                .is_none_or(|parts| parts.contains(part))
    })
}

/// The variants that a pattern names, or `None` when it takes any: `_` and `other`.
fn variants_of(pattern: &Pat) -> Option<HashSet<String>> {
    match pattern {
        Pat::Path(node) => Some(HashSet::from([name_of_path(&node.path)])),
        Pat::TupleStruct(node) => Some(HashSet::from([name_of_path(&node.path)])),
        Pat::Struct(node) => Some(HashSet::from([name_of_path(&node.path)])),
        Pat::Ident(node) if name_of(&node.ident).starts_with(char::is_uppercase) => {
            Some(HashSet::from([name_of(&node.ident)]))
        }
        Pat::Paren(node) => variants_of(&node.pat),
        Pat::Reference(node) => variants_of(&node.pat),
        Pat::Or(node) => {
            node.cases
                .iter()
                .map(variants_of)
                .try_fold(HashSet::new(), |mut all, one| {
                    all.extend(one?);
                    Some(all)
                })
        }
        _ => None,
    }
}

/// Each `let` of a function that gives one name.
struct Lets<'b>(Vec<(String, &'b Expr)>);

impl<'b> Visit<'b> for Lets<'b> {
    fn visit_local(&mut self, node: &'b Local) {
        if let (Some(name), Some(init)) = (pattern_name(&node.pat), &node.init) {
            self.0.push((name, &init.expr));
        }
        visit::visit_local(self, node);
    }

    fn visit_item(&mut self, _: &'b syn::Item) {}
}

/// The variables that hold a status of 500 to 599, but for those that the function asks which one they hold.
fn failures(body: &Block) -> HashSet<String> {
    let mut lets = Lets(Vec::new());
    lets.visit_block(body);
    let none = HashSet::new();
    let mut found = HashSet::new();
    let mut others = HashSet::new();
    for (name, value) in lets.0 {
        let is_failure = branches(value)
            .into_iter()
            .any(|one| is_server_error(one, &none));
        if is_failure {
            found.insert(name);
        } else {
            others.insert(name);
        }
    }
    found.retain(|name| !others.contains(name));
    if found.is_empty() {
        return found;
    }
    each(body, &mut |expr, _| match expr {
        Expr::MethodCall(node)
            if ["is_server_error", "is_client_error"].contains(&name_of(&node.method).as_str()) =>
        {
            found.retain(|name| Some(name) != variable(&node.receiver).as_ref());
        }
        Expr::Binary(node) if matches!(node.op, BinOp::Eq(_) | BinOp::Ne(_)) => {
            let sides = [variable(&node.left), variable(&node.right)];
            found.retain(|name| !sides.iter().flatten().any(|side| side == name));
        }
        _ => {}
    });
    found
}

fn is_server_error(expr: &Expr, failures: &HashSet<String>) -> bool {
    if variable(expr).is_some_and(|name| failures.contains(&name)) {
        return true;
    }
    let is_server_error = |expr: &Expr| is_server_error(expr, failures);
    match expr {
        Expr::Path(node) => SERVER_ERRORS.contains(&name_of_path(&node.path).as_str()),
        Expr::Lit(node) => {
            matches!(&node.lit, Lit::Int(code) if code.base10_parse::<u16>().is_ok_and(|code| (500..600).contains(&code)))
        }
        // `StatusCode::from_u16(500).unwrap()`
        Expr::Call(node) => node.args.first().is_some_and(is_server_error),
        Expr::MethodCall(node) => is_server_error(&node.receiver),
        _ => false,
    }
}

/// Whether the calls before a body say that the server failed.
fn answers_with_server_error(expr: &Expr, failures: &HashSet<String>) -> bool {
    let is_server_error = |expr: &Expr| is_server_error(expr, failures);
    let (calls, first) = chain(expr);
    let is_named = match first {
        // `HttpResponse::InternalServerError()` and `HttpResponse::build(StatusCode::BAD_GATEWAY)`
        Expr::Call(node) => is_server_error(&node.func) || is_server_error(first),
        _ => false,
    };
    is_named
        || calls
            .iter()
            .any(|call| call.method == "status" && call.args.first().is_some_and(is_server_error))
}

fn asks_for_debug(expr: &Expr) -> bool {
    match expr {
        Expr::Unary(_) => false,
        Expr::Macro(node) => {
            macros::name(&node.mac) == "cfg" && node.mac.tokens.to_string() == "debug_assertions"
        }
        Expr::MethodCall(node) => words(&name_of(&node.method)).contains(&"debug".to_owned()),
        _ => last_name(expr).is_some_and(|name| words(&name).contains(&"debug".to_owned())),
    }
}

// known-origin

const PART_MESSAGE: &str = "a longer name passes this check too, and anyone can register one: compare the whole \
                            origin, ORIGINS.contains(&origin), or a parsed host with host.ends_with(\".example.com\")";
const REFLECT_MESSAGE: &str = "every site gets an answer that it may read with the visitor's cookie: \
                               send the origin back only after you found it in your own list";
const CORS: &[&str] = &[
    "allow_any_origin",
    "allowed_origin_fn",
    "allow_origin",
    "supports_credentials",
    "allow_credentials",
];
/// The value of the header itself, beside the kind of its name.
const READ_ORIGIN: &str = "headers[origin]";

const ORIGINS: Follow = Follow {
    source: |flow, expr| {
        let name = match expr {
            Expr::Path(_) | Expr::Field(_) => last_name(expr),
            Expr::MethodCall(node) if node.method == "host_str" => Some("host".to_owned()),
            _ => flow.header_read(expr),
        };
        let mut found = Taint::new();
        match name
            .as_deref()
            .map(words)
            .unwrap_or_default()
            .last()
            .map(String::as_str)
        {
            Some("origin") => found.insert("origin".to_owned()),
            Some("referer" | "referrer") => found.insert("referer".to_owned()),
            Some("host" | "hostname" | "domain") => found.insert("host".to_owned()),
            _ => return found,
        };
        if flow.header_read(expr).is_some_and(|name| name == "origin") {
            found.insert(READ_ORIGIN.to_owned());
        }
        found
    },
    given: |_, _| None,
    sink: |flow, event| match event {
        Event::Method {
            whole,
            node,
            receiver,
            args,
        } => {
            if mirrors_with_credentials(flow, whole) {
                flow.report(node.span(), REFLECT_MESSAGE);
            }
            if is_open_check(&name_of(&node.method), receiver, args.first()) {
                flow.report(node.span(), PART_MESSAGE);
            }
        }
        Event::Call { path, span, .. }
            if ends_in(path, &["CorsLayer::very_permissive", "Cors::permissive"]) =>
        {
            flow.report(*span, REFLECT_MESSAGE);
        }
        Event::Header {
            name: "access-control-allow-origin",
            value,
            span,
        } if value.taint.contains(READ_ORIGIN) && allows_credentials(flow) => {
            flow.report(*span, REFLECT_MESSAGE);
        }
        _ => {}
    },
    is_host: true,
    ..REQUEST
};

/// What a name is the name of: an origin, a referer or a host.
fn kind_of(value: &Value) -> Option<&str> {
    let name = value.taint.first().filter(|_| value.shape != Shape::Part)?;
    match name.split('.').next() {
        _ if value.shape == Shape::Host => Some("host"),
        Some(READ_ORIGIN) => Some("origin"),
        kind => kind,
    }
}

/// Whether another site's name passes this check.
fn is_open_check(method: &str, receiver: &Value, other: Option<&Value>) -> bool {
    let other = other.cloned().unwrap_or_default();
    match (method, kind_of(receiver)) {
        ("starts_with" | "ends_with" | "contains" | "find", Some(kind)) => {
            other.is_written && is_partial(method, kind, &other.start)
        }
        // `"https://example.com".contains(origin)` is true for `https://example.co`.
        ("contains", None) => receiver.is_written && kind_of(&other) == Some("origin"),
        ("is_match", None) => {
            receiver.is_written && kind_of(&other).is_some() && is_loose(&receiver.start)
        }
        _ => false,
    }
}

/// Whether the last of these calls is the one that sends each origin back with credentials.
fn mirrors_with_credentials(flow: &Flow<'_>, expr: &Expr) -> bool {
    if !matches!(expr, Expr::MethodCall(node) if CORS.iter().any(|name| node.method == name)) {
        return false;
    }
    let (mut calls, mut first) = chain(expr);
    // `let cors = CorsLayer::new().allow_origin(...); cors.allow_credentials(true)`
    while let Some(before) =
        variable(first).and_then(|name| flow.given_before(&name, place(first.span())))
    {
        let (more, start) = chain(before);
        calls.extend(more);
        first = start;
    }
    let is_mirror = |call: &&&ExprMethodCall| {
        call.method == "allow_any_origin"
            || call.method == "allowed_origin_fn"
                && call
                    .args
                    .first()
                    .map(code_of)
                    .is_some_and(|code| code.ends_with("|true") || code.ends_with("|{true}"))
            || call.method == "allow_origin"
                && call.args.first().map(code_of).is_some_and(|code| {
                    code.ends_with("alloworigin::mirror_request()")
                        || code.contains("predicate(")
                            && (code.ends_with("|true)") || code.ends_with("{true})"))
                })
    };
    let is_credentials = |call: &&&ExprMethodCall| {
        call.method == "supports_credentials"
            || call.method == "allow_credentials"
                && call
                    .args
                    .first()
                    .map(code_of)
                    .is_some_and(|code| code == "true")
    };
    let both = |calls: &[&ExprMethodCall]| {
        calls.iter().any(|call| is_mirror(&call)) && calls.iter().any(|call| is_credentials(&call))
    };
    both(&calls) && !both(&calls[1..])
}

fn allows_credentials(flow: &Flow<'_>) -> bool {
    let mut found = false;
    if let Some(body) = flow.body {
        each(body, &mut |expr, _| {
            found |= headers_set(expr).iter().any(|(name, value)| {
                name == "access-control-allow-credentials"
                    && written(value, &flow.facts.texts) != "false"
            });
        });
    }
    found
}

fn is_word(letter: char) -> bool {
    letter == '_' || letter.is_alphanumeric()
}

/// The length of the letters, digits and hyphens at the start of a text.
fn label(text: &str) -> usize {
    text.find(|letter| !is_word(letter) && letter != '-')
        .unwrap_or(text.len())
}

/// The length of a site's name at the start of a text: 19 for `https://example.com/users`.
fn site(text: &str) -> Option<usize> {
    let start = ["https://", "http://"]
        .iter()
        .find_map(|start| text.strip_prefix(start))
        .unwrap_or(text);
    let before = text.len() - start.len();
    if start.starts_with("localhost") {
        return Some(before + "localhost".len());
    }
    let mut end = label(start);
    let first = end;
    while let Some(rest) = start[end..]
        .strip_prefix('.')
        .filter(|rest| label(rest) > 0)
    {
        end += 1 + label(rest);
    }
    (first > 0 && end > first).then_some(before + end)
}

/// Whether another site's name can pass a check for a text.
fn is_partial(method: &str, kind: &str, text: &str) -> bool {
    let Some(end) = site(text) else { return false };
    let is_whole = end == text.len();
    match method {
        "ends_with" => kind != "referer" && is_whole,
        _ if kind == "host" => false,
        // `https://example.com/` and `http://localhost:` go on after the name.
        "starts_with" => is_whole,
        _ => true,
    }
}

/// Whether a pattern has a site's name here: `example\.com`.
fn has_site(pattern: &str) -> bool {
    let rest = &pattern[label(pattern)..];
    let rest = rest.strip_prefix('\\').unwrap_or(rest);
    label(pattern) > 0
        && rest
            .strip_prefix('.')
            .is_some_and(|rest| rest.chars().take_while(char::is_ascii_alphabetic).count() >= 2)
}

/// Whether a pattern for a site lets a longer name in.
fn is_loose(pattern: &str) -> bool {
    let places: Vec<usize> = pattern.char_indices().map(|(at, _)| at).collect();
    if !places.iter().any(|at| has_site(&pattern[*at..])) {
        return false;
    }
    let end = pattern.strip_suffix(')').unwrap_or(pattern);
    let is_open =
        ![r"$", r"\z", "/", ":"].iter().any(|one| end.ends_with(one)) || has_site(pattern);
    is_open
        || places.iter().any(|at| {
            let (before, rest) = pattern.split_at(*at);
            let Some(rest) = rest.strip_prefix(['*', '+']) else {
                return false;
            };
            let is_any = before.ends_with('.') && !before.ends_with(r"\.")
                || [r"\S", r"\w", "]"].iter().any(|one| before.ends_with(one));
            let rest = rest.strip_prefix('?').unwrap_or(rest);
            is_any && has_site(rest.strip_prefix(')').unwrap_or(rest))
        })
}

// own-address

const LINK_MESSAGE: &str = "whoever sends the request writes its Host header, so this link can open their site with \
                            the token in it: take the address of your site from the settings";
const HOST_HEADERS: &[&str] = &[
    "host",
    "x-forwarded-host",
    "x-forwarded-server",
    "x-original-host",
];
const TOKENS: &[&str] = &[
    "token",
    "code",
    "otp",
    "key",
    "sig",
    "signature",
    "nonce",
    "ticket",
    "secret",
];
const PAGES_WITH_TOKENS: &[&str] = &[
    "reset", "verify", "confirm", "magic", "callback", "invite", "activate",
];
const MAILS: &[&str] = &[
    "mail",
    "email",
    "mailer",
    "sms",
    "notify",
    "notification",
    "message",
    "invite",
];

const LINKS: Follow = Follow {
    source: |flow, expr| match (flow.header_read(expr), expr) {
        (Some(name), _) if HOST_HEADERS.contains(&name.as_str()) => {
            named(format!("headers[{name}]"))
        }
        // actix: `req.connection_info().host()`
        (None, Expr::MethodCall(node))
            if node.method == "connection_info" && flow.is_request(&node.receiver) =>
        {
            named("request[host]")
        }
        _ => Taint::new(),
    },
    given: |_, kind| extractor(kind, &["Host"]),
    joined: |flow, pieces, span| {
        let mut names: Taint = pieces
            .iter()
            .flat_map(|piece| piece.value.taint.clone())
            .collect();
        let Some(at) = host_at(pieces) else {
            return names;
        };
        names.insert(LINK.to_owned());
        if pieces[at + 1..].iter().any(opens_something) {
            tell(flow, &names, span);
        }
        names
    },
    sink: |flow, event| match event {
        Event::Call {
            path, args, places, ..
        } if is_mail(path.rsplit("::").next().unwrap_or_default()) => {
            for (value, span) in args.iter().zip(*places) {
                tell_link(flow, value, *span);
            }
        }
        Event::Method { node, args, .. } => {
            let name = name_of(&node.method);
            let is_mailer = name.starts_with("send")
                && last_name(&node.receiver).is_some_and(|name| is_mail(&name));
            if is_mailer || is_mail(&name) {
                for (value, arg) in args.iter().zip(&node.args) {
                    tell_link(flow, value, arg.span());
                }
            }
        }
        _ => {}
    },
    is_host: true,
    ..REQUEST
};

fn is_mail(name: &str) -> bool {
    words(name)
        .iter()
        .any(|word| MAILS.contains(&word.as_str()))
}

/// Where the request's host stands in a link: right after `://`, or at its start.
fn host_at(pieces: &[Piece]) -> Option<usize> {
    let mut before = "";
    pieces.iter().position(|piece| {
        let is_link = before.ends_with(LINK) && !piece.value.taint.is_empty();
        before = if piece.value.is_written {
            &piece.value.start
        } else {
            ""
        };
        is_link || piece.value.taint.contains(LINK)
    })
}

/// Whether a part of a link holds a token, or leads to a page that asks for one.
fn opens_something(piece: &Piece) -> bool {
    if let Some(name) = &piece.name {
        let last = words(name).pop().unwrap_or_default();
        return is_secret(name) || ["code", "otp", "nonce", "signature"].contains(&last.as_str());
    }
    let text = piece.value.start.to_lowercase();
    let has_token = TOKENS.iter().any(|word| {
        ['?', '&', '/']
            .iter()
            .any(|before| text.contains(&format!("{before}{word}=")))
    });
    has_token
        || PAGES_WITH_TOKENS
            .iter()
            .any(|word| text.contains(&format!("/{word}")))
}

fn tell_link(flow: &mut Flow<'_>, value: &Value, span: Span) {
    if value.taint.contains(LINK) {
        tell(flow, &value.taint, span);
    }
}

/// Reports a link once, and not each text that it goes into.
fn tell(flow: &mut Flow<'_>, names: &Taint, span: Span) {
    if !flow.is_quiet
        && names
            .iter()
            .any(|name| name != LINK && !flow.told.contains(name))
    {
        flow.told.extend(names.iter().cloned());
        flow.report(span, LINK_MESSAGE);
    }
}

// redirect-target

const REDIRECT_MESSAGE: &str = "a link to our site can end on any other one: redirect to a path of our own, or parse \
                                the address and compare its host. A slash at the start proves nothing, because \
                                \"//evil.example\" has one too";

const REDIRECTS: Follow = Follow {
    joined: |_, pieces, _| {
        let mut start = String::new();
        for piece in pieces {
            start.push_str(&piece.value.start);
            if !piece.value.is_written {
                // `format!("{site}/{path}")`: the first value picks the site.
                return if starts_fixed(&start) {
                    Taint::new()
                } else {
                    piece.value.taint.clone()
                };
            }
        }
        Taint::new()
    },
    sink: |flow, event| match event {
        Event::Call {
            path, args, places, ..
        } => {
            let mut parts = path.rsplit("::");
            let (name, owner) = (
                parts.next().unwrap_or_default(),
                parts.next().unwrap_or_default(),
            );
            if owner.eq_ignore_ascii_case("redirect") && !flow.facts.types.contains_key(owner) {
                let at = usize::from(name == "new");
                if let (Some(value), Some(span)) = (args.get(at), places.get(at)) {
                    target(flow, value, *span);
                }
            }
        }
        Event::Header {
            name: "location",
            value,
            span,
        } => target(flow, value, *span),
        _ => {}
    },
    ..REQUEST
};

fn target(flow: &mut Flow<'_>, value: &Value, span: Span) {
    if !value.taint.is_empty() {
        flow.report(span, REDIRECT_MESSAGE);
    }
}

/// Whether a link names a whole site, whatever comes after it: `https://example.com/`, and not `https://example.com`.
fn has_whole_site(text: &str) -> bool {
    ["https://", "http://"]
        .iter()
        .filter_map(|start| text.strip_prefix(start))
        .any(ends_a_host)
}

fn ends_a_host(text: &str) -> bool {
    text.find(['/', '\\', '?', '#'])
        .is_some_and(|end| end > 0 && !text[end..].starts_with('\\'))
}

/// Whether nothing that comes after a text can change the site.
fn starts_fixed(text: &str) -> bool {
    let path = text.strip_prefix('/').and_then(|rest| rest.chars().next());
    has_whole_site(text)
        || text.strip_prefix("//").is_some_and(ends_a_host)
        || path.is_some_and(|letter| letter != '/' && letter != '\\')
        || ["./", "../", "?", "#", "mailto:", "tel:"]
            .iter()
            .any(|start| text.starts_with(start))
        || label(text) > 0 && text[label(text)..].starts_with(['/', '?'])
}

// server-html

const HTML_MESSAGE: &str = "a value in the page's own text is read as HTML, so a name with a <script> in it runs in \
                            the visitor's browser: use a template that escapes, or escape each value";
/// They hold what the program wrote, and not what a user did.
const OWN_DATA: &[&str] = &[
    "self", "settings", "config", "cfg", "conf", "env", "app", "state", "args", "opts",
];
#[rustfmt::skip]
const NO_TEXT: &[&str] = &[
    "id", "count", "total", "size", "length", "len", "index", "number", "year", "month", "day", "width", "height",
    "port", "version", "status", "price", "amount", "nonce", "uuid",
];
const MARKUP: &[&str] = &["html", "markup", "css", "svg"];

const PAGES: Follow = Follow {
    source: |flow, expr| {
        let found = request(flow, expr);
        let Expr::Field(node) = expr else {
            return found;
        };
        // What someone wrote into the database: `user.name`.
        let (Some(owner), Some(name)) = (variable(&node.base), member_name(&node.member)) else {
            return found;
        };
        let words = words(&name);
        let is_own = OWN_DATA.contains(&owner.as_str())
            || owner.contains('.')
            || !owner.contains(char::is_lowercase)
            || flow.is_request(&node.base)
            || flow.facts.plain_fields.contains(&name)
            || words
                .last()
                .is_some_and(|last| NO_TEXT.contains(&last.as_str()))
            || words.iter().any(|word| MARKUP.contains(&word.as_str()));
        if is_own {
            found
        } else {
            named(format!("{owner}.{name}"))
        }
    },
    sink: |flow, event| match event {
        Event::Call {
            path, args, span, ..
        } => {
            let is_page = ends_in(
                path,
                &["Html", "Html::new", "RawHtml", "PreEscaped", "reply::html"],
            );
            if is_page && args.first().is_some_and(|one| !one.taint.is_empty()) {
                flow.report(*span, HTML_MESSAGE);
            }
        }
        Event::Tuple { whole, node, items } => {
            let is_html = headers_set(whole).iter().any(|(_, value)| is_html(value));
            if is_html && items.last().is_some_and(|item| !item.taint.is_empty()) {
                flow.report(node.span(), HTML_MESSAGE);
            }
        }
        Event::Method { node, args, .. } if node.method == "body" => {
            let (calls, _) = chain(&node.receiver);
            let is_html = calls.iter().flat_map(|call| &call.args).any(is_html);
            if is_html && args.iter().any(|one| !one.taint.is_empty()) {
                flow.report(node.span(), HTML_MESSAGE);
            }
        }
        _ => {}
    },
    ..REQUEST
};

/// Whether this names the type of a page: `"text/html"`, `mime::TEXT_HTML` or `ContentType::html()`.
fn is_html(expr: &Expr) -> bool {
    let code = code_of(expr);
    ["text/html", "text_html", "contenttype::html"]
        .iter()
        .any(|kind| code.contains(kind))
}

// session-cookie

const SIGNS_IN: &[&str] = &[
    "session",
    "sessionid",
    "sid",
    "auth",
    "jwt",
    "token",
    "sso",
    "remember",
    "login",
];
const SCRIPTS_READ: &[&str] = &["csrf", "xsrf", "csrftoken"];
/// Last words of a name that says something about a sign-in, and opens nothing: `last_login_method`.
const ABOUT: &[&str] = &[
    "method", "hint", "provider", "type", "count", "at", "expires",
];

fn signs_in(name: &str) -> bool {
    let words = words(name);
    let has = |listed: &[&str]| words.iter().any(|word| listed.contains(&word.as_str()));
    let is_about = words
        .last()
        .is_some_and(|last| ABOUT.contains(&last.as_str()));
    has(SIGNS_IN) && !has(SCRIPTS_READ) && !is_about
}

/// The variables of a function: the place of what each one gets, and its text.
struct Locals {
    names: HashMap<(usize, usize), String>,
    texts: HashMap<String, String>,
}

impl Locals {
    fn new(facts: &Facts<'_>, body: &Block) -> Self {
        let mut found = Self {
            names: HashMap::new(),
            texts: facts.texts.clone(),
        };
        found.visit_block(body);
        found
    }
}

impl Visit<'_> for Locals {
    fn visit_local(&mut self, node: &Local) {
        if let (Some(name), Some(init)) = (pattern_name(&node.pat), &node.init) {
            let text = written(&init.expr, &self.texts);
            self.names.insert(place(init.expr.span()), name.clone());
            self.texts.insert(name, text);
        }
        visit::visit_local(self, node);
    }
}

fn session_cookie(facts: &Facts<'_>) -> BTreeSet<Report> {
    let mut found = BTreeSet::new();
    for function in &facts.functions {
        let locals = Locals::new(facts, function.body);
        // `cookie.set_secure(true)`, by the name of the cookie.
        let mut later: Vec<(String, String, String)> = Vec::new();
        each(function.body, &mut |expr, _| {
            if let Expr::MethodCall(call) = expr
                && let Some(name) = variable(chain(expr).1)
            {
                later.push((name, name_of(&call.method), argument(call)));
            }
        });
        let mut seen = HashSet::new();
        each(function.body, &mut |expr, _| {
            for (name, value) in headers_set(expr) {
                if name == "set-cookie" {
                    let missing = missing_in_text(&written(value, &locals.texts));
                    found.extend(cookie_report(value.span(), &missing));
                }
            }
            let (calls, first) = chain(expr);
            let Expr::Call(node) = first else { return };
            let Expr::Path(path) = &*node.func else {
                return;
            };
            // The whole chain comes before the parts of it.
            let place = place(node.span());
            if !ends_in(&facts.path(&path.path), &["Cookie::build", "Cookie::new"])
                || !seen.insert(place)
            {
                return;
            }
            let given: Vec<&Expr> = match node.args.first() {
                Some(Expr::Tuple(pair)) => pair.elems.iter().collect(),
                _ => node.args.iter().collect(),
            };
            // A cookie with no value is one to remove.
            let [name, value] = given[..] else { return };
            let known = written(name, &locals.texts);
            let known = if known == "?" {
                last_name(name).unwrap_or_default()
            } else {
                known
            };
            if !signs_in(&known) || written(value, &locals.texts).is_empty() {
                return;
            }
            let mut flags: Vec<(String, String)> = calls
                .iter()
                .map(|call| (name_of(&call.method), argument(call)))
                .collect();
            if let Some(owner) = locals.names.get(&place) {
                flags.extend(
                    later
                        .iter()
                        .filter(|(name, ..)| name == owner)
                        .map(|(_, flag, value)| (flag.clone(), value.clone())),
                );
            }
            found.extend(cookie_report(node.span(), &missing_in_calls(&flags)));
        });
    }
    found
}

/// The first argument of a call, in lower case.
fn argument(call: &ExprMethodCall) -> String {
    call.args.first().map(code_of).unwrap_or_default()
}

fn cookie_report(span: Span, missing: &[&str]) -> Option<Report> {
    (!missing.is_empty()).then(|| {
        let message = "whoever has this cookie is signed in, and a script, the network or another site can reach it";
        Report::at(span, format!("{message}: add {}", missing.join(", ")))
    })
}

fn missing_in_calls(flags: &[(String, String)]) -> Vec<&'static str> {
    let is_removed = flags.iter().any(|(name, value)| match name.as_str() {
        "removal" | "make_removal" => true,
        "max_age" | "set_max_age" => value.contains("zero") || value.contains("(0)"),
        "expires" | "set_expires" => value.contains("unix_epoch"),
        _ => false,
    });
    if is_removed {
        return Vec::new();
    }
    // One that the program works out is on.
    let is_on = |flag: &str| {
        flags.iter().any(|(name, value)| {
            name.strip_prefix("set_").unwrap_or(name) == flag
                && !["false", "none", "some(false)"].contains(&value.as_str())
        })
    };
    [
        ("http_only", ".http_only(true)"),
        ("secure", ".secure(true)"),
        ("same_site", ".same_site(SameSite::Lax)"),
    ]
    .into_iter()
    .filter(|(flag, _)| !is_on(flag))
    .map(|(_, call)| call)
    .collect()
}

/// Reads `session=?; HttpOnly; Secure`, where `?` stands for a value.
fn missing_in_text(text: &str) -> Vec<&'static str> {
    let mut parts = text.split(';').map(|part| part.trim().to_lowercase());
    let first = parts.next().unwrap_or_default();
    let flags: Vec<String> = parts.collect();
    let is_known = first
        .split_once('=')
        .is_some_and(|(name, value)| signs_in(name) && !value.is_empty());
    // A value can hold more of them, and a cookie that ends at once is taken away.
    if !is_known
        || flags
            .iter()
            .any(|flag| flag.starts_with('?') || flag == "max-age=0" || flag.contains("1970"))
    {
        return Vec::new();
    }
    [
        ("httponly", "HttpOnly"),
        ("secure", "Secure"),
        ("samesite=", "SameSite=Lax"),
    ]
    .into_iter()
    .filter(|(flag, _)| !flags.iter().any(|one| one.starts_with(flag)))
    .map(|(_, name)| name)
    .collect()
}

// shared-cache

const CACHE_MESSAGE: &str = "a shared cache keeps this answer, which was made for one visitor, and gives it to the \
                             next one: send Cache-Control: private, no-store";
const CDN_HEADERS: &[&str] = &[
    "cdn-cache-control",
    "cloudflare-cdn-cache-control",
    "surrogate-control",
];
/// A cache looks at the address alone, unless `Vary` names one of these.
const VARYING_HEADERS: &[&str] = &[
    "authorization",
    "cookie",
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-forwarded-scheme",
];
const COOKIES: &[&str] = &[
    "CookieJar",
    "SignedCookieJar",
    "PrivateCookieJar",
    "Cookies",
    "Cookie",
];
const PEOPLE: &[&str] = &[
    "user",
    "auth",
    "principal",
    "identity",
    "account",
    "session",
    "claims",
];
/// What a caller sends and what the server holds, whatever its type is called.
const NOT_THE_VISITOR: &[&str] = &["State", "Data", "Query", "Path", "Form", "Json"];

/// Whether a parameter is the visitor: their cookies, or an extractor such as `AuthUser`. A page can't make a browser
/// send an `Authorization` header with a WebSocket.
fn is_visitor(kind: &Type, is_socket: bool) -> bool {
    let Type::Path(node) = kind else { return false };
    let names = names_in(kind);
    let first = node
        .path
        .segments
        .last()
        .map(|last| name_of(&last.ident))
        .unwrap_or_default();
    if NOT_THE_VISITOR.contains(&first.as_str()) {
        return false;
    }
    if names
        .iter()
        .any(|name| name == "Authorization" || name == "BearerAuth" || name == "BasicAuth")
    {
        return !is_socket;
    }
    names.iter().any(|name| {
        COOKIES.contains(&name.as_str())
            || words(name)
                .last()
                .is_some_and(|last| PEOPLE.contains(&last.as_str()))
    })
}

/// The names of the parameters that are the visitor.
fn visitors(signature: &Signature, is_socket: bool) -> Vec<String> {
    let inputs = signature
        .inputs
        .iter()
        .filter(|_| signature.asyncness.is_some());
    inputs
        .filter_map(|input| match input {
            FnArg::Typed(input) if is_visitor(&input.ty, is_socket) => {
                // `_: AuthUser` only lets those in who are signed in.
                let names = names_of(&input.pat);
                Some(if names.is_empty() {
                    vec!["_".to_owned()]
                } else {
                    names
                })
            }
            _ => None,
        })
        .flatten()
        .collect()
}

/// The name of the header that `headers.get("cookie")` reads.
fn header_got(facts: &Facts<'_>, expr: &Expr) -> Option<String> {
    let Expr::MethodCall(node) = expr else {
        return None;
    };
    let is_headers = match &*node.receiver {
        Expr::MethodCall(owner) => owner.method == "headers",
        owner => last_name(owner).is_some_and(|name| name.ends_with("headers")),
    };
    if node.method != "get" || !is_headers {
        return None;
    }
    header_name(node.args.first()?, &facts.texts)
}

/// Whether this reads a cookie, or the token of a request.
fn reads_visitor(facts: &Facts<'_>, expr: &Expr, is_socket: bool) -> bool {
    let Expr::MethodCall(node) = expr else {
        return false;
    };
    let is_request = || {
        last_name(&node.receiver)
            .is_some_and(|name| ["req", "request", "parts"].contains(&name.as_str()))
    };
    match name_of(&node.method).as_str() {
        "cookie" | "cookies" => is_request(),
        _ => header_got(facts, expr)
            .is_some_and(|name| name == "cookie" || name == "authorization" && !is_socket),
    }
}

/// Follows who is signed in through the variables of a function, and notes where they have left it.
struct Leaves<'a> {
    facts: &'a Facts<'a>,
    names: Vec<String>,
    /// The line of each `if let Some(user) = user { return page(user) }`.
    lines: Vec<usize>,
    /// Where each branch starts and ends that nobody who is signed in gets to, as far as the file shows.
    strangers: Vec<(Place, Place)>,
}

impl Leaves<'_> {
    fn is_about_visitor(&self, expr: &Expr) -> bool {
        struct Uses<'u>(&'u Leaves<'u>, bool);
        impl Visit<'_> for Uses<'_> {
            fn visit_expr(&mut self, node: &Expr) {
                self.1 |= reads_visitor(self.0.facts, node, false)
                    || variable(node).is_some_and(|name| self.0.names.contains(&name));
                visit::visit_expr(self, node);
            }
        }
        let mut uses = Uses(self, false);
        uses.visit_expr(expr);
        uses.1
    }
}

impl Visit<'_> for Leaves<'_> {
    fn visit_local(&mut self, node: &Local) {
        if node
            .init
            .as_ref()
            .is_some_and(|init| self.is_about_visitor(&init.expr))
        {
            self.names.extend(names_of(&node.pat));
        }
        visit::visit_local(self, node);
    }

    fn visit_expr_if(&mut self, node: &ExprIf) {
        let is_there = match &*node.cond {
            Expr::Let(test) => {
                matches!(&*test.pat, Pat::TupleStruct(found) if found.path.is_ident("Some") || found.path.is_ident("Ok"))
            }
            Expr::MethodCall(test) => test.method == "is_some" || test.method == "is_ok",
            _ => false,
        };
        let ends = matches!(
            node.then_branch.stmts.last(),
            Some(Stmt::Expr(Expr::Return(_), _))
        );
        if self.is_about_visitor(&node.cond) {
            if is_there && ends {
                self.lines.push(node.span().start().line);
            }
            if !is_there {
                self.strangers.push(ends_of(node.then_branch.span()));
            }
            if let Some((_, other)) = &node.else_branch {
                self.strangers.push(ends_of(other.span()));
            }
        }
        visit::visit_expr_if(self, node);
    }

    fn visit_expr_match(&mut self, node: &ExprMatch) {
        if self.is_about_visitor(&node.expr) {
            let is_there = |pattern: &Pat| {
                matches!(guarded(pattern).0, Pat::TupleStruct(found)
                    if found.path.is_ident("Some") || found.path.is_ident("Ok"))
            };
            let others = node.arms.iter().filter(|arm| !is_there(&arm.pat));
            self.strangers
                .extend(others.map(|arm| ends_of(arm.body.span())));
        }
        visit::visit_expr_match(self, node);
    }
}

fn ends_of(span: Span) -> (Place, Place) {
    (place(span), end_place(span))
}

/// Whether a shared cache keeps an answer with this header.
fn keeps(name: &str, text: &str) -> bool {
    let text = text.to_lowercase();
    let has = |flag: &str| {
        text.split([',', ';', ' '])
            .filter_map(|part| part.strip_prefix(flag))
            .any(|age| age != "0")
    };
    let is_cdn = CDN_HEADERS.contains(&name);
    (is_cdn || name == "cache-control")
        && (text.split([',', ' ']).any(|part| part == "public")
            || has("s-maxage=")
            || is_cdn && has("max-age="))
}

fn shared_cache(facts: &Facts<'_>) -> BTreeSet<Report> {
    let mut found = BTreeSet::new();
    for function in &facts.functions {
        let locals = Locals::new(facts, function.body);
        let names = visitors(function.signature, false);
        let mut is_personal = !names.is_empty();
        // What one branch knows of the visitor says nothing of the other ones.
        let mut is_personal_everywhere = is_personal;
        let mut kept: Vec<(String, String, Span, bool)> = Vec::new();
        each(function.body, &mut |expr, is_branch| {
            // `if scheme == "http" { return redirect }` leaves, and what follows is the same for all.
            let reads = reads_visitor(facts, expr, false)
                || !is_branch
                    && header_got(facts, expr)
                        .is_some_and(|name| VARYING_HEADERS.contains(&name.as_str()));
            is_personal |= reads;
            is_personal_everywhere |= reads && !is_branch;
            // actix: `HttpResponse::Ok().cookie(cookie)`
            is_personal |= matches!(expr, Expr::MethodCall(node) if node.method == "cookie" && matches!(chain(expr).1, Expr::Call(_)));
            for (name, value) in headers_set(expr) {
                is_personal |= name == "set-cookie";
                kept.push((name, written(value, &locals.texts), value.span(), is_branch));
            }
        });
        let is_varied = kept.iter().any(|(name, text, ..)| {
            let text = text.to_lowercase();
            name == "vary"
                && VARYING_HEADERS
                    .iter()
                    .chain(&["*", "?"])
                    .any(|word| text.contains(word))
        });
        if !is_personal || is_varied {
            continue;
        }
        let mut leaves = Leaves {
            facts,
            names,
            lines: Vec::new(),
            strangers: Vec::new(),
        };
        leaves.visit_block(function.body);
        for (at, (name, text, span, is_branch)) in kept.iter().enumerate() {
            let is_replaced = kept[at + 1..].iter().any(|(later, text, _, is_branch)| {
                later == name
                    && !is_branch
                    && (text.contains("private") || text.contains("no-store"))
            });
            let is_for_strangers = leaves.lines.iter().any(|line| *line < span.start().line);
            let at = place(*span);
            let is_open = !is_branch
                || is_personal_everywhere
                    && !leaves
                        .strangers
                        .iter()
                        .any(|(start, end)| *start <= at && at < *end);
            if keeps(name, text) && is_open && !is_replaced && !is_for_strangers {
                found.insert(Report::at(*span, CACHE_MESSAGE));
            }
        }
    }
    found
}

// websocket-origin

const SOCKET_MESSAGE: &str = "any web page can open this socket with the visitor's cookie, because CORS doesn't cover \
                              WebSockets: compare the Origin header with your own list before the upgrade";

const SOCKETS: Follow = Follow {
    source: |flow, expr| match flow.header_read(expr) {
        Some(name) if name == "origin" => named(READ_ORIGIN),
        _ => Taint::new(),
    },
    given: |_, kind| extractor(kind, &["Origin"]),
    sink: |flow, event| {
        let span = match event {
            Event::Method { node, .. } if node.method == "on_upgrade" => node.span(),
            Event::Call { path, span, .. }
                if ends_in(
                    path,
                    &[
                        "ws::start",
                        "actix_ws::handle",
                        "actix_ws::handle_with_protocols",
                    ],
                ) =>
            {
                *span
            }
            _ => return,
        };
        if !flow.has_asked && has_visitor(flow) {
            flow.report(span, SOCKET_MESSAGE);
        }
    },
    is_host: true,
    ..REQUEST
};

fn has_visitor(flow: &Flow<'_>) -> bool {
    let (Some(signature), Some(body)) = (flow.signature, flow.body) else {
        return false;
    };
    // An extractor such as `SameOrigin` refuses the others.
    let has_origin = signature.inputs.iter().any(|input| {
        matches!(input, FnArg::Typed(input) if names_in(&input.ty).iter().any(|name| {
            name != "Origin" && words(name).contains(&"origin".to_owned())
        }))
    });
    let mut found = !visitors(signature, true).is_empty();
    each(body, &mut |expr, _| {
        found |= reads_visitor(flow.facts, expr, true)
    });
    found && !has_origin
}

fn websocket_origin(facts: &Facts<'_>) -> BTreeSet<Report> {
    let mut flow = Flow::new(facts, &SOCKETS);
    // A middleware of this file reads the header for every socket.
    let is_covered = facts.functions.iter().any(|function| {
        let is_middleware = function.signature.inputs.iter().any(|input| {
            matches!(input, FnArg::Typed(input) if names_in(&input.ty).iter().any(|name| name == "Next"))
        });
        is_middleware && flow.answer(&function.name).is_some_and(|answer| answer.has_asked)
    });
    if is_covered {
        BTreeSet::new()
    } else {
        follow(facts, &SOCKETS)
    }
}
