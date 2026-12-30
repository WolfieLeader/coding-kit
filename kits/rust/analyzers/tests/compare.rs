mod common;

use std::fs;
use std::os::unix::fs::symlink;
use std::path::Path;

use common::Folder;

/// Reference CLI program to port: says hello, counts stdin bytes, transforms a file, prints cwd,
/// or exits 2 on unknown commands.
const OLD: &str = r#"case "$1" in
hello) echo "hello $2" ;;
count) wc -c | tr -d ' ' ;;
save) tr a-z A-Z <in.txt >out.txt ;;
where) pwd ;;
stamp) echo "2026-12-30T10:15:30Z id=550e8400-e29b-41d4-a716-446655440000 elapsed=12ms" ;;
*) echo "unknown command $1" >&2; exit 2 ;;
esac
"#;

const HELLO: &str = r#"{ "name": "hello", "args": ["hello", "you"] }"#;
const COUNT: &str = r#"{ "name": "count", "args": ["count"], "stdin": "abc" }"#;
const SAVE: &str = r#"{ "name": "save", "args": ["save"], "files": "cases/one" }"#;
const WHERE: &str = r#"{ "name": "where", "args": ["where"] }"#;
const BAD: &str = r#"{ "name": "bad", "args": ["nope"] }"#;

fn make_port(old: &str, new: &str, extra_top: &str, cases: &str) -> Folder {
    let port = format!(
        "{{ \"old\": [\"sh\", \"$ROOT/old.sh\"], \"new\": [\"sh\", \"$ROOT/new.sh\"], {extra_top}\"cases\": [{cases}] }}"
    );
    Folder::new(&[
        ("cases/one/in.txt", "text"),
        ("cases/one/deep/keep.txt", "deep"),
        ("old.sh", old),
        ("new.sh", new),
        ("port.json", &port),
    ])
}

fn run_compare(folder: &Folder, extra_args: &[&str]) -> (i32, String, String) {
    let mut args = vec!["compare"];
    args.extend_from_slice(extra_args);
    args.push("port.json");
    let (code, out, err) = folder.run(&args);
    (code, out.join("\n"), err.join("\n"))
}

#[test]
fn matching_programs_pass() {
    let folder = make_port(
        OLD,
        OLD,
        "",
        &format!("{HELLO}, {COUNT}, {SAVE}, {WHERE}, {BAD}"),
    );
    let (code, out, err) = run_compare(&folder, &[]);
    assert_eq!(code, 0, "err={err}\nout={out}");
    assert_eq!(
        out,
        "5 cases: 0 failed, 0 refused so far, 0 different on purpose"
    );
    assert!(err.is_empty());
}

#[test]
fn detects_diff_in_exit_stdout_stderr_and_files() {
    let all = format!("{HELLO}, {COUNT}, {SAVE}, {BAD}");
    for (from, to, want) in [
        (
            "echo \"hello",
            "echo \"Hello",
            "hello: stdout differs, line 1: old \"hello you\", new \"Hello you\"",
        ),
        (
            "unknown",
            "bad",
            "bad: stderr differs, line 1: old \"unknown command nope\", new \"bad command nope\"",
        ),
        (
            "exit 2",
            "exit 1",
            "bad: exit differs, line 1: old \"2\", new \"1\"",
        ),
        (
            "tr a-z A-Z",
            "cat",
            "save: files differs, line 1: old \"out.txt 644: TEXT\", new \"out.txt 644: text\"",
        ),
        (
            ">out.txt",
            ">out.txt; chmod 600 out.txt",
            "save: files differs, line 1: old \"out.txt 644: TEXT\", new \"out.txt 600: TEXT\"",
        ),
        (
            ">out.txt",
            ">out.txt; rm in.txt",
            "save: files differs, line 2: old (the end), new \"in.txt is gone\"",
        ),
    ] {
        let folder = make_port(OLD, &OLD.replace(from, to), "", &all);
        let (code, out, _) = run_compare(&folder, &[]);
        assert_eq!(code, 1, "{from} -> {to}");
        assert_eq!(
            out,
            format!("{want}\n4 cases: 1 failed, 0 refused so far, 0 different on purpose")
        );
    }
}

#[test]
fn non_utf8_bytes_never_match_utf8_text() {
    let old = OLD.replace("echo \"hello $2\"", "printf 'caf\\303\\251'");
    let new = OLD.replace("echo \"hello $2\"", "printf 'caf\\351'");
    let folder = make_port(&old, &new, "", &format!("{HELLO}, {COUNT}"));
    let (code, out, _) = run_compare(&folder, &[]);
    assert_eq!(code, 1);
    assert!(
        out.contains("hello: stdout differs, line 1: old \"café\", new \"(not UTF-8) caf\\xe9\""),
        "{out}"
    );
}

#[test]
fn differs_accepts_reason_and_fails_when_stale() {
    let meant = r#"{ "name": "bad", "args": ["nope"], "differs": { "stderr": "Shorter" } }"#;
    let folder = make_port(
        OLD,
        &OLD.replace("unknown", "bad"),
        "",
        &format!("{HELLO}, {meant}"),
    );
    assert_eq!(run_compare(&folder, &[]).0, 0);

    // Other part still fails.
    let folder = make_port(
        OLD,
        &OLD.replace("unknown", "bad").replace("exit 2", "exit 1"),
        "",
        &format!("{HELLO}, {meant}"),
    );
    let (code, out, _) = run_compare(&folder, &[]);
    assert_eq!(code, 1);
    assert!(out.contains("bad: exit differs"), "{out}");

    // Stale differs fails once parts agree again.
    let folder = make_port(OLD, OLD, "", &format!("{HELLO}, {meant}"));
    let (code, out, _) = run_compare(&folder, &[]);
    assert_eq!(code, 1);
    assert_eq!(
        out,
        "bad: stderr agrees now, so drop its reason in differs\n2 cases: 1 failed, 0 refused so far, 1 different on purpose"
    );
}

#[test]
fn refused_checks_exit_stdout_stderr_and_no_file_changes() {
    let later =
        r#"{ "name": "save", "args": ["save"], "files": "cases/one", "refused": "not yet" }"#;
    let does = "tr a-z A-Z <in.txt >out.txt";

    // Clean refusal passes.
    let folder = make_port(
        OLD,
        &OLD.replace(does, "echo 'save: not yet' >&2; exit 1"),
        "",
        &format!("{HELLO}, {later}"),
    );
    assert_eq!(run_compare(&folder, &[]).0, 0);

    // Wrong refusals fail (exit 0, stdout printed, wrong stderr, or file side-effect).
    for wrong in [
        "echo 0",
        "exit 1",
        "echo 'not yet' >&2",
        "echo 'not yet' >&2; echo x >out.txt; exit 1",
    ] {
        let folder = make_port(
            OLD,
            &OLD.replace(does, wrong),
            "",
            &format!("{HELLO}, {later}"),
        );
        let (code, out, _) = run_compare(&folder, &[]);
        assert_eq!(code, 1, "{wrong}");
        assert!(out.contains("save: has to refuse this"), "{wrong}: {out}");
    }

    // Once implemented, stale refused fails.
    let folder = make_port(OLD, OLD, "", &format!("{HELLO}, {later}"));
    let (code, out, _) = run_compare(&folder, &[]);
    assert_eq!(code, 1);
    assert!(
        out.contains("save: works now, so drop its refused"),
        "{out}"
    );
}

#[test]
fn no_reason_covers_crash() {
    let meant = r#"{ "name": "bad", "args": ["nope"], "differs": { "exit": "Other", "stderr": "Shorter" } }"#;
    let folder = make_port(
        OLD,
        &OLD.replace("exit 2", "kill -9 $$"),
        "",
        &format!("{HELLO}, {meant}"),
    );
    let (code, out, _) = run_compare(&folder, &[]);
    assert_eq!(code, 1);
    assert!(
        out.contains("bad: the new program was killed by signal 9"),
        "{out}"
    );
}

#[test]
fn detects_nondeterministic_and_constant_old_oracle() {
    // Nondeterministic old program.
    let unsteady = OLD.replace("echo \"hello $2\"", "echo $$");
    let folder = make_port(&unsteady, OLD, "", &format!("{HELLO}, {COUNT}"));
    let (code, out, _) = run_compare(&folder, &[]);
    assert_eq!(code, 1);
    assert!(
        out.contains("hello: the old program's own stdout changes between two runs"),
        "{out}"
    );

    // Constant old program answering identically to every case.
    let same = r#"{ "name": "with files", "args": ["nope"], "files": "cases/one" }"#;
    let folder = make_port(OLD, OLD, "", &format!("{BAD}, {same}"));
    let (code, out, _) = run_compare(&folder, &[]);
    assert_eq!(code, 1);
    assert!(
        out.contains("the old program gives every case the same answer"),
        "{out}"
    );
}

#[test]
fn rejects_invalid_port_and_escaping_symlinks() {
    for (cases, want) in [
        ("", "nothing is compared"),
        (r#"{ "name": "a", "difers": {} }"#, "unknown field"),
        (
            r#"{ "name": "a", "differs": { "stdout": "" } }"#,
            "a: say why stdout differs",
        ),
        (
            r#"{ "name": "a" }, { "name": "a" }"#,
            "two cases are called \"a\"",
        ),
        (
            r#"{ "name": "a", "files": "cases/two" }"#,
            "a: files is no folder",
        ),
    ] {
        let folder = make_port(OLD, OLD, "", cases);
        let (code, out, err) = run_compare(&folder, &[]);
        assert_eq!(code, 2, "{cases}: out={out} err={err}");
        assert!(err.contains(want) || out.contains(want), "{cases}: {err}");
    }

    // Symlink escaping cases folder is refused.
    for (target, ok) in [
        ("keep.txt", true),
        ("../in.txt", false),
        ("/etc/hosts", false),
    ] {
        let folder = make_port(OLD, OLD, "", &format!("{HELLO}, {SAVE}"));
        symlink(target, folder.0.join("cases/one/deep/link")).unwrap();
        let (code, _out, err) = run_compare(&folder, &[]);
        if ok {
            assert_eq!(code, 0, "{target}: {err}");
        } else {
            assert_eq!(code, 2, "{target}: {err}");
            assert!(
                err.contains("can lead out of the folder"),
                "{target}: {err}"
            );
        }
    }
}

#[test]
fn passing_ratchet_catches_regressions_and_updates_upward() {
    let folder = make_port(OLD, OLD, "", &format!("{HELLO}, {COUNT}, {SAVE}"));
    let passing = folder.0.join("passing.txt");

    // --update-passing writes all passing cases.
    let (code, out, err) = run_compare(
        &folder,
        &["--passing", passing.to_str().unwrap(), "--update-passing"],
    );
    assert_eq!(code, 0, "out={out} err={err}");
    let saved = fs::read_to_string(&passing).unwrap();
    assert_eq!(saved, "count\nhello\nsave\n");

    // Running again with --passing passes cleanly.
    assert_eq!(
        run_compare(&folder, &["--passing", passing.to_str().unwrap()]).0,
        0
    );

    // Regressing one previously passing case triggers the ratchet.
    fs::write(
        folder.0.join("new.sh"),
        OLD.replace("echo \"hello $2\"", "echo \"broken\""),
    )
    .unwrap();
    let (code, out, _) = run_compare(&folder, &["--passing", passing.to_str().unwrap()]);
    assert_eq!(code, 1);
    assert!(out.contains("hello: regressed"), "{out}");

    // Downgrading a previously passing case to `refused` ALSO triggers the ratchet!
    let downgraded = format!(
        "{{ \"old\": [\"sh\", \"$ROOT/old.sh\"], \"new\": [\"sh\", \"$ROOT/new.sh\"], \"cases\": [{COUNT}, {SAVE}, {{ \"name\": \"hello\", \"args\": [\"hello\", \"you\"], \"refused\": \"not yet\" }}] }}"
    );
    fs::write(folder.0.join("port.json"), downgraded).unwrap();
    fs::write(
        folder.0.join("new.sh"),
        OLD.replace("echo \"hello $2\"", "echo 'not yet' >&2; exit 1"),
    )
    .unwrap();
    let (code, out, _) = run_compare(&folder, &["--passing", passing.to_str().unwrap()]);
    assert_eq!(code, 1);
    assert!(out.contains("hello: regressed to refused"), "{out}");

    // Deleting a previously passing case from port.json ALSO triggers the ratchet!
    let dropped = format!(
        "{{ \"old\": [\"sh\", \"$ROOT/old.sh\"], \"new\": [\"sh\", \"$ROOT/new.sh\"], \"cases\": [{COUNT}, {SAVE}] }}"
    );
    fs::write(folder.0.join("port.json"), dropped).unwrap();
    fs::write(folder.0.join("new.sh"), OLD).unwrap();
    let (code, out, _) = run_compare(&folder, &["--passing", passing.to_str().unwrap()]);
    assert_eq!(code, 1);
    assert!(out.contains("hello: missing from port.json"), "{out}");
}

#[test]
fn cheat_self_check_verifies_suite_rejects_broken_binary() {
    let cases = format!("{HELLO}, {COUNT}");
    // 1. A broken cheat binary is caught -> suite passes!
    let folder = make_port(
        OLD,
        OLD,
        "\"cheat\": [\"sh\", \"$ROOT/cheat.sh\"], ",
        &cases,
    );
    fs::write(
        folder.0.join("cheat.sh"),
        OLD.replace("echo \"hello $2\"", "echo wrong"),
    )
    .unwrap();
    let (code, out, err) = run_compare(&folder, &[]);
    assert_eq!(code, 0, "out={out} err={err}");
    assert!(out.contains("cheat caught"), "{out}");

    // 2. If the cheat binary passes every case, the suite itself fails!
    fs::write(folder.0.join("cheat.sh"), OLD).unwrap();
    let (code, out, _) = run_compare(&folder, &[]);
    assert_eq!(code, 1, "{out}");
    assert!(out.contains("cheat self-check failed"), "{out}");

    // 3. CLI `--cheat` overrides/supplies the cheat binary too.
    let folder = make_port(OLD, OLD, "", &cases);
    fs::write(
        folder.0.join("broken.sh"),
        OLD.replace("echo \"hello $2\"", "echo oops"),
    )
    .unwrap();
    let (code, out, err) = run_compare(&folder, &["--cheat", "sh", "--cheat", "$ROOT/broken.sh"]);
    assert_eq!(code, 0, "out={out} err={err}");
    assert!(out.contains("cheat caught"), "{out}");
}

#[test]
fn output_normalizers_scrub_volatile_timestamps_uuids_and_spans() {
    let old = OLD;
    let new = OLD.replace(
        "2026-12-30T10:15:30Z id=550e8400-e29b-41d4-a716-446655440000 elapsed=12ms",
        "2026-12-31T23:59:59.123+02:00 id=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee elapsed=987ms",
    );
    let stamp_case = r#"{ "name": "stamp", "args": ["stamp"] }"#;
    let norm = r#""normalize": [
        { "builtin": "iso-timestamp" },
        { "builtin": "uuid" },
        { "prefix": "elapsed=", "suffix": "ms", "with": "elapsed=<MS>ms" }
    ], "#;
    let folder = make_port(old, &new, norm, &format!("{HELLO}, {stamp_case}"));
    let (code, out, err) = run_compare(&folder, &[]);
    assert_eq!(code, 0, "out={out} err={err}");

    // Without normalizers, the volatile output fails.
    let folder_raw = make_port(old, &new, "", &format!("{HELLO}, {stamp_case}"));
    assert_eq!(run_compare(&folder_raw, &[]).0, 1);

    // Literal replace normalizer also works.
    let folder_lit = make_port(
        OLD,
        &OLD.replace("hello $2", "hi $2"),
        r#""normalize": [{ "replace": "hi ", "with": "hello " }], "#,
        &format!("{HELLO}, {COUNT}"),
    );
    assert_eq!(run_compare(&folder_lit, &[]).0, 0);
}

#[test]
fn compare_help_and_missing_args() {
    let folder = Folder::new(&[("main.rs", "fn main() {}\n")]);
    let (code, out, err) = folder.run(&["compare", "--help"]);
    assert_eq!(code, 0, "{err:?}");
    assert!(
        out.iter()
            .any(|l| l.contains("usage: cargo coding-kit compare"))
    );
    for bad_args in [
        &["compare"][..],
        &["compare", "--update-passing", "port.json"],
        &["compare", "--unknown", "port.json"],
        &["compare", "--passing"],
        &["compare", "--cheat"],
        &["compare", "a.json", "b.json"],
        &["compare", "--passing=missing.txt", "missing.json"],
    ] {
        let (code, _, err) = folder.run(bad_args);
        assert_eq!(code, 2, "{bad_args:?}: {err:?}");
    }
    let _ = Path::new(".");
}

#[test]
fn rejects_bad_commands_and_normalizer_configs() {
    // Missing binary fails with exit 2.
    let missing_bin = Folder::new(&[(
        "port.json",
        r#"{ "old": ["true"], "new": ["no-such-compare-bin-xyz"], "cases": [{ "name": "a" }] }"#,
    )]);
    assert_eq!(run_compare(&missing_bin, &[]).0, 2);

    // Same old and new fails with exit 2.
    let same = Folder::new(&[(
        "port.json",
        r#"{ "old": ["true"], "new": ["true"], "cases": [{ "name": "a" }] }"#,
    )]);
    let (code, _, err) = run_compare(&same, &[]);
    assert_eq!(code, 2);
    assert!(err.contains("same command"), "{err}");

    // Same old and cheat fails with exit 2.
    let same_cheat = Folder::new(&[(
        "port.json",
        r#"{ "old": ["true"], "new": ["false"], "cheat": ["true"], "cases": [{ "name": "a" }] }"#,
    )]);
    assert_eq!(run_compare(&same_cheat, &[]).0, 2);

    // Invalid normalizer configs fail with exit 2.
    for norm in [
        r#"[{ "builtin": "nope" }]"#,
        r#"[{ "replace": "", "with": "x" }]"#,
        r#"[{ "prefix": "a", "suffix": "b" }]"#,
        r#"[{ "parts": ["nope"], "builtin": "uuid" }]"#,
        r#"[{}]"#,
    ] {
        let port = format!(
            "{{ \"old\": [\"true\"], \"new\": [\"false\"], \"normalize\": {norm}, \"cases\": [{{ \"name\": \"a\" }}] }}"
        );
        let f = Folder::new(&[("port.json", &port)]);
        assert_eq!(run_compare(&f, &[]).0, 2, "{norm}");
    }

    // Shorthand string normalizer and per-part filter work.
    let folder = make_port(
        OLD,
        &OLD.replace(
            "2026-12-30T10:15:30Z id=550e8400-e29b-41d4-a716-446655440000 elapsed=12ms",
            "2026-12-31T23:59:59Z id=11111111-2222-3333-4444-555555555555 elapsed=12ms",
        ),
        "",
        &format!(
            "{HELLO}, {{ \"name\": \"stamp\", \"args\": [\"stamp\"], \"normalize\": [\"iso-timestamp\", {{ \"builtin\": \"uuid\", \"parts\": [\"stdout\"] }}] }}"
        ),
    );
    assert_eq!(run_compare(&folder, &[]).0, 0);

    // Missing passing file without --update-passing exits 2.
    assert_eq!(
        run_compare(&folder, &["--passing=no-such-passing.txt"]).0,
        2
    );
    // --cheat= shorthand works.
    let (code, _, _) = run_compare(&folder, &["--cheat=false"]);
    assert_eq!(code, 0);
}

#[test]
fn hardening_depth_normalizer_delimiters_and_hash_case_ratchet() {
    // Deeply nested JSON exits 2 cleanly instead of overflowing the stack.
    let deep = "[".repeat(200_000);
    let deep_folder = Folder::new(&[("port.json", &deep)]);
    let (code, _, err) = run_compare(&deep_folder, &[]);
    assert_eq!(code, 2, "deep JSON must exit 2: {err}");
    assert!(err.contains("nesting"), "{err}");

    // `temp-path` stops at `;` so trailing status fields still catch mismatches.
    let old_path = "#!/bin/sh\necho '/tmp/run-1/out.txt;rows=5;status=OK'\n";
    let new_path = "#!/bin/sh\necho '/tmp/run-2/out.txt;rows=0;status=FAILED'\n";
    let tp_folder = make_port(
        old_path,
        new_path,
        r#""normalize": ["temp-path"], "#,
        r#"{ "name": "a" }, { "name": "b", "args": ["x"] }"#,
    );
    let (code, out, _) = run_compare(&tp_folder, &[]);
    assert_eq!(
        code, 1,
        "temp-path must not swallow ;rows=0;status=FAILED: {out}"
    );

    // `iso-timestamp` rejects invalid calendar dates like 9999-99-99T99:99:99.
    let old_ts = "#!/bin/sh\necho '9999-99-99T99:99:99'\n";
    let new_ts = "#!/bin/sh\necho '2026-12-30T10:00:00'\n";
    let ts_folder = make_port(
        old_ts,
        new_ts,
        r#""normalize": ["iso-timestamp"], "#,
        r#"{ "name": "a" }, { "name": "b", "args": ["x"] }"#,
    );
    let (code, out, _) = run_compare(&ts_folder, &[]);
    assert_eq!(
        code, 1,
        "invalid calendar timestamp must not normalize: {out}"
    );

    // Case name starting with `#` must not silently vanish in `--passing`.
    let hash_cases = r##"{ "name": "#1-header", "args": ["hello", "world"] }, { "name": "count", "args": ["count"] }"##;
    let hash_folder = make_port(OLD, OLD, "", hash_cases);
    let (code, out, err) = run_compare(
        &hash_folder,
        &["--passing", "passing.txt", "--update-passing"],
    );
    assert_eq!(code, 0, "out={out} err={err}");
    // Now break `#1-header`: ratchet must still catch the regression!
    fs::write(
        hash_folder.0.join("new.sh"),
        OLD.replace("echo \"hello $2\"", "echo broken"),
    )
    .unwrap();
    let (code, out, _) = run_compare(&hash_folder, &["--passing", "passing.txt"]);
    assert_eq!(code, 1, "{out}");
    assert!(out.contains("#1-header: regressed"), "{out}");

    // Case names with leading/trailing whitespace exit 2 cleanly (cannot hide `#` comments).
    let padded = Folder::new(&[(
        "port.json",
        r#"{ "old": ["true"], "new": ["false"], "cases": [{ "name": " #x" }] }"#,
    )]);
    let (code, _, err) = run_compare(&padded, &[]);
    assert_eq!(code, 2, "{err}");
    assert!(err.contains("whitespace"), "{err}");

    // Large JSON string (~400 KB) parses in linear time (not O(n^2)).
    let huge = "a".repeat(400_000);
    let huge_port = format!(
        r#"{{ "old": ["sh", "-c", "cat"], "new": ["sh", "-c", "cat"], "cases": [{{ "name": "big", "stdin": "{huge}" }}] }}"#
    );
    let huge_folder = Folder::new(&[("port.json", &huge_port)]);
    let started = std::time::Instant::now();
    // old == new triggers exit 2 immediately after JSON parsing; we verify parsing is fast.
    let (code, _, _) = run_compare(&huge_folder, &[]);
    assert_eq!(code, 2);
    assert!(
        started.elapsed() < std::time::Duration::from_secs(1),
        "400KB JSON parse took {:?}",
        started.elapsed()
    );
}
