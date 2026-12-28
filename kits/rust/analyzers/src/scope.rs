//! Answers what a rule asks of a syntax tree: what a name was imported as, and what a function holds.

use std::collections::HashMap;

use proc_macro2::{TokenStream, TokenTree};
use syn::ext::IdentExt as _;
use syn::visit::{self, Visit};
use syn::{
    Attribute, Block, Expr, File, ImplItemFn, ItemFn, ItemImpl, ItemMod, ItemUse, Lit, Member,
    Meta, Pat, Path, Signature, Stmt, TraitItemFn, UseTree,
};

/// A function with a body: free, in an `impl`, in a trait or in another function.
pub struct Function<'a> {
    pub name: String,
    pub signature: &'a Signature,
    pub body: &'a Block,
    /// Whether it is a test, or stands in a `#[cfg(test)]` module.
    pub is_test: bool,
}

/// Every function of a file, the outer ones first.
#[must_use]
pub fn functions(file: &File) -> Vec<Function<'_>> {
    let mut functions = Functions {
        found: Vec::new(),
        is_test: is_for_tests(&file.attrs),
    };
    functions.visit_file(file);
    functions.found
}

struct Functions<'a> {
    found: Vec<Function<'a>>,
    is_test: bool,
}

impl<'a> Functions<'a> {
    /// Adds a function, then reads on in it.
    fn add(&mut self, attrs: &[Attribute], signature: &'a Signature, body: &'a Block) {
        self.within(attrs, |functions| {
            let is_test = functions.is_test;
            functions.found.push(Function {
                name: name_of(&signature.ident),
                signature,
                body,
                is_test,
            });
            functions.visit_block(body);
        });
    }

    fn within(&mut self, attrs: &[Attribute], read: impl FnOnce(&mut Self)) {
        let before = self.is_test;
        self.is_test |= is_for_tests(attrs);
        read(self);
        self.is_test = before;
    }
}

impl<'a> Visit<'a> for Functions<'a> {
    fn visit_item_mod(&mut self, node: &'a ItemMod) {
        self.within(&node.attrs, |functions| {
            visit::visit_item_mod(functions, node)
        });
    }

    fn visit_item_impl(&mut self, node: &'a ItemImpl) {
        self.within(&node.attrs, |functions| {
            visit::visit_item_impl(functions, node)
        });
    }

    fn visit_item_fn(&mut self, node: &'a ItemFn) {
        self.add(&node.attrs, &node.sig, &node.block);
    }

    fn visit_impl_item_fn(&mut self, node: &'a ImplItemFn) {
        self.add(&node.attrs, &node.sig, &node.block);
    }

    fn visit_trait_item_fn(&mut self, node: &'a TraitItemFn) {
        if let Some(body) = &node.default {
            self.add(&node.attrs, &node.sig, body);
        }
    }
}

/// Whether an attribute says that this runs only in tests: `#[test]`, `#[tokio::test]` or `#[cfg(test)]`.
#[must_use]
pub fn is_for_tests(attrs: &[Attribute]) -> bool {
    attrs
        .iter()
        .any(|attr| match (&attr.meta, attr.path().segments.last()) {
            (Meta::List(list), Some(last)) if last.ident == "cfg" => {
                names_test(list.tokens.clone())
            }
            (_, Some(last)) => ["test", "rstest", "bench"]
                .iter()
                .any(|name| last.ident == name),
            _ => false,
        })
}

/// Whether a `cfg` names `test`, and not in a `not(...)`.
fn names_test(tokens: TokenStream) -> bool {
    let mut is_negated = false;
    tokens.into_iter().any(|token| {
        let was_negated = std::mem::replace(&mut is_negated, false);
        match token {
            TokenTree::Ident(name) => {
                is_negated = name == "not";
                name == "test"
            }
            TokenTree::Group(group) => !was_negated && names_test(group.stream()),
            _ => false,
        }
    })
}

/// The full path of each imported name: `Small` is `rand::rngs::SmallRng` for `use rand::rngs::SmallRng as Small`.
#[must_use]
pub fn imports(file: &File) -> HashMap<String, String> {
    let mut imports = Imports::default();
    imports.visit_file(file);
    imports.0
}

#[derive(Default)]
struct Imports(HashMap<String, String>);

impl Imports {
    fn add(&mut self, before: &str, tree: &UseTree) {
        let path = |name: &syn::Ident| match name_of(name) {
            // `use rand::{self, Rng}`
            name if name == "self" && !before.is_empty() => before.to_owned(),
            name if before.is_empty() => name,
            name => format!("{before}::{name}"),
        };
        match tree {
            UseTree::Path(tree) => self.add(&path(&tree.ident), &tree.tree),
            UseTree::Name(tree) => {
                let path = path(&tree.ident);
                let name = path.rsplit("::").next().unwrap_or(&path).to_owned();
                self.0.insert(name, path);
            }
            UseTree::Rename(tree) => {
                self.0.insert(name_of(&tree.rename), path(&tree.ident));
            }
            UseTree::Group(tree) => tree.items.iter().for_each(|item| self.add(before, item)),
            _ => {}
        }
    }
}

impl Visit<'_> for Imports {
    fn visit_item_use(&mut self, node: &ItemUse) {
        self.add("", &node.tree);
    }
}

/// The full path that a path stands for, without its generic arguments: `rand::rngs::SmallRng::seed_from_u64`.
#[must_use]
pub fn full_path<S: std::hash::BuildHasher>(
    path: &Path,
    imports: &HashMap<String, String, S>,
) -> String {
    let mut parts = path.segments.iter().map(|segment| name_of(&segment.ident));
    let first = parts.next().unwrap_or_default();
    let first = imports.get(&first).cloned().unwrap_or(first);
    std::iter::once(first)
        .chain(parts)
        .collect::<Vec<_>>()
        .join("::")
}

/// A name without the `r#` of a raw one.
#[must_use]
pub fn name_of(ident: &syn::Ident) -> String {
    ident.unraw().to_string()
}

/// `token` for `token`, `&mut user.token`, `token[0]` and `headers["token"]`.
#[must_use]
pub fn last_name(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Path(node) => node.path.segments.last().map(|last| name_of(&last.ident)),
        Expr::Field(node) => member_name(&node.member),
        Expr::Index(node) => literal_text(&node.index).or_else(|| last_name(&node.expr)),
        Expr::Reference(node) => last_name(&node.expr),
        Expr::Paren(node) => last_name(&node.expr),
        Expr::Unary(node) => last_name(&node.expr),
        _ => None,
    }
}

/// The name of a field, and none for the `0` of a tuple.
#[must_use]
pub fn member_name(member: &Member) -> Option<String> {
    match member {
        Member::Named(name) => Some(name_of(name)),
        Member::Unnamed(_) => None,
    }
}

/// The text of a string that is written out.
#[must_use]
pub fn literal_text(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Lit(syn::ExprLit {
            lit: Lit::Str(text),
            ..
        }) => Some(text.value()),
        _ => None,
    }
}

/// The one name that a pattern gives: `token` for `mut token: String`.
#[must_use]
pub fn pattern_name(pattern: &Pat) -> Option<String> {
    match pattern {
        Pat::Ident(pattern) => Some(name_of(&pattern.ident)),
        Pat::Type(pattern) => pattern_name(&pattern.pat),
        _ => None,
    }
}

/// The expressions that a block can have the value of: its last one, or that of each branch of it.
#[must_use]
pub fn results(block: &Block) -> Vec<&Expr> {
    match block.stmts.last() {
        Some(Stmt::Expr(expr, None)) => branches(expr),
        _ => Vec::new(),
    }
}

/// The values that an `if`, a `match` or a block can have, or the expression itself.
#[must_use]
pub fn branches(expr: &Expr) -> Vec<&Expr> {
    match expr {
        Expr::If(node) => {
            let other = node
                .else_branch
                .iter()
                .flat_map(|(_, other)| branches(other));
            results(&node.then_branch)
                .into_iter()
                .chain(other)
                .collect()
        }
        Expr::Match(node) => node
            .arms
            .iter()
            .flat_map(|arm| branches(&arm.body))
            .collect(),
        Expr::Block(node) => results(&node.block),
        Expr::Unsafe(node) => results(&node.block),
        _ => vec![expr],
    }
}
