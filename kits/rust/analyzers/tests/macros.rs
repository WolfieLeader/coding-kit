mod common;

use coding_kit::macros::{Format, captures, expressions, format, json, log, select};
use common::Folder;
use quote::ToTokens;
use syn::{Macro, parse_quote};

fn text(node: impl ToTokens) -> String {
    node.to_token_stream().to_string().replace(' ', "")
}

fn values(format: &Format) -> Vec<(Option<&str>, String)> {
    format
        .values
        .iter()
        .map(|(name, value)| (name.as_deref(), text(value)))
        .collect()
}

#[test]
fn reads_the_variables_that_a_text_names() {
    for (given, names) in [
        ("{user} {token:?} {0} {}", &["user", "token"][..]),
        (
            "{{no}} {r:>width$.precision$} {x:#04x}",
            &["r", "width", "precision", "x"],
        ),
        ("{a:0width$} {b:#010x}", &["a", "width", "b"]),
        ("{a}{a}", &["a"]),
        ("{:>8$} {_b}", &["_b"]),
        ("open {a", &[]),
        ("none", &[]),
    ] {
        assert_eq!(captures(given), names, "{given}");
    }
}

#[test]
fn reads_a_format() {
    let node: Macro = parse_quote!(format!("{token} {} {name}", user.id, name = user.name,));
    let found = format(&node).unwrap();
    assert_eq!(found.text.value(), "{token} {} {name}");
    // `name` is a value of the macro, and no variable.
    assert_eq!(found.captures, ["token"]);
    assert_eq!(
        values(&found),
        [
            (None, "user.id".to_owned()),
            (Some("name"), "user.name".to_owned())
        ]
    );

    let node: Macro = parse_quote!(std::write!(out, "{a}"));
    let found = format(&node).unwrap();
    assert_eq!(found.before.iter().map(text).collect::<Vec<_>>(), ["out"]);
    let node: Macro = parse_quote!(assert_eq!(a, b, "{}", c == d));
    let found = format(&node).unwrap();
    assert_eq!(
        (found.before.len(), values(&found)),
        (2, vec![(None, "c==d".to_owned())])
    );

    assert!(format(&parse_quote!(format!(name))).is_none());
    assert!(format(&parse_quote!(other!("{a}"))).is_none());
}

#[test]
fn reads_a_json() {
    let node: Macro = parse_quote!(serde_json::json!({
        "user": { "token": user.token, "tags": [first, { "id": null }] },
        kind: -1,
        (names::KEY): { "a": f(b)? },
        "empty": {},
    }));
    let entries = json(&node).unwrap();
    let found: Vec<(String, String)> = entries
        .iter()
        .map(|entry| (entry.keys.join("."), text(&entry.value)))
        .collect();
    let wanted = [
        ("user.token", "user.token"),
        ("user.tags", "first"),
        ("user.tags.id", "null"),
        ("kind", "-1"),
        ("KEY.a", "f(b)?"),
    ];
    assert_eq!(
        found,
        wanted.map(|(keys, value)| (keys.to_owned(), value.to_owned()))
    );

    let entries = json(&parse_quote!(json!(user))).unwrap();
    assert_eq!((entries.len(), entries[0].keys.len()), (1, 0));
    assert!(json(&parse_quote!(json!({ "a" "b" }))).is_none());
    assert!(json(&parse_quote!(vec![a])).is_none());
}

#[test]
fn reads_a_log_line() {
    let node: Macro = parse_quote!(tracing::info!(
        target: "app",
        parent: &span,
        user.email = %email,
        ?user,
        %request.id,
        attempts,
        count = 2,
        "http.url" = ?url,
        "sent {token} to {}",
        address
    ));
    let found = log(&node).unwrap();
    let fields: Vec<(&str, Option<char>, String)> = found
        .fields
        .iter()
        .map(|field| (field.name.as_str(), field.sigil, text(&field.value)))
        .collect();
    let wanted = [
        ("user.email", Some('%'), "email"),
        ("user", Some('?'), "user"),
        ("request.id", Some('%'), "request.id"),
        ("attempts", None, "attempts"),
        ("count", None, "2"),
        ("http.url", Some('?'), "url"),
    ];
    assert_eq!(
        fields,
        wanted.map(|(name, sigil, value)| (name, sigil, value.to_owned()))
    );
    let message = found.message.unwrap();
    assert_eq!(
        (message.captures.len(), values(&message)),
        (1, vec![(None, "address".to_owned())])
    );
}

#[test]
fn reads_each_kind_of_log_macro() {
    for (node, fields, has_message) in [
        (parse_quote!(event!(Level::INFO, user = 1, "sent")), 1, true),
        (
            parse_quote!(event!(target: "app", Level::INFO, { user, ?id }, "sent")),
            2,
            true,
        ),
        (parse_quote!(info_span!("send", user, id = %id)), 2, true),
        (parse_quote!(span!(Level::INFO, "send")), 0, true),
        // The crate `log`.
        (
            parse_quote!(info!(user = 1, id:? = id, key:%; "sent {}", a)),
            3,
            true,
        ),
        (
            parse_quote!(info!(user:debug = user, why:err; "sent")),
            2,
            true,
        ),
        (parse_quote!(info!(id:? = id; "sent")), 1, true),
        (parse_quote!(info!(name:% = name; "sent")), 1, true),
        (
            parse_quote!(info!(logger: own, target: "app", id:%; "sent")),
            1,
            true,
        ),
        (parse_quote!(log!(Level::Info, "sent")), 0, true),
        (parse_quote!(warn!()), 0, false),
    ] {
        let found = log(&node).unwrap_or_else(|| panic!("{}", text(&node)));
        assert_eq!(
            (found.fields.len(), found.message.is_some()),
            (fields, has_message),
            "{}",
            text(&node)
        );
    }
    assert!(log(&parse_quote!(info!(1 + 1))).is_none());
    assert!(log(&parse_quote!(println!("a"))).is_none());
}

#[test]
fn reads_a_select() {
    let node: Macro = parse_quote!(tokio::select! {
        biased;
        _ = stop.cancelled() => return,
        Some(job) = jobs.recv(), if is_open => { run(job).await }
        result = &mut task => result?,
        else => break,
    });
    let found = select(&node).unwrap();
    assert!(found.is_biased);
    let arms: Vec<[String; 4]> = found
        .arms
        .iter()
        .map(|arm| {
            [
                text(&arm.pattern),
                text(&arm.future),
                text(&arm.condition),
                text(&arm.handler),
            ]
        })
        .collect();
    let wanted = [
        ["_", "stop.cancelled()", "", "return"],
        ["Some(job)", "jobs.recv()", "is_open", "{run(job).await}"],
        ["result", "&muttask", "", "result?"],
    ];
    assert_eq!(arms, wanted.map(|arm| arm.map(str::to_owned)));
    assert_eq!(found.others.iter().map(text).collect::<Vec<_>>(), ["break"]);

    assert!(
        !select(&parse_quote!(select! { a = b => c }))
            .unwrap()
            .is_biased
    );
    assert!(
        select(&parse_quote!(select_biased! { a = b => c, complete => d }))
            .unwrap()
            .is_biased
    );
    // The one of crossbeam is another macro.
    assert!(select(&parse_quote!(select! { recv(jobs) -> job => run(job) })).is_none());
    assert!(select(&parse_quote!(join!(a, b))).is_none());
}

#[test]
fn gives_every_expression_of_a_macro() {
    for (node, wanted) in [
        (parse_quote!(json!({ "a": b })), &["b"][..]),
        (
            parse_quote!(select! { a = b, if c => d, else => e }),
            &["b", "c", "d", "e"],
        ),
        (parse_quote!(info!(a = b, "{c}", d)), &["b", "c", "d"]),
        (parse_quote!(write!(a, "{b}{c}", c = d)), &["a", "b", "d"]),
        (parse_quote!(vec![a, b]), &["a", "b"]),
        (parse_quote!(vec![a; b]), &["a", "b"]),
        (parse_quote!(assert!(a == b)), &["a==b"]),
        (parse_quote!(matches!(a, B | C if d)), &[]),
        (parse_quote!(own!(a => b)), &[]),
    ] {
        assert_eq!(
            expressions(&node).iter().map(text).collect::<Vec<_>>(),
            wanted,
            "{}",
            text(&node)
        );
    }
}

#[test]
fn keeps_the_place_in_the_file() {
    let file = syn::parse_file(
        "fn a() {\n    log!(json!({\n        \"token\": b }));\n    format!(\"{c}\"); }",
    );
    let file = file.unwrap();
    let syn::Item::Fn(function) = &file.items[0] else {
        panic!("no function")
    };
    let mut places = Vec::new();
    for statement in &function.block.stmts {
        let syn::Stmt::Macro(statement) = statement else {
            panic!("no macro")
        };
        let inner: Macro =
            syn::parse2(statement.mac.tokens.clone()).unwrap_or_else(|_| statement.mac.clone());
        let entries = json(&inner).into_iter().flatten().map(|entry| entry.span);
        let captured = format(&inner)
            .into_iter()
            .flat_map(Format::into_expressions);
        let captured = captured.map(|expr| syn::spanned::Spanned::span(&expr));
        places.extend(
            entries
                .chain(captured)
                .map(|span| (span.start().line, span.start().column)),
        );
    }
    assert_eq!(places, [(3, 8), (4, 12)]);
}

#[test]
fn reads_how_a_field_of_the_crate_log_is_shown() {
    let node: Macro = parse_quote!(info!(a:debug = b, c:display, d:err = e, f:? = g; "sent"));
    let found = log(&node).unwrap();
    let fields: Vec<(&str, Option<char>, String)> = found
        .fields
        .iter()
        .map(|field| (field.name.as_str(), field.sigil, text(&field.value)))
        .collect();
    let wanted = [
        ("a", Some('?'), "b"),
        ("c", Some('%'), "c"),
        ("d", None, "e"),
        ("f", Some('?'), "g"),
    ];
    assert_eq!(
        fields,
        wanted.map(|(name, sigil, value)| (name, sigil, value.to_owned()))
    );
}

#[test]
fn reads_tracing_keyword_fields_and_log_name_modifiers() {
    let node: Macro = parse_quote!(tracing::info!(
        type = "login",
        event.type = "auth",
        in = 1,
        match = 2,
        ref = 3,
        password
    ));
    let found = log(&node).expect("keyword fields must not blind tracing macros");
    let fields: Vec<(&str, String)> = found
        .fields
        .iter()
        .map(|field| (field.name.as_str(), text(&field.value)))
        .collect();
    assert_eq!(
        fields,
        [
            ("type", "\"login\"".to_owned()),
            ("event.type", "\"auth\"".to_owned()),
            ("in", "1".to_owned()),
            ("match", "2".to_owned()),
            ("ref", "3".to_owned()),
            ("password", "password".to_owned()),
        ]
    );
    // Shorthand keyword without `=` is not a valid expression.
    assert!(log(&parse_quote!(tracing::info!(type))).is_none());

    let node: Macro = parse_quote!(log::info!(name:debug = user; "pw={password}"));
    let found = log(&node).expect("log kv modifier on `name` must not be parsed as setting");
    assert_eq!(found.fields.len(), 1);
    assert_eq!(found.fields[0].name, "name");
    assert_eq!(found.fields[0].sigil, Some('?'));
    assert_eq!(text(&found.fields[0].value), "user");
    let message = found.message.expect("message after semicolon");
    assert_eq!(message.captures, ["password"]);

    let shorthand: Macro = parse_quote!(log::info!(name:debug; "pw={password}"));
    let found = log(&shorthand).expect("log kv shorthand on `name`");
    assert_eq!(found.fields.len(), 1);
    assert_eq!(found.fields[0].name, "name");
    assert_eq!(found.fields[0].sigil, Some('?'));
    assert_eq!(text(&found.fields[0].value), "name");
    assert_eq!(found.message.unwrap().captures, ["password"]);

    // Real tracing `name:` setting still works.
    let setting: Macro = parse_quote!(tracing::info!(name: "login", password));
    let found = log(&setting).unwrap();
    assert_eq!(found.fields.len(), 1);
    assert_eq!(found.fields[0].name, "password");

    // End-to-end: safe-logs catches both patterns.
    for code in [
        r#"fn f(password: &str) { tracing::info!(type = "login", password); }"#,
        r#"fn f(user: &str, password: &str) { log::info!(name:debug = user; "pw={password}"); }"#,
    ] {
        let (exit, out, err) = Folder::new(&[("main.rs", code)]).run(&[]);
        assert!(err.is_empty(), "{err:?}: {code}");
        assert_eq!(exit, 1, "{code}: {out:?}");
        assert!(
            out.iter().any(|line| line.contains(": safe-logs: ")),
            "{code}: {out:?}"
        );
    }
}

#[test]
fn reads_json_with_block_expressions() {
    let node: Macro = parse_quote!(serde_json::json!({
        "ok": { true },
        "computed": { let x = 1; x + 2 },
        "chained": { true }.to_string(),
        "password": pw,
    }));
    let entries = json(&node).expect("block expression must not break json! parsing");
    let found: Vec<(String, String)> = entries
        .iter()
        .map(|entry| (entry.keys.join("."), text(&entry.value)))
        .collect();
    assert_eq!(
        found,
        [
            ("ok".to_owned(), "{true}".to_owned()),
            ("computed".to_owned(), "{letx=1;x+2}".to_owned()),
            ("chained".to_owned(), "{true}.to_string()".to_owned()),
            ("password".to_owned(), "pw".to_owned()),
        ]
    );
    assert_eq!(expressions(&node).len(), 4);

    // Top-level block expression in json! also parses.
    let top: Macro = parse_quote!(json!({
        let x = 1;
        x
    }));
    let entries = json(&top).unwrap();
    assert_eq!(entries.len(), 1);
    assert!(entries[0].keys.is_empty());

    // End-to-end: secret-answer and safe-logs catch secrets alongside block expressions in json!.
    let code = r#"
        use axum::Json;
        async fn f(pw: &str) -> Json<serde_json::Value> {
            Json(serde_json::json!({ "ok": { true }, "password": pw }))
        }
    "#;
    let (exit, out, err) = Folder::new(&[("main.rs", code)]).run(&[]);
    assert!(err.is_empty(), "{err:?}");
    assert_eq!(exit, 1, "{out:?}");
    assert!(
        out.iter().any(|line| line.contains(": secret-answer: ")),
        "{out:?}"
    );
}
