//! The command: reads the arguments, runs the rules, and answers with 0, 1 or 2.

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::io::{self, Write};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

use crate::compare;
use crate::rules;
use crate::source::{Report, Source, files, shown};

const USAGE: &str = "usage: cargo coding-kit [--allow RULE[:PATH]]... [--enable RULE]... [PATH]...\n       cargo coding-kit compare [--passing FILE] [--update-passing] [--cheat WORD]... <PORT.JSON>";
const ABOUT: &str = "
Finds mistakes in Rust that rustc and Clippy accept.

  PATH                 a file or a folder (default: .)
  --allow RULE[:PATH]  turn a rule off, or only in one file
  --enable RULE        turn on a rule that is off by default
  --help               show this text
  --version            show the version

rules:
";
const ENDING: &str = "
Folder walks skip testdata/, root vendor/, and any [source.*] directory in .cargo/config.toml (unless named).
An exception in the code goes on the line or above it: // coding-kit: allow[RULE] -- the reason
The exit code is 0 for no finding, 1 for any, and 2 when a file or the command can't be read.";

struct Options {
    targets: Vec<String>,
    /// The rules that are off: `rule`, or `rule:path`.
    allowed: BTreeSet<String>,
}

enum Request {
    Check(Options),
    Compare(Vec<OsString>),
    Help,
    Version,
}

/// Runs the command with the arguments after its own name, and gives its exit code.
///
/// # Errors
///
/// Fails when `out` or `err` can't be written to.
pub fn run(
    arguments: impl IntoIterator<Item = OsString>,
    out: &mut impl Write,
    err: &mut impl Write,
) -> io::Result<u8> {
    let options = match read_arguments(arguments) {
        Ok(Request::Check(options)) => options,
        Ok(Request::Compare(rest)) => return compare::run(rest, out, err),
        Ok(Request::Help) => {
            writeln!(out, "{USAGE}\n{ABOUT}{}{ENDING}", rule_list())?;
            return Ok(0);
        }
        Ok(Request::Version) => {
            writeln!(out, "cargo-coding-kit {}", env!("CARGO_PKG_VERSION"))?;
            return Ok(0);
        }
        Err(why) => {
            writeln!(err, "{USAGE}\ncargo-coding-kit: {why}")?;
            return Ok(2);
        }
    };
    let mut unreadable = Vec::new();
    let mut paths = BTreeSet::new();
    for target in &options.targets {
        match files(target) {
            Ok(found) => paths.extend(found),
            Err(why) => unreadable.push(why),
        }
    }
    let paths: Vec<String> = paths.into_iter().collect();
    let mut is_clean = true;
    for (path, answer) in paths.iter().zip(answers(&paths, &options.allowed)?) {
        let found = match answer {
            Ok(found) => found,
            Err(why) => {
                unreadable.push(why);
                continue;
            }
        };
        for (
            Report {
                line,
                column,
                message,
            },
            rule,
        ) in found
        {
            is_clean = false;
            writeln!(out, "{path}:{line}:{column}: {rule}: {message}")?;
        }
    }
    for why in &unreadable {
        writeln!(err, "cargo-coding-kit: {why}")?;
    }
    Ok(if unreadable.is_empty() {
        u8::from(!is_clean)
    } else {
        2
    })
}

/// What the rules find in a file, or why it can't be read.
type Answer = Result<BTreeSet<(Report, String)>, String>;

/// Checks the files on every core, and gives the answers in the order of the paths.
fn answers(paths: &[String], allowed: &BTreeSet<String>) -> io::Result<Vec<Answer>> {
    // What the main thread has: code that is nested deep takes more than the 2 MiB of any other.
    const STACK: usize = 8 * 1024 * 1024;
    let next = AtomicUsize::new(0);
    let check = || {
        let mut done = Vec::new();
        loop {
            let at = next.fetch_add(1, Ordering::Relaxed);
            let Some(path) = paths.get(at) else {
                return done;
            };
            done.push((
                at,
                Source::read(path).map(|source| findings(&source, allowed)),
            ));
        }
    };
    let cores = thread::available_parallelism().map_or(1, usize::from);
    let mut all = thread::scope(|scope| {
        let workers = (0..cores.min(paths.len()))
            .map(|_| {
                thread::Builder::new()
                    .stack_size(STACK)
                    .spawn_scoped(scope, check)
            })
            .collect::<io::Result<Vec<_>>>()?;
        let mut all = Vec::with_capacity(paths.len());
        for worker in workers {
            match worker.join() {
                Ok(done) => all.extend(done),
                Err(panic) => std::panic::resume_unwind(panic),
            }
        }
        io::Result::Ok(all)
    })?;
    all.sort_unstable_by_key(|(at, _)| *at);
    Ok(all.into_iter().map(|(_, answer)| answer).collect())
}

fn rule_list() -> String {
    rules::all()
        .map(|rule| {
            let off = if rules::OPTIONAL.contains(&rule.name) {
                " (off by default)"
            } else {
                ""
            };
            format!("  {}: {}{off}\n", rule.name, rule.says)
        })
        .collect()
}

fn read_arguments(arguments: impl IntoIterator<Item = OsString>) -> Result<Request, String> {
    let mut options = Options {
        targets: Vec::new(),
        allowed: rules::OPTIONAL
            .iter()
            .map(|&rule| rule.to_owned())
            .collect(),
    };
    let mut arguments = arguments.into_iter().peekable();
    // `cargo coding-kit .` runs `cargo-coding-kit coding-kit .`
    arguments.next_if(|first| first == "coding-kit");
    if arguments.next_if(|first| first == "compare").is_some() {
        return Ok(Request::Compare(arguments.collect()));
    }
    let mut has_options = true;
    while let Some(argument) = arguments.next() {
        let argument = text(argument)?;
        match argument.as_str() {
            _ if !has_options || !argument.starts_with('-') => options.targets.push(argument),
            "--" => has_options = false,
            "-h" | "--help" => return Ok(Request::Help),
            "--version" => return Ok(Request::Version),
            "--allow" => {
                let rule = arguments.next().ok_or("--allow needs a rule")?;
                options.allowed.insert(allowed(&text(rule)?)?);
            }
            "--enable" => {
                let rule = arguments.next().ok_or("--enable needs a rule")?;
                options.allowed.remove(known(&text(rule)?)?);
            }
            _ => {
                if let Some(rule) = argument.strip_prefix("--allow=") {
                    options.allowed.insert(allowed(rule)?);
                } else if let Some(rule) = argument.strip_prefix("--enable=") {
                    options.allowed.remove(known(rule)?);
                } else {
                    return Err(format!("no option {argument}"));
                }
            }
        }
    }
    if options.targets.is_empty() {
        options.targets.push(".".to_owned());
    }
    Ok(Request::Check(options))
}

fn text(argument: OsString) -> Result<String, String> {
    argument
        .into_string()
        .map_err(|argument| format!("{}: not UTF-8 text", argument.display()))
}

fn allowed(argument: &str) -> Result<String, String> {
    let (rule, path) = argument
        .split_once(':')
        .map_or((argument, None), |(rule, path)| (rule, Some(path)));
    known(rule)?;
    Ok(path.map_or_else(
        || rule.to_owned(),
        |path| format!("{rule}:{}", shown(Path::new(path))),
    ))
}

/// Checks the name of a rule, because a mistyped one would change nothing.
fn known(name: &str) -> Result<&str, String> {
    if is_rule(name) {
        Ok(name)
    } else {
        Err(format!("no rule is named {name}"))
    }
}

fn is_rule(name: &str) -> bool {
    rules::all().any(|rule| rule.name == name)
}

/// What the rules find in a file, without what an exception excuses, and what is wrong with the exceptions.
fn findings(source: &Source, allowed: &BTreeSet<String>) -> BTreeSet<(Report, String)> {
    let mut found: BTreeSet<(Report, String)> = rules::all()
        .flat_map(|rule| {
            (rule.check)(source)
                .into_iter()
                .map(|report| (report, rule.name.to_owned()))
        })
        .collect();
    let wrong = exceptions(source, &mut found);
    // The exceptions are read before a rule is left out, or a rule that is off would make each of them an unused one.
    found.retain(|(_, rule)| {
        !allowed.contains(rule) && !allowed.contains(&format!("{rule}:{}", source.path))
    });
    found.extend(wrong);
    found
}

/// Takes out what the exceptions in a file excuse, and gives what is wrong with the exceptions.
fn exceptions(source: &Source, found: &mut BTreeSet<(Report, String)>) -> Vec<(Report, String)> {
    let mut wrong = Vec::new();
    for allow in &source.allows {
        let message = match &allow.rule {
            None => "name the rule: allow[rule] -- the reason".to_owned(),
            Some(rule) if !is_rule(rule) => format!("no rule is named {rule}"),
            Some(rule) if !allow.has_reason => format!("say why: allow[{rule}] -- the reason"),
            Some(rule) => {
                let before = found.len();
                found.retain(|(report, by)| by != rule || !allow.covers.contains(&report.line));
                if found.len() < before {
                    continue;
                }
                format!("{rule} finds nothing here, so delete the exception")
            }
        };
        wrong.push((
            Report {
                line: allow.line,
                column: allow.column,
                message,
            },
            "allow".to_owned(),
        ));
    }
    wrong
}
