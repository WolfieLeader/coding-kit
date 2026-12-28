mod common;

use common::Folder;

/// The lines that get a report.
fn lines(path: &str, code: &str) -> Vec<usize> {
    let (_, out, err) = Folder::new(&[(path, code)]).run(&[]);
    assert!(err.is_empty(), "{err:?}: {code}");
    out.iter()
        .map(|line| line.split(':').nth(1).unwrap().parse().unwrap())
        .collect()
}

fn in_function(body: &str) -> String {
    format!("use rand::rngs::{{SmallRng as Small, StdRng}};\nfn a() {{ {body} }}\n")
}

#[test]
fn reports_a_guessable_token() {
    for body in [
        "let token = fastrand::u64(..);",
        "let mut token: u64 = fastrand::u64(..);",
        "let token = format!(\"{}\", fastrand::u64(..));",
        "let token = format!(\"{:x}{:x}\", now, fastrand::u64(..));",
        "let token = fastrand::u64(..).to_string();",
        "let token = std::iter::repeat_with(fastrand::alphanumeric).take(8).collect::<String>();",
        "let token: String = (0..8).map(|_| fastrand::alphanumeric()).collect();",
        "let token: String = (0..8).map(|_| LETTERS[fastrand::usize(..26)] as char).collect();",
        "let token = std::array::from_fn(|_| fastrand::u8(..));",
        "let token = [fastrand::u8(..), 1];",
        "let token = (fastrand::u8(..), 1);",
        "let token = vec![fastrand::u8(..); 8];",
        "let token = [fastrand::u8(..); 8];",
        "let token = hex::encode(&fastrand::u64(..).to_be_bytes());",
        "let token = BASE64.encode(fastrand::u64(..).to_be_bytes());",
        "let token = Token(fastrand::u64(..));",
        "let token = Uuid::from_u128(fastrand::u128(..));",
        "let token = now ^ (fastrand::u64(..) as u32);",
        "let token = if a { b } else { fastrand::u64(..) };",
        "let token = match a { B => b, _ => { fastrand::u64(..) } };",
        "let token = unsafe { fastrand::u64(..) };",
        "let token = -fastrand::i64(..);",
        "let token = fastrand::Rng::new().u64(..);",
        "let token = Small::try_from_rng(&mut a)?.random::<u64>();",
        "let token = StdRng::seed_from_u64(4).next_u64();",
        "let token = Pcg64::new(1, 2).r#gen::<u64>();",
        "self.reset_token = fastrand::u64(..);",
        "session[\"csrf\"] = fastrand::u64(..);",
        "User { password: fastrand::u64(..) };",
        "send(json!({ \"user\": { \"otp\": fastrand::u64(..) } }));",
        "info!(\"{}\", User { password: fastrand::u64(..) });",
        "fastrand::fill(&mut token);",
        "let mut g = Small::from_os_rng(); g.fill_bytes(&mut token[..]);",
        "let mut token = String::new(); for _ in 0..8 { token.push(LETTERS[fastrand::usize(..)]); }",
        "let mut token = 0; token += fastrand::u64(..);",
    ] {
        assert_eq!(lines("main.rs", &in_function(body)), [2], "{body}");
    }
}

#[test]
fn passes_what_is_no_guessable_token() {
    for body in [
        "let wait = fastrand::u64(..);",
        "let token = fastrand::choice(&tokens);",
        "let token = tokens[fastrand::usize(..tokens.len())];",
        "let token = rand::random::<u128>();",
        "let token = rand::rng().random::<u128>(); let x: SmallRng;",
        "let next_token = fastrand::u64(..);",
        "let token_count = fastrand::u64(..);",
        "let token = fastrand::u64(..) < 5;",
        "let token = fastrand::u64(..).is_power_of_two();",
        "let token = fetch(fastrand::u64(..));",
        "let token = (|| 1)() + 1; fastrand::u64(..);",
        "let token = fastrand::seed(4);",
        "let token; let (token, b) = fastrand::u64(..);",
        "let token = Small::from_os_rng();",
        "json!({ \"name\": fastrand::u64(..) });",
        "let token = json!([1, 2]); fastrand::seed(1);",
        "let mut x = 0; x += fastrand::u64(..); x -= 1; a.push(1);",
    ] {
        assert_eq!(lines("main.rs", &in_function(body)), [0_usize; 0], "{body}");
    }
}

#[test]
fn reads_a_file_that_names_no_trait() {
    let code = "use rand::prelude::*;\nfn a() { let token = Lcg64Xsh32::from_rng(&mut rand::rng()).next_u64(); }\n";
    assert_eq!(lines("main.rs", code), [2]);
}

#[test]
fn follows_a_number() {
    let others = "
fn text(n: usize) -> String { repeat_with(fastrand::alphanumeric).take(n).collect() }
fn pick() -> char { fastrand::choice(LETTERS) }
";
    for (body, reported) in [
        ("let text = fastrand::u64(..);\nlet token = text;", vec![2]),
        (
            "let text = fastrand::u64(..);\nlet text = 1;\nlet token = text;",
            vec![],
        ),
        (
            "let text = fastrand::u64(..);\nlet token = format!(\"{text}\");",
            vec![2],
        ),
        (
            "let n = fastrand::usize(..);\nlet token = tokens[n];",
            vec![],
        ),
        ("let token = small.random::<u64>();", vec![2]),
        ("let token = quick.u64(..);", vec![2]),
        ("let token = any.random::<u64>();", vec![]),
        ("let token = small.choice(tokens);", vec![]),
        (
            "let mut g = Small::seed_from_u64(1);\nlet token = g.random::<u64>();",
            vec![3],
        ),
        ("let token = text(8);", vec![2]),
        ("let token = Self::text(8);", vec![2]),
        ("let token = self.text(8);", vec![2]),
        ("let token = other.text(8);", vec![]),
        ("let token = pick();", vec![]),
        ("fn b() { let token = fastrand::u64(..); }", vec![2]),
    ] {
        let code = format!(
            "fn a(&self, small: &mut SmallRng, quick: fastrand::Rng, any: &mut impl Rng, f: fn()) {{\n{body}\n}}"
        );
        let code = format!("impl A {{ {code} }} use rand::rngs::SmallRng as Small; {others}");
        assert_eq!(lines("main.rs", &code), reported, "{body}");
    }
}

#[test]
fn reports_what_a_function_with_the_name_returns() {
    let code = "fn reset_token() -> u64 {\n    if a {\n        return fastrand::u64(..);\n    }\n    b\n}\n";
    assert_eq!(lines("main.rs", code), [3]);
    // The function that is reported is not reported again where it is called.
    assert_eq!(
        lines(
            "main.rs",
            &format!("{code}fn a() {{ let token = reset_token(); }}")
        ),
        [3]
    );
}

#[test]
fn leaves_the_tokens_of_tests_alone() {
    let code = "fn a() { let token = fastrand::u64(..); assert!(token > 0); }";
    assert_eq!(lines("tests/users.rs", code), [0_usize; 0]);
    assert_eq!(lines("src/users/test.rs", code), [0_usize; 0]);
    assert_eq!(
        lines("src/users.rs", &format!("#![cfg(test)]\n{code}")),
        [0_usize; 0]
    );
    assert_eq!(
        lines("src/users.rs", &format!("#[test] {code}")),
        [0_usize; 0]
    );
    assert_eq!(
        lines(
            "src/users.rs",
            &format!("#[cfg(test)] mod tests {{ {code} }}")
        ),
        [0_usize; 0]
    );
}

#[test]
fn reports_what_nobody_can_see() {
    for (text, columns) in [
        ("admin\u{200b}", &["9"][..]),
        ("a\u{ad}b\u{3164}", &["5", "7"]),
        // A row is one finding.
        ("a\u{e0069}\u{e0074}", &["5"]),
        ("a\u{feff}b", &["5"]),
        ("a\u{2065}b\u{fff0}", &["5", "7"]),
        ("a\u{1d173}b\u{1bca0}", &["5", "7"]),
        ("\u{7ba1}\u{200b}\u{7406}", &["5"]),
        ("\u{1f3f4}\u{e0061}\u{e007f}", &["5"]),
        ("ad\u{200c}min", &["6"]),
        ("ok\u{200c}\u{200d}\u{200c}\u{200c}", &["6"]),
        ("ok\u{e0148}\u{200d}\u{e0165}", &["6"]),
        ("x\u{fe00}\u{fe01}", &["5"]),
        // What a script or an emoji needs.
        (
            "\u{1f469}\u{200d}\u{1f4bb} \u{2764}\u{fe0f}\u{200d}\u{1f525}",
            &[],
        ),
        ("\u{645}\u{6cc}\u{200c}\u{62e}", &[]),
        ("API\u{200c}\u{647}\u{627}", &[]),
        (
            "\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}",
            &[],
        ),
        ("\u{e81}\u{200b}\u{e95}", &[]),
        ("\u{1000}\u{200b}\u{1001} \u{1780}\u{200b}\u{1781}", &[]),
        // rustc has these.
        ("user\u{202e} // admin\u{202c}", &[]),
        ("\\u{200b}", &[]),
    ] {
        let folder = Folder::new(&[("main.rs", &format!("// é\n// {text}\n"))]);
        let (_, out, _) = folder.run(&[]);
        let places: Vec<(&str, &str)> = out
            .iter()
            .filter_map(|line| Some((line.split(':').nth(1)?, line.split(':').nth(2)?)))
            .collect();
        let wanted: Vec<(&str, &str)> = columns.iter().map(|column| ("2", *column)).collect();
        assert_eq!(places, wanted, "{}", text.escape_unicode());
    }
}

#[test]
fn says_which_character_it_is() {
    let (_, out, _) = Folder::new(&[("tests/main.rs", "// a\u{200b}\n// b\u{e0069}\n")]).run(&[]);
    let wanted = [
        "tests/main.rs:1:5: invisible-characters: nobody can see U+200B here: delete it, or write it as \\u{200b}",
        "tests/main.rs:2:5: invisible-characters: nobody can see U+E0069 here: delete it, or write it as \\u{e0069}",
    ];
    assert_eq!(out, wanted);
}
