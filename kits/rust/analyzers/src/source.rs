//! Finds the files to read, and holds what the rules know of one.

use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::io::ErrorKind;
use std::ops::RangeInclusive;
use std::path::{Path, PathBuf};
use std::process::Command;

use proc_macro2::{Span, TokenStream, TokenTree};

use crate::scope;

/// What a rule says of one place. Lines and columns start at 1.
#[derive(Clone, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub struct Report {
    pub line: usize,
    pub column: usize,
    pub message: String,
}

impl Report {
    /// Reports the start of a span.
    #[must_use]
    pub fn at(span: Span, message: impl Into<String>) -> Self {
        let start = span.start();
        Self {
            line: start.line,
            column: start.column + 1,
            message: message.into(),
        }
    }
}

/// A rule: its name, which is that of its page in docs, one line for `--help`, and what it does.
pub struct Rule {
    pub name: &'static str,
    pub says: &'static str,
    pub check: fn(&Source) -> Vec<Report>,
}

/// An exception in the code: `// coding-kit: allow[rule] -- reason`.
#[derive(Debug)]
pub struct Allow {
    pub line: usize,
    pub column: usize,
    pub rule: Option<String>,
    pub has_reason: bool,
    pub covers: RangeInclusive<usize>,
}

/// A file that parses.
pub struct Source {
    pub path: String,
    /// Without the byte order mark at its start.
    pub text: String,
    pub file: syn::File,
    /// The full path of each imported name, as `scope::imports` gives it.
    pub imports: HashMap<String, String>,
    pub allows: Vec<Allow>,
    pub is_test: bool,
}

impl Source {
    /// Reads and parses a file.
    ///
    /// # Errors
    ///
    /// Says why the file can't be read, with the place when it doesn't parse.
    pub fn read(path: &str) -> Result<Self, String> {
        let bytes = fs::read(path).map_err(|error| format!("{path}: {error}"))?;
        let text = String::from_utf8(bytes).map_err(|_| format!("{path}: not UTF-8 text"))?;
        Self::parse(path, text.strip_prefix('\u{feff}').unwrap_or(&text))
    }

    /// Parses the text of a file, which has no byte order mark.
    ///
    /// # Errors
    ///
    /// Says where and why it doesn't parse.
    pub fn parse(path: &str, text: &str) -> Result<Self, String> {
        let failed = |span: Span, why: &dyn std::fmt::Display| {
            let start = span.start();
            format!("{path}:{}:{}: {why}", start.line, start.column + 1)
        };
        let code = without_shebang(text);
        let tokens: TokenStream = code
            .parse()
            .map_err(|error: proc_macro2::LexError| failed(error.span(), &error))?;
        let allows = allows(code, &tokens);
        let file: syn::File = syn::parse2(tokens).map_err(|error| failed(error.span(), &error))?;
        Ok(Self {
            path: path.to_owned(),
            text: text.to_owned(),
            imports: scope::imports(&file),
            file,
            allows,
            is_test: is_test_path(path),
        })
    }
}

/// Leaves out the words of a first line `#!/usr/bin/env ...`, and keeps its end, so each line has its number.
fn without_shebang(text: &str) -> &str {
    let is_shebang = text
        .strip_prefix("#!")
        .is_some_and(|rest| !rest.trim_start().starts_with('['));
    if is_shebang {
        text.find('\n').map_or("", |end| &text[end..])
    } else {
        text
    }
}

const ALLOW: &str = "// coding-kit: allow";

/// Reads the exceptions. One beside code covers its line, and one above covers what is below it.
fn allows(code: &str, tokens: &TokenStream) -> Vec<Allow> {
    if !code.contains(ALLOW) {
        return Vec::new();
    }
    let lines: Vec<&str> = code.split('\n').collect();
    let comments = comments(code, tokens);
    let alone: BTreeSet<usize> = comments
        .iter()
        .filter(|(line, column, _)| lines[line - 1][..*column].trim().is_empty())
        .map(|(line, ..)| *line)
        .collect();
    let mut found = Vec::new();
    for (line, column, comment) in comments {
        let Some(at) = comment.find(ALLOW) else {
            continue;
        };
        let (rule, rest) = comment[at + ALLOW.len()..]
            .strip_prefix('[')
            .and_then(|rest| rest.split_once(']'))
            .map_or((None, ""), |(rule, rest)| (Some(rule), rest));
        let covers = if alone.contains(&line) {
            // Two exceptions for one line stand on two lines above it.
            let below = (line + 1..)
                .find(|next| !alone.contains(next))
                .unwrap_or(line);
            line + 1..=below
        } else {
            line..=line
        };
        found.push(Allow {
            line,
            column: lines[line - 1][..column + at].chars().count() + 1,
            rule: rule.filter(|rule| !rule.is_empty()).map(str::to_owned),
            has_reason: rest
                .strip_prefix(" -- ")
                .is_some_and(|reason| !reason.trim().is_empty()),
            covers,
        });
    }
    found
}

/// The line, the byte in it and the text of each `//` comment. They are what stands between two tokens, so no text
/// of a string is one, and neither is a `///`, which is a token.
fn comments<'a>(code: &'a str, tokens: &TokenStream) -> Vec<(usize, usize, &'a str)> {
    let mut spans = Vec::new();
    token_spans(tokens.clone(), &mut spans);
    spans.push(code.len()..code.len());
    let mut found = Vec::new();
    let mut end = 0;
    for span in spans {
        let mut at = end;
        while at < span.start {
            let gap = &code[at..span.start];
            if gap.starts_with("//") {
                let comment = gap.lines().next().unwrap_or(gap);
                let before = &code[..at];
                let start = before.rfind('\n').map_or(0, |newline| newline + 1);
                found.push((before.matches('\n').count() + 1, at - start, comment));
                at += comment.len();
            } else if gap.starts_with("/*") {
                at += block_comment(gap);
            } else {
                at += gap.chars().next().map_or(1, char::len_utf8);
            }
        }
        end = end.max(span.end);
    }
    found
}

/// The length of the block comment that a text starts with. One can stand in another.
fn block_comment(text: &str) -> usize {
    let mut depth = 0_usize;
    let mut at = 0;
    while at < text.len() {
        let rest = &text.as_bytes()[at..];
        if rest.starts_with(b"/*") {
            depth += 1;
            at += 2;
        } else if rest.starts_with(b"*/") {
            depth -= 1;
            at += 2;
            if depth == 0 {
                return at;
            }
        } else {
            at += 1;
        }
    }
    at
}

fn token_spans(tokens: TokenStream, found: &mut Vec<std::ops::Range<usize>>) {
    for token in tokens {
        if let TokenTree::Group(group) = token {
            found.push(group.span_open().byte_range());
            token_spans(group.stream(), found);
            found.push(group.span_close().byte_range());
        } else {
            found.push(token.span().byte_range());
        }
    }
}

/// Whether a file holds tests, whose values are made up.
#[must_use]
pub fn is_test_path(path: &str) -> bool {
    let mut parts = path.rsplit('/');
    let stem = parts.next().unwrap_or(path).trim_end_matches(".rs");
    parts.any(|folder| folder == "tests" || folder == "benches")
        || stem == "test"
        || stem == "tests"
        || stem.ends_with("_test")
        || stem.ends_with("_tests")
}

/// The Rust files below a folder that git doesn't ignore, or the one file that is named.
///
/// A folder named `testdata` holds mistakes on purpose, and a root `vendor` folder (or the vendor
/// directory configured in `.cargo/config.toml`) holds third-party crates; both are read only when named.
///
/// # Errors
///
/// Says that there is no such file, or no Rust file in the folder.
pub fn files(target: &str) -> Result<Vec<String>, String> {
    let given = Path::new(target);
    let here = std::env::current_dir().map_err(|error| error.to_string())?;
    let root = given.strip_prefix(here).unwrap_or(given);
    if given.is_file() {
        return Ok(vec![shown(root)]);
    }
    if !given.is_dir() {
        return Err(format!("{target}: no such file or folder"));
    }
    let vendor_prefixes = cargo_vendor_prefixes(given);
    let names = match git_files(given)? {
        Some(names) => names,
        None => walk(given, &vendor_prefixes)?,
    };
    let found: BTreeSet<String> = names
        .iter()
        .filter(|name| {
            name.ends_with(".rs")
                && !format!("/{name}").contains("/testdata/")
                && !is_vendored(name, &vendor_prefixes)
        })
        .filter(|name| is_file(&given.join(name)))
        .map(|name| shown(&root.join(name)))
        .collect();
    if found.is_empty() {
        return Err(format!("{target}: no Rust file in it"));
    }
    Ok(found.into_iter().collect())
}

/// Vendor directory prefixes strictly inside `given`, resolved relative to the enclosing
/// project/workspace root (a directory holding `Cargo.toml`, `.git`, or `.cargo/config(.toml)`).
///
/// Scanning `src` or `./src` directly never skips `src/vendor/onboarding.rs`, and scanning
/// `vendor` directly still checks `vendor/`.
fn cargo_vendor_prefixes(given: &Path) -> Vec<String> {
    let Ok(given_canon) = fs::canonicalize(given) else {
        return Vec::new();
    };
    let Some(project_root) = find_project_root(&given_canon) else {
        return Vec::new();
    };
    let mut vendor_dirs = vec![project_root.join("vendor")];
    for rel in [".cargo/config.toml", ".cargo/config"] {
        let Ok(text) = fs::read_to_string(project_root.join(rel)) else {
            continue;
        };
        let mut in_source = false;
        for raw_line in text.lines() {
            let line = raw_line.split('#').next().unwrap_or("").trim();
            if line.starts_with('[') && line.ends_with(']') {
                let header = line[1..line.len() - 1].trim();
                in_source = header.starts_with("source.");
                continue;
            }
            if !in_source {
                continue;
            }
            if let Some((k, v)) = line.split_once('=')
                && k.trim() == "directory"
            {
                let dir = v.trim().trim_matches('"').trim_matches('\'');
                let clean = shown(Path::new(dir));
                let trimmed = clean.trim_start_matches('/').trim_end_matches('/');
                if !trimmed.is_empty() && !trimmed.starts_with("..") {
                    vendor_dirs.push(project_root.join(trimmed));
                }
            }
        }
    }
    let mut prefixes = Vec::new();
    for dir in vendor_dirs {
        if let Ok(rel) = dir.strip_prefix(&given_canon) {
            let rel_str = shown(rel);
            let trimmed = rel_str.trim_start_matches('/').trim_end_matches('/');
            if !trimmed.is_empty() {
                let prefix = format!("{trimmed}/");
                if !prefixes.contains(&prefix) {
                    prefixes.push(prefix);
                }
            }
        }
    }
    prefixes
}

fn find_project_root(start: &Path) -> Option<PathBuf> {
    let is_root = |dir: &Path| {
        dir.join("Cargo.toml").is_file()
            || dir.join(".git").exists()
            || dir.join(".cargo/config.toml").is_file()
            || dir.join(".cargo/config").is_file()
    };
    start
        .ancestors()
        .find(|dir| is_root(dir))
        .map(Path::to_path_buf)
}

fn is_vendored(rel_path: &str, vendor_prefixes: &[String]) -> bool {
    vendor_prefixes
        .iter()
        .any(|prefix| rel_path.starts_with(prefix))
}

/// Leaves out a file that git lists and that is gone. `Source::read` says why one can't be opened.
fn is_file(path: &Path) -> bool {
    fs::metadata(path).map_or_else(
        |error| error.kind() == ErrorKind::PermissionDenied,
        |found| found.is_file(),
    )
}

/// A path as it is printed, and as `--allow rule:path` names it: with slashes, and no `./` at its start.
#[must_use]
pub fn shown(path: &Path) -> String {
    let clean: PathBuf = path
        .components()
        .filter(|part| *part != std::path::Component::CurDir)
        .collect();
    clean
        .to_string_lossy()
        .replace(std::path::MAIN_SEPARATOR, "/")
}

/// What git tracks or would add below a folder, or `None` outside a repository.
fn git_files(root: &Path) -> Result<Option<Vec<String>>, String> {
    let listed = Command::new("git")
        .args([
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ])
        .current_dir(root)
        // A hook names its own repository in these, and the folder may be in another.
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("LC_ALL", "C")
        .output();
    let Some(listed) = listed.ok().filter(|done| done.status.success()) else {
        return Ok(None);
    };
    // git only warns of a folder that it can't open, and lists the others.
    let warnings = String::from_utf8_lossy(&listed.stderr);
    if let Some(closed) = warnings
        .lines()
        .find(|line| line.contains("could not open directory"))
    {
        return Err(format!("{}: {closed}", root.display()));
    }
    let names = listed.stdout.split(|byte| *byte == 0);
    names
        .filter(|name| name.ends_with(b".rs"))
        .map(|name| {
            String::from_utf8(name.to_vec()).map_err(|_| {
                format!(
                    "{}: a file has a name that is not UTF-8 text",
                    root.display()
                )
            })
        })
        .collect::<Result<_, _>>()
        .map(Some)
}

/// Every file below a folder but those of tools, which git would ignore.
fn walk(root: &Path, vendor_prefixes: &[String]) -> Result<Vec<String>, String> {
    let mut found = Vec::new();
    let mut folders = vec![PathBuf::new()];
    while let Some(folder) = folders.pop() {
        let failed = |error: std::io::Error| format!("{}: {error}", shown(&root.join(&folder)));
        for entry in fs::read_dir(root.join(&folder)).map_err(failed)? {
            let entry = entry.map_err(failed)?;
            let name = entry.file_name();
            let is_folder = entry.file_type().map_err(failed)?.is_dir();
            if !is_folder && !name.as_encoded_bytes().ends_with(b".rs") {
                continue;
            }
            let name = name
                .into_string()
                .map_err(|name| format!("{}: not UTF-8 text", name.display()))?;
            let path = folder.join(&name);
            let shown_path = shown(&path);
            if !is_folder {
                found.push(shown_path);
            } else if !name.starts_with('.')
                && name != "target"
                && name != "node_modules"
                && !is_vendored(&format!("{shown_path}/"), vendor_prefixes)
            {
                folders.push(path);
            }
        }
    }
    Ok(found)
}
