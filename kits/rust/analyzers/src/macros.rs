//! Reads the macros that rules ask about into facts that own what they hold.
//!
//! `syn` leaves the inside of a macro as tokens, so a rule that only visits expressions never sees the `token` of
//! `format!("{token}")` or the `password` of `json!({ "password": password })`. Every expression here keeps the
//! place it has in the file.
//!
//! A reader gives `None` for a macro of another name, and for one that it can't read.

use proc_macro2::Span;
use syn::ext::IdentExt as _;
use syn::parse::discouraged::Speculative as _;
use syn::parse::{Parse, ParseStream, Parser as _};
use syn::spanned::Spanned as _;
use syn::{
    Expr, ExprBlock, Ident, LitStr, Macro, Pat, Token, braced, bracketed, parenthesized, token,
};

use crate::scope::{last_name, name_of};

/// The last part of a macro's name: `info` for `tracing::info!`.
#[must_use]
pub fn name(node: &Macro) -> String {
    node.path
        .segments
        .last()
        .map(|last| name_of(&last.ident))
        .unwrap_or_default()
}

/// The arguments of `format!`, `println!`, `panic!` and the like.
pub struct Format {
    /// What stands before the text: the `f` of `write!(f, "...")`.
    pub before: Vec<Expr>,
    pub text: LitStr,
    /// The variables that the text itself names: `user` of `"{user:?}"`.
    pub captures: Vec<String>,
    /// The values after the text, with the name of a named one.
    pub values: Vec<(Option<String>, Expr)>,
}

/// Reads a macro whose arguments are a text and its values.
#[must_use]
pub fn format(node: &Macro) -> Option<Format> {
    let before = match name(node).as_str() {
        "format" | "format_args" | "print" | "println" | "eprint" | "eprintln" | "panic"
        | "todo" | "unimplemented" | "unreachable" | "anyhow" | "bail" => 0,
        "write" | "writeln" | "assert" | "debug_assert" | "ensure" => 1,
        "assert_eq" | "assert_ne" | "debug_assert_eq" | "debug_assert_ne" => 2,
        _ => return None,
    };
    let read = |input: ParseStream<'_>| {
        let mut others = Vec::new();
        for _ in 0..before {
            others.push(input.parse()?);
            input.parse::<Token![,]>()?;
        }
        format_arguments(input, others)
    };
    read.parse2(node.tokens.clone()).ok()
}

fn format_arguments(input: ParseStream<'_>, before: Vec<Expr>) -> syn::Result<Format> {
    let text: LitStr = input.parse()?;
    let mut values = Vec::new();
    while !input.is_empty() {
        input.parse::<Token![,]>()?;
        if input.is_empty() {
            break;
        }
        let name =
            if input.peek(Ident::peek_any) && input.peek2(Token![=]) && !input.peek2(Token![==]) {
                let name = input.call(Ident::parse_any)?;
                input.parse::<Token![=]>()?;
                Some(name_of(&name))
            } else {
                None
            };
        values.push((name, input.parse()?));
    }
    let mut captures = captures(&text.value());
    captures.retain(|capture| {
        !values
            .iter()
            .any(|(name, _)| name.as_ref() == Some(capture))
    });
    Ok(Format {
        before,
        text,
        captures,
        values,
    })
}

/// The variables that a format text names: `a` and `width` of `"{a:>width$} {{b}} {0}"`.
#[must_use]
pub fn captures(text: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find('{') {
        rest = &rest[at + 1..];
        if let Some(after) = rest.strip_prefix('{') {
            rest = after;
            continue;
        }
        let Some(end) = rest.find('}') else { break };
        let (argument, spec) = rest[..end].split_once(':').unwrap_or((&rest[..end], ""));
        rest = &rest[end + 1..];
        // `width$` and `precision$` are the only names in what stands after the colon.
        let sizes = spec
            .split_inclusive('$')
            .filter_map(|part| part.strip_suffix('$'))
            .map(|part| {
                part.rsplit(|letter: char| !(letter == '_' || letter.is_alphanumeric()))
                    .next()
                    .unwrap_or_default()
                    // The 0 of `{a:0width$}` asks for zeros.
                    .trim_start_matches('0')
            });
        for name in std::iter::once(argument.trim()).chain(sizes) {
            let is_name = name.starts_with(|first: char| first == '_' || first.is_alphabetic());
            if is_name && !found.iter().any(|one| one == name) {
                found.push(name.to_owned());
            }
        }
    }
    found
}

/// One value in a `json!`, and the keys that lead to it: `user`, `token` for `{ "user": { "token": token } }`.
pub struct Entry {
    /// A key that is no text has the name of its variable. An item of a list has the keys of the list.
    pub keys: Vec<String>,
    /// `null` is a path here, as every other name is.
    pub value: Expr,
    /// The last key, or the value where there is none.
    pub span: Span,
}

/// Reads every value of a `json!`.
#[must_use]
pub fn json(node: &Macro) -> Option<Vec<Entry>> {
    if name(node) != "json" {
        return None;
    }
    let read = |input: ParseStream<'_>| {
        let mut found = Vec::new();
        json_value(input, &[], None, &mut found)?;
        Ok(found)
    };
    read.parse2(node.tokens.clone()).ok()
}

fn json_value(
    input: ParseStream<'_>,
    keys: &[String],
    key: Option<Span>,
    found: &mut Vec<Entry>,
) -> syn::Result<()> {
    if input.peek(token::Brace) {
        let fork = input.fork();
        let mut entries = Vec::new();
        if json_object(&fork, keys, &mut entries).is_ok() {
            input.advance_to(&fork);
            found.extend(entries);
            return Ok(());
        }
        // Not a JSON object: fall through to parse a Rust block expression such as `{ true }`.
    } else if input.peek(token::Bracket) {
        let list;
        bracketed!(list in input);
        while !list.is_empty() {
            json_value(&list, keys, key, found)?;
            comma(&list)?;
        }
        return Ok(());
    }
    let value: Expr = input.parse()?;
    let span = key.unwrap_or_else(|| value.span());
    found.push(Entry {
        keys: keys.to_vec(),
        value,
        span,
    });
    Ok(())
}

fn json_object(input: ParseStream<'_>, keys: &[String], found: &mut Vec<Entry>) -> syn::Result<()> {
    let object;
    braced!(object in input);
    while !object.is_empty() {
        let (name, span) = json_key(&object)?;
        object.parse::<Token![:]>()?;
        let keys: Vec<String> = keys.iter().cloned().chain([name]).collect();
        json_value(&object, &keys, Some(span), found)?;
        comma(&object)?;
    }
    Ok(())
}

fn json_key(input: ParseStream<'_>) -> syn::Result<(String, Span)> {
    if input.peek(LitStr) {
        let key: LitStr = input.parse()?;
        return Ok((key.value(), key.span()));
    }
    let key: Expr = if input.peek(token::Paren) {
        let inside;
        parenthesized!(inside in input);
        inside.parse()?
    } else {
        input.parse()?
    };
    Ok((last_name(&key).unwrap_or_default(), key.span()))
}

/// Takes the comma between two items. The last one needs none.
fn comma(input: ParseStream<'_>) -> syn::Result<()> {
    if !input.is_empty() {
        input.parse::<Token![,]>()?;
    }
    Ok(())
}

/// One field of a log line or a span: `user.email = %email`, or `?user`.
pub struct Field {
    /// `user.email`.
    pub name: String,
    /// `%` for `Display` and `?` for `Debug`.
    pub sigil: Option<char>,
    /// For `?user`, the `user` itself.
    pub value: Expr,
    pub span: Span,
}

/// The arguments of a macro of `tracing` or `log`.
pub struct Log {
    pub fields: Vec<Field>,
    /// The text and its values, or the name of a span.
    pub message: Option<Format>,
}

/// Reads `info!`, `event!`, `info_span!` and the like.
#[must_use]
pub fn log(node: &Macro) -> Option<Log> {
    let name = name(node);
    let has_level = match name.strip_suffix("_span").unwrap_or(&name) {
        "trace" | "debug" | "info" | "warn" | "error" => false,
        "event" | "span" | "log" => true,
        _ => return None,
    };
    let is_span = name.ends_with("span");
    (|input: ParseStream<'_>| log_arguments(input, has_level, is_span))
        .parse2(node.tokens.clone())
        .ok()
}

fn log_arguments(input: ParseStream<'_>, has_level: bool, is_span: bool) -> syn::Result<Log> {
    let mut found = Log {
        fields: Vec::new(),
        message: None,
    };
    // `target: "app", parent: &span,`
    while is_setting(input) {
        input.call(Ident::parse_any)?;
        input.parse::<Token![:]>()?;
        input.parse::<Expr>()?;
        comma(input)?;
    }
    if has_level {
        input.parse::<Expr>()?;
        comma(input)?;
    }
    if is_span {
        let text = input.parse()?;
        found.message = Some(Format {
            before: Vec::new(),
            text,
            captures: Vec::new(),
            values: Vec::new(),
        });
        comma(input)?;
    }
    while !input.is_empty() {
        if input.peek(token::Brace) {
            let fields;
            braced!(fields in input);
            while !fields.is_empty() {
                found.fields.push(fields.parse()?);
                comma(&fields)?;
            }
        } else if input.peek(LitStr) && !input.peek2(Token![=]) {
            // Everything after the text is a value of it.
            found.message = Some(format_arguments(input, Vec::new())?);
            break;
        } else {
            found.fields.push(input.parse()?);
        }
        // `log` ends its fields with a semicolon.
        if input.parse::<Option<Token![;]>>()?.is_none() {
            comma(input)?;
        }
    }
    Ok(found)
}

/// Whether `target: "app"` stands here, and no field of `log` such as `user:? = user`
/// or `name:debug = user`.
fn is_setting(input: ParseStream<'_>) -> bool {
    let fork = input.fork();
    let Ok(name) = fork.parse::<Ident>() else {
        return false;
    };
    if !["target", "parent", "name", "logger"]
        .iter()
        .any(|known| name == known)
    {
        return false;
    }
    if !fork.peek(Token![:]) || fork.peek(Token![::]) {
        return false;
    }
    if fork.parse::<Token![:]>().is_err() {
        return false;
    }
    if fork.peek(Token![?]) || fork.peek(Token![%]) {
        return false;
    }
    // Reject `log` kv modifiers (`name:debug = user` or shorthand `name:debug; "msg"`).
    if fork.peek(Ident) && fork.parse::<Ident>().is_ok() {
        let is_assign = fork.peek(Token![=]) && !fork.peek(Token![==]);
        if is_assign || fork.peek(Token![;]) {
            return false;
        }
    }
    true
}

impl Parse for Field {
    fn parse(input: ParseStream<'_>) -> syn::Result<Self> {
        let sigil = parse_sigil(input)?;
        if sigil.is_some() || !input.peek(LitStr) {
            let (name, span, shorthand) = input.call(field_path)?;
            // `log` writes `user:? = user`, or `user:debug = user`.
            let sigil = if input.parse::<Option<Token![:]>>()?.is_some() {
                parse_modifier(input)?
            } else {
                sigil
            };
            if input.parse::<Option<Token![=]>>()?.is_none() {
                let value = shorthand.ok_or_else(|| input.error("the name of a field"))?;
                return Ok(Self {
                    name,
                    sigil,
                    value,
                    span,
                });
            }
            let sigil = parse_sigil(input)?.or(sigil);
            return Ok(Self {
                name,
                sigil,
                value: input.parse()?,
                span,
            });
        }
        let name: LitStr = input.parse()?;
        input.parse::<Token![=]>()?;
        Ok(Self {
            name: name.value(),
            sigil: parse_sigil(input)?,
            value: input.parse()?,
            span: name.span(),
        })
    }
}

fn parse_sigil(input: ParseStream<'_>) -> syn::Result<Option<char>> {
    if input.parse::<Option<Token![%]>>()?.is_some() {
        Ok(Some('%'))
    } else if input.parse::<Option<Token![?]>>()?.is_some() {
        Ok(Some('?'))
    } else {
        Ok(None)
    }
}

/// Reads what `log` takes after the colon of a field: a sigil, or a word such as `debug` or `err`.
fn parse_modifier(input: ParseStream<'_>) -> syn::Result<Option<char>> {
    if !input.peek(Ident) {
        return parse_sigil(input);
    }
    let word: Ident = input.parse()?;
    Ok(match word.to_string().as_str() {
        "debug" => Some('?'),
        "display" => Some('%'),
        _ => None,
    })
}

/// Reads `user.email` or `event.type`, and leaves the `=` after it.
///
/// Keyword segments such as `type` or `in` are valid field names before `=`,
/// even though they are not valid Rust expressions on their own.
fn field_path(input: ParseStream<'_>) -> syn::Result<(String, Span, Option<Expr>)> {
    let first = input.call(Ident::parse_any)?;
    let start_span = first.span();
    let mut name = name_of(&first);
    let mut path = quote::ToTokens::into_token_stream(first);
    while input.peek(Token![.]) {
        let dot: Token![.] = input.parse()?;
        let next = input.call(Ident::parse_any)?;
        name.push('.');
        name.push_str(&name_of(&next));
        path.extend(quote::quote!(#dot #next));
    }
    let expr = syn::parse2::<Expr>(path).ok();
    let span = expr.as_ref().map_or(start_span, |node| node.span());
    Ok((name, span, expr))
}

/// One arm of a `select!`: `Some(job) = jobs.recv(), if is_open => run(job).await`.
pub struct Arm {
    pub pattern: Pat,
    pub future: Expr,
    pub condition: Option<Expr>,
    pub handler: Expr,
}

/// The arguments of a `select!` of `tokio` or `futures`.
pub struct Select {
    pub is_biased: bool,
    pub arms: Vec<Arm>,
    /// What runs when no arm can: the value of `else`, `default` or `complete`.
    pub others: Vec<Expr>,
}

/// Reads a `select!`.
#[must_use]
pub fn select(node: &Macro) -> Option<Select> {
    if !["select", "select_biased"].contains(&name(node).as_str()) {
        return None;
    }
    let mut found = select_arms.parse2(node.tokens.clone()).ok()?;
    found.is_biased |= name(node) == "select_biased";
    Some(found)
}

fn select_arms(input: ParseStream<'_>) -> syn::Result<Select> {
    let mut found = Select {
        is_biased: false,
        arms: Vec::new(),
        others: Vec::new(),
    };
    if input.peek(Ident::peek_any) && input.peek2(Token![;]) {
        found.is_biased = input.call(Ident::parse_any)? == "biased";
        input.parse::<Token![;]>()?;
    }
    while !input.is_empty() {
        if input.peek(Ident::peek_any) && input.peek2(Token![=>]) {
            input.call(Ident::parse_any)?;
            found.others.push(handler(input)?);
            continue;
        }
        let pattern = input.call(Pat::parse_multi)?;
        input.parse::<Token![=]>()?;
        let future = input.parse()?;
        let mut condition = None;
        if input.parse::<Option<Token![,]>>()?.is_some() {
            input.parse::<Token![if]>()?;
            condition = Some(input.parse()?);
        }
        found.arms.push(Arm {
            pattern,
            future,
            condition,
            handler: handler(input)?,
        });
    }
    Ok(found)
}

/// Reads `=> run(job).await,`. A block needs no comma after it.
fn handler(input: ParseStream<'_>) -> syn::Result<Expr> {
    input.parse::<Token![=>]>()?;
    if input.peek(token::Brace) {
        let block: ExprBlock = input.parse()?;
        input.parse::<Option<Token![,]>>()?;
        return Ok(Expr::Block(block));
    }
    let value = input.parse()?;
    comma(input)?;
    Ok(value)
}

/// Every expression in a macro that this file can read, and in one whose arguments are only expressions, such as
/// `vec!`. A variable that a text names, `format!("{token}")`, is one too.
#[must_use]
pub fn expressions(node: &Macro) -> Vec<Expr> {
    if let Some(entries) = json(node) {
        return entries.into_iter().map(|entry| entry.value).collect();
    }
    if let Some(found) = select(node) {
        let arms = found.arms.into_iter().flat_map(|arm| {
            [Some(arm.future), arm.condition, Some(arm.handler)]
                .into_iter()
                .flatten()
        });
        return arms.chain(found.others).collect();
    }
    if let Some(found) = log(node) {
        let fields = found.fields.into_iter().map(|field| field.value);
        return fields
            .chain(found.message.into_iter().flat_map(Format::into_expressions))
            .collect();
    }
    if let Some(found) = format(node) {
        return found.into_expressions();
    }
    // `vec![0; 32]`
    let reads_type = name(node).starts_with("query_as");
    let list = |input: ParseStream<'_>| {
        let mut found = Vec::new();
        // `sqlx::query_as!(Row<i64>, "...")`: a type with arguments is no expression, so `()` stands for it.
        let fork = input.fork();
        if reads_type && !(fork.parse::<Expr>().is_ok() && fork.peek(Token![,])) {
            input.parse::<syn::Type>()?;
            input.parse::<Token![,]>()?;
            found.push(syn::parse_quote!(()));
        }
        while !input.is_empty() {
            found.push(input.parse()?);
            if input.parse::<Option<Token![;]>>()?.is_none() {
                comma(input)?;
            }
        }
        Ok(found)
    };
    list.parse2(node.tokens.clone()).unwrap_or_default()
}

impl Format {
    /// Every value of the text, and what stands before it.
    #[must_use]
    pub fn into_expressions(self) -> Vec<Expr> {
        let span = self.text.span();
        let captures = self.captures.iter().filter_map(|name| {
            let name = syn::parse_str::<Ident>(name).ok()?;
            let name = Ident::new(&name.to_string(), span);
            Some(syn::parse_quote!(#name))
        });
        let named: Vec<Expr> = captures.collect();
        let values = self.values.into_iter().map(|(_, value)| value);
        self.before.into_iter().chain(named).chain(values).collect()
    }
}
