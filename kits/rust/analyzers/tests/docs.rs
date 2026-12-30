mod common;

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use coding_kit::rules;
use common::Folder;

/// The Rust blocks of a page. `<U+200B>` stands for that character.
fn examples(text: &str) -> Vec<String> {
    let blocks = text
        .split("```rust\n")
        .skip(1)
        .filter_map(|rest| rest.split_once("```"));
    blocks.map(|(code, _)| unescape(code)).collect()
}

fn unescape(code: &str) -> String {
    let mut parts = code.split("<U+");
    let mut text = parts.next().unwrap_or_default().to_owned();
    for part in parts {
        let (hex, rest) = part.split_once('>').unwrap();
        text.push(char::from_u32(u32::from_str_radix(hex, 16).unwrap()).unwrap());
        text.push_str(rest);
    }
    text
}

fn read(name: &str) -> String {
    fs::read_to_string(Path::new("docs").join(name)).unwrap()
}

#[test]
fn every_rule_has_a_page() {
    let names: Vec<String> = rules::all()
        .map(|rule| format!("{}.md", rule.name))
        .collect();
    let mut wanted: BTreeSet<String> = names.iter().cloned().collect();
    assert_eq!(wanted.len(), names.len(), "two rules have one name");
    wanted.insert("README.md".to_owned());
    let pages = fs::read_dir("docs")
        .unwrap()
        .map(|page| page.unwrap().file_name().into_string().unwrap());
    assert_eq!(pages.collect::<BTreeSet<_>>(), wanted);
}

#[test]
fn the_examples_of_a_page_do_what_it_says() {
    let list = read("README.md");
    for rule in rules::all() {
        let name = rule.name;
        let page = read(&format!("{name}.md"));
        let mut parts = page.split("\n\n");
        assert_eq!(parts.next().unwrap(), format!("# {name}"));
        let summary = parts.next().unwrap();
        let severity = parts
            .next()
            .unwrap()
            .strip_prefix("**Severity:** ")
            .unwrap();
        let severity = severity.split(" · ").next().unwrap();
        let row = format!("| [`{name}`]({name}.md) | {severity} | {summary} |");
        assert!(
            list.lines().any(|line| line == row),
            "docs/README.md needs the row {row}"
        );
        assert_eq!(
            page.contains(&format!("cargo coding-kit --enable {name} .")),
            rules::OPTIONAL.contains(&name),
            "{name}: its page says how to turn it on when it is off by default"
        );
        let (bad, good) = page.split_once("\n## ✅ Good\n").unwrap();
        for (text, reports) in [(bad, 1), (good, 0)] {
            assert!(!examples(text).is_empty(), "{name}");
            for example in examples(text) {
                let (code, out, _) = Folder::new(&[("main.rs", &example)]).run(&["--enable", name]);
                assert_eq!((code, out.len()), (reports, reports as usize), "{example}");
                assert!(out.iter().all(|line| line.contains(&format!(": {name}: "))));
            }
        }
    }
}
