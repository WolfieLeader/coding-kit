//! Reports characters that nobody can see in a file.
//!
//! They are Unicode's `Default_Ignorable_Code_Point`, what a program shows as nothing, without three kinds: the
//! direction controls, which `rustc` refuses, Mongolian's own selectors, which its text needs, and what an emoji or a
//! script needs where it stands: a joiner, one variation selector, the flags of England, Scotland and Wales, and a
//! line break between two letters of a script that has no spaces.

use crate::source::{Report, Rule, Source};

pub const RULE: Rule = Rule {
    name: "invisible-characters",
    says: "a character that nobody can see",
    check,
};

const FLAGS: [&str; 3] = [
    "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}",
    "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}",
    "\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}",
];

fn check(source: &Source) -> Vec<Report> {
    if source.text.is_ascii() {
        return Vec::new();
    }
    let lines = source
        .text
        .split('\n')
        .enumerate()
        .filter(|(_, line)| !line.is_ascii());
    lines
        .flat_map(|(index, line)| check_line(index + 1, line))
        .collect()
}

fn check_line(line: usize, text: &str) -> Vec<Report> {
    let letters: Vec<char> = text.chars().collect();
    let mut found = Vec::new();
    let mut at = 0;
    while at < letters.len() {
        let rest = &letters[at..];
        let before = at.checked_sub(1).map(|i| letters[i]);
        let (length, message) = read(before, rest);
        if let Some(message) = message {
            found.push(Report {
                line,
                column: at + 1,
                message,
            });
        }
        at += length;
    }
    found
}

/// How many characters belong together here, and what is wrong with them.
fn read(before: Option<char>, rest: &[char]) -> (usize, Option<String>) {
    let run = |is_in: fn(char) -> bool| rest.iter().take_while(|letter| is_in(**letter)).count();
    let first = rest[0];
    if let Some(flag) = FLAGS
        .iter()
        .find(|flag| rest.iter().copied().take(7).eq(flag.chars()))
    {
        return (flag.chars().count(), None);
    }
    if is_joiner(first) {
        let length = run(is_joiner);
        let is_in_word =
            before.is_some_and(is_word) && rest.get(length).copied().is_some_and(is_word);
        let message =
            "joiners that join nothing can hide data: delete them, or write them as escapes";
        return (
            length,
            (length >= 4 || is_in_word).then(|| message.to_owned()),
        );
    }
    if is_selector(first) {
        // With only joiners between them, they are in a row too.
        let length = run(|letter| is_selector(letter) || is_joiner(letter));
        let is_stacked = rest[..length]
            .iter()
            .filter(|letter| is_selector(**letter))
            .count()
            > 1;
        let message = "variation selectors in a row can hide data: leave one at most, or write them as escapes";
        return if is_stacked {
            (length, Some(message.to_owned()))
        } else {
            (1, None)
        };
    }
    let is_line_break = first == '\u{200B}'
        && before.is_some_and(has_no_spaces)
        && rest.get(1).copied().is_some_and(has_no_spaces);
    if is_line_break || !is_hidden(first) {
        return (1, None);
    }
    let code = u32::from(first);
    let message =
        format!("nobody can see U+{code:04X} here: delete it, or write it as \\u{{{code:x}}}");
    (run(is_hidden), Some(message))
}

fn is_word(letter: char) -> bool {
    letter == '_' || letter.is_ascii_alphanumeric()
}

fn is_joiner(letter: char) -> bool {
    matches!(letter, '\u{200C}' | '\u{200D}')
}

fn is_selector(letter: char) -> bool {
    matches!(letter, '\u{FE00}'..='\u{FE0F}' | '\u{E0100}'..='\u{E01EF}')
}

/// Thai, Lao, Burmese and Khmer say with a zero-width space where a line may break.
fn has_no_spaces(letter: char) -> bool {
    matches!(
        letter,
        '\u{0E00}'..='\u{0EFF}' | '\u{1000}'..='\u{109F}' | '\u{1780}'..='\u{17FF}' | '\u{A9E0}'..='\u{A9FF}'
            | '\u{AA60}'..='\u{AA7F}'
    )
}

fn is_hidden(letter: char) -> bool {
    matches!(
        letter,
        '\u{AD}' | '\u{34F}' | '\u{61C}' | '\u{115F}' | '\u{1160}' | '\u{17B4}' | '\u{17B5}' | '\u{180E}'
            | '\u{200B}' | '\u{200E}' | '\u{200F}' | '\u{2060}'..='\u{2065}' | '\u{206A}'..='\u{206F}' | '\u{3164}'
            | '\u{FEFF}' | '\u{FFA0}' | '\u{FFF0}'..='\u{FFFB}' | '\u{1BCA0}'..='\u{1BCA3}'
            | '\u{1D173}'..='\u{1D17A}' | '\u{E0000}'..='\u{E00FF}' | '\u{E01F0}'..='\u{E0FFF}'
    )
}
