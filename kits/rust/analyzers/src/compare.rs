//! Cross-language rewrite comparison harness (`cargo coding-kit compare <port.json>`).
//!
//! Compatible with Blood's `port.json` contract (`kits/blood/src/compare.blood`), extended with:
//! - `--passing <file>` / `--update-passing` ratchet against regressions,
//! - `--cheat <cmd>...` or `"cheat"` self-check proving the suite rejects a broken binary,
//! - optional output normalizers (`iso-timestamp`, `uuid`, `temp-path`, literal replace, prefix/suffix).

use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::time::{Duration, Instant};

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt as _;
#[cfg(unix)]
use std::os::unix::process::{CommandExt as _, ExitStatusExt as _};

const USAGE: &str = "usage: cargo coding-kit compare [--passing FILE] [--update-passing] [--cheat WORD]... <PORT.JSON>";
const ABOUT: &str = "
Compares an old program and its rewrite across the CLI cases in port.json.

  PORT.JSON         comparison manifest (old, new, cases, optional cheat/normalize)
  --passing FILE    ratchet: fail if any case listed in FILE regresses, turns refused, or disappears
  --update-passing  update FILE with all currently passing non-refused cases when the run passes
  --cheat WORD      command word for a broken binary (repeat for arguments); proves the suite fails it
  --help            show this text

The exit code is 0 when every check passes, 1 on a mismatch or failed ratchet/cheat check,
and 2 when port.json, an argument, or a command cannot be used.";

const TIME_LIMIT: Duration = Duration::from_secs(30);
const WIDTH: usize = 8;
const PARTS: [&str; 4] = ["exit", "stdout", "stderr", "files"];

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct Reasons {
    exit: Option<String>,
    stdout: Option<String>,
    stderr: Option<String>,
    files: Option<String>,
}

impl Reasons {
    fn get(&self, part: usize) -> Option<&str> {
        match part {
            0 => self.exit.as_deref(),
            1 => self.stdout.as_deref(),
            2 => self.stderr.as_deref(),
            _ => self.files.as_deref(),
        }
    }

    fn is_empty(&self) -> bool {
        self.exit.is_none()
            && self.stdout.is_none()
            && self.stderr.is_none()
            && self.files.is_none()
    }
}

#[derive(Clone, Debug)]
enum NormalizerKind {
    IsoTimestamp,
    Uuid,
    TempPath,
    Replace {
        from: String,
        with: String,
    },
    Span {
        prefix: String,
        suffix: String,
        with: String,
    },
}

#[derive(Clone, Debug)]
struct Normalizer {
    kind: NormalizerKind,
    parts: [bool; 4],
}

#[derive(Clone, Debug)]
struct Case {
    name: String,
    args: Vec<String>,
    stdin: String,
    files: Option<String>,
    differs: Reasons,
    refused: Option<String>,
    normalize: Vec<Normalizer>,
}

#[derive(Clone, Debug)]
struct Port {
    old: Vec<String>,
    new: Vec<String>,
    cheat: Option<Vec<String>>,
    normalize: Vec<Normalizer>,
    cases: Vec<Case>,
}

#[derive(Clone, Debug)]
struct Answer {
    parts: [String; 4],
    is_killed: bool,
    is_timed_out: bool,
}

struct Options {
    port_file: String,
    passing: Option<String>,
    update_passing: bool,
    cheat: Vec<String>,
}

enum Request {
    Run(Options),
    Help,
}

struct TempDir(PathBuf);

impl TempDir {
    fn new(prefix: &str) -> io::Result<Self> {
        let base = std::env::temp_dir();
        let pid = std::process::id();
        for _ in 0..1000 {
            let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
            let dir = base.join(format!("{prefix}-{pid}-{seq}"));
            match fs::create_dir(&dir) {
                Ok(()) => return Ok(Self(dir)),
                Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
                Err(err) => return Err(err),
            }
        }
        Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "could not allocate temp dir",
        ))
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Runs `cargo coding-kit compare ...` with arguments after `compare`.
///
/// # Errors
///
/// Fails when writing to `out` or `err` fails.
pub fn run(
    arguments: impl IntoIterator<Item = OsString>,
    out: &mut impl Write,
    err: &mut impl Write,
) -> io::Result<u8> {
    let options = match parse_args(arguments) {
        Ok(Request::Run(opts)) => opts,
        Ok(Request::Help) => {
            writeln!(out, "{USAGE}\n{ABOUT}")?;
            return Ok(0);
        }
        Err(why) => {
            writeln!(err, "{USAGE}\ncargo-coding-kit compare: {why}")?;
            return Ok(2);
        }
    };
    match execute(&options, TIME_LIMIT) {
        Ok((text, code)) => {
            writeln!(out, "{text}")?;
            Ok(code)
        }
        Err(why) => {
            writeln!(err, "{}: {why}", options.port_file)?;
            Ok(2)
        }
    }
}

fn parse_args(arguments: impl IntoIterator<Item = OsString>) -> Result<Request, String> {
    let mut passing = None;
    let mut update_passing = false;
    let mut cheat = Vec::new();
    let mut port_file = None;
    let mut iter = arguments.into_iter();
    while let Some(raw) = iter.next() {
        let arg = raw
            .into_string()
            .map_err(|s| format!("{}: not UTF-8 text", s.display()))?;
        match arg.as_str() {
            "-h" | "--help" => return Ok(Request::Help),
            "--update-passing" => update_passing = true,
            "--passing" => {
                let val = iter
                    .next()
                    .ok_or("--passing needs a file path")?
                    .into_string()
                    .map_err(|s| format!("{}: not UTF-8 text", s.display()))?;
                passing = Some(val);
            }
            "--cheat" => {
                let val = iter
                    .next()
                    .ok_or("--cheat needs a command word")?
                    .into_string()
                    .map_err(|s| format!("{}: not UTF-8 text", s.display()))?;
                cheat.push(val);
            }
            other if other.starts_with("--passing=") => {
                passing = Some(other["--passing=".len()..].to_owned());
            }
            other if other.starts_with("--cheat=") => {
                cheat.push(other["--cheat=".len()..].to_owned());
            }
            other if other.starts_with('-') => return Err(format!("no option {other}")),
            _ => {
                if port_file.is_some() {
                    return Err(format!("unexpected extra argument {arg}"));
                }
                port_file = Some(arg);
            }
        }
    }
    if update_passing && passing.is_none() {
        return Err("--update-passing requires --passing FILE".to_owned());
    }
    let Some(port_file) = port_file else {
        return Err("missing path to port.json".to_owned());
    };
    Ok(Request::Run(Options {
        port_file,
        passing,
        update_passing,
        cheat,
    }))
}

fn execute(options: &Options, timeout: Duration) -> Result<(String, u8), String> {
    let port_path = Path::new(&options.port_file);
    let root_dir = port_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let root = fs::canonicalize(root_dir)
        .map_err(|_| format!("can't use {}", root_dir.display()))?
        .to_string_lossy()
        .into_owned();
    let mut port = read_port(port_path, &root)?;
    if !options.cheat.is_empty() {
        port.cheat = Some(options.cheat.clone());
    }
    if let Some(cheat) = &port.cheat {
        if cheat.is_empty() {
            return Err("cheat needs a command".to_owned());
        }
        if cheat == &port.old {
            return Err("cheat and old are the same command".to_owned());
        }
    }

    let previous_passing = match &options.passing {
        Some(path) => read_passing_list(Path::new(path), options.update_passing)?,
        None => BTreeSet::new(),
    };

    let (answers, cheat_answers) = run_all(&port, &root, timeout)?;
    let (text, code, passing_now) = report(
        &port,
        &answers,
        cheat_answers.as_deref(),
        options.passing.as_deref(),
        &previous_passing,
    );
    if code == 0
        && options.update_passing
        && let Some(path) = &options.passing
    {
        write_passing_list(Path::new(path), &passing_now)?;
    }
    Ok((text, code))
}

fn read_passing_list(path: &Path, allow_missing: bool) -> Result<BTreeSet<String>, String> {
    match fs::read_to_string(path) {
        Ok(content) => Ok(content
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with('#'))
            .map(unescape_passing_name)
            .collect()),
        Err(err) if allow_missing && err.kind() == io::ErrorKind::NotFound => Ok(BTreeSet::new()),
        Err(_) => Err(format!("can't read passing list {}", path.display())),
    }
}

fn escape_passing_name(name: &str) -> String {
    if name.starts_with('#') || name.starts_with('\\') {
        format!("\\{name}")
    } else {
        name.to_owned()
    }
}

fn unescape_passing_name(line: &str) -> String {
    if let Some(rest) = line.strip_prefix('\\')
        && (rest.starts_with('#') || rest.starts_with('\\'))
    {
        rest.to_owned()
    } else {
        line.to_owned()
    }
}

fn write_passing_list(path: &Path, names: &BTreeSet<String>) -> Result<(), String> {
    let mut text = String::new();
    for name in names {
        text.push_str(&escape_passing_name(name));
        text.push('\n');
    }
    fs::write(path, text).map_err(|_| format!("can't write passing list {}", path.display()))
}

fn report(
    port: &Port,
    answers: &[Answer],
    cheat_answers: Option<&[Answer]>,
    passing_path: Option<&str>,
    previous_passing: &BTreeSet<String>,
) -> (String, u8, BTreeSet<String>) {
    let mut lines = Vec::new();
    let mut failed: usize = 0;
    let mut seen = BTreeSet::new();
    let mut passed_non_refused = BTreeSet::new();
    let mut case_status: BTreeMap<&str, (bool, bool)> = BTreeMap::new();

    for (i, case) in port.cases.iter().enumerate() {
        let old = &answers[i * 3];
        let again = &answers[i * 3 + 1];
        let now = &answers[i * 3 + 2];
        seen.insert(format!(
            "{}\0{}\0{}",
            old.parts[0], old.parts[1], old.parts[3]
        ));
        let problems = judge(case, old, again, now);
        let ok = problems.is_empty();
        case_status.insert(case.name.as_str(), (ok, case.refused.is_some()));
        if ok {
            if case.refused.is_none() {
                passed_non_refused.insert(case.name.clone());
            }
        } else {
            failed += 1;
            for problem in problems {
                lines.push(format!("{}: {problem}", case.name));
            }
        }
    }

    if port.cases.len() > 1 && seen.len() == 1 {
        failed += 1;
        lines.push(
            "the old program gives every case the same answer, so a wrong port would pass: \
             check its command and the cases"
                .to_owned(),
        );
    }

    if let Some(label) = passing_path {
        for prev in previous_passing {
            match case_status.get(prev.as_str()) {
                None => {
                    failed += 1;
                    lines.push(format!(
                        "{prev}: missing from port.json (listed in {label})"
                    ));
                }
                Some((_, true)) => {
                    failed += 1;
                    lines.push(format!("{prev}: regressed to refused (listed in {label})"));
                }
                Some((false, false)) => {
                    failed += 1;
                    lines.push(format!("{prev}: regressed (listed in {label})"));
                }
                Some((true, false)) => {}
            }
        }
    }

    let mut cheat_note = String::new();
    if let Some(cheats) = cheat_answers {
        let mut cheat_failed = 0_usize;
        for (i, case) in port.cases.iter().enumerate() {
            let problems = judge(case, &answers[i * 3], &answers[i * 3 + 1], &cheats[i]);
            if !problems.is_empty() {
                cheat_failed += 1;
            }
        }
        if cheat_failed == 0 {
            failed += 1;
            lines.push(
                "cheat self-check failed: the broken binary passed every case, so the suite does not catch regressions"
                    .to_owned(),
            );
        } else {
            cheat_note = format!(", cheat caught ({cheat_failed} failed)");
        }
    }

    let refused = port.cases.iter().filter(|c| c.refused.is_some()).count();
    let differ = port.cases.iter().filter(|c| !c.differs.is_empty()).count();
    lines.push(format!(
        "{} cases: {failed} failed, {refused} refused so far, {differ} different on purpose{cheat_note}",
        port.cases.len()
    ));
    (lines.join("\n"), u8::from(failed > 0), passed_non_refused)
}

fn read_port(file: &Path, root: &str) -> Result<Port, String> {
    let text = fs::read_to_string(file).map_err(|_| "can't read it".to_owned())?;
    let json = parse_json(&text)?;
    let port = decode_port(json, root)?;
    if port.old.is_empty() || port.new.is_empty() {
        return Err("old and new each need a command".to_owned());
    }
    if port.old == port.new {
        return Err("old and new are the same command, so nothing is compared".to_owned());
    }
    if port.cases.is_empty() {
        return Err("no case, so nothing is compared".to_owned());
    }
    let mut names = BTreeSet::new();
    for case in &port.cases {
        if case.name.trim().is_empty() {
            return Err("a case has no name".to_owned());
        }
        if case.name.trim() != case.name {
            return Err(format!(
                "case name \"{}\" must not have leading or trailing whitespace",
                case.name
            ));
        }
        if case.name.contains('\n') || case.name.contains('\r') {
            return Err(format!(
                "case name \"{}\" must not contain newlines",
                case.name
            ));
        }
        if !names.insert(case.name.clone()) {
            return Err(format!("two cases are called \"{}\"", case.name));
        }
        for (part, label) in PARTS.iter().enumerate() {
            if case.differs.get(part).is_some_and(|r| r.trim().is_empty()) {
                return Err(format!("{}: say why {label} differs", case.name));
            }
        }
        if case.refused.as_deref().is_some_and(|r| r.trim().is_empty()) {
            return Err(format!("{}: say which words the refusal has", case.name));
        }
        if let Some(files) = &case.files {
            check_folder(&Path::new(root).join(files), &case.name)?;
        }
    }
    Ok(port)
}

fn check_folder(folder: &Path, name: &str) -> Result<(), String> {
    let entries = fs::read_dir(folder)
        .map_err(|_| format!("{name}: files is no folder: {}", folder.display()))?;
    for entry in entries {
        let entry = entry.map_err(|_| format!("{name}: can't read {}", folder.display()))?;
        let path = entry.path();
        let kind = entry
            .file_type()
            .map_err(|_| format!("{name}: can't inspect {}", path.display()))?;
        if kind.is_dir() {
            check_folder(&path, name)?;
        } else if kind.is_symlink() {
            let target = fs::read_link(&path)
                .map_err(|_| format!("{name}: can't read the link {}", path.display()))?;
            let target_str = target.to_string_lossy();
            if target_str.starts_with('/') || format!("/{target_str}/").contains("/../") {
                return Err(format!(
                    "{name}: the link {} can lead out of the folder",
                    path.display()
                ));
            }
        }
    }
    Ok(())
}

fn copy_folder(from: &Path, to: &Path) -> io::Result<()> {
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let source = entry.path();
        let target = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            fs::create_dir_all(&target)?;
            copy_folder(&source, &target)?;
        } else if kind.is_symlink() {
            let link = fs::read_link(&source)?;
            create_symlink(&link, &target)?;
        } else {
            fs::copy(&source, &target)?;
        }
    }
    Ok(())
}

#[cfg(unix)]
fn create_symlink(original: &Path, link: &Path) -> io::Result<()> {
    std::os::unix::fs::symlink(original, link)
}

#[cfg(not(unix))]
fn create_symlink(_original: &Path, _link: &Path) -> io::Result<()> {
    Ok(())
}

struct RunSpec<'a> {
    case: &'a Case,
    words: &'a [String],
    place: PathBuf,
    before: Vec<String>,
    normalizers: Vec<Normalizer>,
}

fn run_all(
    port: &Port,
    root: &str,
    timeout: Duration,
) -> Result<(Vec<Answer>, Option<Vec<Answer>>), String> {
    let temp = TempDir::new("compare-port").map_err(|e| format!("temp dir: {e}"))?;
    let base = fs::canonicalize(temp.path())
        .map_err(|_| format!("can't use {}", temp.path().display()))?;

    let mut specs = Vec::new();
    for case in &port.cases {
        let mut norms = port.normalize.clone();
        norms.extend(case.normalize.iter().cloned());
        for run_idx in 0..3 {
            let place = base.join(specs.len().to_string());
            let work = place.join("work");
            fs::create_dir_all(&work).map_err(|_| format!("can't use {}", work.display()))?;
            if let Some(files) = &case.files {
                copy_folder(&Path::new(root).join(files), &work)
                    .map_err(|_| format!("can't use {}", work.display()))?;
            }
            let before =
                snapshot(&work, "").map_err(|_| format!("can't use {}", work.display()))?;
            let words = if run_idx < 2 { &port.old } else { &port.new };
            specs.push(RunSpec {
                case,
                words,
                place,
                before,
                normalizers: norms.clone(),
            });
        }
    }

    let main_count = specs.len();
    if let Some(cheat) = &port.cheat {
        for case in &port.cases {
            let mut norms = port.normalize.clone();
            norms.extend(case.normalize.iter().cloned());
            let place = base.join(specs.len().to_string());
            let work = place.join("work");
            fs::create_dir_all(&work).map_err(|_| format!("can't use {}", work.display()))?;
            if let Some(files) = &case.files {
                copy_folder(&Path::new(root).join(files), &work)
                    .map_err(|_| format!("can't use {}", work.display()))?;
            }
            let before =
                snapshot(&work, "").map_err(|_| format!("can't use {}", work.display()))?;
            specs.push(RunSpec {
                case,
                words: cheat,
                place,
                before,
                normalizers: norms,
            });
        }
    }

    let results = execute_batch(&specs, root, timeout)?;
    let mut main_answers = Vec::with_capacity(main_count);
    let mut cheat_answers = port
        .cheat
        .as_ref()
        .map(|_| Vec::with_capacity(port.cases.len()));
    for (idx, answer) in results.into_iter().enumerate() {
        if idx < main_count {
            main_answers.push(answer);
        } else if let Some(cheats) = &mut cheat_answers {
            cheats.push(answer);
        }
    }
    Ok((main_answers, cheat_answers))
}

fn execute_batch(
    specs: &[RunSpec<'_>],
    root: &str,
    timeout: Duration,
) -> Result<Vec<Answer>, String> {
    let workers = WIDTH.min(specs.len()).max(1);
    let next = AtomicUsize::new(0);
    let slots: Vec<std::sync::Mutex<Option<Result<Answer, String>>>> = (0..specs.len())
        .map(|_| std::sync::Mutex::new(None))
        .collect();

    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| {
                loop {
                    let idx = next.fetch_add(1, Ordering::Relaxed);
                    if idx >= specs.len() {
                        break;
                    }
                    let res = run_one(&specs[idx], root, timeout);
                    if let Ok(mut guard) = slots[idx].lock() {
                        *guard = Some(res);
                    }
                }
            });
        }
    });

    let mut answers = Vec::with_capacity(specs.len());
    for slot in slots {
        let item = slot
            .into_inner()
            .map_err(|_| "worker lock poisoned".to_owned())?
            .ok_or_else(|| "missing worker result".to_owned())?;
        answers.push(item?);
    }
    Ok(answers)
}

fn run_one(spec: &RunSpec<'_>, root: &str, timeout: Duration) -> Result<Answer, String> {
    let all: Vec<String> = spec
        .words
        .iter()
        .chain(&spec.case.args)
        .map(|w| w.replace("$ROOT", root))
        .collect();
    let work = spec.place.join("work");
    let stdout_path = spec.place.join("stdout");
    let stderr_path = spec.place.join("stderr");

    let stdout_file =
        File::create(&stdout_path).map_err(|_| format!("can't use {}", stdout_path.display()))?;
    let stderr_file =
        File::create(&stderr_path).map_err(|_| format!("can't use {}", stderr_path.display()))?;

    let mut cmd = Command::new(&all[0]);
    cmd.args(&all[1..])
        .current_dir(&work)
        .stdout(Stdio::from(stdout_file))
        .stderr(Stdio::from(stderr_file));
    #[cfg(unix)]
    cmd.process_group(0);

    if spec.case.stdin.is_empty() {
        cmd.stdin(Stdio::null());
    } else {
        let stdin_path = spec.place.join("stdin");
        fs::write(&stdin_path, spec.case.stdin.as_bytes())
            .map_err(|_| format!("can't use {}", stdin_path.display()))?;
        let stdin_file =
            File::open(&stdin_path).map_err(|_| format!("can't use {}", stdin_path.display()))?;
        cmd.stdin(Stdio::from(stdin_file));
    }

    let mut child = cmd.spawn().map_err(|_| format!("can't use {}", all[0]))?;

    let started = Instant::now();
    let mut sleep_ms = 1_u64;
    let (status, is_timed_out) = loop {
        match child.try_wait() {
            Ok(Some(status)) => break (Some(status), false),
            Ok(None) => {
                if started.elapsed() >= timeout {
                    kill_process_tree(&mut child);
                    break (None, true);
                }
                std::thread::sleep(Duration::from_millis(sleep_ms));
                sleep_ms = (sleep_ms * 2).min(10);
            }
            Err(_) => return Err(format!("can't wait for {}", all[0])),
        }
    };

    let (exit, is_killed) = match status {
        Some(st) => format_status(st),
        None => ("timed out".to_owned(), false),
    };

    let work_str = work.to_string_lossy();
    let mut stdout = read_exact(&stdout_path)
        .map_err(|_| format!("can't use {}", stdout_path.display()))?
        .replace(work_str.as_ref(), "$PWD");
    let mut stderr = read_exact(&stderr_path)
        .map_err(|_| format!("can't use {}", stderr_path.display()))?
        .replace(work_str.as_ref(), "$PWD");
    let after: Vec<String> = snapshot(&work, "")
        .map_err(|_| format!("can't use {}", work.display()))?
        .into_iter()
        .map(|line| line.replace(work_str.as_ref(), "$PWD"))
        .collect();
    let mut changes: Vec<String> = after
        .iter()
        .filter(|line| !spec.before.contains(line))
        .cloned()
        .collect();
    for line in &spec.before {
        let name = entry_name(line);
        if !after.iter().any(|a| entry_name(a) == name) {
            changes.push(format!("{name} is gone"));
        }
    }
    let mut files = changes.join("\n");

    for norm in &spec.normalizers {
        if norm.parts[1] {
            stdout = apply_normalizer(norm, &stdout);
        }
        if norm.parts[2] {
            stderr = apply_normalizer(norm, &stderr);
        }
        if norm.parts[3] {
            files = apply_normalizer(norm, &files);
        }
    }

    Ok(Answer {
        parts: [exit, stdout, stderr, files],
        is_killed,
        is_timed_out,
    })
}

fn kill_process_tree(child: &mut std::process::Child) {
    #[cfg(unix)]
    {
        let pgid = format!("-{}", child.id());
        let _ = Command::new("kill")
            .args(["-s", "KILL", "--", &pgid])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn format_status(status: ExitStatus) -> (String, bool) {
    if let Some(code) = status.code() {
        return (code.to_string(), false);
    }
    #[cfg(unix)]
    if let Some(sig) = status.signal() {
        return (format!("killed by signal {sig}"), true);
    }
    ("unknown".to_owned(), true)
}

fn read_exact(path: &Path) -> io::Result<String> {
    let bytes = fs::read(path)?;
    match String::from_utf8(bytes) {
        Ok(text) => Ok(text),
        Err(err) => {
            let raw = err.into_bytes();
            let mut out = String::from("(not UTF-8) ");
            for b in raw {
                if b < 128 {
                    out.push(char::from(b));
                } else {
                    out.push_str(&format!("\\x{b:02x}"));
                }
            }
            Ok(out)
        }
    }
}

fn snapshot(folder: &Path, prefix: &str) -> io::Result<Vec<String>> {
    let mut entries: Vec<_> = fs::read_dir(folder)?.collect::<io::Result<_>>()?;
    entries.sort_by_key(fs::DirEntry::file_name);
    let mut all = Vec::new();
    for entry in entries {
        let path = entry.path();
        let entry_str = entry.file_name().to_string_lossy().into_owned();
        let name = format!("{prefix}{entry_str}");
        let meta = fs::symlink_metadata(&path)?;
        let mode = format_mode(&meta);
        let ft = meta.file_type();
        if ft.is_dir() {
            all.push(format!("{name}\0 folder {mode}"));
            all.extend(snapshot(&path, &format!("{name}/"))?);
        } else if ft.is_symlink() {
            let target = fs::read_link(&path)?;
            all.push(format!("{name}\0 -> {}", target.to_string_lossy()));
        } else if ft.is_file() {
            all.push(format!("{name}\0 {mode}: {}", read_exact(&path)?));
        } else {
            all.push(format!("{name}\0 other"));
        }
    }
    Ok(all)
}

#[cfg(unix)]
fn format_mode(meta: &fs::Metadata) -> String {
    let bits = meta.permissions().mode() & 0o777;
    format!("{bits:03o}")
}

#[cfg(not(unix))]
fn format_mode(_meta: &fs::Metadata) -> String {
    "644".to_owned()
}

fn entry_name(line: &str) -> &str {
    line.split('\0').next().unwrap_or(line)
}

fn judge(case: &Case, old: &Answer, again: &Answer, now: &Answer) -> Vec<String> {
    if old.is_timed_out || again.is_timed_out {
        return vec![format!(
            "the old program ran for {} seconds and was stopped",
            TIME_LIMIT.as_secs()
        )];
    }
    if now.is_timed_out {
        return vec![format!(
            "the new program ran for {} seconds and was stopped",
            TIME_LIMIT.as_secs()
        )];
    }
    if now.is_killed && now.parts[0] != old.parts[0] {
        return vec![format!("the new program was {}", now.parts[0])];
    }
    for (part, label) in PARTS.iter().enumerate() {
        if old.parts[part] != again.parts[part] && case.differs.get(part).is_none() {
            return vec![format!(
                "the old program's own {label} changes between two runs, so it can't judge: \
                 fix its clock, seed or order ({})",
                difference(&old.parts[part], &again.parts[part])
            )];
        }
    }
    if let Some(words) = &case.refused {
        return judge_refusal(words, old, now);
    }
    let mut problems = Vec::new();
    for (part, label) in PARTS.iter().enumerate() {
        let is_same = old.parts[part] == now.parts[part];
        let is_meant = case.differs.get(part).is_some();
        if !is_same && !is_meant {
            problems.push(format!(
                "{label} differs, {}",
                difference(&old.parts[part], &now.parts[part])
            ));
        }
        if is_same && is_meant && old.parts[part] == again.parts[part] {
            problems.push(format!("{label} agrees now, so drop its reason in differs"));
        }
    }
    problems
}

fn judge_refusal(words: &str, old: &Answer, now: &Answer) -> Vec<String> {
    if old.parts == now.parts {
        return vec!["works now, so drop its refused".to_owned()];
    }
    let is_refused = now.parts[0] != "0"
        && now.parts[1].is_empty()
        && now.parts[2].contains(words)
        && now.parts[3].is_empty();
    if is_refused {
        return Vec::new();
    }
    vec![format!(
        "has to refuse this: an exit code that isn't 0, nothing on stdout, \"{words}\" on stderr \
         and no file changed. It exits {}, and stderr is {}",
        now.parts[0],
        quote(&now.parts[2])
    )]
}

fn difference(old: &str, now: &str) -> String {
    let a: Vec<&str> = old.split('\n').collect();
    let b: Vec<&str> = now.split('\n').collect();
    let mut i = 0;
    while i < a.len() && i < b.len() && a[i] == b[i] {
        i += 1;
    }
    let left = a
        .get(i)
        .map_or_else(|| "(the end)".to_owned(), |s| quote(s));
    let right = b
        .get(i)
        .map_or_else(|| "(the end)".to_owned(), |s| quote(s));
    format!("line {}: old {left}, new {right}", i + 1)
}

fn quote(text: &str) -> String {
    let mut end = text.len().min(200);
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    let short = text[..end].replace('\0', "").replace('\n', "\\n");
    format!("\"{short}\"")
}

// ---------------------------------------------------------------------------------------------------------
// Output normalizers
// ---------------------------------------------------------------------------------------------------------

fn apply_normalizer(norm: &Normalizer, input: &str) -> String {
    match &norm.kind {
        NormalizerKind::IsoTimestamp => replace_iso_timestamps(input),
        NormalizerKind::Uuid => replace_uuids(input),
        NormalizerKind::TempPath => replace_temp_paths(input),
        NormalizerKind::Replace { from, with } => input.replace(from, with),
        NormalizerKind::Span {
            prefix,
            suffix,
            with,
        } => replace_spans(input, prefix, suffix, with),
    }
}

fn replace_iso_timestamps(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if let Some(len) = match_iso_timestamp(&bytes[i..]) {
            out.push_str("<TIMESTAMP>");
            i += len;
        } else if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn parse_digits(b: &[u8]) -> Option<u32> {
    if b.is_empty() || !b.iter().all(u8::is_ascii_digit) {
        return None;
    }
    std::str::from_utf8(b).ok()?.parse::<u32>().ok()
}

fn days_in_month(year: u32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

fn match_iso_timestamp(b: &[u8]) -> Option<usize> {
    if b.len() < 19
        || b[4] != b'-'
        || b[7] != b'-'
        || !matches!(b[10], b'T' | b' ')
        || b[13] != b':'
        || b[16] != b':'
    {
        return None;
    }
    let year = parse_digits(&b[0..4])?;
    let month = parse_digits(&b[5..7])?;
    let day = parse_digits(&b[8..10])?;
    let hour = parse_digits(&b[11..13])?;
    let minute = parse_digits(&b[14..16])?;
    let second = parse_digits(&b[17..19])?;
    if !(1..=12).contains(&month)
        || day == 0
        || day > days_in_month(year, month)
        || hour > 23
        || minute > 59
        || second > 60
    {
        return None;
    }
    let mut len = 19;
    if b.get(len) == Some(&b'.') {
        let mut frac = len + 1;
        while b.get(frac).is_some_and(u8::is_ascii_digit) {
            frac += 1;
        }
        if frac > len + 1 {
            len = frac;
        }
    }
    match b.get(len) {
        Some(b'Z' | b'z') => len += 1,
        Some(b'+' | b'-') if b.len() >= len + 6 && b[len + 3] == b':' => {
            let tz_h = parse_digits(&b[len + 1..len + 3])?;
            let tz_m = parse_digits(&b[len + 4..len + 6])?;
            if tz_h > 23 || tz_m > 59 {
                return None;
            }
            len += 6;
        }
        _ => {}
    }
    Some(len)
}

fn replace_uuids(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if match_uuid(&bytes[i..]) {
            out.push_str("<UUID>");
            i += 36;
        } else if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn match_uuid(b: &[u8]) -> bool {
    if b.len() < 36 {
        return false;
    }
    for (idx, byte) in b[..36].iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if *byte != b'-' {
                return false;
            }
        } else if !byte.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

fn is_temp_path_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '_' | '-' | '+' | '~' | '@')
}

fn replace_temp_paths(input: &str) -> String {
    const PREFIXES: [&str; 3] = [
        concat!("/private", "/var/folders/"),
        "/var/folders/",
        "/tmp/",
    ];
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < input.len() {
        let rest = &input[i..];
        if let Some(prefix) = PREFIXES.iter().find(|p| rest.starts_with(**p)) {
            let mut end = rest[prefix.len()..]
                .find(|c: char| !is_temp_path_char(c))
                .map_or(rest.len(), |pos| prefix.len() + pos);
            while end > prefix.len() && rest.as_bytes()[end - 1] == b'.' {
                end -= 1;
            }
            out.push_str("<TMP>");
            i += end;
        } else if let Some(ch) = rest.chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn replace_spans(input: &str, prefix: &str, suffix: &str, with: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find(prefix) {
        out.push_str(&rest[..start]);
        let after_prefix = &rest[start + prefix.len()..];
        if let Some(end) = after_prefix.find(suffix) {
            out.push_str(with);
            rest = &after_prefix[end + suffix.len()..];
        } else {
            out.push_str(prefix);
            rest = after_prefix;
        }
    }
    out.push_str(rest);
    out
}

// ---------------------------------------------------------------------------------------------------------
// Zero-dependency strict JSON parser and schema decoder
// ---------------------------------------------------------------------------------------------------------

#[derive(Debug)]
enum Json {
    Null,
    Bool,
    Number,
    Str(String),
    Array(Vec<Self>),
    Object(Vec<(String, Self)>),
}

const MAX_JSON_DEPTH: usize = 128;

struct Parser<'a> {
    input: &'a str,
    bytes: &'a [u8],
    pos: usize,
    depth: usize,
}

impl<'a> Parser<'a> {
    fn new(input: &'a str) -> Self {
        Self {
            input,
            bytes: input.as_bytes(),
            pos: 0,
            depth: 0,
        }
    }

    fn skip_ws(&mut self) {
        while self
            .bytes
            .get(self.pos)
            .is_some_and(|b| matches!(b, b' ' | b'\t' | b'\n' | b'\r'))
        {
            self.pos += 1;
        }
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }

    fn parse_value(&mut self) -> Result<Json, String> {
        self.skip_ws();
        match self.peek() {
            Some(b'{') => self.parse_object(),
            Some(b'[') => self.parse_array(),
            Some(b'"') => self.parse_string().map(Json::Str),
            Some(b't') => self.expect_lit(b"true").map(|()| Json::Bool),
            Some(b'f') => self.expect_lit(b"false").map(|()| Json::Bool),
            Some(b'n') => self.expect_lit(b"null").map(|()| Json::Null),
            Some(b'-' | b'0'..=b'9') => self.parse_number().map(|()| Json::Number),
            _ => Err(format!("unexpected JSON token at byte {}", self.pos)),
        }
    }

    fn expect_lit(&mut self, lit: &[u8]) -> Result<(), String> {
        if self.bytes[self.pos..].starts_with(lit) {
            self.pos += lit.len();
            Ok(())
        } else {
            Err(format!("invalid JSON literal at byte {}", self.pos))
        }
    }

    fn parse_number(&mut self) -> Result<(), String> {
        if self.peek() == Some(b'-') {
            self.pos += 1;
        }
        let start = self.pos;
        while self.peek().is_some_and(|b| b.is_ascii_digit()) {
            self.pos += 1;
        }
        if self.pos == start {
            return Err(format!("invalid JSON number at byte {}", self.pos));
        }
        if self.peek() == Some(b'.') {
            self.pos += 1;
            while self.peek().is_some_and(|b| b.is_ascii_digit()) {
                self.pos += 1;
            }
        }
        if matches!(self.peek(), Some(b'e' | b'E')) {
            self.pos += 1;
            if matches!(self.peek(), Some(b'+' | b'-')) {
                self.pos += 1;
            }
            while self.peek().is_some_and(|b| b.is_ascii_digit()) {
                self.pos += 1;
            }
        }
        Ok(())
    }

    fn parse_string(&mut self) -> Result<String, String> {
        if self.peek() != Some(b'"') {
            return Err(format!("expected string at byte {}", self.pos));
        }
        self.pos += 1;
        let mut out = String::new();
        while self.pos < self.bytes.len() {
            let start = self.pos;
            while let Some(&b) = self.bytes.get(self.pos) {
                if b == b'"' || b == b'\\' || b <= 0x1F {
                    break;
                }
                self.pos += 1;
            }
            if self.pos > start {
                out.push_str(&self.input[start..self.pos]);
            }
            let Some(b) = self.peek() else {
                break;
            };
            self.pos += 1;
            match b {
                b'"' => return Ok(out),
                b'\\' => {
                    let esc = self.peek().ok_or("unterminated escape")?;
                    self.pos += 1;
                    match esc {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{0008}'),
                        b'f' => out.push('\u{000C}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => out.push(self.parse_unicode_escape()?),
                        _ => return Err(format!("invalid escape at byte {}", self.pos)),
                    }
                }
                _ => return Err(format!("unescaped control char at byte {}", self.pos)),
            }
        }
        Err("unterminated JSON string".to_owned())
    }

    fn parse_unicode_escape(&mut self) -> Result<char, String> {
        let code = self.parse_hex4()?;
        if (0xD800..=0xDBFF).contains(&code) {
            if !self.bytes[self.pos..].starts_with(b"\\u") {
                return Err("unpaired UTF-16 surrogate".to_owned());
            }
            self.pos += 2;
            let low = self.parse_hex4()?;
            if !(0xDC00..=0xDFFF).contains(&low) {
                return Err("invalid low UTF-16 surrogate".to_owned());
            }
            let combined = 0x10000 + ((u32::from(code) - 0xD800) << 10) + (u32::from(low) - 0xDC00);
            char::from_u32(combined).ok_or_else(|| "invalid unicode scalar".to_owned())
        } else {
            char::from_u32(u32::from(code)).ok_or_else(|| "invalid unicode scalar".to_owned())
        }
    }

    fn parse_hex4(&mut self) -> Result<u16, String> {
        if self.bytes.len() < self.pos + 4 {
            return Err("truncated unicode escape".to_owned());
        }
        let hex = std::str::from_utf8(&self.bytes[self.pos..self.pos + 4])
            .map_err(|_| "invalid hex".to_owned())?;
        self.pos += 4;
        u16::from_str_radix(hex, 16).map_err(|_| format!("invalid hex escape {hex}"))
    }

    fn parse_array(&mut self) -> Result<Json, String> {
        if self.depth >= MAX_JSON_DEPTH {
            return Err("JSON nesting too deep".to_owned());
        }
        self.depth += 1;
        self.pos += 1;
        let mut items = Vec::new();
        self.skip_ws();
        if self.peek() == Some(b']') {
            self.pos += 1;
            self.depth -= 1;
            return Ok(Json::Array(items));
        }
        loop {
            items.push(self.parse_value()?);
            self.skip_ws();
            match self.peek() {
                Some(b',') => self.pos += 1,
                Some(b']') => {
                    self.pos += 1;
                    self.depth -= 1;
                    return Ok(Json::Array(items));
                }
                _ => return Err(format!("expected ',' or ']' at byte {}", self.pos)),
            }
        }
    }

    fn parse_object(&mut self) -> Result<Json, String> {
        if self.depth >= MAX_JSON_DEPTH {
            return Err("JSON nesting too deep".to_owned());
        }
        self.depth += 1;
        self.pos += 1;
        let mut entries = Vec::new();
        let mut keys = BTreeSet::new();
        self.skip_ws();
        if self.peek() == Some(b'}') {
            self.pos += 1;
            self.depth -= 1;
            return Ok(Json::Object(entries));
        }
        loop {
            self.skip_ws();
            let key = self.parse_string()?;
            if !keys.insert(key.clone()) {
                return Err(format!("duplicate JSON key \"{key}\""));
            }
            self.skip_ws();
            if self.peek() != Some(b':') {
                return Err(format!("expected ':' at byte {}", self.pos));
            }
            self.pos += 1;
            let value = self.parse_value()?;
            entries.push((key, value));
            self.skip_ws();
            match self.peek() {
                Some(b',') => self.pos += 1,
                Some(b'}') => {
                    self.pos += 1;
                    self.depth -= 1;
                    return Ok(Json::Object(entries));
                }
                _ => return Err(format!("expected ',' or '}}' at byte {}", self.pos)),
            }
        }
    }
}

fn parse_json(text: &str) -> Result<Json, String> {
    let mut parser = Parser::new(text);
    let value = parser.parse_value()?;
    parser.skip_ws();
    if parser.pos != parser.bytes.len() {
        return Err(format!("trailing JSON content at byte {}", parser.pos));
    }
    Ok(value)
}

fn as_object(value: Json, context: &str) -> Result<Vec<(String, Json)>, String> {
    match value {
        Json::Object(entries) => Ok(entries),
        _ => Err(format!("{context} must be a JSON object")),
    }
}

fn as_string(value: Json, field: &str) -> Result<String, String> {
    match value {
        Json::Str(s) => Ok(s),
        _ => Err(format!("{field} must be a string")),
    }
}

fn as_string_vec(value: Json, field: &str) -> Result<Vec<String>, String> {
    let Json::Array(items) = value else {
        return Err(format!("{field} must be an array of strings"));
    };
    items
        .into_iter()
        .map(|item| as_string(item, field))
        .collect()
}

fn decode_port(value: Json, root: &str) -> Result<Port, String> {
    let mut old = None;
    let mut new = None;
    let mut cheat = None;
    let mut normalize = Vec::new();
    let mut cases = None;
    for (k, v) in as_object(value, "port.json")? {
        match k.as_str() {
            "old" => old = Some(as_string_vec(v, "old")?),
            "new" => new = Some(as_string_vec(v, "new")?),
            "cheat" => cheat = Some(as_string_vec(v, "cheat")?),
            "normalize" => normalize = decode_normalizers(v, root)?,
            "cases" => {
                let Json::Array(items) = v else {
                    return Err("cases must be an array".to_owned());
                };
                cases = Some(
                    items
                        .into_iter()
                        .map(|item| decode_case(item, root))
                        .collect::<Result<Vec<_>, _>>()?,
                );
            }
            _ => return Err(format!("unknown field \"{k}\" in port.json")),
        }
    }
    Ok(Port {
        old: old.ok_or("missing required field \"old\"")?,
        new: new.ok_or("missing required field \"new\"")?,
        cheat,
        normalize,
        cases: cases.ok_or("missing required field \"cases\"")?,
    })
}

fn decode_case(value: Json, root: &str) -> Result<Case, String> {
    let mut name = None;
    let mut args = Vec::new();
    let mut stdin = String::new();
    let mut files = None;
    let mut differs = Reasons::default();
    let mut refused = None;
    let mut normalize = Vec::new();
    for (k, v) in as_object(value, "case")? {
        match k.as_str() {
            "name" => name = Some(as_string(v, "name")?),
            "args" => args = as_string_vec(v, "args")?,
            "stdin" => stdin = as_string(v, "stdin")?,
            "files" => match v {
                Json::Null => files = None,
                other => files = Some(as_string(other, "files")?),
            },
            "differs" => differs = decode_reasons(v)?,
            "refused" => match v {
                Json::Null => refused = None,
                other => refused = Some(as_string(other, "refused")?),
            },
            "normalize" => normalize = decode_normalizers(v, root)?,
            _ => return Err(format!("unknown field \"{k}\" in case")),
        }
    }
    Ok(Case {
        name: name.ok_or("case is missing required field \"name\"")?,
        args,
        stdin,
        files,
        differs,
        refused,
        normalize,
    })
}

fn decode_reasons(value: Json) -> Result<Reasons, String> {
    let mut reasons = Reasons::default();
    for (k, v) in as_object(value, "differs")? {
        let opt = match v {
            Json::Null => None,
            other => Some(as_string(other, &k)?),
        };
        match k.as_str() {
            "exit" => reasons.exit = opt,
            "stdout" => reasons.stdout = opt,
            "stderr" => reasons.stderr = opt,
            "files" => reasons.files = opt,
            _ => return Err(format!("unknown field \"{k}\" in differs")),
        }
    }
    Ok(reasons)
}

fn decode_normalizers(value: Json, root: &str) -> Result<Vec<Normalizer>, String> {
    let Json::Array(items) = value else {
        return Err("normalize must be an array".to_owned());
    };
    items
        .into_iter()
        .map(|item| decode_normalizer(item, root))
        .collect()
}

fn decode_normalizer(value: Json, root: &str) -> Result<Normalizer, String> {
    let default_parts = [false, true, true, true];
    if let Json::Str(builtin) = value {
        return Ok(Normalizer {
            kind: parse_builtin(&builtin)?,
            parts: default_parts,
        });
    }
    let mut builtin = None;
    let mut replace = None;
    let mut prefix = None;
    let mut suffix = None;
    let mut with = None;
    let mut parts = default_parts;
    for (k, v) in as_object(value, "normalize entry")? {
        match k.as_str() {
            "builtin" => builtin = Some(as_string(v, "builtin")?),
            "replace" => replace = Some(as_string(v, "replace")?.replace("$ROOT", root)),
            "prefix" => prefix = Some(as_string(v, "prefix")?.replace("$ROOT", root)),
            "suffix" => suffix = Some(as_string(v, "suffix")?.replace("$ROOT", root)),
            "with" => with = Some(as_string(v, "with")?),
            "parts" => {
                let list = as_string_vec(v, "parts")?;
                parts = [false; 4];
                for part in list {
                    match part.as_str() {
                        "stdout" => parts[1] = true,
                        "stderr" => parts[2] = true,
                        "files" => parts[3] = true,
                        _ => return Err(format!("unknown normalizer part \"{part}\"")),
                    }
                }
            }
            _ => return Err(format!("unknown field \"{k}\" in normalize entry")),
        }
    }
    let kind = if let Some(name) = builtin {
        parse_builtin(&name)?
    } else if let Some(from) = replace {
        if from.is_empty() {
            return Err("normalize replace must not be empty".to_owned());
        }
        NormalizerKind::Replace {
            from,
            with: with.ok_or("normalize replace requires \"with\"")?,
        }
    } else if let (Some(prefix), Some(suffix)) = (prefix, suffix) {
        if prefix.is_empty() || suffix.is_empty() {
            return Err("normalize prefix and suffix must not be empty".to_owned());
        }
        NormalizerKind::Span {
            prefix,
            suffix,
            with: with.ok_or("normalize prefix/suffix requires \"with\"")?,
        }
    } else {
        return Err(
            "normalize entry needs \"builtin\", \"replace\", or \"prefix\" + \"suffix\"".to_owned(),
        );
    };
    Ok(Normalizer { kind, parts })
}

fn parse_builtin(name: &str) -> Result<NormalizerKind, String> {
    match name {
        "iso-timestamp" => Ok(NormalizerKind::IsoTimestamp),
        "uuid" => Ok(NormalizerKind::Uuid),
        "temp-path" => Ok(NormalizerKind::TempPath),
        _ => Err(format!("unknown builtin normalizer \"{name}\"")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_parser_handles_escapes_numbers_and_rejects_bad_input() {
        let parsed = parse_json(
            r#"{ "s": "a\"b\\c\/d\b\f\n\r\t\u0041\uD83D\uDE00", "b": [true, false, null, -12.5e+2] }"#,
        );
        assert!(parsed.is_ok(), "{parsed:?}");
        for bad in [
            "{",
            "[1,]",
            r#"{"a":1,"a":2}"#,
            "123 extra",
            r#""\x""#,
            "\"raw\nnewline\"",
            r#""\uD800""#,
            "tru",
        ] {
            assert!(parse_json(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn normalizers_cover_temp_paths_timestamps_uuids_and_spans() {
        assert_eq!(
            replace_temp_paths(concat!(
                "wrote /tmp/work-1/out.txt and /private",
                "/var/folders/ab/T/x"
            )),
            "wrote <TMP> and <TMP>"
        );
        assert_eq!(
            replace_iso_timestamps("at 2026-12-30 01:02:03.456Z done"),
            "at <TIMESTAMP> done"
        );
        assert_eq!(
            replace_uuids("req 550e8400-e29b-41d4-a716-446655440000 ok"),
            "req <UUID> ok"
        );
        assert_eq!(
            replace_spans("a [open] b [unclosed", "[", "]", "<X>"),
            "a <X> b [unclosed"
        );
    }

    #[test]
    fn timeout_kills_slow_process_and_grandchildren() {
        let temp = TempDir::new("timeout-test").unwrap();
        let pid_file = temp.path().join("grandchild.pid");
        let slow_cmd = format!(
            "sleep 30 & echo $! > '{}' ; wait",
            pid_file.to_string_lossy()
        );
        let port = Port {
            old: vec!["sh".to_owned(), "-c".to_owned(), "echo ok".to_owned()],
            new: vec!["sh".to_owned(), "-c".to_owned(), slow_cmd],
            cheat: None,
            normalize: Vec::new(),
            cases: vec![Case {
                name: "hangs".to_owned(),
                args: Vec::new(),
                stdin: String::new(),
                files: None,
                differs: Reasons::default(),
                refused: None,
                normalize: Vec::new(),
            }],
        };
        let (answers, _) = run_all(
            &port,
            &temp.path().to_string_lossy(),
            Duration::from_millis(150),
        )
        .unwrap();
        assert!(answers[2].is_timed_out);
        let problems = judge(&port.cases[0], &answers[0], &answers[1], &answers[2]);
        assert!(problems[0].contains("was stopped"));

        #[cfg(unix)]
        if let Ok(gc_pid) = fs::read_to_string(&pid_file) {
            let gc_pid = gc_pid.trim();
            assert!(!gc_pid.is_empty());
            std::thread::sleep(Duration::from_millis(50));
            let alive = Command::new("kill")
                .args(["-0", gc_pid])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|s| s.success());
            assert!(!alive, "grandchild {gc_pid} leaked after timeout");
        }
    }
}
