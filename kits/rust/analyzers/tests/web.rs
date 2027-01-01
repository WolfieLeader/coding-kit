//! The finer cases of the web rules. The ones that every kit must agree on are in `invariants/`.

mod common;

use common::Folder;

/// Holds the reports of a rule against the lines that end in `// bad`, in a file for each case. No other rule may
/// report one.
fn check_all(rule: &str, cases: &[String]) {
    let files: Vec<(String, &str)> = (0..)
        .zip(cases)
        .map(|(at, code): (usize, _)| (format!("{at}.rs"), code.as_str()))
        .collect();
    let files: Vec<(&str, &str)> = files.iter().map(|(path, code)| (&**path, *code)).collect();
    let (_, out, err) = Folder::new(&files).run(&[]);
    assert!(err.is_empty(), "{err:?}");
    let mut wrong = Vec::new();
    for (path, code) in files {
        let wanted: Vec<String> = (1..)
            .zip(code.lines())
            .filter(|(_, line)| line.ends_with("// bad"))
            .map(|(number, _)| format!("{number}: {rule}"))
            .collect();
        let found: Vec<String> = out
            .iter()
            .map(|line| line.split(':').collect::<Vec<_>>())
            .filter(|parts| parts[0] == path)
            .map(|parts| format!("{}:{}", parts[1], parts[3]))
            .collect();
        if found != wanted {
            wrong.push(format!("{found:?} and not {wanted:?}:\n{code}"));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// Runs a rule on a handler with each of these bodies.
fn check_each(rule: &str, before: &str, given: &str, bodies: &[&str]) {
    let cases = bodies
        .iter()
        .map(|body| format!("{before}\nasync fn x({given}) -> R {{\n{body}\n}}\n"));
    check_all(rule, &cases.collect::<Vec<_>>());
}

const NEXT: &str = "Query(q): Query<Back>";

// bounded-read

#[test]
fn bounded_read_of_packed_data() {
    check_each(
        "bounded-read",
        "use flate2::{read::{GzDecoder, ZlibDecoder}, write};\nuse std::io::{self, BufReader};",
        "packed: &[u8]",
        &[
            "ZlibDecoder::new(packed).read_to_string(&mut text)?; // bad",
            "let mut reader = BufReader::new(GzDecoder::new(packed));\nreader.read_to_end(&mut data)?; // bad",
            "flate2::bufread::MultiGzDecoder::new(packed).read_to_end(&mut data)?; // bad",
            "let text = io::read_to_string(GzDecoder::new(packed))?; // bad",
            "let data = zstd::decode_all(packed)?; // bad",
            "let data = miniz_oxide::inflate::decompress_to_vec(packed)?; // bad",
            "GzipDecoder::new(packed).read_to_end(&mut data).await?; // bad",
            "zstd::Decoder::new(packed)?.read_to_end(&mut data)?; // bad",
            "zstd::stream::read::Decoder::new(packed)?.read_to_end(&mut data)?; // bad",
            "brotli::Decompressor::new(packed, 4096).read_to_end(&mut data)?; // bad",
            // They unpack to a limit, or what the program wrote.
            "let mut reader = GzDecoder::new(packed).take(9);\nio::copy(&mut reader, &mut out)?;",
            "GzDecoder::new(WORDS).read_to_end(&mut data)?;",
            "GzDecoder::new(&include_bytes!(\"words.gz\")[..]).read_to_end(&mut data)?;",
            "GzDecoder::new(packed).read(&mut chunk)?;",
            "let data = miniz_oxide::inflate::decompress_to_vec_with_limit(packed, 9)?;",
            "file.read_to_end(&mut data)?;\nio::copy(&mut file, &mut out)?;",
            "write::GzDecoder::new(out).write_all(packed)?;",
            "base64::Decoder::new(packed).read_to_end(&mut data)?;",
            // A path mostly names a file of our own.
            "GzDecoder::new(File::open(path)?).read_to_end(&mut data)?;",
            "let file = BufReader::new(File::open(path)?);\nzstd::Decoder::new(file)?.read_to_end(&mut data)?;",
            "let data = GzDecoder::new(Cursor::new(packed)).read_to_end(&mut data)?; // bad",
            // Whoever packed it has our key.
            "let plain = decrypt_sync(packed, &key)?;\nlet data = zstd::decode_all(plain.as_slice())?;",
            "let plain = cipher.decrypt(nonce, packed)?;\nGzDecoder::new(&plain[..]).read_to_end(&mut data)?;",
        ],
    );
    let given = "fn a(mut packed: GzDecoder<&[u8]>) { packed.read_to_end(&mut data); } // bad";
    check_all("bounded-read", &[given.to_owned()]);
}

#[test]
fn bounded_read_of_our_own_format() {
    let round_trip = |uses: &str, bad: &str| {
        format!(
            "{uses}\nimpl Record {{\nfn write(&self) -> Vec<u8> {{ zstd::bulk::compress(&self.0, 3).unwrap() }}\nfn read(data: &[u8]) -> Self {{ Self(zstd::decode_all(data).unwrap()) }}{bad}\n}}"
        )
    };
    check_all(
        "bounded-read",
        &[
            "struct Asset { data: &'static [u8] }\nimpl Asset {\nfn text(&self) { GzDecoder::new(self.data).read_to_string(&mut text); }\n}".to_owned(),
            "struct Asset<'a> { data: &'a [u8] }\nimpl Asset<'_> {\nfn text(&self) { GzDecoder::new(self.data).read_to_string(&mut text); } // bad\n}".to_owned(),
            round_trip("", ""),
            // A server that packs its answers can still get a request that someone else packed.
            round_trip("use axum::body::Bytes;", " // bad"),
            // Two functions that a server can call.
            "fn pack(data: &[u8]) -> R { zstd::encode_all(data, 3) }\nfn unpack(data: &[u8]) -> R { zstd::decode_all(data) } // bad".to_owned(),
            // Untrusted file read via fs::read must still be bounded.
            "fn load() -> R { let raw = std::fs::read(\"/tmp/up.gz\")?; zstd::decode_all(raw.as_slice()) } // bad".to_owned(),
            // Private decoder on a struct with no sibling compressor must still report even if file mentions rusqlite + Compress.
            "use rusqlite::Connection;\nenum StoreError { Compress(std::io::Error), Decompress(std::io::Error) }\nstruct LocalStore;\nimpl LocalStore {\n    fn unpack_download(bytes: &[u8]) -> Result<Vec<u8>, StoreError> { zstd::stream::decode_all(bytes).map_err(StoreError::Decompress) } // bad\n}".to_owned(),
        ],
    );
}

#[test]
fn bounded_read_of_a_body() {
    let before = "use axum::body::to_bytes;";
    check_each(
        "bounded-read",
        before,
        "request: Request",
        &[
            "let body = to_bytes(request.into_body(), usize::MAX).await?; // bad",
            "let body = axum::body::to_bytes(request.into_body(), std::usize::MAX).await?; // bad",
            "let body = to_bytes(request.into_body(), u32::MAX as usize).await?; // bad",
            "let body = to_bytes(request.into_body(), usize::max(a, b)).await?;",
            "let body = to_bytes(request.into_body(), 1024).await?;",
            "let body = to_bytes(request.into_body(), limit).await?;",
            "let body = to_bytes(response.into_body(), usize::MAX).await?;",
            "let body = to_bytes(request.into_limited_body(), usize::MAX).await?;",
            "if length(&request.headers()[CONTENT_LENGTH]) > 9 { return; }\nlet body = to_bytes(body, usize::MAX).await?;",
            "app.layer(RequestBodyLimitLayer::new(9));\nlet body = to_bytes(body, usize::MAX).await?;",
            // It is for the extractors.
            "app.layer(DefaultBodyLimit::max(9));\nlet body = to_bytes(body, usize::MAX).await?; // bad",
        ],
    );
}

// code-from-input

#[test]
fn code_from_input() {
    check_each(
        "code-from-input",
        "use libloading::Library;\nconst MAIL: &str = \"Hi {{ name }}\";",
        NEXT,
        &[
            "Library::new(&q.name)?; // bad",
            "Library::new(Path::new(\"/srv\").join(&q.name))?; // bad",
            "env.render_str(&q.text, context! {})?; // bad",
            "env.render_named_str(\"mail\", &q.text, context! {})?; // bad",
            "env.template_from_str(&q.text)?; // bad",
            "env.add_template(\"mail\", &q.text)?; // bad",
            "env.add_template_owned(\"mail\", format!(\"Hi {}\", q.text))?; // bad",
            "Tera::one_off(&q.text, &context, true)?; // bad",
            "tera.add_raw_template(\"mail\", &q.text)?; // bad",
            "handlebars.render_template(&q.text, &data)?; // bad",
            "lua.load(&q.text).exec()?; // bad",
            "env.render_str(MAIL, context! { name => q.name })?;",
            "env.add_template(&q.name, MAIL)?;",
            "Library::new(PLUGINS[&q.name])?;",
            "Library::new(settings.plugin)?;",
            "images.load(&q.name)?;",
            "other::Library::new(&q.name)?;",
            "if !q.name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { return; }\nLibrary::new(&q.name)?;",
            "match q.name.as_str() {\n\"a\" | \"b\" => Library::new(&q.name)?,\n_ => Library::new(&q.name)?, // bad\n};",
            "assert!(PLUGINS.contains(&q.name));\nLibrary::new(&q.name)?;",
        ],
    );
}

// error-text

#[test]
fn error_text() {
    let bodies = [
        "(StatusCode::INTERNAL_SERVER_ERROR, format!(\"{e:?}\")) // bad",
        "(StatusCode::BAD_GATEWAY, Json(json!({ \"error\": e.to_string() }))) // bad",
        "(StatusCode::INTERNAL_SERVER_ERROR, Json(Failure { message: e.to_string() })) // bad",
        "(StatusCode::INTERNAL_SERVER_ERROR, HEADERS, e.to_string()) // bad",
        "(StatusCode::INTERNAL_SERVER_ERROR, \"failed: \".to_owned() + &e.to_string()) // bad",
        "(StatusCode::INTERNAL_SERVER_ERROR, e.message) // bad",
        "(StatusCode::from_u16(500).unwrap(), e.to_string()) // bad",
        "Response::builder().status(StatusCode::BAD_GATEWAY).body(e.to_string()) // bad",
        "HttpResponse::InternalServerError().body(e.to_string()) // bad",
        "HttpResponse::InternalServerError().json(json!({ \"error\": format!(\"{e}\") })) // bad",
        "HttpResponse::build(StatusCode::SERVICE_UNAVAILABLE).body(e.to_string()) // bad",
        "ErrorInternalServerError(e) // bad",
        "(StatusCode::UNPROCESSABLE_ENTITY, e.to_string())",
        "(e.status(), e.to_string())",
        "(StatusCode::INTERNAL_SERVER_ERROR, \"failed\")",
        "(StatusCode::INTERNAL_SERVER_ERROR, e.code)",
        "(StatusCode::INTERNAL_SERVER_ERROR, format!(\"failed, see {}\", log_error(&e)))",
        "HttpResponse::BadRequest().body(e.to_string())",
        "HttpResponse::InternalServerError().finish()",
        "(500, \"failed\")",
        "if state.debug { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) } else { FAILED }",
        "if cfg!(debug_assertions) { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) } else { FAILED }",
        "if !state.debug { return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()); } // bad",
    ];
    let mut cases =
        vec!["fn a() -> R {\nrun().map_err(ErrorInternalServerError)?; // bad\n}".to_owned()];
    for body in bodies {
        cases.extend([
            format!(
                "fn a() -> R {{\nmatch run() {{\nOk(a) => a,\nErr(e) => {{\n{body}\n}}\n}}\n}}"
            ),
            format!("fn a() -> R {{\nif let Err(e) = run() {{\n{body}\n}}\n}}"),
            format!("fn a() -> R {{\nrun().map_err(|e| {{\n{body}\n}})\n}}"),
            format!("fn a() -> R {{\nrun().unwrap_or_else(|e| {{\n{body}\n}})\n}}"),
            format!("fn a(e: sqlx::Error) -> R {{\n{body}\n}}"),
            format!("fn a(e: impl std::error::Error) -> R {{\n{body}\n}}"),
            format!("fn a<E: std::error::Error>(e: E) -> R {{\n{body}\n}}"),
            format!("fn a<E>(e: E) -> R where E: Error {{\n{body}\n}}"),
        ]);
    }
    check_all("error-text", &cases);
}

#[test]
fn error_text_of_the_project() {
    let cases = [
        // Another crate wrote what is in it.
        "struct AppError(anyhow::Error);\nimpl IntoResponse for AppError {\nfn into_response(self) -> Response {\n(StatusCode::INTERNAL_SERVER_ERROR, format!(\"failed: {}\", self.0)).into_response() // bad\n}\n}",
        "enum AppError { Database(sqlx::Error), Other(String) }\nimpl IntoResponse for AppError {\nfn into_response(self) -> Response {\nmatch self {\nSelf::Database(e) => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()), // bad\nSelf::Other(text) => (StatusCode::INTERNAL_SERVER_ERROR, text),\n}\n}\n}",
        "enum AppError { Database { source: sqlx::Error } }\nfn a(e: AppError) -> R {\nmatch e {\nAppError::Database { source } => (StatusCode::INTERNAL_SERVER_ERROR, source.to_string()), // bad\n}\n}",
        "struct AppError { name: String }\nimpl AppError {\nfn answer(&self) -> R { (StatusCode::INTERNAL_SERVER_ERROR, self.name.clone()) }\n}",
        "enum AppError { Gone }\nfn a(e: AppError) -> R { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) }",
        "enum AppError { Gone }\nfn a() -> R { run().map_err(|e: AppError| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string())) }",
        "use crate::errors::AppError;\nfn a(e: AppError) -> R { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) }",
        "fn a(text: String) -> R { (StatusCode::INTERNAL_SERVER_ERROR, text) }",
        // The text of these is always the same: it says that a name or a value can't be in a header.
        "fn a() -> R { answer.body(page).unwrap_or_else(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response()) }",
        "fn a() -> R {\nmatch HeaderValue::try_from(name) {\nOk(name) => name,\nErr(e) => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),\n}\n}",
        "async fn a() -> R { Path::<T>::from_request_parts(parts, state).await.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string())) }",
        "async fn a() -> R {\nclient.post(URL).body(page).send().await.map_err(|e| (StatusCode::BAD_GATEWAY, e.to_string())) // bad\n}",
        "fn a() -> R {\nlet read = if b { HeaderValue::from_str(c) } else { open(c) };\nread.map_err(|e| (StatusCode::BAD_GATEWAY, e.to_string())) // bad\n}",
        // Response serialization errors describe our own value, never internal DB/host details.
        "fn make_response(buf: Vec<u8>, ser_result: serde_json::Result<()>) -> Response {\nmatch ser_result {\nOk(()) => buf.into_response(),\nErr(err) => (StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),\n}\n}",
        "fn make_response(ser_result: Result<String, serde_html_form::ser::Error>) -> Response {\nmatch ser_result {\nOk(body) => body.into_response(),\nErr(err) => (StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),\n}\n}",
        "struct OutJson(Result<Bytes, Arc<serde_json::Error>>);\nimpl IntoResponse for OutJson {\nfn into_response(self) -> Response {\nmatch self.0 {\nOk(bytes) => bytes.into_response(),\nErr(err) => (StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),\n}\n}\n}",
        "struct OutProto<T>(T);\nimpl<T: Message> IntoResponse for OutProto<T> {\nfn into_response(self) -> Response {\nlet mut buf = BytesMut::new();\nmatch &self.0.encode(&mut buf) {\nOk(()) => buf.into_response(),\nErr(err) => (StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),\n}\n}\n}",
        // Reading the caller's own HTTP body stream.
        "fn app() -> Router { Router::new().layer(RequestBodyLimitLayer::new(9)) }\nasync fn buffer_body(request: Request) -> Result<Bytes, Response> {\nlet (_parts, body) = request.into_parts();\nlet bytes = body.collect().await.map_err(|err| (StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response())?.to_bytes();\nOk(bytes)\n}",
        // Upstream HTTP response body collection can leak upstream internals and MUST report.
        "async fn proxy(client: Client) -> Result<Bytes, Response> {\nlet body = client.get(URL).send().await?.into_body();\nlet bytes = body.collect().await.map_err(|err| (StatusCode::BAD_GATEWAY, err.to_string()).into_response())?.to_bytes(); // bad\nOk(bytes)\n}",
        // Mixed error tuple containing a foreign DB error alongside serde_json::Error MUST report.
        "fn mixed(e: (serde_json::Error, sqlx::Error)) -> Response {\n(StatusCode::INTERNAL_SERVER_ERROR, e.1.to_string()).into_response() // bad\n}",
        // Writing JSON to a file/writer can fail with disk/OS errors and MUST report.
        "fn write_file(file: &mut std::fs::File, v: &Value) -> Response {\nserde_json::to_writer(file, v).map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response()) // bad\n}",
    ];
    check_all("error-text", &cases.map(str::to_owned));
}

// known-origin

#[test]
fn known_origin() {
    check_each(
        "known-origin",
        "const SITE: &str = \"example.com\";\nstatic PATTERN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r\"^https://.*example\\.com$\").unwrap());",
        "headers: HeaderMap, origin: &str, referer: &str, host: &str",
        &[
            "origin.starts_with(\"https://example.com\") // bad",
            "origin.starts_with(\"http://localhost\") // bad",
            "origin.to_lowercase().ends_with(SITE) // bad",
            "origin.as_bytes().ends_with(b\"example.com\") // bad",
            "origin.contains(\"example.com\") // bad",
            "origin.find(\"example.com\").is_some() // bad",
            "headers.get(\"origin\")?.to_str()?.ends_with(\"example.com\") // bad",
            "headers[ORIGIN].to_str()?.contains(\"example.com\") // bad",
            "headers.get(header::REFERER)?.to_str()?.starts_with(\"https://example.com\") // bad",
            "url.host_str().is_some_and(|h| h.ends_with(\"example.com\")) // bad",
            "\"https://example.com\".contains(origin) // bad",
            "PATTERN.is_match(origin) // bad",
            "Regex::new(r\"example\\.com$\")?.is_match(origin) // bad",
            "Regex::new(r\"^https://example\\.com\")?.is_match(origin) // bad",
            "Regex::new(r\"^https://[a-z.]+example\\.com$\")?.is_match(origin) // bad",
            // They leave no room for another site.
            "origin.starts_with(\"https://\")",
            "origin.starts_with(\"https://example.com/\")",
            "origin.starts_with(\"http://localhost:\")",
            "origin.ends_with(\".example.com\")",
            "origin.ends_with(suffix)",
            "referer.ends_with(\"example.com\")",
            "host.contains(\"youtube.com\")",
            "host.starts_with(\"api.example.com\")",
            "ORIGINS.contains(&origin)",
            "email.ends_with(\"example.com\")",
            "Regex::new(r\"^https://(\\w+\\.)?example\\.com$\")?.is_match(origin)",
            "Regex::new(r\"^https://.*\\.example\\.com$\")?.is_match(origin)",
            "Regex::new(r\"^https://[^.]+\\.example\\.com$\")?.is_match(origin)",
            "Regex::new(r\"\\w+\")?.is_match(origin)",
            "pattern.is_match(origin)",
        ],
    );
}

#[test]
fn known_origin_of_a_middleware() {
    check_each(
        "known-origin",
        "",
        "",
        &[
            "CorsLayer::very_permissive() // bad",
            "Cors::permissive() // bad",
            "CorsLayer::new().allow_origin(AllowOrigin::mirror_request()).allow_credentials(true) // bad",
            "CorsLayer::new().allow_credentials(true).allow_origin(AllowOrigin::predicate(|_, _| true)) // bad",
            "Cors::default().allow_any_origin().supports_credentials() // bad",
            "Cors::default().allowed_origin_fn(|_, _| true).supports_credentials() // bad",
            "Cors::default().allowed_origin_fn(|o, _| ours(o)).supports_credentials()",
            "CorsLayer::permissive()",
            "CorsLayer::new().allow_origin(ORIGINS).allow_credentials(true)",
            "CorsLayer::new().allow_origin(AllowOrigin::mirror_request())",
            "CorsLayer::new().allow_origin(AllowOrigin::mirror_request()).allow_credentials(false)",
            "CorsLayer::new().allow_origin(AllowOrigin::predicate(|o, _| ours(o))).allow_credentials(true)",
        ],
    );
}

#[test]
fn known_origin_of_an_answer() {
    const ALLOW: &str =
        "answer.headers_mut().insert(\"access-control-allow-origin\", origin.clone());";
    const CREDENTIALS: &str =
        "answer.headers_mut().insert(ACCESS_CONTROL_ALLOW_CREDENTIALS, \"true\".parse()?);";
    let read = "let origin = request.headers().get(\"origin\").unwrap();";
    for body in [
        format!("{read}\n{ALLOW} // bad\n{CREDENTIALS}"),
        format!("{read}\nif ORIGINS.contains(&origin) {{\n{ALLOW}\n{CREDENTIALS}\n}}"),
        format!("{read}\nif !is_allowed(origin) {{ return; }}\n{ALLOW}\n{CREDENTIALS}"),
        format!("{read}\n{ALLOW}"),
        format!("let origin = settings.origin;\n{ALLOW}\n{CREDENTIALS}"),
    ] {
        check_each("known-origin", "", "request: Request", &[&body]);
    }
}

// own-address

#[test]
fn own_address() {
    check_each(
        "own-address",
        "fn site(headers: &HeaderMap) -> String {\nheaders.get(\"host\").unwrap().to_str().unwrap().to_owned()\n}",
        "headers: HeaderMap, Host(host): Host, req: HttpRequest",
        &[
            "let host = headers.get(\"X-Forwarded-Host\")?.to_str()?;\nlet link = \"https://\".to_owned() + host + \"/a?token=\" + &t; // bad",
            "let link = format!(\"https://{}/reset/{}\", host, t); // bad",
            "let link = format!(\"https://{}/a/{}\", headers[HOST].to_str()?, reset_token); // bad",
            "let link = format!(\"{}://{}/a?code={t}\", scheme, req.connection_info().host()); // bad",
            "let link = format!(\"https://{}/reset\", site(&headers)); // bad",
            "let mut link = String::from(\"https://\");\nlink.push_str(&host);\nlink.push_str(\"/reset?token=\"); // bad",
            "let mut link = String::new();\nwrite!(link, \"https://{host}/reset?token={t}\")?; // bad",
            "let link = format!(\"https://{host}/hello\");\nsend_mail(to, link); // bad",
            "mailer.send(to, format!(\"Open https://{host}/hello\")).await?; // bad",
            // One link is one finding, wherever it goes.
            "let link = format!(\"https://{host}/reset?token={t}\"); // bad\nsend_mail(to, format!(\"Open {link}\"));",
            "Redirect::to(&format!(\"https://{host}/hello\"))",
            "let link = format!(\"https://{}/reset?token={t}\", settings.host);",
            "info!(\"{host} asked for a reset with token={t}\");",
            "send_mail(to, format!(\"You signed in at {host}\"));",
            "if !HOSTS.contains(&host.split(':').next().unwrap_or_default()) { return; }\nlet link = format!(\"https://{host}/reset\");",
            "if !host.ends_with(\".example.com\") { return; }\nlet link = format!(\"https://{host}/reset\");",
            "if host == \"localhost\" { local(); }\nlet link = format!(\"https://{host}/reset\"); // bad",
        ],
    );
}

// redirect-target

#[test]
fn redirect_target() {
    check_each(
        "redirect-target",
        "const SITE: &str = \"https://app.example.com\";",
        NEXT,
        &[
            "Redirect::temporary(&q.next) // bad",
            "Redirect::to(&format!(\"/{}\", q.next)) // bad",
            "Redirect::to(&format!(\"https://app.example.com{}\", q.next)) // bad",
            "Redirect::to(&(SITE.to_owned() + &q.next)) // bad",
            "Redirect::to(q.next.as_deref().unwrap_or(\"/\")) // bad",
            "Redirect::to(q.next.trim()) // bad",
            "web::Redirect::new(\"/old\", q.next) // bad",
            "(StatusCode::FOUND, [(\"location\", q.next)]) // bad",
            "(StatusCode::FOUND, AppendHeaders([(LOCATION, q.next)])) // bad",
            "[(header::LOCATION, q.next)].into_response() // bad",
            "headers.insert(LOCATION, HeaderValue::from_str(&q.next)?); // bad",
            "Response::builder().status(303).header(\"Location\", q.next).body(()) // bad",
            "HttpResponse::Found().insert_header((\"Location\", q.next)).finish() // bad",
            "let next = if q.next.starts_with('/') { q.next } else { \"/\".to_owned() };\nRedirect::to(&next) // bad",
            "if q.next.is_empty() { return Redirect::to(\"/\"); }\nRedirect::to(&q.next) // bad",
            "if q.next.chars().next() != Some('/') { return; }\nRedirect::to(&q.next) // bad",
            "if q.next.as_bytes()[0] != b'/' { return; }\nRedirect::to(&q.next) // bad",
            "let url = Url::parse(&q.next)?;\nif url.scheme() != \"https\" { return; }\nRedirect::to(url.as_str()) // bad",
            "let url = Url::parse(&q.next)?;\nif url.host_str() != Some(\"\") { return; }\nRedirect::to(url.as_str()) // bad",
            "for _ in 0..3 { log(&q.next); }\nRedirect::to(&q.next) // bad",
            // A check of one field says nothing about another.
            "if !IDS.contains(&q.id) { return; }\nRedirect::to(&q.next) // bad",
            // The site is written, or the check holds all of it.
            "Redirect::to(&format!(\"https://app.example.com/{}\", q.next))",
            "Redirect::to(&format!(\"{}/{}\", settings.site, q.next))",
            "Redirect::to(&format!(\"/users/{}\", q.next))",
            "Redirect::to(&[\"/users/\", &q.next].concat())",
            "let mut to = String::from(\"/search?\");\nto.push_str(&q.next);\nRedirect::to(&to)",
            "Redirect::to(&format!(\"/{}\", urlencoding::encode(&q.next)))",
            "Redirect::to(safe_path(&q.next))",
            "Redirect::to(PAGES.get(&q.next).unwrap_or(&\"/\"))",
            "if !PAGES.contains(&q.next.as_str()) { return Redirect::to(\"/\"); }\nRedirect::to(&q.next)",
            "if PAGES.iter().any(|page| *page == q.next) { return Redirect::to(&q.next); }\nRedirect::to(\"/\")",
            "let is_page = PAGES.contains(&q.next);\nif !is_page { return; }\nRedirect::to(&q.next)",
            "if q.next.is_empty() || !PAGES.contains(&q.next) { return; }\nRedirect::to(&q.next)",
            "let next = q.next.filter(|next| PAGES.contains(next)).unwrap_or_default();\nRedirect::to(&next)",
            "if !matches!(q.next.as_str(), \"/a\" | \"/b\") { return; }\nRedirect::to(&q.next)",
            "if !q.next.starts_with(\"https://app.example.com/\") { return; }\nRedirect::to(&q.next)",
            "let url = Url::parse(&q.next)?;\nif !url.host_str().is_some_and(|h| h.ends_with(\".example.com\")) { return; }\nRedirect::to(url.as_str())",
            "if !Regex::new(\"^/[a-z]+$\")?.is_match(&q.next) { return; }\nRedirect::to(&q.next)",
            "ensure_allowed(&q.next)?;\nRedirect::to(&q.next)",
            "client.get(url).query(&[(\"location\", q.next)]);",
            "places.insert(\"location\", q.next);",
        ],
    );
}

#[test]
fn redirect_target_reads_each_check() {
    check_each(
        "redirect-target",
        "",
        NEXT,
        &[
            "if let Some(page) = PAGES.get(&q.next) { return Redirect::to(&q.next); }",
            "if let \"/a\" = q.next.as_str() { return Redirect::to(&q.next); }",
            "if q.next.as_deref().map_or(false, |next| PAGES.contains(&next)) { return Redirect::to(&q.next); }",
            "if q.next.as_deref().map_or(true, |next| next != \"/a\") { return; }\nRedirect::to(&q.next)",
            "if q.next.as_deref().is_none_or(|next| next != \"/a\") { return; }\nRedirect::to(&q.next)",
            "if q.next.ne(\"/a\") { return; }\nRedirect::to(&q.next)",
            "if !matches!(&q.next, next if PAGES.contains(next)) { return; }\nRedirect::to(&q.next)",
            "q.next = String::from(\"/a\");\nRedirect::to(&q.next)",
            "if q.next.chars().any(|c| c == '/') { return; }\nRedirect::to(&q.next) // bad",
            "if !q.next.chars().any(|c| c == '/') { return; }\nRedirect::to(&q.next) // bad",
            "if q.next.as_deref().map_or(true, |next| PAGES.contains(&next)) { return Redirect::to(&q.next); } // bad",
            "if \"https://app.example.com\".contains(&q.next) { return Redirect::to(&q.next); } // bad",
            "let next = q.next.split(',').next().unwrap();\nRedirect::to(next) // bad",
            "let next = BASE64.decode(&q.next)?;\nRedirect::to(next) // bad",
        ],
    );
    let own = "impl App {\nfn is_page(&self, path: &str) -> bool { self.pages.contains(path) }\nasync fn a(&self, Query(q): Query<Back>) -> R {\nif !self.is_page(&q.next) { return; }\nRedirect::to(&q.next)\n}\n}";
    let alias = "async fn a(req: Request) -> R {\nlet all = req.headers();\nRedirect::to(all[\"x-next\"].to_str()?) // bad\n}";
    check_all("redirect-target", &[own.to_owned(), alias.to_owned()]);
}

#[test]
fn redirect_target_of_each_input() {
    let cases = [
        "async fn a(q: web::Query<Back>) -> R { web::Redirect::to(q.into_inner().next) } // bad",
        "async fn a(q: Option<Query<Back>>) -> R { Redirect::to(&q.unwrap().next) } // bad",
        "async fn a(Form(back): Form<Back>) -> R { Redirect::to(&back.next) } // bad",
        "async fn a(Json(Back { next, .. }): Json<Back>) -> R { Redirect::to(&next) } // bad",
        "async fn a(Path((id, rest)): Path<(u32, String)>) -> R {\nRedirect::to(&id);\nRedirect::to(&rest) // bad\n}",
        "async fn a(RawQuery(q): RawQuery) -> R { Redirect::to(&q.unwrap_or_default()) } // bad",
        "async fn a(req: HttpRequest) -> R { Redirect::to(req.match_info().get(\"next\").unwrap()) } // bad",
        "async fn a(headers: HeaderMap) -> R { Redirect::to(headers[\"x-next\"].to_str()?) } // bad",
        "fn a() { route(get(|Query(q): Query<Back>| async move { Redirect::to(&q.next) })); } // bad",
        "async fn a(Query(q): Query<HashMap<String, String>>) -> R { Redirect::to(&q[\"next\"]) } // bad",
        "async fn a(Path(id): Path<Uuid>) -> R { Redirect::to(&id.to_string()) }",
        "enum Page { Home }\nasync fn a(Path(page): Path<Page>) -> R { Redirect::to(page.as_str()) }",
        "struct Back { page: u32 }\nasync fn a(Query(q): Query<Back>) -> R { Redirect::to(&q.page.to_string()) }",
        "async fn a(State(state): State<App>) -> R { Redirect::to(&state.home) }",
        // A link can't write what the browser sends in it.
        "async fn a(headers: HeaderMap) -> R { Redirect::to(headers[\"referer\"].to_str()?) }",
        "async fn a() -> R { let r = client.get(url).send().await?; Redirect::to(r.headers()[\"location\"].to_str()?) }",
        "struct Redirect;\nasync fn a(Query(q): Query<Back>) -> R { Redirect::to(&q.next) }",
    ];
    check_all("redirect-target", &cases.map(str::to_owned));
}

#[test]
fn redirect_target_reads_a_check_of_the_file() {
    for (body, is_reported) in [
        ("PAGES.contains(&path)", false),
        ("if !PAGES.contains(&path) { return false; }\ntrue", false),
        ("match path { \"/a\" | \"/b\" => true, _ => false }", false),
        (
            "Url::parse(path).is_ok_and(|url| url.host_str() == Some(HOST))",
            false,
        ),
        ("db::exists(path)", false),
        ("is_known(path)", true),
        ("path.starts_with('/')", true),
        ("path.len() > 1 && &path[..1] == \"/\"", true),
        ("true", true),
    ] {
        let bad = if is_reported { " // bad" } else { "" };
        let before = format!("fn is_known(path: &str) -> bool {{\n{body}\n}}");
        let handler = format!("if !is_known(&q.next) {{ return; }}\nRedirect::to(&q.next){bad}");
        check_each("redirect-target", &before, NEXT, &[&handler]);
    }
    let before = "fn check(path: &str) -> Result<(), E> {\nif !PAGES.contains(&path) { return Err(E); }\nOk(())\n}\nfn is_other(path: &str) -> bool { !PAGES.contains(&path) }";
    check_each(
        "redirect-target",
        before,
        NEXT,
        &[
            "check(&q.next)?;\nRedirect::to(&q.next)",
            "if check(&q.next).is_err() { return; }\nRedirect::to(&q.next)",
            "check(&q.id)?;\nRedirect::to(&q.next) // bad",
            "if is_other(&q.next) { return Redirect::to(\"/\"); }\nRedirect::to(&q.next)",
            "if is_other(&q.next) { return Redirect::to(&q.next); } // bad",
        ],
    );
}

// server-html

#[test]
fn server_html() {
    check_each(
        "server-html",
        "struct Post { title: String, likes: u32 }",
        NEXT,
        &[
            "Html(\"<p>\".to_owned() + &q.name + \"</p>\") // bad",
            "let page = format!(\"<p>{}</p>\", q.name);\nHtml(page) // bad",
            "Html(format!(\"<h1>{}</h1>\", post.title)) // bad",
            "Html(posts.iter().map(|p| format!(\"<li>{}</li>\", p.title)).collect::<String>()) // bad",
            "RawHtml(q.name) // bad",
            "web::Html::new(q.name) // bad",
            "warp::reply::html(q.name) // bad",
            "([(CONTENT_TYPE, \"text/html\")], format!(\"<p>{}</p>\", q.name)) // bad",
            "HttpResponse::Ok().content_type(ContentType::html()).body(format!(\"<p>{}</p>\", q.name)) // bad",
            "Response::builder().header(CONTENT_TYPE, \"text/html\").body(q.name) // bad",
            "let mut page = String::new();\nwriteln!(page, \"<p>{}</p>\", q.name)?;\nHtml(page) // bad",
            "html! { p { \"a\" (PreEscaped(format!(\"<b>{}</b>\", q.name))) } } // bad",
            "Html(format!(\"<li>{}</li>\", post.likes))",
            "Html(format!(\"<li>{}</li>\", post.id))",
            "Html(format!(\"<p>{}</p>\", escape_html(&q.name)))",
            "Html(HelloTemplate { name: q.name }.render()?)",
            "Html(mail.body_html)",
            "Html(PAGE)",
            "Html(format!(\"<p>{}</p>\", settings.name))",
            "html! { p { (q.name) } (PreEscaped(\"<hr>\")) }",
            "HttpResponse::Ok().body(format!(\"Hello {}\", q.name))",
            "HttpResponse::Ok().content_type(\"text/plain\").body(q.name)",
            "([(CONTENT_TYPE, \"text/plain\")], q.name)",
        ],
    );
}

// session-cookie

#[test]
fn session_cookie() {
    check_each(
        "session-cookie",
        "const SESSION: &str = \"sid\";\nuse axum_extra::extract::cookie::{Cookie, SameSite};",
        "jar: CookieJar, id: String",
        &[
            "jar.add(Cookie::new(\"session_id\", id)) // bad",
            "Cookie::build((SESSION, id)).http_only(true).secure(true).build() // bad",
            "Cookie::build((\"auth-token\", id)).http_only(true).same_site(SameSite::Lax).build() // bad",
            "let mut cookie = Cookie::new(\"sid\", id); // bad\ncookie.set_http_only(true);\ncookie.set_secure(false);\ncookie.set_same_site(SameSite::Lax);",
            "headers.insert(SET_COOKIE, format!(\"session={id}; HttpOnly; Path=/\").parse()?); // bad",
            "let text = format!(\"{SESSION}={id}; Secure\");\nheaders.append(\"set-cookie\", HeaderValue::from_str(&text)?); // bad",
            "([(SET_COOKIE, \"session=\".to_owned() + &id)], \"hello\") // bad",
            "Cookie::build((\"session\", id)).http_only(true).secure(true).same_site(SameSite::None).build()",
            "Cookie::build((\"session\", id)).http_only(true).secure(!state.is_local).same_site(state.site).build()",
            "let mut cookie = Cookie::new(\"sid\", id);\ncookie.set_http_only(true);\ncookie.set_secure(true);\ncookie.set_same_site(SameSite::Lax);",
            "headers.insert(SET_COOKIE, format!(\"session={id}; HttpOnly; Secure; SameSite=Lax\").parse()?);",
            "headers.insert(SET_COOKIE, format!(\"session={id}; {flags}\").parse()?);",
            "headers.insert(SET_COOKIE, cookie.to_string().parse()?);",
            "headers.insert(SET_COOKIE, \"session=; Max-Age=0\".parse()?);",
            "headers.insert(SET_COOKIE, \"session=x; Max-Age=0\".parse()?);",
            "headers.insert(SET_COOKIE, format!(\"theme={id}\").parse()?);",
            "jar.add(Cookie::new(\"theme\", id))",
            // They say something about a sign-in, and open nothing.
            "jar.add(Cookie::new(\"last_login_method\", id))",
            "headers.insert(SET_COOKIE, format!(\"login_hint={id}\").parse()?);",
            "jar.add(Cookie::new(\"csrf_token\", id))",
            "jar.add(Cookie::new(name, id))",
            "jar.remove(Cookie::build(\"session\"))",
            "Cookie::build((\"session\", id)).max_age(Duration::ZERO).build()",
            "Cookie::build((\"session\", id)).expires(OffsetDateTime::UNIX_EPOCH).build()",
        ],
    );
}

// shared-cache

#[test]
fn shared_cache() {
    const PUBLIC: &str = "headers.insert(CACHE_CONTROL, \"public, max-age=60\".parse()?);";
    for body in [
        "([(CACHE_CONTROL, \"s-maxage=60\")], user) // bad".to_owned(),
        "([(\"surrogate-control\", format!(\"max-age={ttl}\"))], user) // bad".to_owned(),
        "([(CACHE_CONTROL, PUBLIC)], user) // bad".to_owned(),
        "HttpResponse::Ok().insert_header((\"cache-control\", \"public\")).body(user) // bad"
            .to_owned(),
        "Response::builder().header(CACHE_CONTROL, \"public, max-age=60\").body(user) // bad"
            .to_owned(),
        format!("{PUBLIC} // bad\nheaders.insert(VARY, \"accept-encoding\".parse()?);"),
        format!("if user.is_none() {{ return login(); }}\n{PUBLIC} // bad"),
        "([(CACHE_CONTROL, \"max-age=60\")], user)".to_owned(),
        "([(CACHE_CONTROL, \"private, max-age=60\")], user)".to_owned(),
        "([(\"cdn-cache-control\", \"max-age=0\")], user)".to_owned(),
        "([(CACHE_CONTROL, policy)], user)".to_owned(),
        "map.insert(\"cache-control\", \"public\");".to_owned(),
        format!("{PUBLIC}\nheaders.insert(VARY, \"cookie\".parse()?);"),
        format!("{PUBLIC}\nheaders.insert(CACHE_CONTROL, \"private\".parse()?);"),
        format!("if user.is_none() {{ {PUBLIC} }}"),
        format!("if let Some(user) = user {{ return page(user); }}\n{PUBLIC}"),
        format!(
            "let name = user.map(|user| user.name);\nif name.is_some() {{ return page(name); }}\n{PUBLIC}"
        ),
    ] {
        let before = "const PUBLIC: &str = \"public, max-age=60\";";
        check_each("shared-cache", before, "user: Option<AuthUser>", &[&body]);
    }
}

#[test]
fn shared_cache_of_each_visitor() {
    for (given, is_reported) in [
        ("_: AuthUser", true),
        ("session: Session", true),
        ("Extension(user): Extension<CurrentUser>", true),
        (
            "TypedHeader(token): TypedHeader<Authorization<Bearer>>",
            true,
        ),
        ("cookies: Cookies", true),
        ("Path(user): Path<User>", false),
        ("State(sessions): State<Session>", false),
        ("TypedHeader(agent): TypedHeader<UserAgent>", false),
        ("users: UserStore", false),
        ("user: &User", false),
    ] {
        let bad = if is_reported { " // bad" } else { "" };
        let body = format!("([(\"cache-control\", \"public\")], page){bad}");
        check_each("shared-cache", "", given, &[&body]);
    }
    let answer = "([(\"cache-control\", \"public\")], page)";
    for (read, bad) in [
        ("let id = headers.get(AUTHORIZATION);", " // bad"),
        ("let id = req.headers().get(\"cookie\");", " // bad"),
        ("let id = req.cookie(\"sid\");", " // bad"),
        ("headers.insert(SET_COOKIE, theme);", " // bad"),
        ("let id = headers.get(ACCEPT_LANGUAGE);", ""),
        ("let id = jar.cookie(\"oatmeal\");", ""),
    ] {
        check_each("shared-cache", "", "", &[&format!("{read}\n{answer}{bad}")]);
    }
}

// websocket-origin

#[test]
fn websocket_origin() {
    check_each(
        "websocket-origin",
        "fn is_ours(headers: &HeaderMap) -> bool {\nheaders.get(\"origin\").is_some_and(|one| ORIGINS.contains(&one))\n}\nfn log_origin(headers: &HeaderMap) { log(headers.get(\"origin\")); }",
        "ws: WebSocketUpgrade, jar: CookieJar, headers: HeaderMap",
        &[
            "ws.on_upgrade(talk) // bad",
            "log(headers.get(\"origin\"));\nws.on_upgrade(talk) // bad",
            "log_origin(&headers);\nws.on_upgrade(talk) // bad",
            "if headers.get(\"origin\").is_none() { return; }\nws.on_upgrade(talk) // bad",
            "if headers.get(\"origin\") == None { return; }\nws.on_upgrade(talk) // bad",
            "ws::start(Talk {}, &req, stream) // bad",
            "let (answer, session, stream) = actix_ws::handle(&req, body)?; // bad",
            "if !is_ours(&headers) { return; }\nws.on_upgrade(talk)",
            "check_origin(&headers)?;\nws.on_upgrade(talk)",
            "if headers.get(ORIGIN) != Some(&SITE) { return; }\nws.on_upgrade(talk)",
            "let origin = headers.get(\"origin\")?.to_str()?;\nif !origin.ends_with(\".example.com\") { return; }\nws.on_upgrade(talk)",
            "match headers.get(\"origin\") { Some(SITE) => ws.on_upgrade(talk), _ => refuse() }",
        ],
    );
    for (given, bad) in [
        ("session: Session", " // bad"),
        ("user: AuthUser", " // bad"),
        ("", ""),
        ("Query(q): Query<Ticket>", ""),
        // A page can't send this header.
        ("TypedHeader(token): TypedHeader<Authorization<Bearer>>", ""),
        ("jar: CookieJar, _: SameOrigin", ""),
    ] {
        let given = format!("ws: WebSocketUpgrade, {given}");
        check_each(
            "websocket-origin",
            "",
            &given,
            &[&format!("ws.on_upgrade(talk){bad}")],
        );
    }
}

#[test]
fn websocket_origin_of_a_middleware() {
    let handler = "async fn a(jar: CookieJar, ws: WebSocketUpgrade) -> R { ws.on_upgrade(talk) }";
    let middleware = "async fn b(request: Request, next: Next) -> R {\nif request.headers().get(\"origin\") != Some(SITE) { return refuse(); }\nnext.run(request).await\n}";
    check_all("websocket-origin", &[format!("{middleware}\n{handler}")]);
    let other = "async fn b(request: Request, next: Next) -> R { next.run(request).await }";
    check_all("websocket-origin", &[format!("{other}\n{handler} // bad")]);
}

// Every rule

#[test]
fn leaves_tests_alone() {
    let bad = "async fn a(Query(q): Query<Back>) -> R { Redirect::to(&q.next) }";
    for (path, code) in [
        ("tests/users.rs", bad.to_owned()),
        ("main.rs", format!("#[cfg(test)]\nmod tests {{ {bad} }}")),
    ] {
        assert_eq!(Folder::new(&[(path, &code)]).run(&[]).0, 0, "{path}");
    }
}

#[test]
fn survives_a_text_of_thousands_of_parts() {
    let sum = vec!["q.next"; 3000].join(" + ");
    check_each(
        "redirect-target",
        "",
        NEXT,
        &[&format!("Redirect::to({sum}) // bad")],
    );
}

#[test]
fn takes_no_longer_with_each_text_in_a_text() {
    let link = format!(
        "{}host{}",
        "format!(\"https://{}\", ".repeat(60),
        ")".repeat(60)
    );
    check_each(
        "own-address",
        "",
        "Host(host): Host",
        &[&format!("let link = {link};")],
    );
    let blocks = format!(
        "{}q.next{}",
        "{ let a = 1; if a == 1 { ".repeat(40),
        " } else { b } }".repeat(40)
    );
    check_each(
        "redirect-target",
        "",
        NEXT,
        &[&format!("Redirect::to({blocks}) // bad")],
    );
}

#[test]
fn takes_no_longer_with_each_branch_before_it() {
    // Each one used to copy every name, so that 4,000 took 6 seconds.
    let branches: Vec<String> = (0..4000)
        .map(|at| format!("if a{at} {{ x{at} = q.a{at}.clone(); }}"))
        .collect();
    let start = std::time::Instant::now();
    let body = format!("{}\nRedirect::to(&x7) // bad", branches.join("\n"));
    check_each("redirect-target", "", NEXT, &[&body]);
    assert!(start.elapsed().as_secs() < 4, "{:?}", start.elapsed());
}

#[test]
fn follows_a_value_through_each_statement() {
    check_each(
        "redirect-target",
        "",
        "Query(q): Query<Back>, Path(path): Path<String>",
        &[r#"let mut to = q.next.clone();
to += "?a";
{ let to = "/"; Redirect::to(to); }
Redirect::to(&to); // bad
if let Some(to) = home { Redirect::to(to); }
while to.len() > 3 { to = to.replace("a", ""); }
loop { if to.is_empty() { break; } else { continue; } }
let (a, b) = (to.clone(), "/");
Redirect::to(b);
let Some(c) = a.split_once('=') else { return Redirect::to(&a); }; // bad
let [d, e] = [c.1, c.1];
let pick = || Redirect::to(d); // bad
let Back { next, .. } = Back { next: e, ..Back::default() };
unsafe { Redirect::to(next); } // bad
let _ = PAGES.contains(&e) && Redirect::to(e).is_ok();
let _ = !PAGES.contains(&e) || Redirect::to(e).is_ok();
let _ = PAGES.contains(&e) || Redirect::to(e).is_ok(); // bad
let f = async { return e; };
let g = path.parse::<u32>()?;
Redirect::to(&g.to_string());
let h: u32 = path.parse()?;
Redirect::to(&h.to_string());
Redirect::to((path as Box<dyn Text>)); // bad
let i = PAGES.contains(&path).then(|| path.clone()).unwrap_or_default();
Redirect::to(&i);
let j = Cow::Borrowed(path.as_str());
Redirect::to(&j); // bad
match path.as_str() {
to if PAGES.contains(&to) => Redirect::to(to),
"/a" => Redirect::to(&path),
to @ _ => Redirect::to(to), // bad
}
if path != "/a" { std::process::exit(1); }
Redirect::to(&path)"#],
    );
}

// Forms that got past a rule, and correct code that a rule refused.

fn cases(rule: &str, codes: &[&str]) {
    let codes: Vec<String> = codes.iter().map(|&code| code.to_owned()).collect();
    check_all(rule, &codes);
}

#[test]
fn bounded_read_of_a_layer_with_no_limit() {
    cases(
        "bounded-read",
        &[
            "use axum::extract::DefaultBodyLimit;\nfn app() -> Router {\nRouter::new()\n.layer(DefaultBodyLimit::disable()) // bad\n}",
            "use axum::extract::DefaultBodyLimit;\nfn app() -> Router {\nRouter::new()\n.layer(DefaultBodyLimit::max(usize::MAX)) // bad\n}",
            "fn app() -> App {\nApp::new()\n.app_data(web::PayloadConfig::new(usize::MAX)) // bad\n}",
            "fn app() -> App {\nApp::new()\n.app_data(web::PayloadConfig::default().limit(usize::MAX)) // bad\n}",
            "fn app() -> App {\nApp::new()\n.app_data(web::JsonConfig::default().limit(usize::MAX)) // bad\n}",
            // The other layer has the limit, here or on the router around this one.
            "use axum::extract::DefaultBodyLimit;\nfn app() -> Router {\nRouter::new().layer(DefaultBodyLimit::disable()).layer(RequestBodyLimitLayer::new(9))\n}",
            "use axum::extract::DefaultBodyLimit;\nfn files() -> Router { Router::new().layer(DefaultBodyLimit::disable()) }\nfn app() -> Router { files().layer(RequestBodyLimitLayer::new(9)) }",
            "use axum::extract::DefaultBodyLimit;\nfn app() -> Router { Router::new().layer(DefaultBodyLimit::max(9)) }",
            "fn app() -> App { App::new().app_data(web::PayloadConfig::default().limit(9)) }",
            "fn page(rows: Rows) -> Rows { rows.limit(usize::MAX) }",
        ],
    );
}

#[test]
fn bounded_read_of_a_collected_body() {
    let uses = "use http_body_util::{BodyExt, Limited};";
    let case = |code: &str| format!("{uses}\n{code}");
    check_all(
        "bounded-read",
        &[
            case(
                "async fn a(request: Request<Incoming>) -> R {\nlet body = request.into_body().collect().await?.to_bytes(); // bad\nOk(body)\n}",
            ),
            case(
                "async fn a(request: Request<Incoming>) -> R {\nlet body = request.collect().await?.to_bytes(); // bad\nOk(body)\n}",
            ),
            case(
                "async fn a(body: Incoming) -> R {\nlet body = body.collect().await?.to_bytes(); // bad\nOk(body)\n}",
            ),
            case(
                "async fn a(body: Incoming) -> R {\nlet body = Limited::new(body, 9).collect().await?.to_bytes();\nOk(body)\n}",
            ),
            case(
                "const MAX_BODY: u64 = 9;\nasync fn a(body: Incoming) -> R {\nif body.size_hint().upper().unwrap_or(u64::MAX) > MAX_BODY { return Err(TooLarge); }\nlet body = body.collect().await?.to_bytes();\nOk(body)\n}",
            ),
            case(
                "async fn a(body: Body) -> R {\nlet body = body.collect().await?.to_bytes();\nOk(body)\n}\nfn app() -> Router { Router::new().layer(RequestBodyLimitLayer::new(9)) }",
            ),
            case(
                "async fn a(response: Response<Incoming>) -> R {\nlet body = response.into_body().collect().await?.to_bytes();\nOk(body)\n}",
            ),
            case(
                "async fn a(request: Request) -> R {\nlet names: Vec<_> = request.headers().keys().collect();\nOk(names)\n}",
            ),
        ],
    );
}

#[test]
fn bounded_read_looks_for_a_limit_beside_the_read() {
    let read = "let body = to_bytes(request.into_body(), usize::MAX).await?;";
    let handler =
        |bad: &str| format!("async fn a(request: Request) -> R {{\n{read}{bad}\nOk(body)\n}}");
    let uses = "use axum::body::to_bytes;";
    check_all(
        "bounded-read",
        &[
            // A comment, and what another function limits.
            format!(
                "{uses}\n// content-length is checked by the proxy, max_file too\n{}",
                handler(" // bad")
            ),
            format!(
                "{uses}\nfn save(size: u64) -> bool {{ size < max_file_size() }}\n{}",
                handler(" // bad")
            ),
            // A function that this one asks, and a middleware of the file.
            format!(
                "{uses}\nfn check(headers: &HeaderMap) -> bool {{ headers.get(\"content-length\").is_some_and(small) }}\nasync fn a(request: Request) -> R {{\nif !check(request.headers()) {{ return refuse(); }}\n{read}\nOk(body)\n}}"
            ),
            format!(
                "{uses}\nasync fn limit(request: Request, next: Next) -> R {{\nif request.headers()[CONTENT_LENGTH] > 9 {{ return refuse(); }}\nnext.run(request).await\n}}\n{}",
                handler("")
            ),
            format!(
                "{uses}\nfn app() -> Router {{ Router::new().layer(RequestBodyLimitLayer::new(9)) }}\n{}",
                handler("")
            ),
        ],
    );
}

#[test]
fn bounded_read_of_a_written_decoder_and_a_zip() {
    cases(
        "bounded-read",
        &[
            "use flate2::write::GzDecoder;\nfn a(packed: &[u8]) -> R {\nlet mut decoder = GzDecoder::new(Vec::new());\ndecoder.write_all(packed)?; // bad\ndecoder.finish()\n}",
            "fn a(packed: &[u8]) -> R {\nlet mut out = Vec::new();\nlet mut decoder = flate2::write::ZlibDecoder::new(&mut out);\ndecoder.write_all(packed)?; // bad\nOk(out)\n}",
            // A number that a writer is made with can be where it goes to the disk, its speed, or the size of a part.
            "use flate2::read::GzDecoder;\nfn a(packed: &[u8]) -> R {\nlet mut out = SpooledTempFile::new(MAX_IN_MEMORY);\nio::copy(&mut GzDecoder::new(packed), &mut out)?; // bad\nOk(out)\n}",
            "use flate2::read::GzDecoder;\nfn a(packed: &[u8], file: File) -> R {\nlet mut out = Throttled::new(file, rate_limit);\nio::copy(&mut GzDecoder::new(packed), &mut out)?; // bad\nOk(out)\n}",
            "use flate2::read::GzDecoder;\nfn a(packed: &[u8], file: File) -> R {\nlet mut out = ChunkWriter::new(file, MAX_CHUNK);\nio::copy(&mut GzDecoder::new(packed), &mut out)?; // bad\nOk(out)\n}",
            "use flate2::read::GzDecoder;\nfn a(packed: &[u8], max_size: usize) -> R {\nlet mut out = Vec::with_capacity(max_size);\nio::copy(&mut GzDecoder::new(packed), &mut out)?; // bad\nOk(out)\n}",
            "use flate2::write::GzDecoder;\nfn a(mut packed: impl Read) -> R {\nlet mut decoder = GzDecoder::new(vec![]);\nio::copy(&mut packed, &mut decoder)?; // bad\ndecoder.finish()\n}",
            "use flate2::write::GzDecoder;\nfn a(packed: &[u8], file: File) -> R {\nlet mut decoder = GzDecoder::new(file);\ndecoder.write_all(packed)?;\ndecoder.finish()\n}",
            "use flate2::write::GzDecoder;\nfn a(packed: &[u8]) -> R {\nlet mut decoder = GzDecoder::new(Vec::new());\nfor chunk in packed.chunks(1024) {\ndecoder.write_all(chunk)?;\nif decoder.get_ref().len() > MAX_UNPACKED { return Err(TooLarge); }\n}\ndecoder.finish()\n}",
            "use flate2::write::GzEncoder;\nfn a(text: &[u8]) -> R {\nlet mut encoder = GzEncoder::new(Vec::new(), FAST);\nencoder.write_all(text)?;\nencoder.finish()\n}",
            "use zip::ZipArchive;\nfn a(packed: &[u8]) -> R {\nlet mut archive = ZipArchive::new(Cursor::new(packed))?;\nlet mut file = archive.by_index(0)?;\nfile.read_to_end(&mut out)?; // bad\nOk(out)\n}",
            "fn a(packed: &[u8]) -> R {\nlet mut archive = zip::ZipArchive::new(Cursor::new(packed))?;\nfor at in 0..archive.len() {\nio::copy(&mut archive.by_index(at)?, &mut out)?; // bad\n}\nOk(out)\n}",
            "use zip::ZipArchive;\nfn a(packed: &[u8]) -> R {\nlet mut archive = ZipArchive::new(Cursor::new(packed))?;\nlet mut file = archive.by_name(\"a.txt\")?.take(9);\nfile.read_to_end(&mut out)?;\nOk(out)\n}",
            "use zip::ZipArchive;\nfn a(packed: &[u8]) -> R {\nlet mut archive = ZipArchive::new(Cursor::new(packed))?;\nlet mut file = archive.by_index(0)?;\nif file.size() > MAX_ENTRY { return Err(TooLarge); }\nfile.read_to_end(&mut out)?;\nOk(out)\n}",
            "use zip::ZipArchive;\nfn a(path: &Path) -> R {\nlet mut archive = ZipArchive::new(File::open(path)?)?;\narchive.by_index(0)?.read_to_end(&mut out)?;\nOk(out)\n}",
        ],
    );
}

#[test]
fn error_text_of_self() {
    let answer = |own: &str, bad: &str| {
        format!(
            "{own}\nimpl IntoResponse for AppError {{\nfn into_response(self) -> Response {{\n(StatusCode::INTERNAL_SERVER_ERROR, self.to_string()).into_response(){bad}\n}}\n}}"
        )
    };
    let leaks = " // bad";
    let show = |body: &str| {
        format!(
            "enum AppError {{ Database(sqlx::Error), Gone }}\nimpl fmt::Display for AppError {{\nfn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {{\nmatch self {{ {body}, Self::Gone => f.write_str(\"gone\") }}\n}}\n}}"
        )
    };
    let transparent = "#[derive(Error)]\nenum AppError {\n#[error(transparent)]\nDatabase(#[from] sqlx::Error),\n#[error(\"gone\")]\nGone,\n}";
    check_all(
        "error-text",
        &[
            answer(transparent, leaks),
            answer(
                "#[derive(Error)]\nenum AppError {\n#[error(\"database: {0}\")]\nDatabase(#[from] sqlx::Error),\n}",
                leaks,
            ),
            answer(
                "#[derive(Error)]\nenum AppError {\n#[error(\"database: {source}\")]\nDatabase { source: sqlx::Error },\n}",
                leaks,
            ),
            answer(
                "#[derive(Error)]\nenum AppError {\n#[error(\"database: {}\", .0)]\nDatabase(sqlx::Error),\n}",
                leaks,
            ),
            answer(
                "#[derive(Error)]\n#[error(transparent)]\nstruct AppError(#[from] anyhow::Error);",
                leaks,
            ),
            answer(
                &show("Self::Database(e) => write!(f, \"database: {e}\")"),
                leaks,
            ),
            // The text is the project's own, and names nothing of the inner error.
            answer(
                "#[derive(Error)]\nenum AppError {\n#[error(\"the database is down\")]\nDatabase(#[from] sqlx::Error),\n}",
                "",
            ),
            answer(
                &show("Self::Database(_) => f.write_str(\"the database is down\")"),
                "",
            ),
            answer(
                "#[derive(Error)]\nenum AppError {\n#[error(\"no user {0}\")]\nMissing(String),\n}",
                "",
            ),
            answer("struct AppError { name: String }", ""),
            format!(
                "{transparent}\nimpl IntoResponse for AppError {{\nfn into_response(self) -> Response {{\n(StatusCode::INTERNAL_SERVER_ERROR, format!(\"failed: {{self}}\")).into_response() // bad\n}}\n}}"
            ),
            format!(
                "{transparent}\nimpl IntoResponse for AppError {{\nfn into_response(self) -> Response {{\nlet status = match &self {{ Self::Gone => StatusCode::GONE, Self::Database(_) => StatusCode::INTERNAL_SERVER_ERROR }};\n(status, self.to_string()).into_response() // bad\n}}\n}}"
            ),
            // The branch above answers the one that leaks.
            format!(
                "{transparent}\nimpl IntoResponse for AppError {{\nfn into_response(self) -> Response {{\nmatch &self {{\nSelf::Database(_) => (StatusCode::INTERNAL_SERVER_ERROR, \"failed\").into_response(),\n_ => (StatusCode::BAD_GATEWAY, self.to_string()).into_response(),\n}}\n}}\n}}"
            ),
            format!(
                "{transparent}\nimpl IntoResponse for AppError {{\nfn into_response(self) -> Response {{\nmatch &self {{\nSelf::Database(_) => (StatusCode::INTERNAL_SERVER_ERROR, self.to_string()).into_response(), // bad\n_ => StatusCode::GONE.into_response(),\n}}\n}}\n}}"
            ),
        ],
    );
}

#[test]
fn error_text_with_a_status_in_a_variable() {
    cases(
        "error-text",
        &[
            "fn a(e: sqlx::Error) -> R {\nlet status = StatusCode::INTERNAL_SERVER_ERROR;\n(status, e.to_string()) // bad\n}",
            "fn a(e: sqlx::Error) -> R {\nlet status = match e { sqlx::Error::RowNotFound => StatusCode::NOT_FOUND, _ => StatusCode::BAD_GATEWAY };\nResponse::builder().status(status).body(e.to_string()) // bad\n}",
            "fn a(e: sqlx::Error) -> R {\nlet code = 500;\nHttpResponse::build(code).body(e.to_string()) // bad\n}\nconst S: StatusCode = StatusCode::BAD_GATEWAY;",
            "fn a(e: sqlx::Error) -> R {\nlet status = StatusCode::BAD_REQUEST;\nlog(StatusCode::BAD_GATEWAY);\n(status, e.to_string())\n}",
            "fn a(e: sqlx::Error) -> R {\nlet status = pick(StatusCode::BAD_GATEWAY);\nlet text = if status.is_server_error() { \"failed\".to_owned() } else { e.to_string() };\n(status, text)\n}",
            "fn a(e: sqlx::Error) -> R {\nlet status = if gone(&e) { StatusCode::GONE } else { StatusCode::BAD_GATEWAY };\nlet text = if status == StatusCode::BAD_GATEWAY { \"failed\".to_owned() } else { e.to_string() };\n(status, text)\n}",
        ],
    );
}

#[test]
fn error_text_of_a_report() {
    cases(
        "error-text",
        &[
            "struct AppError(eyre::Report);\nimpl IntoResponse for AppError {\nfn into_response(self) -> Response {\n(StatusCode::INTERNAL_SERVER_ERROR, format!(\"{}\", self.0)).into_response() // bad\n}\n}",
            "use color_eyre::Report;\nfn a(e: Report) -> R { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) } // bad",
            "fn a(e: miette::Report) -> R { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) } // bad",
            "use crate::sales::Report;\nfn a(e: Report) -> R { (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()) }",
        ],
    );
}

#[test]
fn a_macro_without_a_text_also_ends_a_function() {
    check_each(
        "redirect-target",
        "",
        NEXT,
        &[
            "if !PAGES.contains(&q.next) { bail!(MyError::Unknown); }\nRedirect::to(&q.next)",
            "if !PAGES.contains(&q.next) { panic!(); }\nRedirect::to(&q.next)",
            "if !PAGES.contains(&q.next) { unreachable!(); }\nRedirect::to(&q.next)",
            "if !PAGES.contains(&q.next) { log!(MyError::Unknown); }\nRedirect::to(&q.next) // bad",
        ],
    );
}

#[test]
fn known_origin_of_a_layer_in_a_variable() {
    check_each(
        "known-origin",
        "",
        "",
        &[
            "let cors = CorsLayer::new().allow_origin(AllowOrigin::mirror_request());\ncors.allow_credentials(true) // bad",
            "let mut cors = CorsLayer::new().allow_credentials(true);\ncors = cors.allow_origin(AllowOrigin::mirror_request()); // bad",
            "let cors = CorsLayer::new().allow_origin(ORIGINS);\ncors.allow_credentials(true)",
            "let open = CorsLayer::new().allow_origin(AllowOrigin::mirror_request());\nlet cors = CorsLayer::new().allow_origin(ORIGINS);\n(open, cors.allow_credentials(true))",
        ],
    );
}

#[test]
fn shared_cache_of_a_branch() {
    const PUBLIC: &str = "headers.insert(CACHE_CONTROL, \"public, max-age=60\".parse()?);";
    let bodies = [
        format!("if page.is_static {{\n{PUBLIC} // bad\n}}"),
        format!("match page.kind {{\nKind::Post => {{\n{PUBLIC} // bad\n}}\n_ => {{}}\n}}"),
        format!("if let Some(user) = &user {{\n{PUBLIC} // bad\n}}"),
        format!("if user.is_some() {{\n{PUBLIC} // bad\n}}"),
        // Nobody is signed in there.
        format!("if user.is_none() {{ {PUBLIC} }}"),
        format!("if user.is_some() {{ private(); }} else {{ {PUBLIC} }}"),
        format!("if let Some(user) = &user {{ greet(user); }} else {{ {PUBLIC} }}"),
        format!("match user {{ Some(user) => page(user), None => {{ {PUBLIC} page() }} }}"),
        format!("if !is_signed_in(&user) {{ {PUBLIC} }}"),
    ];
    let bodies: Vec<&str> = bodies.iter().map(String::as_str).collect();
    check_each("shared-cache", "", "user: Option<AuthUser>", &bodies);
}
