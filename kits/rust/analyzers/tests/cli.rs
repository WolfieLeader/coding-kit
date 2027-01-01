mod common;

use std::fs;
use std::io::Write as _;
use std::os::unix::fs::PermissionsExt as _;
use std::process::{Command, Stdio};

use common::{Folder, answer, command};

const BAD: &str = "fn a() {\n    let token = fastrand::u64(..);\n}\n";
const CLEAN: &str = "fn a() {}\n";
const FOUND: &str = "main.rs:2:17: guessable-token: ";
const REASON: &str = "// coding-kit: allow[guessable-token] -- a label in a demo";

fn guessable(lines: &[String]) -> usize {
    lines
        .iter()
        .filter(|line| line.contains(": guessable-token: "))
        .count()
}

#[test]
fn finds_nothing_in_clean_code() {
    let folder = Folder::new(&[("main.rs", CLEAN)]);
    assert_eq!(folder.run(&[]), (0, vec![], vec![]));
}

#[test]
fn prints_the_place_the_rule_and_the_message() {
    let folder = Folder::new(&[("main.rs", BAD)]);
    let (code, out, err) = folder.run(&["."]);
    assert_eq!((code, out.len(), err.len()), (1, 1, 0));
    assert!(out[0].starts_with(FOUND), "{}", out[0]);
}

#[test]
fn runs_as_a_subcommand_of_cargo() {
    let folder = Folder::new(&[("a/main.rs", BAD), ("b/main.rs", BAD)]);
    let direct = folder.run(&["a"]);
    assert_eq!(folder.run(&["coding-kit", "a"]), direct);
    // Cargo itself finds the command on PATH, and gives it its name as the first argument.
    let bin = std::path::Path::new(env!("CARGO_BIN_EXE_cargo-coding-kit"))
        .parent()
        .unwrap();
    let paths = std::env::join_paths(
        [bin.to_owned()]
            .into_iter()
            .chain(std::env::split_paths(&std::env::var_os("PATH").unwrap())),
    );
    let mut cargo = Command::new(env!("CARGO"));
    let (code, out, _) = answer(
        cargo
            .args(["coding-kit", "a"])
            .current_dir(&folder.0)
            .env("PATH", paths.unwrap()),
    );
    assert_eq!((code, out), (1, direct.1));
}

#[test]
fn counts_characters_and_not_bytes() {
    let folder = Folder::new(&[(
        "main.rs",
        "fn a() { let x = \"éé\"; let token = fastrand::u64(..); }\n",
    )]);
    assert!(folder.run(&[]).1[0].starts_with("main.rs:1:36: "));
}

#[test]
fn gives_each_line_its_number() {
    let excused = BAD
        .replace("(..);\n", &format!("(..); {REASON}\n"))
        .replace('\n', "\r\n");
    let folder = Folder::new(&[
        ("bom.rs", &format!("\u{feff}{BAD}")),
        ("excused.rs", &excused),
        ("shebang.rs", &format!("#!/usr/bin/env cargo\n{BAD}")),
        ("windows.rs", &BAD.replace('\n', "\r\n")),
        ("attribute.rs", &format!("#![allow(unused)]\n{BAD}")),
    ]);
    let (_, out, err) = folder.run(&[]);
    assert_eq!(err, Vec::<String>::new());
    let places: Vec<&str> = out
        .iter()
        .filter_map(|line| line.split(": ").next())
        .collect();
    assert_eq!(
        places,
        [
            "attribute.rs:3:17",
            "bom.rs:2:17",
            "shebang.rs:3:17",
            "windows.rs:2:17"
        ]
    );
}

#[test]
fn accepts_a_file_that_is_only_a_shebang() {
    let folder = Folder::new(&[("main.rs", "#!/usr/bin/env cargo")]);
    assert_eq!(folder.run(&[]), (0, vec![], vec![]));
}

#[test]
fn never_skips_a_file_that_does_not_parse() {
    for (content, why) in [
        ("fn a( {}\n", "main.rs:1:"),
        ("fn a() {\n    let = 1;\n}\n", "main.rs:2:9: "),
        ("const A: &str = \"open;\n", "main.rs:1:17: "),
    ] {
        let folder = Folder::new(&[("main.rs", content), ("other.rs", BAD)]);
        let (code, out, err) = folder.run(&[]);
        assert_eq!((code, err.len()), (2, 1));
        assert!(
            err[0].starts_with(&format!("cargo-coding-kit: {why}")),
            "{}",
            err[0]
        );
        // The others are still checked.
        assert!(out[0].starts_with("other.rs:2:17: "));
    }
    let folder = Folder::new(&[]);
    folder.write("main.rs", b"// \xff\n");
    assert_eq!(
        folder.run(&[]).2,
        ["cargo-coding-kit: main.rs: not UTF-8 text"]
    );
}

#[test]
fn refuses_a_wrong_argument() {
    let folder = Folder::new(&[("main.rs", CLEAN)]);
    for (arguments, why) in [
        (&["--allow", "nonsense"][..], "no rule is named nonsense"),
        (&["--allow=allow"], "no rule is named allow"),
        (&["--allow"], "--allow needs a rule"),
        (&["--enable", "nonsense"], "no rule is named nonsense"),
        (&["--enable=allow"], "no rule is named allow"),
        (&["--enable"], "--enable needs a rule"),
        (&["--nonsense"], "no option --nonsense"),
        (&["gone"], "gone: no such file or folder"),
        (&["--", "--help"], "--help: no such file or folder"),
    ] {
        let (code, out, err) = folder.run(arguments);
        assert_eq!((code, out.len()), (2, 0));
        assert_eq!(err.last().unwrap(), &format!("cargo-coding-kit: {why}"));
    }
}

#[test]
fn says_what_it_does() {
    let folder = Folder::new(&[]);
    for arguments in [&["--help"][..], &["-h"], &["coding-kit", "--help"]] {
        let (code, out, _) = folder.run(arguments);
        assert_eq!(code, 0);
        assert!(
            out.iter()
                .any(|line| line.starts_with("  guessable-token: "))
        );
        let off = out
            .iter()
            .filter(|line| line.ends_with(" (off by default)"));
        assert_eq!(off.count(), 4);
    }
    let version = format!("cargo-coding-kit {}", env!("CARGO_PKG_VERSION"));
    assert_eq!(folder.run(&["--version"]), (0, vec![version], vec![]));
}

#[test]
fn refuses_to_check_nothing() {
    let folder = Folder::new(&[("README.md", "# No code\n")]);
    assert_eq!(
        folder.run(&[]),
        (
            2,
            vec![],
            vec!["cargo-coding-kit: .: no Rust file in it".to_owned()]
        )
    );
}

#[test]
fn reads_the_named_files_and_folders_once() {
    let folder = Folder::new(&[("a/one.rs", BAD), ("b/script", BAD), ("c/left.rs", BAD)]);
    let here = fs::canonicalize(&folder.0).unwrap().join("b/script");
    let (code, out, _) = folder.run(&["a", "./a/one.rs", here.to_str().unwrap()]);
    let files: Vec<&str> = out
        .iter()
        .filter_map(|line| line.split(':').next())
        .collect();
    assert_eq!((code, files), (1, vec!["a/one.rs", "b/script"]));
}

#[test]
fn leaves_out_what_belongs_to_a_tool_or_is_wrong_on_purpose() {
    let folder = Folder::new(&[
        (".cargo/x.rs", BAD),
        ("a/node_modules/x.rs", BAD),
        ("a/testdata/x.rs", BAD),
        ("target/x.rs", BAD),
        ("notes.txt", BAD),
        ("main.rs", CLEAN),
    ]);
    assert_eq!(folder.run(&[]), (0, vec![], vec![]));
    assert_eq!(folder.run(&["a/testdata"]).0, 1);
}

#[test]
fn says_that_it_cannot_read() {
    let folder = Folder::new(&[("main.rs", CLEAN), ("closed/x.rs", BAD)]);
    let set = |name: &str, mode| {
        fs::set_permissions(folder.0.join(name), fs::Permissions::from_mode(mode)).unwrap();
    };
    set("closed", 0);
    let (code, _, err) = folder.run(&[]);
    set("closed", 0o700);
    assert_eq!(code, 2);
    assert!(
        err[0].starts_with("cargo-coding-kit: closed: "),
        "{}",
        err[0]
    );
    set("main.rs", 0);
    let (code, _, err) = folder.run(&["main.rs"]);
    assert_eq!(code, 2);
    assert!(
        err[0].starts_with("cargo-coding-kit: main.rs: "),
        "{}",
        err[0]
    );
}

#[test]
fn never_passes_over_a_closed_folder() {
    for has_git in [false, true] {
        for mode in [0, 0o600] {
            for target in [".", "closed"] {
                let folder = Folder::new(&[("main.rs", CLEAN), ("closed/bad.rs", BAD)]);
                if has_git {
                    git(&folder, &["init", "-q"]);
                }
                let set = |mode| {
                    let closed = folder.0.join("closed");
                    fs::set_permissions(closed, fs::Permissions::from_mode(mode)).unwrap();
                };
                set(mode);
                let (code, _, err) = folder.run(&[target]);
                set(0o700);
                assert_eq!((code, err.len()), (2, 1), "{has_git} {mode} {target}");
                assert!(
                    err[0].contains("closed") && err[0].contains("Permission denied"),
                    "{}",
                    err[0]
                );
            }
        }
    }
}

#[test]
fn reads_a_folder_with_a_name_that_is_not_utf_8() {
    let folder = Folder::new(&[("main.rs", BAD)]);
    git(&folder, &["init", "-q"]);
    // Some file systems refuse the name, and the index takes it.
    let mut add = git_command(&folder)
        .args(["update-index", "--index-info"])
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    let blob = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
    let mut line = format!("100644 {blob}\t").into_bytes();
    line.extend(b"\xff.txt\n");
    add.stdin.take().unwrap().write_all(&line).unwrap();
    assert!(add.wait().unwrap().success());
    let (code, out, err) = folder.run(&[]);
    assert_eq!((code, out.len(), err.len()), (1, 1, 0), "{err:?}");
}

fn git_command(folder: &Folder) -> Command {
    let mut git = Command::new("git");
    for name in ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"] {
        git.env_remove(name);
    }
    git.current_dir(&folder.0);
    git
}

fn git(folder: &Folder, arguments: &[&str]) {
    assert!(
        git_command(folder)
            .args(arguments)
            .status()
            .unwrap()
            .success()
    );
}

#[test]
fn reads_what_git_tracks_or_would_add() {
    let folder = Folder::new(&[
        (".gitignore", "ignored/\n"),
        ("ignored/x.rs", BAD),
        ("app/tracked.rs", BAD),
        ("app/gone.rs", BAD),
        ("app/with space\n.rs", BAD),
        ("app/new.rs", BAD),
    ]);
    git(&folder, &["init", "-q"]);
    git(&folder, &["add", "app/tracked.rs", "app/gone.rs"]);
    fs::remove_file(folder.0.join("app/gone.rs")).unwrap();
    let (code, out, _) = folder.run(&[]);
    assert_eq!((code, guessable(&out)), (1, 3));
    assert!(!out.iter().any(|line| line.contains("ignored")));
    // A Git hook runs with the place of its own repository in the environment.
    let (_, out, _) = answer(
        command(&folder.0)
            .arg("app")
            .env("GIT_DIR", folder.0.join(".git")),
    );
    assert_eq!(guessable(&out), 3);
}

#[test]
fn skips_root_vendor_only_and_checks_nested_vendor_modules() {
    let folder = Folder::new(&[
        (
            "Cargo.toml",
            "[package]\nname = \"app\"\nversion = \"0.1.0\"\n",
        ),
        ("src/main.rs", "fn ok() {}\n"),
        ("src/vendor/onboarding.rs", BAD),
        ("vendor/dep/src/lib.rs", BAD),
    ]);
    // Root `vendor/` is skipped, while first-party `src/vendor/onboarding.rs` is checked.
    let (code, out, err) = folder.run(&[]);
    assert_eq!((code, out.len(), err.len()), (1, 1, 0), "{out:?} {err:?}");
    assert!(out[0].starts_with("src/vendor/onboarding.rs:"), "{out:?}");

    // Scanning `src` or `./src` directly MUST still scan `src/vendor/onboarding.rs`.
    for target in ["src", "./src"] {
        let (code, out, err) = folder.run(&[target]);
        assert_eq!(
            (code, out.len(), err.len()),
            (1, 1, 0),
            "{target}: {out:?} {err:?}"
        );
        assert!(
            out[0].starts_with("src/vendor/onboarding.rs:"),
            "{target}: {out:?}"
        );
    }

    // Naming a vendored folder or file directly still scans it.
    let (code, out, err) = folder.run(&["vendor/dep/src/lib.rs"]);
    assert_eq!((code, out.len(), err.len()), (1, 1, 0), "{err:?}");
    let (code, out, err) = folder.run(&["vendor"]);
    assert_eq!((code, out.len(), err.len()), (1, 1, 0), "{err:?}");

    // Custom Cargo-configured vendor directory in `.cargo/config.toml` is also skipped.
    let custom = Folder::new(&[
        (
            ".cargo/config.toml",
            "[source.vendored-sources]\ndirectory = \"third_party/crates\"\n",
        ),
        ("src/vendor/onboarding.rs", "fn ok() {}\n"),
        ("third_party/crates/dep/src/lib.rs", BAD),
    ]);
    assert_eq!(custom.run(&[]), (0, vec![], vec![]));
}

#[test]
fn works_without_git() {
    let folder = Folder::new(&[("main.rs", BAD)]);
    assert_eq!(answer(command(&folder.0).env("PATH", "")).0, 1);
}

#[test]
fn turns_a_rule_off() {
    let folder = Folder::new(&[("main.rs", BAD), ("other.rs", BAD)]);
    let clean = (0, vec![], vec![]);
    assert_eq!(folder.run(&["--allow", "guessable-token"]), clean);
    let (code, out, _) = folder.run(&["--allow", "guessable-token:./main.rs"]);
    assert_eq!((code, out.len()), (1, 1));
    assert!(out[0].starts_with("other.rs:"));
    let both = [
        "--allow=guessable-token:main.rs",
        "--allow=guessable-token:other.rs",
    ];
    assert_eq!(folder.run(&both), clean);
}

#[test]
fn an_optional_rule_runs_only_when_it_is_enabled() {
    for (rule, line) in [
        ("blocking-in-async", "std::thread::sleep(WAIT);"),
        ("detached-spawn", "tokio::spawn(work());"),
        ("unbounded-channel", "let (tx, rx) = flume::unbounded();"),
        (
            "write-needs-where",
            "sqlx::query(\"DELETE FROM users\").execute(pool).await?;",
        ),
    ] {
        let code = format!("async fn a() {{\n    {line}\n}}\n");
        let folder = Folder::new(&[("main.rs", &code)]);
        let clean = (0, vec![], vec![]);
        assert_eq!(folder.run(&[]), clean);
        let enable = format!("--enable={rule}");
        for arguments in [&["--enable", rule][..], &[&enable]] {
            let (code, out, _) = folder.run(arguments);
            assert_eq!((code, out.len()), (1, 1));
            assert!(out[0].starts_with("main.rs:2:"), "{out:?}");
            assert!(out[0].contains(&format!(": {rule}: ")), "{out:?}");
        }
        let except = format!("--allow={rule}:main.rs");
        assert_eq!(folder.run(&[&enable, &except]), clean);
        // An exception in the code is right in both runs.
        let excused = code.replace(
            "    ",
            &format!("    // coding-kit: allow[{rule}] -- why\n    "),
        );
        let folder = Folder::new(&[("main.rs", &excused)]);
        assert_eq!(folder.run(&[]), clean);
        assert_eq!(folder.run(&[&enable]), clean);
    }
}

#[test]
fn an_exception_with_a_reason_excuses_its_line() {
    let token = "let token = fastrand::u64(..);";
    for body in [
        format!("{token} {REASON}"),
        format!("{token} // More words. {REASON}"),
        format!("{token} /* a /* b */ // c */ {REASON}"),
        format!("{REASON}\n    {token}"),
        format!("{REASON}\n    // More words.\n    {token}"),
    ] {
        let folder = Folder::new(&[("main.rs", &format!("fn a() {{\n    {body}\n}}\n"))]);
        assert_eq!(folder.run(&[]), (0, vec![], vec![]), "{body}");
        // A rule that is off leaves no exception unused.
        assert_eq!(
            folder.run(&["--allow", "guessable-token"]),
            (0, vec![], vec![])
        );
    }
}

#[test]
fn a_wrong_exception_excuses_nothing() {
    let no_reason = "say why: allow[guessable-token] -- the reason";
    let no_rule = "name the rule: allow[rule] -- the reason";
    for (comment, why) in [
        ("allow[guessable-token]", no_reason),
        ("allow[guessable-token] -- ", no_reason),
        ("allow[guessable-token] because", no_reason),
        ("allow[nonsense] -- why", "no rule is named nonsense"),
        ("allow -- why", no_rule),
        ("allow[] -- why", no_rule),
    ] {
        let text = BAD.replace("(..);", &format!("(..); // coding-kit: {comment}"));
        let (code, out, _) = Folder::new(&[("main.rs", &text)]).run(&[]);
        assert_eq!((code, out.len()), (1, 2));
        assert!(out[0].starts_with(FOUND));
        assert_eq!(out[1], format!("main.rs:2:36: allow: {why}"));
    }
}

#[test]
fn an_unused_exception_is_a_finding() {
    let token = "let token = fastrand::u64(..);";
    for (body, all) in [
        (format!("let x = 1; {REASON}"), 1),
        (format!("{REASON}\n\n    {token}"), 2),
        // Beside code it covers its own line, and not the next one too.
        (format!("let x = 1; {REASON}\n    {token}"), 2),
        (format!("{token}\n    {REASON}"), 2),
    ] {
        let text = format!("fn a() {{\n    {body}\n}}\n");
        let (_, out, _) = Folder::new(&[("main.rs", &text)]).run(&[]);
        let unused = "allow: guessable-token finds nothing here, so delete the exception";
        assert_eq!(
            out.iter().filter(|line| line.ends_with(unused)).count(),
            1,
            "{body}"
        );
        assert_eq!(out.len(), all, "{body}");
    }
}

#[test]
fn reads_no_exception_in_a_string_or_in_docs() {
    let text = format!(
        "/// {REASON}\nfn a() {{\n    let token = format!(\"{REASON}{{}}\", fastrand::u64(..));\n}}\n"
    );
    let (code, out, _) = Folder::new(&[("main.rs", &text)]).run(&[]);
    assert_eq!((code, out.len()), (1, 1));
}

#[test]
fn two_exceptions_can_stand_above_one_line() {
    let hidden = "// coding-kit: allow[invisible-characters] -- a sample";
    let text = format!(
        "fn a() {{\n    {REASON}\n    {hidden}\n    let token = format!(\"\u{200b}{{}}\", fastrand::u64(..));\n}}\n"
    );
    assert_eq!(
        Folder::new(&[("main.rs", &text)]).run(&[]),
        (0, vec![], vec![])
    );
}
