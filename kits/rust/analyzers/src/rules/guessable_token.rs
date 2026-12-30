//! Reports a token, a password or a one-time code that is made with a fast generator.
//!
//! It follows a number of `fastrand`, of a small generator or of a seeded one through the variables of a function,
//! and through a function of the same file that only returns one, to a name that nobody may guess. One item that is
//! picked from a list is no new secret, and is left out. `rand::rng()` and `rand::random()` are secure.

use std::collections::{HashMap, HashSet};

use proc_macro2::Span;
use syn::spanned::Spanned as _;
use syn::visit::{self, Visit};
use syn::{
    BinOp, Expr, ExprAssign, ExprBinary, ExprCall, ExprMethodCall, ExprReference, ExprReturn,
    FieldValue, FnArg, ItemFn, ItemImpl, ItemMod, Local, Macro, Type, UnOp,
};

use crate::macros;
use crate::names::ends_in;
use crate::scope::{
    Function, branches, full_path, functions, last_name, member_name, name_of, pattern_name,
    results,
};
use crate::source::{Report, Rule, Source};

pub const RULE: Rule = Rule {
    name: "guessable-token",
    says: "a token or a password that is made with a fast generator",
    check,
};

const MESSAGE: &str = "whoever sees a few numbers of this generator can work out the next ones: \
                       take the bytes from getrandom::fill, or from rand::rng()";
#[rustfmt::skip]
const UNGUESSABLE: &[&str] = &[
    "token", "accesstoken", "refreshtoken", "sessiontoken", "secret", "clientsecret", "password", "passwd",
    "passphrase", "passcode", "apikey", "secretkey", "signingkey", "encryptionkey", "privatekey", "accesskey", "otp",
    "nonce", "csrf", "sessionid", "sessionkey", "resetcode", "invitecode", "verificationcode",
];
/// What the type of a generator that is fast, and not secure, starts with.
#[rustfmt::skip]
const FAST: &[&str] = &[
    "SmallRng", "Pcg", "Lcg", "Mcg", "Xoshiro", "Xoroshiro", "XorShift", "SplitMix", "Mt19937", "Rand32", "Rand64",
];
/// The functions of `fastrand`, and the methods of a generator, that give a new value.
#[rustfmt::skip]
const NUMBERS: &[&str] = &[
    "u8", "u16", "u32", "u64", "u128", "usize", "i8", "i16", "i32", "i64", "i128", "isize", "f32", "f64", "char",
    "alphabetic", "alphanumeric", "lowercase", "uppercase", "digit", "random", "random_range", "random_iter", "gen",
    "gen_range", "gen_iter", "sample", "sample_iter", "next_u32", "next_u64", "rand_u32", "rand_u64", "rand_range",
    "rand_float",
];
/// They give back what they get, in another form.
#[rustfmt::skip]
const FORMS: &[&str] = &[
    "Some", "Ok", "from", "encode", "digest", "repeat_with", "from_fn", "from_utf8", "from_utf8_lossy", "from_u128",
    "from_bytes",
];
/// They answer something about a value, and give none of it back.
const ANSWERS: &[&str] = &[
    "len",
    "count",
    "contains",
    "starts_with",
    "ends_with",
    "eq",
    "ne",
    "cmp",
    "partial_cmp",
];

/// What comes from a generator: a new value, or one item that was picked from others.
#[derive(Clone, Copy)]
struct Drawn {
    span: Span,
    is_new: bool,
}

impl Drawn {
    /// Several items in one text are a new value.
    fn renewed(self) -> Self {
        Self {
            is_new: true,
            ..self
        }
    }
}

fn check(source: &Source) -> Vec<Report> {
    if source.is_test
        || !["fastrand", "seed_from_u64", "from_seed"]
            .iter()
            .chain(FAST)
            .any(|hint| source.text.contains(hint))
    {
        return Vec::new();
    }
    let functions: Vec<Function<'_>> = functions(&source.file)
        .into_iter()
        .filter(|one| !one.is_test)
        .collect();
    let mut makers = HashSet::new();
    for function in functions.iter().filter(|one| !is_unguessable(&one.name)) {
        let found = follow(function, &source.imports, &HashSet::new());
        if found.iter().any(|(name, _)| *name == function.name) {
            makers.insert(function.name.clone());
        }
    }
    let found = functions
        .iter()
        .flat_map(|function| follow(function, &source.imports, &makers));
    found
        .filter(|(name, _)| is_unguessable(name))
        .map(|(_, span)| Report::at(span, MESSAGE))
        .collect()
}

fn is_unguessable(name: &str) -> bool {
    ends_in(name, UNGUESSABLE)
}

/// Each name in a function that gets a new value of a generator.
fn follow(
    function: &Function<'_>,
    imports: &HashMap<String, String>,
    makers: &HashSet<String>,
) -> Vec<(String, Span)> {
    let mut names = Names {
        function: &function.name,
        imports,
        makers,
        generators: HashSet::new(),
        fixed: HashSet::new(),
        values: HashMap::new(),
        found: Vec::new(),
    };
    for input in &function.signature.inputs {
        if let FnArg::Typed(input) = input
            && names.is_fast_type(&input.ty)
        {
            names.generators.extend(pattern_name(&input.pat));
        }
    }
    names.visit_block(function.body);
    let result = names.any(results(function.body));
    names.give(Some(function.name.clone()), result);
    names.found
}

/// What the names of a function hold so far.
struct Names<'a> {
    function: &'a str,
    imports: &'a HashMap<String, String>,
    /// The functions of the file that return a new value.
    makers: &'a HashSet<String>,
    generators: HashSet<String>,
    /// Local variables holding a constant or zero seed (e.g. `let seed = [0u8; 32];`).
    fixed: HashSet<String>,
    values: HashMap<String, Drawn>,
    found: Vec<(String, Span)>,
}

impl Names<'_> {
    fn is_fast(&self, path: &syn::Path) -> bool {
        let path = full_path(path, self.imports);
        path.starts_with("fastrand::Rng")
            || path.ends_with("::seed_from_u64")
            || path
                .split("::")
                .any(|part| FAST.iter().any(|name| part.starts_with(name)))
    }

    fn is_fast_call(
        &self,
        path: &syn::Path,
        args: &syn::punctuated::Punctuated<Expr, syn::Token![,]>,
    ) -> bool {
        if self.is_fast(path) {
            return true;
        }
        full_path(path, self.imports).ends_with("::from_seed")
            && args.first().is_some_and(|seed| self.is_constant_seed(seed))
    }

    fn is_constant_seed(&self, expr: &Expr) -> bool {
        match strip_wrappers(expr) {
            Expr::Lit(_) => true,
            Expr::Repeat(node) => is_literal(&node.expr),
            Expr::Array(node) => node.elems.iter().all(is_literal),
            Expr::Call(call) => {
                call.args.is_empty()
                    && matches!(&*call.func, Expr::Path(path) if path
                        .path
                        .segments
                        .last()
                        .is_some_and(|last| name_of(&last.ident) == "default"))
            }
            Expr::MethodCall(call) => {
                call.args.is_empty()
                    && matches!(
                        name_of(&call.method).as_str(),
                        "into" | "clone" | "to_owned"
                    )
                    && self.is_constant_seed(&call.receiver)
            }
            Expr::Macro(node) => macros::name(&node.mac) == "hex",
            Expr::Path(node) => node
                .path
                .segments
                .last()
                .map(|last| name_of(&last.ident))
                .is_some_and(|name| self.fixed.contains(&name) || is_constant_name(&name)),
            _ => false,
        }
    }

    fn is_fast_type(&self, node: &Type) -> bool {
        match node {
            Type::Reference(node) => self.is_fast_type(&node.elem),
            Type::Path(node) => self.is_fast(&node.path),
            _ => false,
        }
    }

    /// Whether this makes a generator, or names one.
    fn is_generator(&self, expr: &Expr) -> bool {
        match expr {
            Expr::Call(node) => {
                matches!(&*node.func, Expr::Path(path) if self.is_fast_call(&path.path, &node.args))
            }
            Expr::Try(node) => self.is_generator(&node.expr),
            _ => last_name(expr).is_some_and(|name| self.generators.contains(&name)),
        }
    }

    fn any<'e>(&self, exprs: impl IntoIterator<Item = &'e Expr>) -> Option<Drawn> {
        let found: Vec<Drawn> = exprs
            .into_iter()
            .filter_map(|expr| self.drawn(expr))
            .collect();
        found
            .iter()
            .find(|one| one.is_new)
            .or(found.first())
            .copied()
    }

    /// Whether an expression has a value of a generator in it.
    fn drawn(&self, expr: &Expr) -> Option<Drawn> {
        match expr {
            Expr::Path(node) => {
                match self.source(&full_path(&node.path, self.imports), node.span()) {
                    // `repeat_with(fastrand::alphanumeric)`
                    Some(found) => Some(found),
                    None => self.values.get(&name_of(node.path.get_ident()?)).copied(),
                }
            }
            Expr::Call(node) => self.call(node),
            Expr::MethodCall(node) => self.method_call(node),
            Expr::Macro(node) => self.macro_call(&node.mac),
            Expr::Index(node) => self.drawn(&node.expr).or_else(|| {
                Some(Drawn {
                    is_new: false,
                    ..self.drawn(&node.index)?
                })
            }),
            Expr::Binary(node) if !is_answer(&node.op) => {
                self.any([&*node.left, &*node.right]).map(Drawn::renewed)
            }
            Expr::If(_) | Expr::Match(_) | Expr::Block(_) | Expr::Unsafe(_) => {
                self.any(branches(expr))
            }
            Expr::Array(node) => self.any(&node.elems),
            Expr::Tuple(node) => self.any(&node.elems),
            Expr::Await(node) => self.drawn(&node.base),
            Expr::Cast(node) => self.drawn(&node.expr),
            Expr::Closure(node) => self.drawn(&node.body),
            Expr::Paren(node) => self.drawn(&node.expr),
            Expr::Reference(node) => self.drawn(&node.expr),
            Expr::Repeat(node) => self.drawn(&node.expr),
            Expr::Try(node) => self.drawn(&node.expr),
            Expr::Unary(node) => self.drawn(&node.expr),
            _ => None,
        }
    }

    fn source(&self, path: &str, span: Span) -> Option<Drawn> {
        let name = path.strip_prefix("fastrand::")?;
        (name == "choice" || NUMBERS.contains(&name)).then(|| Drawn {
            span,
            is_new: name != "choice",
        })
    }

    fn call(&self, node: &ExprCall) -> Option<Drawn> {
        let Expr::Path(function) = &*node.func else {
            return None;
        };
        let path = full_path(&function.path, self.imports);
        if let Some(found) = self.source(&path, node.span()) {
            return Some(found);
        }
        let name = path.rsplit("::").next().unwrap_or_default();
        if self
            .makers
            .contains(path.strip_prefix("Self::").unwrap_or(&path))
        {
            return Some(Drawn {
                span: node.span(),
                is_new: true,
            });
        }
        // `Token(text)`, a struct around one value.
        let is_struct = name.starts_with(|first: char| first.is_uppercase());
        if is_struct || FORMS.contains(&name) {
            self.any(&node.args)
        } else {
            None
        }
    }

    fn method_call(&self, node: &ExprMethodCall) -> Option<Drawn> {
        let name = name_of(&node.method);
        if self.is_generator(&node.receiver) {
            let is_known = name == "choice" || NUMBERS.contains(&name.as_str());
            return is_known.then(|| Drawn {
                span: node.span(),
                is_new: name != "choice",
            });
        }
        if self.makers.contains(&name)
            && last_name(&node.receiver).is_some_and(|owner| owner == "self")
        {
            return Some(Drawn {
                span: node.span(),
                is_new: true,
            });
        }
        match name.as_str() {
            // `(0..8).map(|_| ...)` and `BASE64.encode(bytes)`
            "map" | "flat_map" | "encode" => {
                self.any(&node.args).or_else(|| self.drawn(&node.receiver))
            }
            "collect" | "concat" | "join" => self.drawn(&node.receiver).map(Drawn::renewed),
            name if name.starts_with("is_") || ANSWERS.contains(&name) => None,
            _ => self.drawn(&node.receiver),
        }
    }

    fn macro_call(&self, node: &Macro) -> Option<Drawn> {
        match macros::format(node) {
            Some(format) => self.any(&format.into_expressions()).map(Drawn::renewed),
            None => self.any(&macros::expressions(node)),
        }
    }

    /// Notes that a seed no longer holds only what it started with.
    fn unfix(&mut self, seed: &Expr) {
        if let Some(name) = last_name(seed) {
            self.fixed.remove(&name);
        }
    }

    /// Notes what a name gets.
    fn give(&mut self, name: Option<String>, value: Option<Drawn>) {
        let Some(name) = name else { return };
        if let Some(value) = value {
            if value.is_new {
                self.found.push((name.clone(), value.span));
            }
            self.values.insert(name, value);
        } else {
            self.values.remove(&name);
        }
    }

    /// Notes what a name gets beside what it has: `token.push(letter)`.
    fn add(&mut self, name: Option<String>, value: Option<Drawn>) {
        if let Some(value) = value {
            self.give(name, Some(value.renewed()));
        }
    }
}

fn strip_wrappers(mut expr: &Expr) -> &Expr {
    loop {
        expr = match expr {
            Expr::Reference(node) => &node.expr,
            Expr::Paren(node) => &node.expr,
            Expr::Group(node) => &node.expr,
            Expr::Cast(node) => &node.expr,
            Expr::Unary(node) if matches!(node.op, UnOp::Deref(_)) => &node.expr,
            _ => return expr,
        }
    }
}

fn is_literal(expr: &Expr) -> bool {
    matches!(strip_wrappers(expr), Expr::Lit(_))
}

fn is_constant_name(name: &str) -> bool {
    name.contains(char::is_uppercase) && !name.contains(char::is_lowercase)
}

fn is_answer(op: &BinOp) -> bool {
    matches!(
        op,
        BinOp::Eq(_)
            | BinOp::Ne(_)
            | BinOp::Lt(_)
            | BinOp::Le(_)
            | BinOp::Gt(_)
            | BinOp::Ge(_)
            | BinOp::And(_)
            | BinOp::Or(_)
    )
}

fn is_compound_assignment(op: &BinOp) -> bool {
    matches!(
        op,
        BinOp::AddAssign(_)
            | BinOp::SubAssign(_)
            | BinOp::MulAssign(_)
            | BinOp::DivAssign(_)
            | BinOp::RemAssign(_)
            | BinOp::BitXorAssign(_)
            | BinOp::BitAndAssign(_)
            | BinOp::BitOrAssign(_)
            | BinOp::ShlAssign(_)
            | BinOp::ShrAssign(_)
    )
}

impl Visit<'_> for Names<'_> {
    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        let Some(init) = &node.init else { return };
        let name = pattern_name(&node.pat);
        if let Some(var) = &name {
            if self.is_constant_seed(&init.expr) {
                self.fixed.insert(var.clone());
            } else {
                self.fixed.remove(var);
            }
        }
        if self.is_generator(&init.expr) {
            self.generators.extend(name);
        } else {
            self.give(name, self.drawn(&init.expr));
        }
    }

    fn visit_expr_reference(&mut self, node: &ExprReference) {
        visit::visit_expr_reference(self, node);
        if node.mutability.is_some() {
            self.unfix(&node.expr);
        }
    }

    fn visit_expr_assign(&mut self, node: &ExprAssign) {
        visit::visit_expr_assign(self, node);
        let target = match strip_wrappers(&node.left) {
            Expr::Index(part) => {
                self.unfix(&part.expr);
                None
            }
            Expr::Path(_) => last_name(&node.left),
            _ => None,
        };
        if let Some(name) = target {
            if self.is_constant_seed(&node.right) {
                self.fixed.insert(name);
            } else {
                self.fixed.remove(&name);
            }
        }
        self.give(last_name(&node.left), self.drawn(&node.right));
    }

    fn visit_expr_binary(&mut self, node: &ExprBinary) {
        visit::visit_expr_binary(self, node);
        if is_compound_assignment(&node.op) {
            self.unfix(&node.left);
        }
        if matches!(node.op, BinOp::AddAssign(_)) {
            self.add(last_name(&node.left), self.drawn(&node.right));
        }
    }

    fn visit_field_value(&mut self, node: &FieldValue) {
        visit::visit_field_value(self, node);
        if let Some(value) = self.drawn(&node.expr).filter(|value| value.is_new) {
            self.found
                .extend(member_name(&node.member).map(|name| (name, value.span)));
        }
    }

    fn visit_expr_call(&mut self, node: &ExprCall) {
        visit::visit_expr_call(self, node);
        if let Expr::Path(function) = &*node.func
            && full_path(&function.path, self.imports) == "fastrand::fill"
        {
            self.give(
                node.args.first().and_then(last_name),
                Some(Drawn {
                    span: node.span(),
                    is_new: true,
                }),
            );
        }
    }

    fn visit_expr_method_call(&mut self, node: &ExprMethodCall) {
        visit::visit_expr_method_call(self, node);
        let first = node.args.first();
        match name_of(&node.method).as_str() {
            "fill" | "fill_bytes" if self.is_generator(&node.receiver) => {
                self.give(
                    first.and_then(last_name),
                    Some(Drawn {
                        span: node.span(),
                        is_new: true,
                    }),
                );
            }
            "push" | "push_str" | "extend" => {
                self.add(
                    last_name(&node.receiver),
                    first.and_then(|value| self.drawn(value)),
                );
            }
            "copy_from_slice" | "clone_from_slice" | "fill" | "fill_with" | "swap_with_slice" => {
                self.unfix(&node.receiver);
            }
            // `seed.as_mut()`, `seed.iter_mut()`, `seed.split_at_mut(16)`: whoever gets this can fill it.
            name if name.starts_with("as_mut") || name.ends_with("_mut") => {
                self.unfix(&node.receiver);
            }
            _ => {}
        }
    }

    fn visit_expr_return(&mut self, node: &ExprReturn) {
        visit::visit_expr_return(self, node);
        let value = node.expr.as_ref().and_then(|value| self.drawn(value));
        self.add(
            Some(self.function.to_owned()),
            value.filter(|value| value.is_new),
        );
    }

    fn visit_macro(&mut self, node: &Macro) {
        for entry in macros::json(node).into_iter().flatten() {
            if let Some(value) = self.drawn(&entry.value).filter(|value| value.is_new) {
                self.found
                    .extend(entry.keys.last().map(|name| (name.clone(), value.span)));
            }
        }
        for expr in macros::expressions(node) {
            Visit::visit_expr(self, &expr);
        }
    }

    // `scope::functions` gives each function that stands in another.
    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}
