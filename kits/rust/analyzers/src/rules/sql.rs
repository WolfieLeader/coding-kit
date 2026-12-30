//! The rules about queries and transactions.
//!
//! Three layers: a query as tokens, what the names of a function hold, and the five rules. A query is read as
//! tokens, so a word in a comment, a text or a subquery is never taken for one of the statement around it.

use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::path::Path;

use proc_macro2::{Span, TokenStream, TokenTree};
use syn::spanned::Spanned as _;
use syn::visit::{self, Visit};
use syn::{
    Attribute, BinOp, Block, Expr, ExprBinary, FnArg, ImplItemConst, ItemConst, ItemFn, ItemImpl,
    ItemMod, ItemStatic, Lit, Local, Macro, Member, Pat, PatIdent, Stmt, Type, TypePath, UnOp,
};

use crate::macros;
use crate::names::words;
use crate::scope::{
    Function, branches, full_path, functions, is_for_tests, literal_text, name_of, pattern_name,
    results,
};
use crate::source::{Report, Rule, Source};

pub const RULES: &[Rule] = &[
    Rule {
        name: "select-columns",
        says: "a query that reads every column of a table",
        check: select_columns,
    },
    Rule {
        name: "write-needs-where",
        says: "an UPDATE or a DELETE of every row",
        check: write_needs_where,
    },
    Rule {
        name: "transaction-handle",
        says: "a query on the pool inside a transaction",
        check: transaction_handle,
    },
    Rule {
        name: "stale-write",
        says: "an UPDATE with a number that was read before",
        check: stale_write,
    },
    Rule {
        name: "pooled-session",
        says: "a setting or a lock that stays on a connection of the pool",
        check: pooled_session,
    },
    Rule {
        name: "query-in-loop",
        says: "a database query run inside a loop (N+1)",
        check: query_in_loop,
    },
];

// ---------------------------------------------------------------------------------------------------------
// A query as tokens
// ---------------------------------------------------------------------------------------------------------

/// Stands in a text for a value that the code puts there.
const HOLE: char = '\0';

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Sort {
    /// In capitals.
    Word,
    /// `"users"`, in capitals too.
    Name,
    Text,
    /// `$1`, `?` or `:id`.
    Value,
    Hole,
    Sign,
    End,
}

/// A piece of a query. A parenthesis has the depth of what is around it.
#[derive(Debug)]
struct Token {
    sort: Sort,
    text: String,
    depth: isize,
    /// Which of the values that the code puts into the text a hole is.
    hole: usize,
}

static END: Token = Token {
    sort: Sort::End,
    text: String::new(),
    depth: -1,
    hole: 0,
};

impl Token {
    fn is_word(&self, listed: &[&str]) -> bool {
        self.sort == Sort::Word && listed.contains(&self.text.as_str())
    }

    fn is_sign(&self, listed: &[&str]) -> bool {
        self.sort == Sort::Sign && listed.contains(&self.text.as_str())
    }

    fn is_name(&self) -> bool {
        matches!(
            self.sort,
            Sort::Word | Sort::Name | Sort::Value | Sort::Hole
        )
    }

    fn is_part(&self) -> bool {
        matches!(self.sort, Sort::Value | Sort::Hole)
    }
}

/// The token at a place, and one that is nothing before the first and after the last.
fn at(tokens: &[Token], index: usize) -> &Token {
    tokens.get(index).unwrap_or(&END)
}

fn before(tokens: &[Token], index: usize) -> &Token {
    at(tokens, index.wrapping_sub(1))
}

/// Cuts a query into its statements.
fn statements(query: &str) -> Vec<Vec<Token>> {
    let letters: Vec<char> = query.chars().collect();
    let mut found = vec![Vec::new()];
    let (mut start, mut depth, mut holes) = (0, 0_isize, 0);
    while start < letters.len() {
        let (sort, end) = token(&letters, start);
        let raw: String = letters[start..end].iter().collect();
        let hole = holes;
        holes += raw.matches(HOLE).count();
        start = end;
        let Some(sort) = sort else { continue };
        if raw == ";" && depth == 0 {
            found.push(Vec::new());
            continue;
        }
        if raw == ")" {
            depth = (depth - 1).max(0);
        }
        let text = match sort {
            Sort::Word => raw.to_uppercase(),
            Sort::Name => raw.trim_matches(['"', '`']).to_uppercase(),
            Sort::Text => raw.trim_matches('\'').to_owned(),
            _ => raw,
        };
        let is_open = text == "(" && sort == Sort::Sign;
        if let Some(statement) = found.last_mut() {
            statement.push(Token {
                sort,
                text,
                depth,
                hole,
            });
        }
        depth += isize::from(is_open);
    }
    found.retain(|tokens| !tokens.is_empty());
    found
}

/// What starts at a place, and where it ends. A space and a comment are nothing.
fn token(letters: &[char], start: usize) -> (Option<Sort>, usize) {
    let get = |index: usize| letters.get(index).copied().unwrap_or(' ');
    let is_letter = |letter: char| letter == '_' || letter.is_alphanumeric();
    let is_first = |letter: char| letter == '_' || letter.is_alphabetic();
    // The end of what goes on while the letters are such ones.
    let run = |from: usize, is_in: &dyn Fn(char) -> bool| {
        (from..letters.len())
            .find(|&i| !is_in(letters[i]))
            .unwrap_or(letters.len())
    };
    // The end of what goes on until a text.
    let until = |from: usize, close: &[char]| {
        (from..letters.len())
            .find(|&i| letters[i..].starts_with(close))
            .map_or(letters.len(), |i| i + close.len())
    };
    let next = get(start + 1);
    match letters[start] {
        HOLE => (Some(Sort::Hole), start + 1),
        letter if letter.is_whitespace() => (None, start + 1),
        '-' if next == '-' => (None, until(start, &['\n'])),
        '/' if next == '*' => (None, until(start + 2, &['*', '/'])),
        '\'' => {
            let mut end = until(start + 1, &['\'']);
            // Two quotes in a text are one letter of it.
            while get(end) == '\'' {
                end = until(end + 1, &['\'']);
            }
            (Some(Sort::Text), end)
        }
        quote @ ('"' | '`') => (Some(Sort::Name), until(start + 1, &[quote])),
        '?' => (
            Some(Sort::Value),
            run(start + 1, &|letter| letter.is_ascii_digit()),
        ),
        '$' if next.is_ascii_digit() => (
            Some(Sort::Value),
            run(start + 1, &|letter| letter.is_ascii_digit()),
        ),
        '$' if next == '$' || is_first(next) => {
            let tag = run(start + 1, &is_letter) + 1;
            if get(tag - 1) == '$' {
                (Some(Sort::Text), until(tag, &letters[start..tag]))
            } else {
                (Some(Sort::Sign), start + 1)
            }
        }
        ':' if next == ':' => (Some(Sort::Sign), start + 2),
        ':' | '@' if is_first(next) => (Some(Sort::Value), run(start + 1, &is_letter)),
        letter if is_first(letter) => (
            Some(Sort::Word),
            run(start, &|letter| letter == '$' || is_letter(letter)),
        ),
        '<' | '>' | '!' | '=' => (
            Some(Sort::Sign),
            run(start, &|letter| "<>!=".contains(letter)),
        ),
        _ => (Some(Sort::Sign), start + 1),
    }
}

/// What ends the list of tables after FROM.
#[rustfmt::skip]
const CLAUSES: &[&str] = &[
    "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "FETCH", "FOR", "WINDOW", "UNION", "EXCEPT", "INTERSECT",
    "RETURNING", "SET",
];
#[rustfmt::skip]
const NO_ALIAS: &[&str] = &[
    "AS", "ON", "USING", "JOIN", "INNER", "LEFT", "RIGHT", "FULL", "CROSS", "NATURAL", "OUTER", "TABLESAMPLE",
];

fn is_alias(token: &Token) -> bool {
    matches!(token.sort, Sort::Word | Sort::Name)
        && !token.is_word(CLAUSES)
        && !token.is_word(NO_ALIAS)
}

/// The names that a WITH makes: `RECENT` of `WITH recent AS (SELECT ...)`.
fn named_queries(tokens: &[Token]) -> HashSet<&str> {
    let mut found = HashSet::new();
    for (i, token) in tokens
        .iter()
        .enumerate()
        .filter(|(_, token)| token.is_word(&["AS"]))
    {
        let mut after = i + 1;
        while at(tokens, after).is_word(&["NOT", "MATERIALIZED"]) {
            after += 1;
        }
        if at(tokens, after).is_sign(&["("]) {
            let mut name = i.wrapping_sub(1);
            // `recent (id, name) AS (`
            if at(tokens, name).is_sign(&[")"]) {
                name = name.wrapping_sub(1);
                while at(tokens, name).depth > token.depth {
                    name = name.wrapping_sub(1);
                }
                name = name.wrapping_sub(1);
            }
            found.insert(at(tokens, name).text.as_str());
        }
    }
    found
}

/// Each source after FROM by its alias, and whether it is a table of ours.
///
/// A subquery, a query of a WITH and a function name their own columns, and the database's own tables hold none
/// of ours. Of a table whose name the code puts there, nobody can name them.
fn tables<'t>(
    tokens: &'t [Token],
    start: usize,
    depth: isize,
    named: &HashSet<&str>,
) -> HashMap<&'t str, bool> {
    let mut found = HashMap::new();
    let mut i = start;
    let mut is_source = true;
    while at(tokens, i).depth >= depth {
        let token = at(tokens, i);
        i += 1;
        if token.depth > depth {
            continue;
        }
        if token.is_word(CLAUSES) {
            break;
        }
        if token.is_word(&["JOIN"]) || token.is_sign(&[","]) {
            is_source = true;
        } else if is_source && !token.is_word(&["LATERAL", "ONLY"]) {
            is_source = false;
            let mut name = token;
            while at(tokens, i).is_sign(&["."]) && token.is_name() {
                name = at(tokens, i + 1);
                i += 2;
            }
            let is_catalog = ["INFORMATION_SCHEMA", "PG_CATALOG"].contains(&token.text.as_str())
                || name.text.starts_with("SQLITE_")
                || name.text.starts_with("PG_");
            let is_table = matches!(name.sort, Sort::Word | Sort::Name)
                && !is_catalog
                && !named.contains(name.text.as_str())
                && !at(tokens, i).is_sign(&["("]);
            // Over the parentheses of a subquery or of a function.
            while at(tokens, i).depth > depth || at(tokens, i).is_sign(&["(", ")"]) {
                i += 1;
            }
            if at(tokens, i).is_word(&["AS"]) {
                i += 1;
            }
            let alias = at(tokens, i);
            let shown = if is_alias(alias) { alias } else { name };
            found.insert(shown.text.as_str(), is_table);
        }
    }
    found
}

/// Whether a statement gives each column of a table: `SELECT *`, `SELECT u.*` or `RETURNING *`.
fn reads_every_column(tokens: &[Token]) -> bool {
    // A view and a table keep the columns that they are made with, and a plan has no row.
    if tokens[0].is_word(&["CREATE", "EXPLAIN"]) {
        return false;
    }
    let named = named_queries(tokens);
    let lists: Vec<usize> = (0..tokens.len())
        .filter(|&i| {
            tokens[i].is_word(&["SELECT", "RETURNING"])
                // Nobody gets the rows of `EXISTS (SELECT ...)`.
                && !at(tokens, i.wrapping_sub(2)).is_word(&["EXISTS"])
        })
        .collect();
    let outer = lists.iter().map(|&i| tokens[i].depth).min().unwrap_or(0);
    let (mut is_inside, mut is_passed_on) = (false, false);
    for i in lists {
        let depth = tokens[i].depth;
        let (end, stars) = stars(tokens, i);
        let is_select = at(tokens, end).is_word(&["FROM"]);
        let tables = if is_select {
            tables(tokens, end + 1, depth, &named)
        } else {
            HashMap::new()
        };
        let is_every = if tokens[i].is_word(&["RETURNING"]) {
            !stars.is_empty()
        } else {
            is_select
                && !asks_for_no_row(tokens, end, depth)
                && stars.iter().any(|star| match star {
                    Some(owner) => tables.get(owner).copied().unwrap_or(true),
                    None => tables.values().any(|is_table| *is_table),
                })
        };
        if depth > outer {
            is_inside |= is_every;
            continue;
        }
        if is_every {
            return true;
        }
        // `SELECT json_agg(u) FROM (SELECT * FROM users) u`
        is_passed_on |= !stars.is_empty()
            || (i + 1..end).any(|one| {
                matches!(tokens[one].sort, Sort::Word | Sort::Name)
                    && tables.get(tokens[one].text.as_str()) == Some(&false)
                    && !before(tokens, one).is_sign(&["."])
                    && !at(tokens, one + 1).is_sign(&["."])
            });
    }
    // The rows of a CTE or a subquery stay in the database, unless the statement around it gives them all.
    is_inside && is_passed_on
}

/// Where the list of a SELECT or a RETURNING ends, and the owner of each star in it.
fn stars(tokens: &[Token], start: usize) -> (usize, Vec<Option<&str>>) {
    let depth = tokens[start].depth;
    let mut stars = Vec::new();
    let mut end = start + 1;
    while at(tokens, end).depth >= depth
        && !at(tokens, end).is_word(&["FROM"])
        && !at(tokens, end).is_word(CLAUSES)
    {
        let last = before(tokens, end);
        if tokens[end].is_sign(&["*"]) {
            if last.is_sign(&["."]) {
                stars.push(Some(at(tokens, end - 2).text.as_str()));
            } else if last.is_word(&["SELECT", "RETURNING", "DISTINCT", "ALL"])
                || last.is_sign(&[","])
            {
                stars.push(None);
            }
        }
        end += 1;
        // A word of a function's arguments ends no list: `extract(year FROM created_at)`.
        while at(tokens, end).depth > depth {
            end += 1;
        }
    }
    (end, stars)
}

/// `LIMIT 0` only asks whether the query is valid, or which columns there are.
fn asks_for_no_row(tokens: &[Token], start: usize, depth: isize) -> bool {
    (start..tokens.len())
        .take_while(|&i| tokens[i].depth >= depth)
        .any(|i| {
            tokens[i].depth == depth
                && tokens[i].is_word(&["LIMIT"])
                && at(tokens, i + 1).is_sign(&["0"])
        })
}

/// An UPDATE or a DELETE in a statement: what stands after its table.
struct Write<'t> {
    is_update: bool,
    is_temp: bool,
    table: &'t str,
    depth: isize,
    rest: &'t [Token],
}

fn writes(tokens: &[Token]) -> Vec<Write<'_>> {
    // The body of a trigger or a rule runs for a row, and not here.
    if tokens[0].is_word(&["CREATE"]) {
        return Vec::new();
    }
    let read = |(i, token): (usize, &Token)| {
        let is_update = token.is_word(&["UPDATE"]);
        let mut table = if is_update {
            i + 1
        } else if token.is_word(&["DELETE"]) && at(tokens, i + 1).is_word(&["FROM"]) {
            i + 2
        } else {
            return None;
        };
        if at(tokens, table).is_word(&["ONLY"]) {
            table += 1;
        }
        // `UPDATE OR IGNORE users` of SQLite
        if is_update && at(tokens, table).is_word(&["OR"]) {
            table += 2;
        }
        // `ON CONFLICT DO UPDATE SET` and `ON UPDATE SET NULL` name no table.
        if !at(tokens, table).is_name() || at(tokens, table).is_word(&["SET"]) {
            return None;
        }
        let first_name = at(tokens, table).text.as_str();
        let mut has_schema = false;
        let mut start = table + 1;
        while at(tokens, start).is_sign(&["."]) {
            has_schema = true;
            start += 2;
        }
        let name = start - 1;
        let is_temp = has_schema && matches!(first_name, "TEMP" | "PG_TEMP");
        if at(tokens, start).is_word(&["AS"]) {
            start += 1;
        }
        if is_alias(at(tokens, start)) {
            start += 1;
        }
        if is_update && !at(tokens, start).is_word(&["SET"]) {
            return None;
        }
        // Up to the parenthesis that closes around it.
        let start = start.min(tokens.len());
        let end = (start..tokens.len())
            .find(|&end| tokens[end].depth < token.depth)
            .unwrap_or(tokens.len());
        Some(Write {
            is_update,
            is_temp,
            table: &at(tokens, name).text,
            depth: token.depth,
            rest: &tokens[start..end],
        })
    };
    tokens.iter().enumerate().filter_map(read).collect()
}

/// Whether a statement has a write with no WHERE. A part that the code puts there may be one, and a bound value such
/// as `$1` can't be.
fn changes_every_row(tokens: &[Token]) -> bool {
    writes(tokens).iter().any(|write| {
        !write.is_temp
            && !write.rest.iter().enumerate().any(|(i, token)| {
                let is_value =
                    before(write.rest, i).is_sign(&["=", "+", "-", "*", "/", "|", "::", "<", ">"]);
                token.depth == write.depth
                    && (token.is_word(&["WHERE", "LIMIT"]) || token.sort == Sort::Hole && !is_value)
            })
    })
}

/// What a statement leaves on its connection.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum State {
    Set,
    SetConfig,
    Lock,
    Listen,
    Discard,
    Deallocate,
    Prepare,
    TemporaryTable,
}

impl State {
    fn says(self) -> (&'static str, &'static str) {
        match self {
            Self::Set => ("SET", "use SET LOCAL in a transaction"),
            Self::SetConfig => (
                "set_config",
                "pass true as the third argument, in a transaction",
            ),
            Self::Lock => (
                "lock",
                "use pg_advisory_xact_lock, which ends with the transaction",
            ),
            Self::Listen => ("LISTEN", "listen on a connection of its own"),
            Self::Discard => ("DISCARD", "run it on the connection that you hold"),
            Self::Deallocate => ("DEALLOCATE", "run it on the connection that you hold"),
            Self::Prepare => ("PREPARE", "run it on the connection that you hold"),
            Self::TemporaryTable => (
                "temporary table",
                "make it with ON COMMIT DROP, in a transaction",
            ),
        }
    }
}

/// What ends with the transaction, or is the whole server's.
const NO_SESSION: &[&str] = &[
    "LOCAL",
    "TRANSACTION",
    "CONSTRAINTS",
    "GLOBAL",
    "PERSIST",
    "PERSIST_ONLY",
];
#[rustfmt::skip]
const LOCKS: &[&str] = &[
    "PG_ADVISORY_LOCK", "PG_ADVISORY_LOCK_SHARED", "PG_TRY_ADVISORY_LOCK", "PG_TRY_ADVISORY_LOCK_SHARED",
    "PG_ADVISORY_UNLOCK", "PG_ADVISORY_UNLOCK_SHARED", "PG_ADVISORY_UNLOCK_ALL",
];

fn session_state(tokens: &[Token]) -> Option<State> {
    let (first, second) = (at(tokens, 0), at(tokens, 1));
    if first.is_word(&["SET"]) && !second.is_word(NO_SESSION) {
        let mut i = 2;
        while at(tokens, i).is_sign(&["."]) {
            i += 2;
        }
        let is_setting = second.is_name()
            && second.sort != Sort::Value
            && (at(tokens, i).is_sign(&["="]) || at(tokens, i).is_word(&["TO"]));
        let is_zone = second.is_word(&["TIME"]) && at(tokens, 2).is_word(&["ZONE"]);
        if is_setting || is_zone || second.is_word(&["SESSION", "ROLE"]) {
            return Some(State::Set);
        }
    }
    if first.is_word(&["LISTEN", "UNLISTEN"]) && (second.is_name() || second.is_sign(&["*"])) {
        return Some(State::Listen);
    }
    if first.is_word(&["DISCARD"])
        && second.is_word(&["ALL", "PLANS", "SEQUENCES", "TEMP", "TEMPORARY"])
    {
        return Some(State::Discard);
    }
    if first.is_word(&["DEALLOCATE"]) && second.is_name() {
        return Some(State::Deallocate);
    }
    if first.is_word(&["PREPARE"]) && !second.is_word(&["TRANSACTION"]) {
        return Some(State::Prepare);
    }
    if first.is_word(&["CREATE"]) && second.is_word(&["TEMP", "TEMPORARY"]) {
        let ends = tokens
            .windows(2)
            .any(|pair| pair[0].is_word(&["COMMIT"]) && pair[1].is_word(&["DROP"]));
        let is_left = at(tokens, 2).is_word(&["TABLE"]) && !ends;
        return is_left.then_some(State::TemporaryTable);
    }
    let calls = tokens
        .iter()
        .enumerate()
        .filter(|(i, token)| token.sort == Sort::Word && at(tokens, i + 1).is_sign(&["("]));
    for (i, token) in calls {
        if token.is_word(LOCKS) {
            return Some(State::Lock);
        }
        if token.is_word(&["SET_CONFIG"]) {
            let mut inside = (i + 2..).take_while(|&at_| at(tokens, at_).depth > token.depth);
            let is_comma =
                |at_: &usize| tokens[*at_].is_sign(&[","]) && tokens[*at_].depth == token.depth + 1;
            let last = inside
                .by_ref()
                .filter(is_comma)
                .nth(1)
                .map_or(&END, |comma| at(tokens, comma + 1));
            let is_false = last.is_word(&["FALSE"])
                || last.sort == Sort::Text && ["f", "false"].contains(&last.text.as_str());
            if is_false {
                return Some(State::SetConfig);
            }
        }
    }
    None
}

/// Whether a statement takes the state of a connection back.
fn gives_back(tokens: &[Token]) -> bool {
    tokens[0].is_word(&["RESET", "DISCARD"])
        || tokens
            .iter()
            .any(|token| token.sort == Sort::Word && token.text.starts_with("PG_ADVISORY_UNLOCK"))
}

/// Whether a statement makes the second of two writers wait, or refuses it.
fn locks(tokens: &[Token]) -> bool {
    let words: Vec<&str> = tokens
        .iter()
        .filter(|token| token.sort == Sort::Word)
        .map(|token| token.text.as_str())
        .collect();
    let has = |wanted: &[&str]| words.windows(wanted.len()).any(|found| found == wanted);
    has(&["FOR", "UPDATE"])
        || has(&["FOR", "NO", "KEY", "UPDATE"])
        || has(&["ISOLATION", "LEVEL", "SERIALIZABLE"])
        || has(&["ISOLATION", "LEVEL", "REPEATABLE", "READ"])
        || words.starts_with(&["BEGIN", "IMMEDIATE"])
        || words.starts_with(&["BEGIN", "EXCLUSIVE"])
        || words.starts_with(&["LOCK"])
        || words.iter().any(|word| {
            word.starts_with("PG_") && word.contains("ADVISORY_") && word.contains("LOCK")
        })
}

/// Whether a query reads a column, or anything at all for no column.
fn selects(query: &str, column: Option<&str>) -> bool {
    statements(query).iter().any(|tokens| {
        let list = tokens
            .iter()
            .take_while(|token| !(token.depth == 0 && token.is_word(&["FROM"])));
        tokens[0].is_word(&["SELECT", "WITH"])
            && column.is_none_or(|column| {
                let column = column.to_uppercase();
                list.into_iter()
                    .any(|token| token.text == column || token.text == "*")
            })
    })
}

// ---------------------------------------------------------------------------------------------------------
// What the names of a function hold
// ---------------------------------------------------------------------------------------------------------

/// What runs a query.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Kind {
    Pool,
    /// `db`: a pool to one library, and something of our own to another.
    Database,
    Connection,
    /// A connection that goes back to its pool as the code leaves it.
    Borrowed,
    Transaction,
}

fn named_kind(name: &str) -> Option<Kind> {
    match words(name).last()?.as_str() {
        "pool" => Some(Kind::Pool),
        "db" | "database" => Some(Kind::Database),
        "conn" | "connection" => Some(Kind::Connection),
        "tx" | "trx" | "txn" | "transaction" => Some(Kind::Transaction),
        _ => None,
    }
}

/// Reads a type: `PgPool` of `State<PgPool>` is a pool.
fn type_kind(node: &Type) -> Option<Kind> {
    struct Idents(Vec<String>);
    impl Visit<'_> for Idents {
        fn visit_path_segment(&mut self, node: &syn::PathSegment) {
            self.0.push(name_of(&node.ident));
            visit::visit_path_segment(self, node);
        }
    }
    let mut idents = Idents(Vec::new());
    idents.visit_type(node);
    idents.0.iter().find_map(|name| match name.as_str() {
        // The pool of SeaORM.
        "DatabaseConnection" | "DbConn" => Some(Kind::Database),
        _ => named_kind(name),
    })
}

/// The name of a call without its underscores says that it opens a transaction.
fn opens(name: &str) -> bool {
    #[rustfmt::skip]
    const OPENS: &[&str] = &[
        "tx", "intx", "exectx", "withtx", "runintx", "transact", "inreadtx", "inwritetx", "withreadtx", "withwritetx",
        "transaction", "intransaction", "withtransaction", "runtransaction", "runintransaction", "starttransaction",
        "opentransaction", "newtransaction",
    ];
    let squeezed = name.to_lowercase().replace('_', "");
    squeezed.starts_with("begin") || OPENS.contains(&squeezed.as_str())
}

/// An expression without what only passes its value on: `&mut *tx`, `(tx)` or `run().await?`.
fn inner(mut node: &Expr) -> &Expr {
    loop {
        node = match node {
            Expr::Await(one) => &one.base,
            Expr::Try(one) => &one.expr,
            Expr::Paren(one) => &one.expr,
            Expr::Group(one) => &one.expr,
            Expr::Reference(one) => &one.expr,
            Expr::Unary(one) if matches!(one.op, UnOp::Deref(_)) => &one.expr,
            _ => return node,
        }
    }
}

/// A name or a field as it is written: `pool` or `self.pool`.
fn key(node: &Expr) -> Option<String> {
    match inner(node) {
        Expr::Path(one) => one.path.get_ident().map(name_of),
        Expr::Field(one) => match &one.member {
            Member::Named(name) => Some(format!("{}.{}", key(&one.base)?, name_of(name))),
            Member::Unnamed(_) => None,
        },
        _ => None,
    }
}

fn place(node: &Expr) -> Range<usize> {
    node.span().byte_range()
}

/// The names that an expression reads, also in a macro.
fn reads(node: &Expr) -> HashSet<String> {
    let mut found = Reads::default();
    found.visit_expr(node);
    found.0
}

#[derive(Default)]
struct Reads(HashSet<String>);

impl Visit<'_> for Reads {
    fn visit_expr_path(&mut self, node: &syn::ExprPath) {
        self.0.extend(node.path.get_ident().map(name_of));
    }

    fn visit_macro(&mut self, node: &Macro) {
        for one in macros::expressions(node) {
            self.visit_expr(&one);
        }
    }
}

/// The names that a pattern gives: `balance` and `version` of `(balance, version)`.
fn pattern_names(node: &Pat) -> Vec<String> {
    struct Found(Vec<String>);
    impl Visit<'_> for Found {
        fn visit_pat_ident(&mut self, node: &PatIdent) {
            // `None` looks like a name too.
            if !node.ident.to_string().starts_with(char::is_uppercase) {
                self.0.push(name_of(&node.ident));
            }
            visit::visit_pat_ident(self, node);
        }
    }
    let mut found = Found(Vec::new());
    found.visit_pat(node);
    found.0
}

/// A call after its receiver: `.bind(name)`.
#[derive(Clone)]
struct Method {
    name: String,
    given: Vec<Expr>,
}

/// `sqlx::query("...").bind(name).execute(pool)` as `sqlx::query("...")` and its methods from left to right.
#[derive(Clone)]
struct Chain {
    root: Expr,
    methods: Vec<Method>,
    span: Span,
}

impl Chain {
    fn new(node: &Expr) -> Self {
        let mut root = inner(node);
        let mut methods = Vec::new();
        while let Expr::MethodCall(call) = root {
            methods.push(Method {
                name: name_of(&call.method),
                given: call.args.iter().cloned().collect(),
            });
            root = inner(&call.receiver);
        }
        methods.reverse();
        Self {
            root: root.clone(),
            methods,
            span: node.span(),
        }
    }

    /// The chain without what comes from a method on.
    fn up_to(&self, end: usize) -> Self {
        Self {
            root: self.root.clone(),
            methods: self.methods[..end].to_vec(),
            span: self.root.span(),
        }
    }

    fn place(&self) -> Range<usize> {
        self.span.byte_range()
    }

    /// The path of the function that the chain starts with, and its arguments.
    fn function(&self) -> Option<(Vec<String>, Vec<Expr>)> {
        let Expr::Call(call) = &self.root else {
            return None;
        };
        let Expr::Path(path) = inner(&call.func) else {
            return None;
        };
        let parts = path.path.segments.iter().map(|part| name_of(&part.ident));
        Some((parts.collect(), call.args.iter().cloned().collect()))
    }

    /// Each call of the chain: its name, its arguments and what stands before it.
    fn calls(&self) -> Vec<(String, Vec<Expr>, Option<Self>)> {
        let first = self
            .function()
            .and_then(|(path, given)| Some((path.last()?.clone(), given, None)));
        let methods = self.methods.iter().enumerate();
        first
            .into_iter()
            .chain(
                methods.map(|(i, one)| (one.name.clone(), one.given.clone(), Some(self.up_to(i)))),
            )
            .collect()
    }
}

/// How a name gets a value.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum How {
    Is,
    /// `query.push(" WHERE ")`
    Pushes,
    /// `balance -= amount`, and `text += more`
    Sums,
    /// `found = found.filter(...)`, or a function that gets it as `&mut found`: it keeps what it had.
    Changes,
}

struct Given {
    value: Expr,
    how: How,
    place: Range<usize>,
}

/// A part of the code that may not run.
struct Branch {
    /// The `if` or the `match` that it belongs to.
    block: usize,
    place: Range<usize>,
    /// Whether it ends with a `return` or the like.
    leaves: bool,
    /// Whether one of the block's branches always runs.
    is_complete: bool,
    /// The names in the question.
    asks: HashSet<String>,
}

/// A text as the code puts it together, with a hole for each value that this file doesn't show.
#[derive(Clone)]
struct Text {
    text: String,
    span: Span,
    holes: Vec<Expr>,
}

impl Text {
    fn hole(value: &Expr) -> Self {
        Self {
            text: HOLE.to_string(),
            span: value.span(),
            holes: vec![value.clone()],
        }
    }

    fn plus(mut self, other: Self) -> Self {
        self.text += &other.text;
        self.holes.extend(other.holes);
        self
    }
}

/// A call that gets a closure: `pool.transaction(|tx| ...)`.
struct Callback {
    name: String,
    given: Vec<Expr>,
    owner: Option<Expr>,
    parameter: String,
    body: Range<usize>,
}

/// What a file holds outside its functions.
#[derive(Default)]
struct Module {
    constants: HashMap<String, Expr>,
    /// The fields of its structs, with what they are when the type says it.
    fields: HashMap<String, Option<Kind>>,
}

impl Module {
    fn new(source: &Source) -> Self {
        let mut found = Self::default();
        found.visit_file(&source.file);
        found
    }
}

impl Visit<'_> for Module {
    fn visit_item_mod(&mut self, node: &ItemMod) {
        if !is_for_tests(&node.attrs) {
            visit::visit_item_mod(self, node);
        }
    }

    fn visit_item_fn(&mut self, node: &ItemFn) {
        if !is_for_tests(&node.attrs) {
            visit::visit_item_fn(self, node);
        }
    }

    fn visit_item_const(&mut self, node: &ItemConst) {
        self.constants
            .insert(name_of(&node.ident), (*node.expr).clone());
    }

    fn visit_item_static(&mut self, node: &ItemStatic) {
        self.constants
            .insert(name_of(&node.ident), (*node.expr).clone());
    }

    fn visit_impl_item_const(&mut self, node: &ImplItemConst) {
        self.constants
            .insert(name_of(&node.ident), node.expr.clone());
    }

    fn visit_field(&mut self, node: &syn::Field) {
        if let Some(name) = &node.ident {
            self.fields.insert(name_of(name), type_kind(&node.ty));
        }
    }
}

/// What the names of a function hold.
struct Names<'a> {
    module: &'a Module,
    function: &'a Function<'a>,
    parameters: HashMap<String, Option<Kind>>,
    given: HashMap<String, Vec<Given>>,
    branches: Vec<Branch>,
    /// The names that the function asks about before it leaves early.
    guards: HashSet<String>,
    blocks: Vec<Range<usize>>,
    chains: Vec<Chain>,
    callbacks: Vec<Callback>,
    /// What runs beside the function, in a task of its own.
    tasks: Vec<Range<usize>>,
    /// The texts that other code gets.
    returned: Vec<Expr>,
    /// Whether it asks for a stricter isolation level: `IsolationLevel::Serializable`.
    is_strict: bool,
}

/// The functions of a file that are no tests.
fn all_names<'a>(functions: &'a [Function<'a>], module: &'a Module) -> Vec<Names<'a>> {
    let real = functions.iter().filter(|one| !one.is_test);
    real.map(|one| Names::new(one, module)).collect()
}

impl<'a> Names<'a> {
    fn new(function: &'a Function<'a>, module: &'a Module) -> Self {
        let mut names = Self {
            module,
            function,
            parameters: HashMap::new(),
            given: HashMap::new(),
            branches: Vec::new(),
            guards: HashSet::new(),
            blocks: Vec::new(),
            chains: Vec::new(),
            callbacks: Vec::new(),
            tasks: Vec::new(),
            returned: results(function.body).into_iter().cloned().collect(),
            is_strict: false,
        };
        for input in &function.signature.inputs {
            if let FnArg::Typed(input) = input {
                let kind = type_kind(&input.ty);
                names.parameters.extend(
                    pattern_names(&input.pat)
                        .into_iter()
                        .map(|name| (name, kind)),
                );
            }
        }
        names.visit_block(function.body);
        names
    }

    fn give(&mut self, name: String, value: &Expr, how: How) {
        self.given.entry(name).or_default().push(Given {
            value: value.clone(),
            how,
            place: place(value),
        });
    }

    /// Notes the names that a pattern gives.
    fn bind(&mut self, pattern: &Pat, value: &Expr) {
        for name in pattern_names(pattern) {
            let is_own = pattern_name(pattern).is_some() && reads(value).contains(&name);
            self.give(name, value, if is_own { How::Changes } else { How::Is });
        }
    }

    fn branch(
        &mut self,
        block: usize,
        node: Range<usize>,
        leaves: bool,
        is_complete: bool,
        asks: &HashSet<String>,
    ) {
        self.branches.push(Branch {
            block,
            place: node,
            leaves,
            is_complete,
            asks: asks.clone(),
        });
    }

    /// The branches that a place is in, and that another place is not.
    fn between<'n>(
        &'n self,
        given: &'n Range<usize>,
        used: &'n Range<usize>,
    ) -> impl Iterator<Item = &'n Branch> {
        let has = |branch: &Branch, one: &Range<usize>| {
            branch.place.start <= one.start && one.end <= branch.place.end
        };
        self.branches
            .iter()
            .filter(move |branch| has(branch, given) && !has(branch, used))
    }

    /// What a name can hold where it is used: the last value that it surely got, and each one after it.
    fn reach(&self, name: &str, used: &Range<usize>) -> Vec<&Given> {
        let all = self.given.get(name).into_iter().flatten();
        let before: Vec<&Given> = all.filter(|one| one.place.end <= used.start).collect();
        let last = before
            .iter()
            .rposition(|one| one.how == How::Is && self.between(&one.place, used).next().is_none());
        before[last.unwrap_or(0)..].to_vec()
    }

    /// Whether a name surely got this before it is used, and not only in one branch.
    fn always(&self, given: &Given, name: &str, used: &Range<usize>) -> bool {
        self.between(&given.place, used).all(|branch| {
            let mut others = self
                .branches
                .iter()
                .filter(|one| one.block == branch.block && one.place != branch.place);
            let is_everywhere = branch.is_complete
                && others.all(|other| {
                    other.leaves
                        || self.given[name].iter().any(|one| {
                            other.place.start <= one.place.start && one.place.end <= other.place.end
                        })
                });
            // `if name.is_none() && team.is_none() { return }` says before that one of them is there.
            is_everywhere || !branch.asks.is_disjoint(&self.guards)
        })
    }

    /// The texts that an expression can be, and none for what this file doesn't show.
    fn texts(&self, node: &Expr) -> Vec<Text> {
        self.texts_in(node, &mut Vec::new())
    }

    fn texts_in(&self, node: &Expr, seen: &mut Vec<Range<usize>>) -> Vec<Text> {
        let node = inner(node);
        match node {
            Expr::Lit(one) => match &one.lit {
                Lit::Str(text) => vec![Text {
                    text: text.value(),
                    span: text.span(),
                    holes: Vec::new(),
                }],
                _ => Vec::new(),
            },
            Expr::Macro(one) => self.macro_text(&one.mac, seen).into_iter().collect(),
            Expr::Binary(ExprBinary {
                left,
                op: BinOp::Add(_),
                right,
                ..
            }) => {
                let more = self.part(right, seen);
                let start = self.texts_in(left, seen);
                start
                    .into_iter()
                    .map(|one| one.plus(more.clone()))
                    .collect()
            }
            Expr::If(_) | Expr::Match(_) | Expr::Block(_) => branches(node)
                .into_iter()
                .flat_map(|one| self.texts_in(one, seen))
                .collect(),
            Expr::MethodCall(one) => {
                #[rustfmt::skip]
                const KEEPS: &[&str] = &[
                    "to_string", "to_owned", "into", "as_str", "as_ref", "clone", "trim", "trim_start", "trim_end",
                ];
                if KEEPS.contains(&name_of(&one.method).as_str()) {
                    self.texts_in(&one.receiver, seen)
                } else {
                    Vec::new()
                }
            }
            Expr::Call(_) => match Chain::new(node).function() {
                Some((path, given)) if wraps(&path) => given
                    .first()
                    .map_or_else(Vec::new, |first| self.texts_in(first, seen)),
                _ => Vec::new(),
            },
            Expr::Path(one) => {
                let name = key(node).unwrap_or_default();
                if self.given.contains_key(&name) || self.parameters.contains_key(&name) {
                    return self.held(&name, node, seen);
                }
                // `LIST` or `Self::LIST`
                let last = one.path.segments.last().map(|last| name_of(&last.ident));
                let constant = last.and_then(|last| self.module.constants.get(&last));
                let Some(value) = constant.filter(|value| !seen.contains(&place(value))) else {
                    return Vec::new();
                };
                seen.push(place(value));
                let found = self.texts_in(value, seen);
                seen.pop();
                found
            }
            _ => Vec::new(),
        }
    }

    /// A part of a longer text, or a hole for it.
    fn part(&self, node: &Expr, seen: &mut Vec<Range<usize>>) -> Text {
        if let Expr::Lit(one) = inner(node) {
            let text = match &one.lit {
                Lit::Bool(one) => one.value.to_string(),
                Lit::Int(one) => one.to_string(),
                _ => literal_text(inner(node)).unwrap_or_else(|| HOLE.to_string()),
            };
            let holes = if text == HOLE.to_string() {
                vec![node.clone()]
            } else {
                Vec::new()
            };
            return Text {
                text,
                span: node.span(),
                holes,
            };
        }
        match <[Text; 1]>::try_from(self.texts_in(node, seen)) {
            Ok([found]) => found,
            Err(_) => Text::hole(node),
        }
    }

    /// The text of `format!` and `concat!`.
    fn macro_text(&self, node: &Macro, seen: &mut Vec<Range<usize>>) -> Option<Text> {
        if macros::name(node) == "concat" {
            let mut parts = macros::expressions(node).into_iter();
            let first = self.part(&parts.next()?, seen);
            return Some(parts.fold(first, |text, one| text.plus(self.part(&one, seen))));
        }
        if macros::name(node) != "format" {
            return None;
        }
        let format = macros::format(node)?;
        let mut found = Text {
            text: String::new(),
            span: format.text.span(),
            holes: Vec::new(),
        };
        let text = format.text.value();
        let mut rest = text.as_str();
        let mut next = 0;
        while let Some(start) = rest.find(['{', '}']) {
            found.text += &rest[..start];
            let is_double = rest[start + 1..].starts_with(&rest[start..=start]);
            if is_double || rest[start..].starts_with('}') {
                found.text += &rest[start..=start];
                rest = &rest[start + 1 + usize::from(is_double)..];
                continue;
            }
            let end = rest[start..]
                .find('}')
                .map_or(rest.len(), |end| start + end);
            let name = rest[start + 1..end]
                .split(':')
                .next()
                .unwrap_or_default()
                .trim();
            rest = rest.get(end + 1..).unwrap_or_default();
            let index = name.parse().unwrap_or_else(|_| {
                next += usize::from(name.is_empty());
                next.wrapping_sub(1)
            });
            let named = format
                .values
                .iter()
                .find(|(one, _)| one.as_deref() == Some(name));
            let value = match named {
                Some((_, value)) => Some(value.clone()),
                None if name.starts_with(|first: char| first == '_' || first.is_alphabetic()) => {
                    let name = syn::Ident::new(name, format.text.span());
                    Some(syn::parse_quote!(#name))
                }
                None => format.values.get(index).map(|(_, value)| value.clone()),
            };
            found = found.plus(self.part(&value?, seen));
        }
        found.text += rest;
        Some(found)
    }

    fn held(&self, name: &str, node: &Expr, seen: &mut Vec<Range<usize>>) -> Vec<Text> {
        let mut found: Vec<Text> = Vec::new();
        for given in self.reach(name, &place(node)) {
            if seen.contains(&given.place) {
                continue;
            }
            seen.push(given.place.clone());
            if given.how == How::Is {
                found.extend(self.texts_in(&given.value, seen));
            } else if self.always(given, name, &place(node)) {
                let more = if given.how == How::Changes {
                    Text::hole(node)
                } else {
                    self.part(&given.value, seen)
                };
                found = found
                    .into_iter()
                    .map(|one| one.plus(more.clone()))
                    .collect();
            }
            seen.pop();
        }
        found
    }

    /// Says what a chain is that runs queries: by its type, by what made it, or by its name.
    fn kind(&self, chain: &Chain) -> Option<Kind> {
        self.kind_in(chain, &mut Vec::new())
    }

    fn kind_in(&self, chain: &Chain, seen: &mut Vec<Range<usize>>) -> Option<Kind> {
        if let Some((last, methods)) = chain.methods.split_last() {
            let owner = self.kind_in(&chain.up_to(methods.len()), seen);
            return match last.name.as_str() {
                "acquire" | "try_acquire" | "get" | "get_conn" | "get_connection"
                    if owner == Some(Kind::Pool) =>
                {
                    Some(Kind::Borrowed)
                }
                name if opens(name) => match owner {
                    Some(Kind::Connection | Kind::Borrowed) => owner,
                    _ => Some(Kind::Transaction),
                },
                #[rustfmt::skip]
                "clone" | "as_ref" | "as_mut" | "deref" | "deref_mut" | "unwrap" | "expect" | "map_err" | "context"
                | "with_context" | "borrow" | "borrow_mut" | "lock" | "get_ref" | "as_deref" | "as_deref_mut" => owner,
                name => named_kind(name),
            };
        }
        if let Some((path, given)) = chain.function() {
            let name = path.last()?;
            return match name.as_str() {
                // `Arc::clone(&pool)`
                "clone" | "new" | "from" | "Some" | "Ok" => {
                    self.kind_in(&Chain::new(given.first()?), seen)
                }
                // `begin_tx(pool)`
                name if opens(name) => Some(Kind::Transaction),
                // `PgPool::connect(url)` and `get_pool()`
                "connect" | "connect_lazy" => named_kind(path.get(path.len().wrapping_sub(2))?),
                name => named_kind(name),
            };
        }
        let name = key(&chain.root)?;
        for given in self.reach(&name, &place(&chain.root)).into_iter().rev() {
            if !seen.contains(&given.place) {
                seen.push(given.place.clone());
                let kind = self.kind_in(&Chain::new(&given.value), seen);
                seen.pop();
                if kind.is_some() {
                    return kind;
                }
            }
        }
        // A type that says nothing, such as `impl Executor`, can be a transaction too.
        if let Some(kind) = self.parameters.get(&name) {
            return *kind;
        }
        let last = name.rsplit('.').next().unwrap_or(&name);
        let field = self.module.fields.get(last).filter(|_| name.contains('.'));
        field.copied().flatten().or_else(|| named_kind(last))
    }

    /// Each call that runs a query.
    fn queries(&self) -> Vec<Query> {
        self.chains
            .iter()
            .flat_map(|chain| self.queries_of(chain))
            .collect()
    }

    fn queries_of(&self, chain: &Chain) -> Vec<Query> {
        let mut found = Vec::new();
        let mut held = chain.clone();
        let runs = |one: &Method| EXECUTES.contains(&one.name.as_str()) && one.given.len() == 1;
        // `let query = sqlx::query("..."); query.execute(pool)`
        if let Some(name) = key(&chain.root)
            && chain.methods.iter().any(runs)
            && let Some(given) = self.reach(&name, &place(&chain.root)).first()
        {
            let made = Chain::new(&given.value);
            held.root = made.root;
            held.methods = made.methods.into_iter().chain(held.methods).collect();
        }
        if let Some((query, mut values)) = made_query(&held.root) {
            let binds = held.methods.iter().filter(|one| one.name == "bind");
            values.extend(binds.flat_map(|one| one.given.clone()));
            let runs_on = held.methods.iter().find(|one| runs(one));
            found.push(Query {
                texts: self.texts(&query),
                values,
                runs_on: runs_on.map(|one| Chain::new(&one.given[0])),
                span: chain.span,
            });
        }
        for (name, given, owner) in chain.calls() {
            let is_driver = RUNS.contains(&name.as_str()) && owner.is_some();
            let (texts, values) =
                if let Some(owner) = owner.as_ref().filter(|_| BUILDS.contains(&name.as_str())) {
                    (
                        if owner.methods.is_empty() {
                            self.texts(&owner.root)
                        } else {
                            Vec::new()
                        },
                        Vec::new(),
                    )
                } else if is_driver {
                    // The arguments after the query are values of it, and a value is no query.
                    let mut given = given.iter();
                    let texts = given
                        .next()
                        .map_or_else(Vec::new, |first| self.texts(first));
                    (texts, given.next().map_or_else(Vec::new, list))
                } else if words(&name)
                    .iter()
                    .any(|word| RUN_WORDS.contains(&word.as_str()))
                    && !made_by(&name)
                {
                    let texts = given.iter().map(|one| self.texts(one));
                    let mut texts = texts.map(|found| {
                        found
                            .into_iter()
                            .filter(starts_as_query)
                            .collect::<Vec<_>>()
                    });
                    (
                        texts.find(|found| !found.is_empty()).unwrap_or_default(),
                        Vec::new(),
                    )
                } else {
                    continue;
                };
            if !texts.is_empty() {
                found.push(Query {
                    texts,
                    values,
                    runs_on: owner,
                    span: chain.span,
                });
            }
        }
        found
    }

    /// The queries that a name or the caller gets, and that other code runs.
    ///
    /// They start with a verb in capitals, because a sentence can start with "Select" too.
    fn loose_texts(&self) -> Vec<Text> {
        // What is added to it later can be its WHERE.
        let is_whole = |all: &&Vec<Given>| all.iter().all(|one| one.how == How::Is);
        let held = self
            .given
            .values()
            .filter(is_whole)
            .flatten()
            .map(|one| &one.value);
        let texts = held.chain(&self.returned).flat_map(|one| self.texts(one));
        texts.filter(starts_as_query).collect()
    }
}

fn starts_as_query(text: &Text) -> bool {
    let is_verb = |tokens: &Vec<Token>| {
        tokens[0].is_word(&["SELECT", "INSERT", "UPDATE", "DELETE", "WITH", "MERGE"])
            && text.text.contains(&tokens[0].text)
    };
    statements(&text.text).first().is_some_and(is_verb)
}

/// Whether a function gives its first argument back, as a query: `AssertSqlSafe(text)`.
fn wraps(path: &[String]) -> bool {
    let name = path.last().map_or("", String::as_str);
    ["AssertSqlSafe", "from"].contains(&name)
        || name == "new" && path.iter().any(|one| one == "QueryBuilder")
}

/// The functions and the macros that make a query of `sqlx`, `diesel` and SeaORM.
fn made_by(name: &str) -> bool {
    #[rustfmt::skip]
    const MAKES: &[&str] = &[
        "query", "query_as", "query_scalar", "query_with", "query_as_with", "query_scalar_with", "raw_sql", "sql_query",
        "from_string", "from_sql_and_values",
    ];
    MAKES.contains(&name.strip_suffix("_unchecked").unwrap_or(name))
}

/// The text of a query that is made here, and the values that it gets at once.
fn made_query(root: &Expr) -> Option<(Expr, Vec<Expr>)> {
    let (name, mut given) = match root {
        Expr::Macro(one) => (macros::name(&one.mac), macros::expressions(&one.mac)),
        _ => {
            let (path, given) = Chain::new(root).function()?;
            (path.last()?.clone(), given)
        }
    };
    if !made_by(&name) {
        return None;
    }
    // `query_as!(User, "...")` and `Statement::from_string(backend, "...")`
    let is_second =
        matches!(root, Expr::Macro(_)) && name.starts_with("query_as") || name.starts_with("from_");
    let at = usize::from(is_second);
    if at >= given.len() {
        return None;
    }
    let values = given.split_off(at + 1);
    Some((given.pop()?, values))
}

/// The values of `&[&balance, &id]`, `params![balance, id]` or `(balance, id)`.
fn list(node: &Expr) -> Vec<Expr> {
    match inner(node) {
        Expr::Array(one) => one.elems.iter().cloned().collect(),
        Expr::Tuple(one) => one.elems.iter().cloned().collect(),
        Expr::Macro(one) => macros::expressions(&one.mac),
        _ => Vec::new(),
    }
}

/// The methods of a query that run it on what they get.
#[rustfmt::skip]
const EXECUTES: &[&str] = &[
    "execute", "execute_many", "fetch", "fetch_all", "fetch_many", "fetch_one", "fetch_optional", "load", "get_result",
    "get_results", "exec",
];
/// The methods of a driver that run the text that they get.
#[rustfmt::skip]
const RUNS: &[&str] = &[
    "execute", "execute_batch", "execute_unprepared", "batch_execute", "simple_query", "query", "query_one",
    "query_opt", "query_raw", "query_row", "query_map", "query_typed", "prepare", "prepare_cached", "fetch", "fetch_all",
    "fetch_one", "fetch_optional", "fetch_many",
];
/// The methods of a `QueryBuilder` that give the query.
const BUILDS: &[&str] = &["build", "build_query_as", "build_query_scalar"];
/// The words of our own functions that run a query: `run_query`, `fetch_users_by_sql`.
const RUN_WORDS: &[&str] = &[
    "execute", "exec", "fetch", "query", "sql", "scalar", "select",
];

/// A call that runs or makes a query.
struct Query {
    texts: Vec<Text>,
    values: Vec<Expr>,
    runs_on: Option<Chain>,
    span: Span,
}

impl Query {
    fn statements(&self) -> Vec<Vec<Token>> {
        self.texts
            .iter()
            .flat_map(|one| statements(&one.text))
            .collect()
    }
}

/// Whether a block ends with a `return` or the like.
fn leaves(block: &Block) -> bool {
    match block.stmts.last() {
        Some(Stmt::Expr(expr, _)) => is_leaving(expr),
        Some(Stmt::Macro(one)) => is_leaving_macro(&one.mac),
        _ => false,
    }
}

fn is_leaving_macro(node: &Macro) -> bool {
    ["bail", "panic", "unreachable"].contains(&macros::name(node).as_str())
}

fn is_leaving(node: &Expr) -> bool {
    match node {
        Expr::Return(_) | Expr::Break(_) | Expr::Continue(_) => true,
        Expr::Block(one) => leaves(&one.block),
        Expr::Macro(one) => is_leaving_macro(&one.mac),
        _ => false,
    }
}

impl Visit<'_> for Names<'_> {
    fn visit_expr(&mut self, node: &Expr) {
        let mut part = node;
        if !matches!(node, Expr::MethodCall(_) | Expr::Call(_) | Expr::Macro(_)) {
            visit::visit_expr(self, node);
            return;
        }
        let chain = Chain::new(node);
        self.note(&chain);
        self.chains.push(chain);
        while let Expr::MethodCall(call) = part {
            call.args.iter().for_each(|one| self.visit_expr(one));
            part = inner(&call.receiver);
        }
        match part {
            Expr::Call(call) => {
                self.visit_expr(&call.func);
                call.args.iter().for_each(|one| self.visit_expr(one));
            }
            Expr::Macro(one) => self.visit_macro(&one.mac),
            _ => self.visit_expr(part),
        }
    }

    fn visit_macro(&mut self, node: &Macro) {
        for one in macros::expressions(node) {
            self.visit_expr(&one);
        }
        let name = macros::name(node);
        if ["join", "try_join", "select"].contains(&name.as_str()) {
            self.tasks.push(node.span().byte_range());
        }
        // `write!(text, " WHERE id = {id}")`
        if ["write", "writeln"].contains(&name.as_str())
            && let Some(name) =
                macros::format(node).and_then(|format| key(format.before.first()?))
        {
            let value: Expr = syn::parse_quote!(());
            let place = node.span().byte_range();
            self.given.entry(name).or_default().push(Given {
                value,
                how: How::Changes,
                place,
            });
        }
    }

    fn visit_block(&mut self, node: &Block) {
        self.blocks.push(node.span().byte_range());
        visit::visit_block(self, node);
    }

    fn visit_local(&mut self, node: &Local) {
        visit::visit_local(self, node);
        let Some(init) = &node.init else { return };
        self.bind(&node.pat, &init.expr);
        // `let Some(name) = name else { return };`
        if init.diverge.is_some() {
            self.guards.extend(reads(&init.expr));
        }
    }

    fn visit_expr_let(&mut self, node: &syn::ExprLet) {
        visit::visit_expr_let(self, node);
        self.bind(&node.pat, &node.expr);
    }

    fn visit_expr_for_loop(&mut self, node: &syn::ExprForLoop) {
        self.bind(&node.pat, &node.expr);
        self.branch(
            place(&node.expr).start,
            node.body.span().byte_range(),
            false,
            false,
            &HashSet::new(),
        );
        visit::visit_expr_for_loop(self, node);
    }

    fn visit_expr_while(&mut self, node: &syn::ExprWhile) {
        self.branch(
            place(&node.cond).start,
            node.body.span().byte_range(),
            false,
            false,
            &HashSet::new(),
        );
        visit::visit_expr_while(self, node);
    }

    fn visit_expr_if(&mut self, node: &syn::ExprIf) {
        let asks = reads(&node.cond);
        let block = place(&node.cond).start;
        let is_complete = node.else_branch.is_some();
        let is_left = leaves(&node.then_branch);
        self.branch(
            block,
            node.then_branch.span().byte_range(),
            is_left,
            is_complete,
            &asks,
        );
        if let Some((_, other)) = &node.else_branch {
            self.branch(block, place(other), is_leaving(other), true, &asks);
        }
        if is_left {
            self.guards.extend(asks);
        }
        visit::visit_expr_if(self, node);
    }

    fn visit_expr_match(&mut self, node: &syn::ExprMatch) {
        let asks = reads(&node.expr);
        for arm in &node.arms {
            self.bind(&arm.pat, &node.expr);
            self.branch(
                place(&node.expr).start,
                place(&arm.body),
                is_leaving(&arm.body),
                true,
                &asks,
            );
        }
        visit::visit_expr_match(self, node);
    }

    fn visit_expr_assign(&mut self, node: &syn::ExprAssign) {
        visit::visit_expr_assign(self, node);
        if let Some(name) = key(&node.left) {
            let is_own = reads(&node.right).contains(&name);
            self.give(
                name,
                &node.right,
                if is_own { How::Changes } else { How::Is },
            );
        }
    }

    fn visit_expr_binary(&mut self, node: &ExprBinary) {
        visit::visit_expr_binary(self, node);
        if matches!(node.op, BinOp::AddAssign(_) | BinOp::SubAssign(_))
            && let Some(name) = key(&node.left)
        {
            self.give(name, &node.right, How::Sums);
        }
    }

    fn visit_expr_return(&mut self, node: &syn::ExprReturn) {
        self.returned.extend(node.expr.as_deref().cloned());
        visit::visit_expr_return(self, node);
    }

    fn visit_expr_path(&mut self, node: &syn::ExprPath) {
        let last = node.path.segments.last().map(|last| last.ident.to_string());
        #[rustfmt::skip]
        const STRICT: &[&str] = &["Serializable", "RepeatableRead", "Immediate", "Exclusive"];
        self.is_strict |= last.is_some_and(|last| STRICT.contains(&last.as_str()));
    }

    // `scope::functions` gives each function that stands in another.
    fn visit_item_fn(&mut self, _: &ItemFn) {}
    fn visit_item_impl(&mut self, _: &ItemImpl) {}
    fn visit_item_mod(&mut self, _: &ItemMod) {}
}

impl Names<'_> {
    /// Notes what a chain does to the names in it.
    fn note(&mut self, chain: &Chain) {
        let owner = key(&chain.root);
        for method in &chain.methods {
            let how = match method.name.as_str() {
                "push" | "push_str" | "push_bind" => How::Pushes,
                "extend" | "push_values" | "push_tuples" | "separated" | "insert_str" => {
                    How::Changes
                }
                _ => continue,
            };
            if let (Some(name), Some(value)) = (&owner, method.given.first()) {
                self.give(name.clone(), value, how);
            }
        }
        for (name, given, before) in chain.calls() {
            for one in &given {
                // `add_filters(&mut query)`
                if matches!(one, Expr::Reference(one) if one.mutability.is_some())
                    && let Some(changed) = key(one)
                {
                    self.give(changed, one, How::Changes);
                }
                if let Expr::Closure(closure) = one
                    && let Some(parameter) = closure.inputs.first().and_then(pattern_name)
                {
                    self.callbacks.push(Callback {
                        name: name.clone(),
                        given: given.clone(),
                        owner: before
                            .as_ref()
                            .filter(|one| one.methods.is_empty())
                            .map(|one| one.root.clone()),
                        parameter,
                        body: place(&closure.body),
                    });
                }
                if ["spawn", "spawn_local", "spawn_blocking"].contains(&name.as_str()) {
                    self.tasks.push(place(one));
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------------------------------------

/// Whether a file sets a database up: a migration, or a program that seeds it.
fn is_setup(path: &str) -> bool {
    #[rustfmt::skip]
    const SETUP: &[&str] = &["migration", "migrations", "migrate", "migrator", "setup", "schema_setup", "bootstrap", "seed", "seeds"];
    // Inside a longer name of a folder these still say it, and "setup" doesn't: `db_migrations`, `account_setup`.
    const IN_A_NAME: &[&str] = &["migration", "migrations", "migrator", "seed", "seeds"];
    let path = Path::new(path);
    let folders = path.parent().into_iter().flat_map(Path::components);
    let folders = folders.flat_map(|one| {
        let name = one.as_os_str().to_string_lossy().into_owned();
        let mut parts = words(&name);
        parts.retain(|word| IN_A_NAME.contains(&word.as_str()));
        parts.push(name);
        parts
    });
    let stem = path.file_stem().map(|stem| words(&stem.to_string_lossy()));
    folders
        .chain(stem.into_iter().flatten())
        .any(|one| SETUP.contains(&one.as_str()))
}

/// Whether a file has one of these words, in capitals or not. Most files have none, and are left out early.
fn mentions(source: &Source, listed: &[&str]) -> bool {
    let text = source.text.to_uppercase();
    !source.is_test && listed.iter().any(|one| text.contains(one))
}

/// Reports each query in a file that a rule calls wrong.
fn wrong_texts(
    module: &Module,
    all: &[Names<'_>],
    is_wrong: fn(&[Token]) -> bool,
    message: &str,
) -> Vec<Report> {
    let mut found = Vec::new();
    let mut check = |text: &Text| {
        if statements(&text.text).iter().any(|tokens| is_wrong(tokens)) {
            found.push(Report::at(text.span, message));
        }
    };
    for names in all {
        names
            .queries()
            .iter()
            .flat_map(|one| &one.texts)
            .for_each(&mut check);
        names.loose_texts().iter().for_each(&mut check);
    }
    for value in module.constants.values() {
        if let Some(text) = literal(value).filter(starts_as_query) {
            check(&text);
        }
    }
    found
}

/// The text of a constant.
fn literal(node: &Expr) -> Option<Text> {
    let text = literal_text(inner(node))?;
    Some(Text {
        text,
        span: inner(node).span(),
        holes: Vec::new(),
    })
}

fn select_columns(source: &Source) -> Vec<Report> {
    if !source.text.contains('*')
        || !mentions(source, &["SELECT", "RETURNING"])
        || is_setup(&source.path)
    {
        return Vec::new();
    }
    let (functions, module) = (functions(&source.file), Module::new(source));
    wrong_texts(
        &module,
        &all_names(&functions, &module),
        reads_every_column,
        "this reads every column, also the ones that someone adds later, such as a password hash: \
         name the columns that the code uses",
    )
}

const WRITE: &str = "this write changes every row when it has no WHERE: say which rows, or write WHERE true when it \
                     means all of them";

fn write_needs_where(source: &Source) -> Vec<Report> {
    if !mentions(source, &["DELETE", "UPDATE"]) || is_setup(&source.path) {
        return Vec::new();
    }
    let (functions, module) = (functions(&source.file), Module::new(source));
    let mut all = all_names(&functions, &module);
    all.retain(|names| !names.means_every_row());
    let mut found = wrong_texts(&module, &all, changes_every_row, WRITE);
    let refills: Vec<Report> = all.iter().flat_map(|names| names.refills(WRITE)).collect();
    found.retain(|report| !refills.contains(report));
    let has_dsl = |name: &str| {
        source.text.contains("dsl::*")
            || source
                .imports
                .get(name)
                .is_some_and(|path| path.contains("dsl::"))
    };
    for names in &all {
        let runs = names.chains.iter().filter(|chain| {
            chain
                .methods
                .iter()
                .any(|one| EXECUTES.contains(&one.name.as_str()) && !one.given.is_empty())
        });
        let writes = runs.filter_map(|chain| names.bare_write(chain, &has_dsl));
        found.extend(writes.map(|span| Report::at(span, WRITE)));
    }
    found
}

impl Names<'_> {
    /// Whether a function has every row in its name, and gets nothing that says which: `delete_all(pool)`.
    fn means_every_row(&self) -> bool {
        const WHOLE_TABLE: &[&str] = &["all", "truncate", "purge", "wipe", "rebuild"];
        words(&self.function.name)
            .iter()
            .any(|word| WHOLE_TABLE.contains(&word.as_str()))
            && self
                .parameters
                .iter()
                .all(|(name, kind)| kind.or_else(|| named_kind(name)).is_some())
    }

    /// What would be reported for each DELETE of a table that the same transaction then fills again.
    ///
    /// The new rows come one after another from a loop, or all at once from `push_values`. When they get a parameter
    /// that is no list, such as the ID of one user, that is what the DELETE should have asked for.
    fn refills(&self, message: &str) -> Vec<Report> {
        let queries = self.queries();
        let is_in_transaction = |query: &Query| {
            query
                .runs_on
                .as_ref()
                .is_some_and(|chain| self.kind(chain) == Some(Kind::Transaction))
        };
        let inputs = self.function.signature.inputs.iter();
        let single: HashSet<String> = inputs
            .filter_map(|input| match input {
                FnArg::Typed(input) => Some(single_names(&input.pat, &input.ty)),
                FnArg::Receiver(_) => None,
            })
            .flatten()
            .collect();
        let mut loops = Loops::default();
        loops.visit_block(self.function.body);
        let is_free = |value: &Expr| !self.is_of_one(value, &single, &loops.lists, &mut Vec::new());
        // Each text that fills a table, and where the filling starts.
        let mut fills: Vec<(Text, Range<usize>)> = Vec::new();
        for query in &queries {
            let place = query.span.byte_range();
            if is_in_transaction(query) && query.values.iter().all(is_free) {
                let around = loops
                    .whole
                    .iter()
                    .filter(|one| one.start <= place.start && place.end <= one.end);
                fills
                    .extend(around.flat_map(|one| {
                        query.texts.iter().map(|text| (text.clone(), one.clone()))
                    }));
            }
        }
        for chain in &self.chains {
            let given = chain.methods.iter().find(|one| one.name == "push_values");
            if given.is_some_and(|one| one.given.first().is_some_and(is_free)) {
                let texts = self.texts(&chain.root).into_iter();
                fills.extend(texts.map(|text| (text, place(&chain.root))));
            }
        }
        let filled: Vec<(String, usize)> = fills
            .iter()
            .flat_map(|(text, place)| {
                let tables = statements(&text.text).into_iter();
                tables
                    .filter_map(|tokens| inserts_into(&tokens))
                    .map(|table| (table, place.start))
            })
            .collect();
        let empties = |tokens: &Vec<Token>, end: usize| {
            let writes = writes(tokens);
            !writes.is_empty()
                && writes.iter().all(|write| {
                    !write.is_update
                        && filled
                            .iter()
                            .any(|(table, start)| table == write.table && end <= *start)
                })
        };
        queries
            .iter()
            .filter(|query| is_in_transaction(query))
            .flat_map(|query| {
                let end = query.span.byte_range().end;
                query.texts.iter().filter(move |text| {
                    statements(&text.text)
                        .iter()
                        .all(|tokens| empties(tokens, end))
                })
            })
            .map(|text| Report::at(text.span, message))
            .collect()
    }

    /// Whether a value comes from a parameter that is no list, also through variables: `let user_id = user.id;`.
    /// What a loop gives is one of its list.
    fn is_of_one(
        &self,
        value: &Expr,
        single: &HashSet<String>,
        lists: &[Range<usize>],
        seen: &mut Vec<Range<usize>>,
    ) -> bool {
        let used = place(value);
        if seen.contains(&used) {
            return false;
        }
        seen.push(used.clone());
        reads(value).iter().any(|name| {
            let given = self.reach(name, &used);
            let is_parameter = !given.iter().any(|one| one.how == How::Is);
            is_parameter && single.contains(name)
                || given.iter().any(|one| {
                    !lists.contains(&one.place) && self.is_of_one(&one.value, single, lists, seen)
                })
        })
    }

    /// The `User::delete_many()` or `diesel::delete(users::table)` of a chain with no filter, or with one that can be
    /// left out.
    fn bare_write(&self, chain: &Chain, has_dsl: &dyn Fn(&str) -> bool) -> Option<Span> {
        if self.has_filter(chain) {
            return None;
        }
        if let Some((path, given)) = chain.function() {
            let last = path.last()?.as_str();
            let is_table = matches!(
                given.first().map(inner),
                Some(Expr::Path(path)) if path.path.segments.last().is_some_and(|one| one.ident == "table")
                    // `use schema::users::dsl::*;`, and no name that this function gives to something else
                    || path.path.get_ident().map(name_of).is_some_and(|name| has_dsl(&name) && !self.is_own(&name))
            );
            let is_bare = match last {
                "delete_many" | "update_many" => given.is_empty(),
                "delete" | "update" => given.len() == 1 && is_table,
                _ => false,
            };
            return is_bare.then(|| chain.root.span());
        }
        let name = key(&chain.root)?;
        let used = place(&chain.root);
        let mut found = None;
        for given in self.reach(&name, &used) {
            let value = Chain::new(&given.value);
            if given.how == How::Is {
                // A value that names itself is one that changes.
                found = found.or_else(|| self.bare_write(&value, has_dsl));
            } else if self.has_filter(&value) && self.always(given, &name, &used) {
                return None;
            }
        }
        found
    }

    /// Whether a name is a parameter or a variable of this function.
    fn is_own(&self, name: &str) -> bool {
        struct Own<'n>(&'n str, bool);
        impl Visit<'_> for Own<'_> {
            fn visit_pat_ident(&mut self, node: &PatIdent) {
                self.1 |= node.ident == self.0;
                visit::visit_pat_ident(self, node);
            }
        }
        let mut own = Own(name, self.parameters.contains_key(name));
        own.visit_block(self.function.body);
        own.1
    }

    fn has_filter(&self, chain: &Chain) -> bool {
        chain.methods.iter().any(|one| {
            ["filter", "find", "belongs_to"].contains(&one.name.as_str())
                && one
                    .given
                    .first()
                    .is_some_and(|filter| !self.can_be_empty(filter))
        })
    }

    /// Whether a condition of SeaORM can have nothing in it: `Condition::all()`, which only one branch fills.
    fn can_be_empty(&self, node: &Expr) -> bool {
        let chain = Chain::new(node);
        if let Some((path, _)) = chain.function() {
            let is_condition = path.len() > 1 && path[path.len() - 2] == "Condition";
            return is_condition && !chain.methods.iter().any(|one| one.name == "add");
        }
        let (Some(name), true) = (key(node), chain.methods.is_empty()) else {
            return false;
        };
        let held = self.reach(&name, &place(node));
        !self.guards.contains(&name)
            && held
                .iter()
                .any(|one| one.how == How::Is && self.can_be_empty(&one.value))
            && !held.iter().any(|one| {
                let is_added = one.how != How::Is
                    && Chain::new(&one.value)
                        .methods
                        .iter()
                        .all(|one| one.name != "add_option");
                is_added && self.always(one, &name, &place(node))
            })
    }
}

/// The table that an INSERT fills.
fn inserts_into(tokens: &[Token]) -> Option<String> {
    let into = tokens.iter().position(|token| token.is_word(&["INTO"]))?;
    if !tokens[..into]
        .iter()
        .any(|token| token.is_word(&["INSERT", "REPLACE"]))
    {
        return None;
    }
    let mut table = into + 1;
    while at(tokens, table + 1).is_sign(&["."]) {
        table += 2;
    }
    let table = at(tokens, table);
    matches!(table.sort, Sort::Word | Sort::Name).then(|| table.text.clone())
}

/// The names that a parameter gives to one value, and not to a list or to a connection: the `user_id` of
/// `Json((user_id, names)): Json<(i64, Vec<String>)>`.
fn single_names(pattern: &Pat, kind: &Type) -> Vec<String> {
    match (pattern, kind) {
        (Pat::Reference(pattern), Type::Reference(kind)) => {
            return single_names(&pattern.pat, &kind.elem);
        }
        (Pat::Tuple(pattern), Type::Tuple(kind)) if pattern.elems.len() == kind.elems.len() => {
            let parts = pattern.elems.iter().zip(&kind.elems);
            return parts
                .flat_map(|(pattern, kind)| single_names(pattern, kind))
                .collect();
        }
        (Pat::TupleStruct(pattern), Type::Path(kind)) if pattern.elems.len() == 1 => {
            if let Some(last) = kind.path.segments.last()
                && let syn::PathArguments::AngleBracketed(given) = &last.arguments
                && let Some(syn::GenericArgument::Type(kind)) = given.args.first()
                && given.args.len() == 1
            {
                return single_names(&pattern.elems[0], kind);
            }
        }
        _ => {}
    }
    if is_list(kind) || type_kind(kind).is_some() {
        return Vec::new();
    }
    let mut names = pattern_names(pattern);
    names.retain(|name| named_kind(name).is_none());
    names
}

/// Whether a type holds many values: `Vec<Tag>`, `&[Tag]` or `impl Iterator<Item = Tag>`.
fn is_list(node: &Type) -> bool {
    struct Lists(bool);
    impl Visit<'_> for Lists {
        fn visit_path_segment(&mut self, node: &syn::PathSegment) {
            #[rustfmt::skip]
            const LISTS: &[&str] = &[
                "Vec", "VecDeque", "HashMap", "HashSet", "BTreeMap", "BTreeSet", "IndexMap", "Iterator", "IntoIterator",
                "Stream",
            ];
            self.0 |= LISTS.contains(&name_of(&node.ident).as_str());
            visit::visit_path_segment(self, node);
        }

        fn visit_type_slice(&mut self, _: &syn::TypeSlice) {
            self.0 = true;
        }
    }
    let mut lists = Lists(false);
    lists.visit_type(node);
    lists.0
}

/// Where each loop of a function starts and ends.
#[derive(Default)]
struct Loops {
    whole: Vec<Range<usize>>,
    /// The `names` of each `for name in names`.
    lists: Vec<Range<usize>>,
}

impl Visit<'_> for Loops {
    fn visit_expr(&mut self, node: &Expr) {
        if matches!(node, Expr::ForLoop(_) | Expr::While(_) | Expr::Loop(_)) {
            self.whole.push(place(node));
        }
        if let Expr::ForLoop(node) = node {
            self.lists.push(place(&node.expr));
        }
        visit::visit_expr(self, node);
    }
}

fn pooled_session(source: &Source) -> Vec<Report> {
    #[rustfmt::skip]
    let hints = ["SET", "ADVISORY", "LISTEN", "DISCARD", "DEALLOCATE", "PREPARE", "CREATE TEMP"];
    // In DuckDB most settings are those of the whole database.
    if !mentions(source, &hints) || is_setup(&source.path) || source.text.contains("duckdb") {
        return Vec::new();
    }
    let (functions, module) = (functions(&source.file), Module::new(source));
    let mut found = Vec::new();
    for names in all_names(&functions, &module) {
        let queries = names.queries();
        // A connection that is closed takes its state with it.
        let ends = ["detach", "close", "close_hard", "close_on_drop", "leak"];
        let is_undone = queries
            .iter()
            .flat_map(Query::statements)
            .any(|tokens| gives_back(&tokens))
            || names.chains.iter().any(|chain| {
                chain
                    .methods
                    .iter()
                    .any(|one| ends.contains(&one.name.as_str()))
            });
        for query in &queries {
            let state = query
                .statements()
                .iter()
                .find_map(|tokens| session_state(tokens));
            let (Some(state), Some(runs_on)) = (state, &query.runs_on) else {
                continue;
            };
            let is_wrong = match names.kind(runs_on) {
                None | Some(Kind::Connection) => false,
                Some(Kind::Borrowed) => {
                    !is_undone && matches!(state, State::Set | State::SetConfig | State::Lock)
                }
                Some(_) => true,
            };
            if is_wrong {
                let (what, instead) = state.says();
                found.push(Report::at(
                    query.span,
                    format!(
                        "this {what} belongs to the connection, which goes back to the pool, and the next one to use \
                         it gets it: {instead}"
                    ),
                ));
            }
        }
    }
    found
}

// ---------------------------------------------------------------------------------------------------------
// stale-write
// ---------------------------------------------------------------------------------------------------------

fn stale_write(source: &Source) -> Vec<Report> {
    const MESSAGE: &str = "this was read before the write, so of two requests at once one change is lost: let the \
                           database count, SET balance = balance - ..., or read the row with FOR UPDATE in the same \
                           transaction";
    if !mentions(source, &["UPDATE"]) {
        return Vec::new();
    }
    let (functions, module) = (functions(&source.file), Module::new(source));
    let mut found = Vec::new();
    for names in all_names(&functions, &module) {
        let stale = Stale {
            queries: names.queries(),
            names,
        };
        let written = stale.queries.iter().flat_map(written);
        let old: Vec<Expr> = written
            .filter(|(value, column)| stale.counts_on(value, column, &mut Vec::new()))
            .map(|(value, _)| value)
            .collect();
        if !old.is_empty() && !stale.is_locked() {
            found.extend(old.iter().map(|value| Report::at(value.span(), MESSAGE)));
        }
    }
    found
}

/// Each value that an UPDATE writes as it is, with its column.
fn written(query: &Query) -> Vec<(Expr, String)> {
    let mut found = Vec::new();
    for text in &query.texts {
        for tokens in statements(&text.text) {
            let value = |token: &Token| match token.sort {
                Sort::Hole => text.holes.get(token.hole).cloned(),
                _ if token.text == "?" => {
                    let mut order = tokens.iter().filter(|one| one.text == "?");
                    let index = order.position(|one| std::ptr::eq(one, token))?;
                    query.values.get(index).cloned()
                }
                _ => {
                    let number: usize = token.text.strip_prefix(['$', '?', ':'])?.parse().ok()?;
                    query.values.get(number.checked_sub(1)?).cloned()
                }
            };
            for write in writes(&tokens).iter().filter(|write| write.is_update) {
                for (token, column) in set_values(write) {
                    found.extend(value(token).map(|value| (value, column.to_lowercase())));
                }
            }
        }
    }
    found
}

/// The values that an UPDATE sets, where nothing in the statement asks whether the row is still the same.
fn set_values<'t>(write: &Write<'t>) -> Vec<(&'t Token, &'t str)> {
    let rest = write.rest;
    let split = rest
        .iter()
        .position(|token| token.depth == write.depth && token.is_word(&["WHERE"]))
        .unwrap_or(rest.len());
    let asked = |signs: &[&str]| -> HashSet<&str> {
        (split..rest.len())
            .filter(|&i| rest[i].is_name() && at(rest, i + 1).is_sign(signs))
            .map(|i| rest[i].text.as_str())
            .collect()
    };
    // `version`, or whether this worker still holds the row.
    let is_same_row = |name: &&str| {
        name.contains("VERSION")
            || ["REVISION", "UPDATED_AT", "LOCKED_BY"].contains(name)
            || name.starts_with("CLAIMED")
            || name.starts_with("LEASE")
    };
    if asked(&["=", "<", ">", "<=", ">="]).iter().any(is_same_row) {
        return Vec::new();
    }
    let compared = asked(&["="]);
    let mut found = Vec::new();
    let sets =
        rest[1..split.max(1)].split(|token| token.depth == write.depth && token.is_sign(&[","]));
    for set in sets {
        let Some(equals) = set.iter().position(|token| token.is_sign(&["="])) else {
            continue;
        };
        let column = before(set, equals).text.as_str();
        let is_version = ["VERSION", "REVISION", "LOCK_VERSION", "LOCKVERSION"]
            .iter()
            .any(|name| column.starts_with(name));
        // `balance = balance - $1` counts on what is there by then.
        let is_counted = set[equals..].iter().any(|token| token.text == column);
        if !is_version && !is_counted && !compared.contains(column) {
            let values = set[equals..].iter().filter(|token| token.is_part());
            found.extend(values.map(|token| (token, column)));
        }
    }
    found
}

/// They give the same number back, in another form.
#[rustfmt::skip]
const PASSES: &[&str] = &[
    "unwrap", "expect", "unwrap_or", "unwrap_or_default", "unwrap_or_else", "ok_or", "ok_or_else", "into", "try_into",
    "clone", "to_owned", "abs", "round", "max", "min", "clamp", "context", "with_context", "map_err",
];

/// Looks for a number that was read, in what a function writes.
struct Stale<'a> {
    names: Names<'a>,
    queries: Vec<Query>,
}

impl Stale<'_> {
    fn is_locked(&self) -> bool {
        // On a pool each query is a transaction of its own, and its lock ends with it.
        let is_kept = |query: &&Query| {
            let runs_on = query.runs_on.as_ref();
            runs_on.is_none_or(|chain| self.names.kind(chain) != Some(Kind::Pool))
        };
        let locking = self
            .queries
            .iter()
            .filter(is_kept)
            .flat_map(Query::statements);
        let is_lock = |name: &str| {
            let words = words(name);
            words[0] == "lock"
                || words.last().is_some_and(|last| last == "lock")
                || words.ends_with(&["for".to_owned(), "update".to_owned()])
        };
        self.names.is_strict
            || locking.into_iter().any(|tokens| locks(&tokens))
            || self
                .names
                .chains
                .iter()
                .any(|chain| chain.calls().iter().any(|(name, ..)| is_lock(name)))
    }

    /// Whether a value is what was read with something added or taken away: `balance - amount`.
    fn counts_on(&self, node: &Expr, column: &str, seen: &mut Vec<Range<usize>>) -> bool {
        let node = inner(node);
        match node {
            Expr::Binary(one) if matches!(one.op, BinOp::Add(_) | BinOp::Sub(_)) => {
                self.sums(&one.left, &one.right, column, seen)
            }
            Expr::Cast(one) => self.counts_on(&one.expr, column, seen),
            Expr::If(_) | Expr::Match(_) | Expr::Block(_) => branches(node)
                .into_iter()
                .any(|one| self.counts_on(one, column, seen)),
            Expr::MethodCall(one) => {
                let name = name_of(&one.method);
                let first = one.args.first();
                let is_sum = ["add", "sub"].iter().any(|sum| {
                    ["checked_", "saturating_", "wrapping_"]
                        .iter()
                        .any(|how| name == format!("{how}{sum}"))
                });
                if is_sum {
                    return first
                        .is_some_and(|other| self.sums(&one.receiver, other, column, seen));
                }
                PASSES.contains(&name.as_str())
                    && (self.counts_on(&one.receiver, column, seen)
                        || first.is_some_and(|other| self.counts_on(other, column, seen)))
            }
            Expr::Call(one) => {
                let function = Chain::new(node).function();
                let is_number = function.is_some_and(|(path, _)| {
                    path.last().is_some_and(|name| {
                        ["max", "min", "from", "Some", "try_from"].contains(&name.as_str())
                    })
                });
                is_number && one.args.iter().any(|one| self.counts_on(one, column, seen))
            }
            Expr::Path(_) | Expr::Field(_) => {
                let Some(name) = key(node) else { return false };
                self.names
                    .reach(&name, &place(node))
                    .into_iter()
                    .any(|given| {
                        if seen.contains(&given.place) {
                            return false;
                        }
                        seen.push(given.place.clone());
                        let is_old = if given.how == How::Sums {
                            // `balance -= amount`
                            !is_no_number(&given.value) && self.is_read(node, column)
                        } else {
                            self.counts_on(&given.value, column, seen)
                        };
                        seen.pop();
                        is_old
                    })
            }
            _ => false,
        }
    }

    fn sums(&self, left: &Expr, right: &Expr, column: &str, seen: &mut Vec<Range<usize>>) -> bool {
        !is_no_number(left)
            && !is_no_number(right)
            && [left, right]
                .into_iter()
                .any(|one| self.is_read(one, column) || self.counts_on(one, column, seen))
    }

    /// Whether this is the column of a row that a query read: `row.balance`, or `balance`.
    fn is_read(&self, node: &Expr, column: &str) -> bool {
        let node = inner(node);
        match node {
            Expr::Cast(one) => self.is_read(&one.expr, column),
            Expr::Field(one) => match &one.member {
                Member::Named(name) => {
                    name == column && self.is_row(&one.base, None, &mut Vec::new())
                }
                // `row.0`
                Member::Unnamed(_) => self.is_row(&one.base, Some(column), &mut Vec::new()),
            },
            Expr::Call(one) => one.args.len() == 1 && self.is_read(&one.args[0], column),
            Expr::MethodCall(one) => {
                let name = name_of(&one.method);
                if PASSES.contains(&name.as_str()) {
                    return self.is_read(&one.receiver, column);
                }
                // `row.get("balance")`, and `row.get(0)`
                let asked = one.args.first().and_then(literal_text);
                if ["get", "try_get"].contains(&name.as_str()) {
                    return asked.as_deref().is_none_or(|asked| asked == column)
                        && self.is_row(
                            &one.receiver,
                            asked.is_none().then_some(column),
                            &mut Vec::new(),
                        );
                }
                self.is_row(node, Some(column), &mut Vec::new())
            }
            Expr::Path(_) => {
                let Some(name) = key(node) else { return false };
                self.names
                    .reach(&name, &place(node))
                    .into_iter()
                    .any(|given| {
                        // `let balance = row.balance;`
                        let is_name = matches!(inner(&given.value), Expr::Path(_));
                        given.how == How::Is && !is_name && self.is_read(&given.value, column)
                            || self.is_row(&given.value, Some(column), &mut Vec::new())
                    })
            }
            _ => self.is_row(node, Some(column), &mut Vec::new()),
        }
    }

    /// Whether this comes from a query that reads the column, or that reads anything for no column.
    fn is_row(&self, node: &Expr, column: Option<&str>, seen: &mut Vec<Range<usize>>) -> bool {
        let node = match inner(node) {
            Expr::Index(one) => inner(&one.expr),
            node => node,
        };
        let here = place(node);
        let mut texts = self
            .queries
            .iter()
            .filter(|one| one.span.byte_range() == here)
            .flat_map(|one| &one.texts)
            .peekable();
        if texts.peek().is_some() {
            return texts.any(|one| selects(&one.text, column));
        }
        let chain = Chain::new(node);
        let Some(name) = key(&chain.root) else {
            return false;
        };
        self.names
            .reach(&name, &place(&chain.root))
            .into_iter()
            .any(|given| {
                if seen.contains(&given.place) {
                    return false;
                }
                seen.push(given.place.clone());
                let is_row = self.is_row(&given.value, column, seen);
                seen.pop();
                is_row
            })
    }
}

/// A text grows with + too, and a time that moves on is no count.
fn is_no_number(node: &Expr) -> bool {
    match inner(node) {
        Expr::Lit(one) => matches!(one.lit, Lit::Str(_)),
        Expr::Macro(_) => true,
        Expr::Binary(one) => is_no_number(&one.left) || is_no_number(&one.right),
        Expr::Call(_) => Chain::new(node).function().is_some_and(|(path, _)| {
            path.iter()
                .any(|one| ["Duration", "TimeDelta", "Days", "Months"].contains(&one.as_str()))
        }),
        _ => false,
    }
}

// ---------------------------------------------------------------------------------------------------------
// transaction-handle
// ---------------------------------------------------------------------------------------------------------

fn transaction_handle(source: &Source) -> Vec<Report> {
    if !mentions(source, &["TRANSACTION", "BEGIN", "TX", "TRX"]) {
        return Vec::new();
    }
    let (functions, module) = (functions(&source.file), Module::new(source));
    let mut found = Vec::new();
    for names in all_names(&functions, &module) {
        let mut opened: Vec<Transaction<'_>> = names.opened();
        opened.extend(
            names
                .callbacks
                .iter()
                .filter_map(|one| names.in_callback(one)),
        );
        opened.extend(names.in_parameter());
        for one in opened {
            found.extend(one.outside().into_iter().map(|(span, name)| {
                let message = format!(
                    "{name} runs outside the transaction, so a rollback doesn't undo it, and it can wait forever for a \
                     second connection: use {}",
                    one.handle
                );
                Report::at(span, message)
            }));
        }
    }
    found
}

/// The code that runs in a transaction.
struct Transaction<'n> {
    names: &'n Names<'n>,
    handle: String,
    /// The handle that it was opened on, when that one stays outside: the `pool` of `pool.begin()`.
    outer: Option<String>,
    /// The handle that it was opened on, when it runs on that: the `conn` of `conn.transaction()`.
    inside: Option<String>,
    place: Range<usize>,
    /// What comes after the commit.
    after: Vec<Range<usize>>,
}

fn is_tx(name: &str) -> bool {
    named_kind(name) == Some(Kind::Transaction)
}

impl Names<'_> {
    /// Notes which side the handle is on that a transaction is opened on.
    fn opened_on<'n>(
        &'n self,
        owner: Option<&Expr>,
        handle: String,
        place: Range<usize>,
    ) -> Transaction<'n> {
        let name = owner
            .and_then(key)
            .filter(|name| name != "self" && *name != handle);
        let kind = owner.and_then(|owner| self.kind(&Chain::new(owner)));
        let is_inside = matches!(
            kind,
            Some(Kind::Connection | Kind::Borrowed | Kind::Transaction)
        );
        // Something else can have a `begin()` too.
        let is_known = kind.is_some() || self.ends(&handle);
        Transaction {
            names: self,
            handle,
            outer: name.clone().filter(|_| !is_inside && is_known),
            inside: name.filter(|_| is_inside),
            place,
            after: Vec::new(),
        }
    }

    /// Whether the function commits a handle, or rolls it back.
    fn ends(&self, handle: &str) -> bool {
        self.chains.iter().any(|chain| is_end(chain, handle))
    }

    /// Whether a query runs on a name: `execute(&mut *tx)` or `tx.execute("...")`.
    fn runs_on(&self, handle: &str) -> bool {
        self.chains.iter().any(|chain| {
            let is_owner = key(&chain.root).is_some_and(|name| name == handle);
            chain.methods.iter().any(|one| {
                let is_given = one
                    .given
                    .iter()
                    .any(|one| key(one).is_some_and(|name| name == handle));
                EXECUTES.contains(&one.name.as_str()) && is_given
                    || is_owner && RUNS.contains(&one.name.as_str())
            })
        })
    }

    /// `let mut tx = pool.begin().await?;`, up to its commit.
    fn opened(&self) -> Vec<Transaction<'_>> {
        let mut found = Vec::new();
        for (handle, given) in self
            .given
            .iter()
            .flat_map(|(name, all)| all.iter().map(move |one| (name, one)))
        {
            if given.how != How::Is {
                continue;
            }
            let calls = Chain::new(&given.value).calls();
            let Some((name, args, owner)) = calls.into_iter().find(|(name, ..)| opens(name)) else {
                continue;
            };
            // Of `let (conn, deadline) = begin_tx(db)` only one is a handle.
            let is_ours = is_tx(handle)
                || self.ends(handle)
                || name.starts_with("begin") && self.runs_on(handle);
            // `client.transaction(hash)` of a block chain
            let is_other = name == "transaction"
                && !args.is_empty()
                && !self.ends(handle)
                && owner.as_ref().is_none_or(|one| self.kind(one).is_none());
            if !is_ours || is_other {
                continue;
            }
            let owner = match owner {
                Some(chain) if chain.methods.is_empty() => Some(chain.root),
                Some(_) => None,
                None => args.first().cloned(),
            };
            let around = self
                .blocks
                .iter()
                .filter(|one| one.start <= given.place.start && given.place.end <= one.end);
            let end = around.map(|one| one.end).min().unwrap_or(given.place.end);
            let mut one = self.opened_on(owner.as_ref(), handle.clone(), given.place.end..end);
            one.after = self.after(&one);
            found.push(one);
        }
        found
    }

    /// What comes after the transaction is committed, dropped or given away.
    fn after(&self, transaction: &Transaction<'_>) -> Vec<Range<usize>> {
        let handle = &transaction.handle;
        let is_moved =
            |one: &Expr| matches!(one, Expr::Path(_)) && key(one).as_ref() == Some(handle);
        let ends = self.chains.iter().filter(|chain| {
            let is_given = match &chain.root {
                // `settled!(tx, result)`, but not `println!("{:?}", tx)`
                Expr::Macro(one) if macros::format(&one.mac).is_none() => {
                    macros::expressions(&one.mac).iter().any(is_moved)
                }
                _ => {
                    let mut calls = chain.calls().into_iter();
                    calls.any(|(_, given, _)| given.iter().any(is_moved))
                }
            };
            transaction.has(&chain.place()) && (is_end(chain, handle) || is_given)
        });
        ends.map(|chain| {
            let start = chain.place().end;
            let around = self.branches.iter().filter(|one| {
                one.leaves
                    && one.place.start >= transaction.place.start
                    && one.place.contains(&chain.place().start)
            });
            // After a branch that leaves, the transaction goes on.
            start
                ..around
                    .map(|one| one.place.end)
                    .min()
                    .unwrap_or(transaction.place.end)
        })
        .collect()
    }

    /// `pool.transaction(|tx| ...)`, and `with_retries(pool, async |tx| ...)`.
    fn in_callback(&self, callback: &Callback) -> Option<Transaction<'_>> {
        let handle = &callback.parameter;
        if !opens(&callback.name) && !(is_tx(handle) && self.runs_on(handle)) {
            return None;
        }
        let first = callback
            .given
            .first()
            .filter(|one| !matches!(one, Expr::Closure(_)));
        let owner = callback.owner.as_ref().or(first);
        Some(self.opened_on(owner, handle.clone(), callback.body.clone()))
    }

    /// A function that gets a transaction, and runs queries on it.
    fn in_parameter(&self) -> Option<Transaction<'_>> {
        let handles = self
            .parameters
            .iter()
            .filter(|(name, kind)| **kind == Some(Kind::Transaction) && self.runs_on(name));
        let handle = handles.map(|(name, _)| name).min()?;
        let body = self.function.body.span().byte_range();
        Some(self.opened_on(None, handle.clone(), body))
    }
}

/// `tx.commit()` or `tx.rollback()`.
fn is_end(chain: &Chain, handle: &str) -> bool {
    key(&chain.root).is_some_and(|name| name == handle)
        && chain
            .methods
            .iter()
            .any(|one| ["commit", "rollback", "finish"].contains(&one.name.as_str()))
}

/// They take another connection, or open another transaction.
const TAKES: &[&str] = &[
    "acquire",
    "try_acquire",
    "begin",
    "begin_with",
    "transaction",
    "get",
    "get_conn",
];
/// They keep a handle for later, or make another name of it.
const KEEPS: &[&str] = &[
    "clone", "drop", "new", "from", "Some", "Ok", "Err", "ptr_eq",
];

impl Transaction<'_> {
    fn has(&self, place: &Range<usize>) -> bool {
        self.place.start <= place.start && place.end <= self.place.end
    }

    fn is_callback(&self) -> bool {
        self.names.parameters.contains_key(&self.handle)
    }

    /// Each handle from outside the transaction that something runs on, and its name.
    fn outside(&self) -> Vec<(Span, String)> {
        let mut found = Vec::new();
        for chain in &self.names.chains {
            let place = chain.place();
            let is_in = |all: &[Range<usize>]| {
                all.iter()
                    .any(|one| one.start <= place.start && place.end <= one.end)
            };
            if !self.has(&place) || is_in(&self.after) || is_in(&self.names.tasks) {
                continue;
            }
            let mut read = HashSet::new();
            for (name, given, owner) in chain.calls() {
                if let Some(owner) = owner.filter(|one| one.methods.is_empty()) {
                    read.extend(reads(&owner.root));
                    let is_run = RUNS.contains(&name.as_str()) || TAKES.contains(&name.as_str());
                    if is_run && let Some(outer) = self.outer_name(&owner.root) {
                        found.push((owner.root.span(), outer));
                    }
                }
                // `add_with(pool, &mut tx)` gets the transaction too, and runs on that.
                given.iter().for_each(|one| read.extend(reads(one)));
                let is_on = read.contains(&self.handle)
                    || self.inside.as_ref().is_some_and(|one| read.contains(one));
                if is_on || KEEPS.contains(&name.as_str()) {
                    continue;
                }
                for one in &given {
                    found.extend(self.outer_name(one).map(|outer| (one.span(), outer)));
                }
            }
        }
        found
    }

    /// The name of a handle from outside the transaction, and none for anything else.
    fn outer_name(&self, node: &Expr) -> Option<String> {
        let shown = key(node)?;
        let mut node = inner(node).clone();
        let mut name = shown.clone();
        // `let other = pool.clone();`
        for _ in 0..8 {
            let held = self.names.reach(&name, &place(&node));
            let Some(given) = held.last() else { break };
            let value = Chain::new(&given.value);
            let source = match value.function() {
                Some((path, given)) if path.last().is_some_and(|last| last == "clone") => {
                    given.first().cloned()
                }
                None if value.methods.iter().all(|one| one.name == "clone") => Some(value.root),
                _ => None,
            };
            let Some(source) = source.filter(|one| key(one).is_some()) else {
                // What the transaction's own code made runs on it, or is reported where it is made.
                if given.place.start >= self.place.start {
                    return None;
                }
                break;
            };
            node = inner(&source).clone();
            name = key(&node)?;
        }
        let root = name.split('.').next().unwrap_or(&name);
        if root == self.handle || self.inside.as_ref() == Some(&name) {
            return None;
        }
        if self.outer.as_ref() == Some(&name) {
            return Some(shown);
        }
        if self.is_callback() && root != "self" && self.names.parameters.contains_key(root) {
            return None;
        }
        match self.names.kind(&Chain::new(&node))? {
            Kind::Pool | Kind::Database => Some(shown),
            // A connection may be the one that the transaction runs on, unless a pool gave another for it.
            Kind::Connection | Kind::Borrowed => self.outer.is_some().then_some(shown),
            Kind::Transaction => None,
        }
    }
}

// ---------------------------------------------------------------------------------------------------------
// query-in-loop
// ---------------------------------------------------------------------------------------------------------

const QUERY_IN_LOOP: &str = "running a database query inside a loop causes N+1 round trips: \
                             batch with ANY($1)/UNNEST, QueryBuilder::push_values, or .chunks(...)";

fn is_tiny_literal_iter(expr: &Expr) -> bool {
    match inner(expr) {
        Expr::Array(arr) => arr.elems.len() <= 4,
        Expr::Range(range) => {
            let start = range.start.as_deref().and_then(small_uint).unwrap_or(0);
            let end = range.end.as_deref().and_then(small_uint);
            end.is_some_and(|e| e.saturating_sub(start) <= 4)
        }
        _ => false,
    }
}

fn small_uint(expr: &Expr) -> Option<u64> {
    match inner(expr) {
        Expr::Lit(lit) => match &lit.lit {
            Lit::Int(n) => n.base10_parse::<u64>().ok(),
            _ => None,
        },
        _ => None,
    }
}

fn is_chunked_loop(for_loop: &syn::ExprForLoop) -> bool {
    let pat_batch = pattern_names(&for_loop.pat).iter().any(|name| {
        words(name)
            .iter()
            .any(|w| matches!(w.as_str(), "chunk" | "batch"))
    });
    if pat_batch {
        return true;
    }
    let iter_chain = Chain::new(&for_loop.expr);
    iter_chain.methods.iter().any(|m| {
        matches!(
            m.name.as_str(),
            "chunks" | "chunks_exact" | "rchunks" | "rchunks_exact" | "array_chunks"
        )
    }) || key(&for_loop.expr).is_some_and(|name| {
        words(&name)
            .iter()
            .any(|w| matches!(w.as_str(), "chunks" | "batches"))
    })
}

fn has_batch_comment(lines: &[&str], loop_line_1: usize) -> bool {
    let idx = loop_line_1.saturating_sub(1);
    let start = idx.saturating_sub(2);
    lines[start..=idx.min(lines.len().saturating_sub(1))]
        .iter()
        .any(|line| {
            let lower = line.to_lowercase();
            lower.contains("//")
                && [
                    "batch",
                    "chunk",
                    "bulk",
                    "prepared",
                    "transaction",
                    "pipeline",
                ]
                .iter()
                .any(|word| lower.contains(word))
        })
}

fn is_retry_match(node: &syn::ExprMatch) -> bool {
    node.arms.iter().any(|arm| {
        let is_ok = matches!(&arm.pat, Pat::TupleStruct(p) if p.path.segments.last().is_some_and(|s| s.ident == "Ok"));
        is_ok && is_leaving(&arm.body)
    })
}

fn is_db_query_expr(expr: &Expr, names: &Names<'_>) -> bool {
    let chain = Chain::new(expr);
    // `sqlx::query(...)` / `sqlx::query_as(...)` / `sqlx::query!(...)` / `query!(...)`
    let has_made = made_query(&chain.root).is_some();
    let has_exec = chain
        .methods
        .iter()
        .any(|m| EXECUTES.contains(&m.name.as_str()));
    if has_made && has_exec {
        return true;
    }
    // `conn.execute("DELETE ...", ...)` / `tx.execute(...)` / `pool.fetch_one(...)`
    chain.methods.iter().any(|m| {
        if !RUNS.contains(&m.name.as_str()) {
            return false;
        }
        let runs_on_db = names.kind(&chain.up_to(0)).is_some();
        let has_sql = m
            .given
            .first()
            .and_then(literal)
            .is_some_and(|t| starts_as_query(&t));
        runs_on_db && has_sql
    })
}

fn uses_transaction_handle(expr: &Expr, names: &Names<'_>) -> bool {
    let chain = Chain::new(expr);
    if names.kind(&chain.up_to(0)) == Some(Kind::Transaction) {
        return true;
    }
    chain.methods.iter().any(|m| {
        EXECUTES.contains(&m.name.as_str())
            && m.given
                .first()
                .is_some_and(|arg| names.kind(&Chain::new(arg)) == Some(Kind::Transaction))
    })
}

fn expr_uses_any(expr: &Expr, wanted: &HashSet<String>) -> bool {
    fn tokens_use_any(stream: proc_macro2::TokenStream, wanted: &HashSet<String>) -> bool {
        stream.into_iter().any(|tt| match tt {
            proc_macro2::TokenTree::Ident(id) => wanted.contains(&name_of(&id)),
            proc_macro2::TokenTree::Group(g) => tokens_use_any(g.stream(), wanted),
            _ => false,
        })
    }
    !wanted.is_empty() && tokens_use_any(quote::ToTokens::to_token_stream(expr), wanted)
}

fn query_uses_loop_var(expr: &Expr, loop_vars: &HashSet<String>) -> bool {
    if loop_vars.is_empty() {
        return false;
    }
    let chain = Chain::new(expr);
    if let Expr::Macro(m) = inner(&chain.root)
        && macros::expressions(&m.mac)
            .iter()
            .skip(1)
            .any(|arg| expr_uses_any(arg, loop_vars))
    {
        return true;
    }
    chain.methods.iter().any(|m| {
        if m.name == "bind" {
            return m.given.iter().any(|arg| expr_uses_any(arg, loop_vars));
        }
        if RUNS.contains(&m.name.as_str()) {
            return m
                .given
                .iter()
                .skip(1)
                .any(|arg| expr_uses_any(arg, loop_vars));
        }
        false
    })
}

/// The databases that the code of a file names: in a type or a path, and never in a comment or a text.
struct Databases<'a> {
    imports: &'a HashMap<String, String>,
    has_sqlite: bool,
    has_server: bool,
}

impl Databases<'_> {
    /// Leaves out the SQLite of a test, which says nothing of what the program runs on.
    fn unless_test(&mut self, attrs: &[Attribute], visit: impl FnOnce(&mut Self)) {
        let had_sqlite = self.has_sqlite;
        visit(self);
        if is_for_tests(attrs) {
            self.has_sqlite = had_sqlite;
        }
    }
}

impl Visit<'_> for Databases<'_> {
    fn visit_item_mod(&mut self, node: &ItemMod) {
        self.unless_test(&node.attrs, |all| visit::visit_item_mod(all, node));
    }

    fn visit_item_fn(&mut self, node: &ItemFn) {
        self.unless_test(&node.attrs, |all| visit::visit_item_fn(all, node));
    }

    fn visit_item_impl(&mut self, node: &ItemImpl) {
        self.unless_test(&node.attrs, |all| visit::visit_item_impl(all, node));
    }

    fn visit_item_struct(&mut self, node: &syn::ItemStruct) {
        self.unless_test(&node.attrs, |all| visit::visit_item_struct(all, node));
    }

    fn visit_item_type(&mut self, node: &syn::ItemType) {
        self.unless_test(&node.attrs, |all| visit::visit_item_type(all, node));
    }

    fn visit_impl_item_fn(&mut self, node: &syn::ImplItemFn) {
        self.unless_test(&node.attrs, |all| visit::visit_impl_item_fn(all, node));
    }

    fn visit_type_path(&mut self, node: &TypePath) {
        // As a value, `Sqlite` is as often one of the kinds that an enum lists.
        self.has_sqlite |= node
            .path
            .segments
            .last()
            .is_some_and(|last| last.ident == "Sqlite");
        visit::visit_type_path(self, node);
    }

    fn visit_path(&mut self, node: &syn::Path) {
        let path = full_path(node, self.imports);
        self.has_sqlite |= path.split("::").any(|name| {
            matches!(
                name,
                "SqlitePool" | "SqliteConnection" | "SqliteTransaction" | "SqliteExecutor"
            )
        }) || path.starts_with("rusqlite::Connection")
            || path.starts_with("rusqlite::Transaction");
        self.has_server |= is_any_of_sqlx(&path);
        visit::visit_path(self, node);
    }

    fn visit_ident(&mut self, node: &syn::Ident) {
        self.has_server |= is_of_server(&name_of(node));
    }

    fn visit_token_stream(&mut self, node: &TokenStream) {
        for token in node.clone() {
            match token {
                TokenTree::Ident(name) => self.visit_ident(&name),
                TokenTree::Group(group) => self.visit_token_stream(&group.stream()),
                _ => {}
            }
        }
    }
}

/// Whether a name is that of a database on a server, or one that can be: `PgPool`, `MySql`, `tokio_postgres`, `AnyPool`.
fn is_of_server(name: &str) -> bool {
    let lower = name.to_lowercase();
    ["postgres", "mysql", "mssql"]
        .iter()
        .any(|one| lower.contains(one))
        || ["Pg", "Any"].iter().any(|start| {
            name.strip_prefix(start)
                .is_some_and(|rest| rest.starts_with(char::is_uppercase))
        })
}

/// `sqlx::Any` stands for every database, and `std::any::Any` for none.
fn is_any_of_sqlx(path: &str) -> bool {
    path.starts_with("sqlx::") && path.ends_with("::Any")
}

/// Whether the code runs on a pool or a connection of SQLite, and names no other database. SQLite runs in the program
/// itself, so a query makes no round trip.
fn is_only_sqlite(source: &Source) -> bool {
    if !source.text.contains("qlite") {
        return false;
    }
    let mut all = Databases {
        imports: &source.imports,
        has_sqlite: false,
        has_server: source.imports.values().any(|path| is_any_of_sqlx(path)),
    };
    all.visit_file(&source.file);
    all.has_sqlite && !all.has_server
}

fn query_in_loop(source: &Source) -> Vec<Report> {
    if source.is_test
        || is_setup(&source.path)
        || !source.text.contains("for ")
        || is_only_sqlite(source)
    {
        return Vec::new();
    }
    let lines: Vec<&str> = source.text.lines().collect();
    let (functions, module) = (functions(&source.file), Module::new(source));
    let mut found = Vec::new();
    for names in all_names(&functions, &module) {
        struct LoopQueries<'a> {
            names: &'a Names<'a>,
            lines: &'a [&'a str],
            loop_vars: Vec<HashSet<String>>,
            has_batch_note: bool,
            in_retry: bool,
            found: Vec<Report>,
        }
        impl LoopQueries<'_> {
            fn active_vars(&self) -> HashSet<String> {
                self.loop_vars
                    .iter()
                    .flat_map(|set| set.iter().cloned())
                    .collect()
            }
        }
        impl Visit<'_> for LoopQueries<'_> {
            fn visit_local(&mut self, node: &Local) {
                if let Some(init) = &node.init
                    && !self.loop_vars.is_empty()
                {
                    let active = self.active_vars();
                    let derived = expr_uses_any(&init.expr, &active);
                    if let Some(top) = self.loop_vars.last_mut() {
                        for name in pattern_names(&node.pat) {
                            if derived {
                                top.insert(name);
                            } else {
                                top.remove(&name);
                            }
                        }
                    }
                }
                visit::visit_local(self, node);
            }

            fn visit_expr(&mut self, node: &Expr) {
                match node {
                    Expr::ForLoop(for_loop) => {
                        if is_tiny_literal_iter(&for_loop.expr) || is_chunked_loop(for_loop) {
                            // Exempt only this outer loop's binding; nested loops inside its body are still checked.
                            self.visit_block(&for_loop.body);
                            return;
                        }
                        let bound: HashSet<String> = pattern_names(&for_loop.pat)
                            .into_iter()
                            .filter(|name| name != "_")
                            .collect();
                        let was_batch = self.has_batch_note;
                        self.loop_vars.push(bound);
                        self.has_batch_note |=
                            has_batch_comment(self.lines, for_loop.span().start().line);
                        self.visit_block(&for_loop.body);
                        self.loop_vars.pop();
                        self.has_batch_note = was_batch;
                        return;
                    }
                    Expr::Match(m) if !self.loop_vars.is_empty() && is_retry_match(m) => {
                        let was_retry = self.in_retry;
                        self.in_retry = true;
                        visit::visit_expr_match(self, m);
                        self.in_retry = was_retry;
                        return;
                    }
                    Expr::MethodCall(_) | Expr::Call(_)
                        if !self.loop_vars.is_empty() && !self.in_retry =>
                    {
                        if is_db_query_expr(node, self.names) {
                            let active = self.active_vars();
                            if query_uses_loop_var(node, &active)
                                && !(self.has_batch_note
                                    && uses_transaction_handle(node, self.names))
                            {
                                self.found.push(Report::at(node.span(), QUERY_IN_LOOP));
                            }
                            // Stop descending into this chain so we report once per query.
                            return;
                        }
                    }
                    Expr::Closure(_) => return,
                    _ => {}
                }
                visit::visit_expr(self, node);
            }

            fn visit_item_fn(&mut self, _: &ItemFn) {}
            fn visit_item_impl(&mut self, _: &ItemImpl) {}
            fn visit_item_mod(&mut self, _: &ItemMod) {}
        }
        let mut visitor = LoopQueries {
            names: &names,
            lines: &lines,
            loop_vars: Vec::new(),
            has_batch_note: false,
            in_retry: false,
            found: Vec::new(),
        };
        visitor.visit_block(names.function.body);
        found.extend(visitor.found);
    }
    found
}
