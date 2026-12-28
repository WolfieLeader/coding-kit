mod common;

use common::Folder;

/// The lines that a rule reports in a file.
fn found(rule: &str, path: &str, code: &str) -> Vec<usize> {
    let (_, out, err) = Folder::new(&[(path, code)]).run(&[]);
    assert!(err.is_empty(), "{err:?}: {code}");
    let rule = format!(": {rule}: ");
    out.iter()
        .filter(|line| line.contains(&rule))
        .map(|line| line.split(':').nth(1).unwrap().parse().unwrap())
        .collect()
}

const NONE: [usize; 0] = [];

// ---- failable-tests

fn in_test(body: &str) -> String {
    format!(
        "#[cfg(test)] mod tests {{ use crate::common::run_case;\n#[test] fn adds() {{ {body} }}\n\
         fn near(item: &str) {{ assert_eq!(add(item), 1) }} fn through(item: &str) {{ near(item) }}\n\
         fn quiet() {{ add(\"a\"); }} }}\n\
         fn add(item: &str) -> u8 {{ assert!(!item.is_empty()); item.parse().unwrap() }}\n"
    )
}

#[test]
fn reports_a_test_that_can_not_fail() {
    for body in [
        "",
        "let order = 1;",
        "println!(\"added\");",
        "add(\"book\"); std::thread::sleep(WAIT);",
        "add(\"book\"); tokio::time::sleep(WAIT).await;",
        "add(\"book\"); assert!(true);",
        "quiet(); assert!(true);",
        "(self.run)(); assert!(true);",
        "assert!(true);",
        "assert!(1 == 1);",
        "assert!(order.id == order.id);",
        "assert_eq!(1, 1);",
        "assert_eq!(-1, -1);",
        "assert_eq!(order, order);",
        "assert_eq!(&order, &order);",
        "assert_eq!(DEFAULT_PORT, 8080);",
        "assert_eq!(8080, config::DEFAULT_PORT);",
    ] {
        assert_eq!(
            found("failable-tests", "main.rs", &in_test(body)),
            [2],
            "{body}"
        );
    }
}

#[test]
fn passes_a_test_that_shows_that_code_does_not_panic() {
    for body in [
        "add(\"book\");",
        "let _ = add(\"book\");",
        "println!(\"{}\", add(\"book\"));",
        "let all = vec![add(\"book\")];",
        "checkout();",
        "quiet();",
        "order.add();",
        "(self.run)();",
        "add(\"book\").await;",
        "let first = orders[0];",
        "tracing::info!(id = 1, \"added\");",
        "tokio::time::pause(); tokio::time::sleep(LONGEST).await;",
        // They ask the compiler.
        "type Orders<'a> = Stream<'a, Order>;",
        "fn takes(_: &dyn Order) {}",
        "#[derive(Order)] struct Late<T: Order>(T);",
        "let _: fn(&str) -> u8 = add;",
        "add(\"book\"); std::thread::sleep(Duration::ZERO);",
        // A stand-in for slow code waits, and the test doesn't.
        "run(|| std::thread::sleep(WAIT));",
        "run(async { tokio::time::sleep(WAIT).await });",
        "fn slow() { std::thread::sleep(WAIT); } run(slow);",
    ] {
        assert_eq!(
            found("failable-tests", "main.rs", &in_test(body)),
            NONE,
            "{body}"
        );
    }
}

#[test]
fn passes_a_test_that_can_fail() {
    for body in [
        "assert_eq!(add(\"book\"), 1);",
        "assert_eq!(add(\"book\"), add(\"book\"));",
        "assert_eq!(KEY, \"app:orders\");",
        "assert_eq!(A, B);",
        "assert_ne!(add(\"book\"), 2);",
        "assert!(order.is_open());",
        "assert!(false);",
        "assert!(size > 0);",
        "assert!(true); assert!(open);",
        "match add(\"a\") { 1 => assert!(true), _ => assert!(false) }",
        "assert!(matches!(add(\"a\"), 1));",
        "panic!(\"no\");",
        "add(\"book\").unwrap();",
        "add(\"book\").expect(\"an order\");",
        "let run = || -> Option<u8> { Some(add(\"a\")?) };",
        "insta::assert_snapshot!(add(\"a\"));",
        "case!(add);",
        "assert_send::<Order>();",
        "fn is_send<T: Send>() {} is_send::<Order>();",
        "near(\"book\");",
        "through(\"book\");",
        "run_case(\"book\");",
        "crate::helpers::run(\"book\");",
        "server.verify();",
        "cases.compile_fail(\"a.rs\");",
    ] {
        assert_eq!(
            found("failable-tests", "main.rs", &in_test(body)),
            NONE,
            "{body}"
        );
    }
}

#[test]
fn reads_only_what_a_runner_calls() {
    let code = "
#[tokio::test] async fn a() {}
#[rstest] fn b() {}
#[test] fn c() -> () {}
#[test] fn d() -> Result<(), Error> { Ok(()) }
#[test] #[should_panic] fn e() {}
#[test] #[ignore] fn f() {}
#[cfg(test)] fn g() {}
fn h() {}
#[test] #[cfg_attr(windows, ignore)] fn j() {}
#[template] #[rstest] #[case(1)] fn i(#[case] item: u8) {}
";
    assert_eq!(found("failable-tests", "tests/orders.rs", code), [2, 3, 4]);
}

// ---- plain-http

const CLIENTS: &str = "use reqwest::{Client, Url}; use tokio_tungstenite::connect_async; \
    const BASE: &str = \"http://api.example.com\"; struct Api; impl Api { const HOST: &str = \"api.example.com\"; } \
    static LIVE: &str = \"ws://live.example.com\";\n";

fn in_function(before: &str, body: &str) -> String {
    format!("{before}fn a(client: &Client) {{ {body} }}\n")
}

#[test]
fn reports_a_request_without_encryption() {
    for body in [
        "reqwest::get(\"http://api.example.com/a\");",
        "reqwest::blocking::get(\"HTTP://API.EXAMPLE.COM\");",
        "client.get(\"http://api.example.com:80/a\").send();",
        "client.request(Method::POST, \"http://api.example.com?a=1\");",
        "self.http.post(\"http://user:key@api.example.com\");",
        "self.client().put(BASE);",
        "Client::new().get(BASE);",
        "Client::builder().timeout(limit).build()?.get(BASE);",
        "let web = Client::new(); web.get(BASE);",
        "let client = client.clone(); client.get(BASE);",
        "let client = make_client(); client.get(BASE);",
        "make_client().get(BASE);",
        "client.get(format!(\"{BASE}/orders\"));",
        "client.get(&format!(\"{}/orders/{}\", BASE, id));",
        "client.get(format!(\"{0}/orders/{0}\", BASE));",
        "client.get(format!(\"{base}/{{}}\", base = BASE));",
        "client.get(format!(\"http://{}/orders\", Api::HOST));",
        "client.get(format!(\"http://{region}.example.com/\"));",
        "client.get(concat!(\"http://api.example.com\", \"/orders\"));",
        "client.get(BASE.to_owned() + \"/orders\");",
        "client.get(Url::parse(BASE)?);",
        "let url = Url::parse(BASE).unwrap(); client.get(url.join(path)?);",
        "client.get(String::from(BASE));",
        "connect_async(LIVE).await;",
        "ureq::post(BASE);",
        "http::Request::builder().uri(BASE);",
        "client.get(\"http://93.184.215.14/\");",
        "client.get(\"http://[2606:4700::1111]/\");",
        "client.get(\"http://shop.xn--p1ai/\");",
        "tokio::select! { _ = client.get(BASE).send() => {} }",
    ] {
        let code = in_function(CLIENTS, body);
        assert_eq!(found("plain-http", "main.rs", &code), [2], "{body}");
        assert_eq!(found("plain-http", "tests/main.rs", &code), NONE, "{body}");
    }
}

#[test]
fn passes_what_stays_inside() {
    for body in [
        "client.get(\"https://api.example.com\");",
        "client.get(\"http://localhost:8080/health\");",
        "client.get(\"http://localhost.\");",
        "client.get(\"http://127.0.0.1/\");",
        "client.get(\"http://[::1]:80/\");",
        "client.get(\"http://[fd00::1]/\");",
        "client.get(\"http://[fe80::1]/\");",
        "client.get(\"http://[::]/\");",
        "client.get(\"http://0.0.0.0:80/\");",
        "client.get(\"http://10.0.0.4/\");",
        "client.get(\"http://169.254.169.254/latest\");",
        "client.get(\"http://100.64.0.1/\");",
        "client.get(\"http://billing:8080/\");",
        "client.get(\"http://billing.default.svc.cluster.local/\");",
        "client.get(\"http://billing.my-shop/\");",
        "client.get(\"http://[::1\");",
        "client.get(\"http://\");",
        "client.get(format!(\"http://{host}/\"));",
        "client.get(format!(\"http://{}\", host));",
        "client.get(format!(\"http://api.{host}\"));",
        "client.get(format!(\"http://api.{}\"));",
        "client.get(url);",
        "client.get(find(\"http://api.example.com\"));",
        "client.get(url.path());",
        "let url = \"http://a.example.com\"; let url = load(); client.get(url);",
        "let mut url = \"http://a.example.com\"; client.get(url);",
        "let url = format!(\"{url}/\"); client.get(url);",
        // Each leads back to itself.
        "let names = names.lock(); names.get(\"http://api.example.com\");",
        "let a = b.x(); let b = a.y(); a.get(\"http://api.example.com\");",
        "session.get(\"next\", \"http://shop.example.com/\");",
        "names.get(\"http://www.w3.org/2005/Atom\");",
        "client.header(\"a\", \"http://api.example.com\");",
        "let names = HashMap::new(); names.get(\"http://api.example.com\");",
        "xml.register(\"http://www.w3.org/2005/Atom\");",
        "(self.get)(\"http://api.example.com\");",
    ] {
        let code = in_function("\n", body);
        assert_eq!(found("plain-http", "main.rs", &code), NONE, "{body}");
    }
}

#[test]
fn leaves_the_addresses_of_tests_alone() {
    let call = "fn a() { reqwest::get(\"http://api.example.com\"); }";
    let code = format!(
        "#[cfg(test)] mod tests {{ {call} }}\n#[test] {call}\nimpl A {{ {call} }}\ntrait B {{ {call} fn c(); }}\n"
    );
    assert_eq!(found("plain-http", "main.rs", &code), [3, 4]);
}

// ---- stop-signal

#[test]
fn reports_a_file_that_handles_only_sigint() {
    for body in [
        "signal::ctrl_c().await;",
        "tokio::signal::ctrl_c().await.unwrap();",
        "tokio::select! { _ = signal::ctrl_c() => {}, _ = done => {} }",
        "signal::unix::signal(SignalKind::interrupt())?;",
        "signal::ctrl_c().await; kill(child, Signal::SIGTERM);",
        "signal::ctrl_c().await; child.send_signal(Signal::SIGTERM);",
        "signal::ctrl_c().await; signal::ctrl_c().await;",
    ] {
        let code = format!(
            "use tokio::signal; use tokio::signal::unix::SignalKind;\nasync fn a() {{ {body} }}\n"
        );
        assert_eq!(found("stop-signal", "main.rs", &code), [2], "{body}");
        assert_eq!(found("stop-signal", "tests/main.rs", &code), NONE, "{body}");
    }
}

#[test]
fn passes_a_file_that_stops_on_sigterm_or_on_nothing() {
    for body in [
        "signal::ctrl_c().await; signal(SignalKind::terminate())?;",
        "tokio::select! { _ = signal::ctrl_c() => {}, _ = on(SignalKind::terminate()) => {} }",
        "signal::ctrl_c().await; for one in [SIGINT, SIGTERM] { on(one); }",
        "signal(SignalKind::hangup())?; /* no interrupt */",
        "terminal.ctrl_c();",
        "ctrl_c();",
    ] {
        let code = format!("use tokio::signal;\nasync fn a() {{ {body} }}\n");
        assert_eq!(found("stop-signal", "main.rs", &code), NONE, "{body}");
    }
}

// ---- telemetry-keys

#[test]
fn reports_what_telemetry_must_not_hold() {
    let before = "use opentelemetry::KeyValue; use prometheus::{IntCounterVec, Opts}; const EMAIL: &str = \"user.email\";\n";
    for body in [
        "span.set_attribute(KeyValue::new(\"user.email\", email));",
        "span.set_attribute(KeyValue::new(EMAIL, email));",
        "span.set_attribute(\"userEmail\", email);",
        "span.set_attribute(KeyValue::new(trace::URL_FULL, url));",
        "orders.add(1, &[KeyValue::new(LABEL_USER_ID, id)]);",
        "span.record(\"password\", &value);",
        "tracing::Span::current().record(\"jwt\", value);",
        "cx.span().set_attributes([KeyValue::new(\"url.full\", url)]);",
        "current_span.add_event(\"sent\", vec![KeyValue::new(\"to.email\", email)]);",
        "tracer.span_builder(\"a\").with_kind(kind).with_attributes([KeyValue::new(\"ssn\", ssn)]);",
        "let keys = [KeyValue::new(\"ssn\", ssn)]; span.set_attributes(keys);",
        "let key = KeyValue::new(\"ssn\", ssn); span.set_attribute(key);",
        "span.set_attribute(KeyValue::new(format!(\"user.{user_id}\"), 1));",
        "tracer.start(format!(\"order {order_id}\"));",
        "tracer.start(format!(\"order {}\", order.id));",
        "tracer.start(\"order \".to_owned() + &order_id.to_string());",
        "tracer.in_span(order_id, |_| {});",
        "meter.u64_counter(format!(\"orders_{customer_id}\")).build();",
        "orders.add(1, &[KeyValue::new(\"user_id\", id)]);",
        "self.latency.record(3.5, &[KeyValue::new(\"order_id_hash\", id)]);",
        "orders.add(1, &[KeyValue::new(\"requestId\", id)]);",
        "orders.add(1, &[KeyValue::new(\"email\", email)]);",
        "IntCounterVec::new(opts, &[\"user_id\"]);",
        "Opts::new(format!(\"orders_{user_id}\"), \"Orders\");",
        "register_int_counter_vec!(\"orders\", \"Orders\", &[\"route\", \"client_ip\"]);",
        "register_counter!(format!(\"orders_{user_id}\"), \"Orders\");",
        "counter!(\"orders\", \"route\" => route, \"user_id\" => id).increment(1);",
        "metrics::histogram!(format!(\"orders_{user_id}\")).record(1);",
        "info_span!(\"order\", user.email = %email);",
        "tracing::span!(Level::INFO, \"order\", password);",
    ] {
        let code = format!("{before}fn a() {{ {body} }}\n");
        assert_eq!(found("telemetry-keys", "main.rs", &code), [2], "{body}");
    }
    let code = "static ORDERS: LazyLock<A> = LazyLock::new(|| register_int_counter_vec!(\"a\", \"b\", &[\"user_id\"]));";
    assert_eq!(found("telemetry-keys", "main.rs", code), [1]);
}

#[test]
fn passes_a_key_with_few_values() {
    for body in [
        "span.set_attribute(KeyValue::new(\"user.id\", id));",
        "span.set_attribute(KeyValue::new(\"email.verified\", value));",
        "span.set_attribute(KeyValue::new(\"email\", true));",
        "span.set_attribute(KeyValue::new(\"email\", a == b));",
        "span.set_attribute(KeyValue::new(\"email\", !a));",
        // A text that the code holds is nobody's, and an empty field is filled later.
        "span.set_attribute(KeyValue::new(\"url.query\", \"\"));",
        "span.set_attribute(KeyValue::new(\"user.email\", \"[redacted]\"));",
        "info_span!(\"order\", client.ip = field::Empty);",
        "info_span!(\"order\", client.ip = tracing::field::Empty);",
        // The name of a constant is one key, whatever it holds.
        "span.set_attribute(KeyValue::new(trace::ENDUSER_ID, id));",
        "tracer.start(GET_USER_ID);",
        "span.set_attribute(KeyValue::new(\"email\", user.is_known()));",
        "span.set_attribute(KeyValue::new(\"prompt.token\", tokens.len() as i64));",
        "span.set_attribute(KeyValue::new(key, value));",
        "span.set_attribute(other);",
        "span.set_attributes(others);",
        "span.set_attribute(Pair::new(\"password\", value));",
        "span.end();",
        "element.set_attribute(\"password\", value);",
        "tracer.start(format!(\"{method} {route}\"));",
        "tracer.start(format!(\"order {}\", route_of(order_id)));",
        "tracer.start(name());",
        "engine.start(order_id);",
        "orders.add(1, &[KeyValue::new(\"route\", route)]);",
        "seen.add(1, order_id);",
        "Resource::builder().with_attributes([KeyValue::new(\"password\", value)]);",
        "IntCounterVec::new(opts, &[\"route\"]);",
        "IntCounterVec::new(opts);",
        "IntCounterVec::with(opts, &[\"user_id\"]);",
        "Opts::new(\"orders\", \"Orders\");",
        "Opts::new();",
        "register_int_counter!(\"orders\", \"Orders\");",
        "register_int_counter_vec!();",
        "counter!(\"orders\", \"route\" => route);",
        "counter!(\"orders\", labels);",
        "info_span!(\"order\", user.id = %id, email = true);",
        "info!(user.email = %email);",
        "(self.start)(order_id);",
    ] {
        let code = format!("use opentelemetry::KeyValue;\nfn a() {{ {body} }}\n");
        assert_eq!(found("telemetry-keys", "main.rs", &code), NONE, "{body}");
    }
}

// ---- test-clock

/// The lines of a test's body that wait for the real clock. The first one is 1.
fn waits(body: &str) -> Vec<usize> {
    let code = format!(
        "use std::thread; use std::time::{{Duration, Instant}}; use tokio::time::{{self, sleep}};\n\
         #[tokio::test] async fn saves(rows: Vec<Row>) {{\n{body}\n}}\n"
    );
    found("test-clock", "main.rs", &code)
        .into_iter()
        .map(|line| line - 2)
        .collect()
}

#[test]
fn reports_a_fixed_wait() {
    for (body, line) in [
        ("thread::sleep(WAIT);\nassert!(saved());", 1),
        (
            "std::thread::sleep(Duration::from_secs(1));\nassert_eq!(saved(), 1);",
            1,
        ),
        ("sleep(Duration::from_secs(1)).await;\nassert!(saved());", 1),
        (
            "time::sleep(Duration::from_secs(1)).await;\nassert!(a == b);",
            1,
        ),
        ("if slow {\nsleep(WAIT).await;\n}\nassert!(!saved());", 2),
        // What comes between is more than a look, or the check is about something else.
        ("sleep(WAIT).await;\nsave();\nassert!(calls.is_empty());", 1),
        (
            "sleep(WAIT).await;\nlet rows = load();\nassert!(calls.is_empty());",
            1,
        ),
        ("sleep(WAIT).await;\nlet rows = load();", 1),
        (
            "assert_eq!(load(), 1);\nsleep(WAIT).await;\nassert_eq!(load(), 2);",
            2,
        ),
        ("sleep(WAIT).await;\nassert!(matches!(load(), Ok(_)));", 1),
        // The same words, about what it reads anew.
        (
            "let rows = load();\nassert!(rows.is_full());\nsleep(WAIT).await;\nlet rows = load();\nassert!(rows.is_full());",
            3,
        ),
        ("sleep(WAIT).await;\nadd();", 1),
        ("sleep(WAIT).await;\nprintln!(\"{}\", 0);", 1),
        // A loop that only counts.
        (
            "for _ in 0..5 {\nsleep(WAIT).await;\n}\nassert!(saved());",
            2,
        ),
        (
            "let mut n = 0;\nwhile n < 5 {\nsleep(WAIT).await;\nn += 1;\n}",
            3,
        ),
        (
            "let mut n = 0;\nwhile (n as u8) < 5 {\nsleep(WAIT).await;\nn += 1;\n}",
            3,
        ),
        (
            "let mut n = 0;\nloop {\nsleep(WAIT).await;\nn += 1;\nif n == 5 { break; }\n}",
            3,
        ),
        (
            "let start = Instant::now();\nwhile start.elapsed() < WAIT {\nsleep(WAIT).await;\n}",
            3,
        ),
        ("while Instant::now() < end {\nsleep(WAIT).await;\n}", 2),
        (
            "while (end - Instant::now()) > ZERO_WAIT {\nsleep(WAIT).await;\n}",
            2,
        ),
        (
            "for row in &rows {\nif row.is_last { break; }\nsleep(WAIT).await;\nassert!(saved());\n}",
            3,
        ),
        (
            "for (i, row) in rows {\nif row[0] || matches!(row, Row::Last) { return; }\nsleep(WAIT).await;\n}",
            3,
        ),
        (
            "loop {\nfor a in b() { if a.is_open() { break; } }\nsleep(WAIT).await;\n}",
            3,
        ),
        (
            "'a: loop {\n'b: loop { if ready() { break 'b; } }\nsleep(WAIT).await;\n}",
            3,
        ),
        (
            "loop {\nlet a = || { if ready() { return; } };\nsleep(WAIT).await;\n}",
            3,
        ),
        ("loop {\nif ready() { continue; }\nsleep(WAIT).await;\n}", 3),
        // A function in the test that waits and then checks.
        (
            "thread::spawn(|| {\nthread::sleep(WAIT);\nassert!(saved());\n});",
            2,
        ),
        (
            "tokio::spawn(async {\nsleep(WAIT).await;\nassert!(saved());\n});",
            2,
        ),
        (
            "runtime.block_on(async {\nsleep(WAIT).await;\nsaved().unwrap();\n});",
            2,
        ),
    ] {
        assert_eq!(waits(body), [line], "{body}");
    }
}

#[test]
fn passes_a_wait_with_a_reason() {
    for body in [
        "sleep(Duration::ZERO).await;",
        "sleep(Duration::from_millis(0)).await;",
        "sleep(Duration::default()).await;",
        "clock.sleep(WAIT).await;",
        // Nothing came.
        "sleep(WAIT).await; assert!(!saved());",
        "sleep(WAIT).await; assert!(calls.is_empty());",
        "sleep(WAIT).await; assert!(jobs.try_recv().is_err());",
        "sleep(WAIT).await; assert!(calls == 0);",
        "sleep(WAIT).await; assert_eq!(calls.len(), 0);",
        "sleep(WAIT).await; assert_eq!(last, None);",
        "sleep(WAIT).await; assert_eq!(calls, vec![]);",
        "sleep(WAIT).await; assert_eq!(calls, []);",
        "sleep(WAIT).await; assert_eq!(false, saved());",
        "sleep(WAIT).await; assert_eq!(text, \"\");",
        "sleep(WAIT).await; assert_eq!(jobs.try_recv(), Err(Empty));",
        "sleep(WAIT).await; assert!(matches!(jobs.try_recv(), Err(Empty)));",
        "sleep(WAIT).await; assert!(matches!(jobs.next(), None));",
        "sleep(WAIT).await; let rows = load().await; assert!(rows.is_empty());",
        "sleep(WAIT).await; let early = task.is_finished(); go(); assert!(!early, \"early\");",
        // Nothing changed: the same check stands before it.
        "assert_eq!(load(), 1); sleep(WAIT).await; assert_eq!(load(), 1);",
        // The sleep is what gets cut off, or a limit.
        "timeout(LIMIT, sleep(WAIT)).await;",
        "timeout(LIMIT, async { sleep(WAIT).await }).await;",
        "tokio::select! { _ = sleep(WAIT) => panic!(), _ = done => {} }",
        // A stand-in for slow code.
        "tokio::spawn(async { sleep(WAIT).await; jobs.send(1).unwrap(); });",
        "tokio::spawn(async { assert!(open()); sleep(WAIT).await; jobs.send(1).unwrap(); });",
        "run(|| thread::sleep(WAIT));",
        "run(|| { thread::sleep(WAIT); });",
        "runtime.block_on(run());",
        // A pause between two looks.
        "while !ready() { sleep(WAIT).await; }",
        "while !done.load(Ordering::SeqCst) { sleep(WAIT).await; }",
        "while calls.len() < 3 { sleep(WAIT).await; }",
        "while Instant::now() < end && !ready().await { sleep(WAIT).await; }",
        "let mut up = false; while !up { up = ready(); sleep(WAIT).await; }",
        "let mut n = 0; while n < 5 { n += more(); sleep(WAIT).await; }",
        "let mut n = 0; while n < 5 { read(&mut n); sleep(WAIT).await; }",
        "while let Err(_) = connect() { sleep(WAIT).await; }",
        "while *up { sleep(WAIT).await; }",
        "while (&a.up, 1) == b { sleep(WAIT).await; }",
        "loop { if ready() { break; } sleep(WAIT).await; }",
        "loop { let state = load(); if state == 1 { return; } sleep(WAIT).await; }",
        "loop { if matches!(load(), Ok(_)) { break; } sleep(WAIT).await; }",
        "'a: loop { loop { if ready() { break 'a; } } sleep(WAIT).await; }",
        "for _ in 0..50 { match load() { Ok(_) => return, Err(_) => sleep(WAIT).await } }",
        "loop { let Ok(state) = load() else { sleep(WAIT).await; continue; }; break; }",
        "loop { if !ready() { sleep(WAIT).await; continue; } break; }",
        // A clock of its own.
        "tokio::time::pause(); sleep(WAIT).await; assert!(saved());",
    ] {
        assert_eq!(waits(body), NONE, "{body}");
    }
}

#[test]
fn reads_what_a_test_file_checks() {
    let sleep = "std::thread::sleep(WAIT);";
    let code = format!(
        "#[tokio::test(start_paused = true)] async fn a() {{ {sleep} }}\n\
         fn slow() {{ assert!(open()); {sleep} }}\n\
         fn saves() {{ {sleep} assert!(saved()); }}\n\
         #[test] fn b() {{ fn inner() {{ {sleep} }} assert!(run(inner)); }}\n\
         #[test] fn c() {{ {sleep} }}\n"
    );
    assert_eq!(found("test-clock", "tests/orders.rs", &code), [3, 5]);
    assert_eq!(found("test-clock", "src/orders.rs", &code), [5]);
    assert_eq!(
        found("test-clock", "tests/integration/orders.rs", &code),
        NONE
    );
    assert_eq!(found("test-clock", "tests/orders_e2e.rs", &code), NONE);
    assert_eq!(found("test-clock", "e2e-tests/src/orders.rs", &code), NONE);
}
