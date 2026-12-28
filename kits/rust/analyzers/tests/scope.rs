use cargo_coding_kit::scope;
use cargo_coding_kit::source::is_test_path;
use syn::{Expr, parse_quote};

#[test]
fn finds_every_function_and_says_which_are_tests() {
    let file = parse_quote! {
        fn outer() { fn inner() {} }
        impl User { fn method(&self) {} }
        trait Store { fn default(&self) {} fn declared(&self); }
        mod orders { fn nested() {} }
        #[test] fn a() { fn helper() {} }
        #[tokio::test(flavor = "multi_thread")] async fn b() {}
        #[cfg(test)] mod tests { fn c() {} }
        #[cfg(all(unix, test))] impl User { fn d(&self) {} }
        #[cfg(not(test))] fn real() {}
        #[cfg(all(not(test), unix))] fn real_too() {}
        #[inline] fn r#gen() {}
    };
    let functions = scope::functions(&file);
    let names = |is_test: bool| -> Vec<&str> {
        functions
            .iter()
            .filter(|one| one.is_test == is_test)
            .map(|one| one.name.as_str())
            .collect()
    };
    let real = [
        "outer", "inner", "method", "default", "nested", "real", "real_too", "gen",
    ];
    assert_eq!(names(false), real);
    assert_eq!(names(true), ["a", "helper", "b", "c", "d"]);
}

#[test]
fn reads_what_a_name_was_imported_as() {
    let file = parse_quote! {
        use rand::{self, Rng, rngs::{SmallRng as Small, StdRng}};
        use fastrand as quick;
        use serde::*;
        fn a() { use std::time::Duration; }
    };
    let imports = scope::imports(&file);
    let mut found: Vec<(&str, &str)> = imports
        .iter()
        .map(|(a, b)| (a.as_str(), b.as_str()))
        .collect();
    found.sort_unstable();
    let wanted = [
        ("Duration", "std::time::Duration"),
        ("Rng", "rand::Rng"),
        ("Small", "rand::rngs::SmallRng"),
        ("StdRng", "rand::rngs::StdRng"),
        ("quick", "fastrand"),
        ("rand", "rand"),
    ];
    assert_eq!(found, wanted);
    let path = scope::full_path(&parse_quote!(Small::seed_from_u64::<A>), &imports);
    assert_eq!(path, "rand::rngs::SmallRng::seed_from_u64");
    assert_eq!(
        scope::full_path(&parse_quote!(own::name), &imports),
        "own::name"
    );
}

#[test]
fn gives_the_last_name() {
    let cases: [(Expr, Option<&str>); 9] = [
        (parse_quote!(token), Some("token")),
        (parse_quote!(self.user.token), Some("token")),
        (parse_quote!(&mut token), Some("token")),
        (parse_quote!(*(token)), Some("token")),
        (parse_quote!(token[0]), Some("token")),
        (parse_quote!(headers["token"]), Some("token")),
        (parse_quote!(r#type), Some("type")),
        (parse_quote!(pair.0), None),
        (parse_quote!(token()), None),
    ];
    for (expr, name) in cases {
        assert_eq!(scope::last_name(&expr).as_deref(), name);
    }
}

#[test]
fn gives_what_a_block_can_have_the_value_of() {
    let block = parse_quote!({
        first();
        if a {
            b
        } else if c {
            d;
            e
        } else {
            match f {
                G => h,
                I => j,
                K => unsafe { l },
            }
        }
    });
    let names: Vec<Option<String>> = scope::results(&block)
        .into_iter()
        .map(scope::last_name)
        .collect();
    let wanted = ["b", "e", "h", "j", "l"].map(|name| Some(name.to_owned()));
    assert_eq!(names, wanted);
    assert!(
        scope::results(&parse_quote!({
            a;
        }))
        .is_empty()
    );
    assert_eq!(scope::results(&parse_quote!({ format!("{a}") })).len(), 1);
}

#[test]
fn knows_the_file_of_a_test() {
    for path in [
        "tests/a.rs",
        "a/benches/b.rs",
        "src/tests.rs",
        "src/user_test.rs",
        "src/user_tests.rs",
    ] {
        assert!(is_test_path(path), "{path}");
    }
    for path in ["src/main.rs", "src/attest.rs", "contests/a.rs"] {
        assert!(!is_test_path(path), "{path}");
    }
}
