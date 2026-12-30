use std::process::Command;
use std::time::Duration;

fn clients() -> Result<(), reqwest::Error> {
    // ruleid: rust-unbounded-client
    let _ = reqwest::Client::new();
    // ruleid: rust-unbounded-client
    let _ = reqwest::Client::default();
    // ruleid: rust-unbounded-client
    let _ = reqwest::Client::builder().build()?;
    // ruleid: rust-unbounded-client
    let _ = reqwest::blocking::get("https://example.com")?;
    // ruleid: rust-unbounded-client
    let _ = reqwest::blocking::Client::new();
    // ruleid: rust-unbounded-client
    let _ = reqwest::blocking::Client::default();
    // ruleid: rust-unbounded-client
    let _ = reqwest::blocking::Client::builder().build()?;
    // ok: rust-unbounded-client
    let _ = reqwest::Client::builder().timeout(Duration::from_secs(5)).build()?;
    // ok: rust-unbounded-client
    let _ = reqwest::blocking::Client::builder().timeout(Duration::from_secs(5)).build()?;
    // ok: rust-unbounded-client
    let _ = Settings::default();
    Ok(())
}

fn tls_verify(insecure: bool, cfg: &Config) -> Result<(), reqwest::Error> {
    // ruleid: rust-tls-verify-off
    let _ = reqwest::Client::builder().timeout(Duration::from_secs(5)).danger_accept_invalid_certs(true).build()?;
    // ruleid: rust-tls-verify-off
    let _ = reqwest::Client::builder().timeout(Duration::from_secs(5)).danger_accept_invalid_certs(insecure).build()?;
    // ruleid: rust-tls-verify-off
    let _ = reqwest::Client::builder().timeout(Duration::from_secs(5)).tls_danger_accept_invalid_hostnames(cfg.skip_tls).build()?;
    // ruleid: rust-tls-verify-off
    let _ = rustls::ClientConfig::builder().dangerous().with_custom_certificate_verifier(Arc::new(NoVerify));
    // ok: rust-tls-verify-off
    let _ = reqwest::Client::builder().timeout(Duration::from_secs(5)).danger_accept_invalid_certs(false).build()?;
    // ok: rust-tls-verify-off
    let _ = reqwest::Client::builder().timeout(Duration::from_secs(5)).tls_danger_accept_invalid_hostnames(false).build()?;
    // ok: rust-tls-verify-off
    let _ = reqwest::Client::builder().timeout(Duration::from_secs(5)).tls_certs_merge(certs).build()?;
    Ok(())
}

fn sqli_unscoped_allowlist(name: &str, dir: &str) -> Result<sqlx::Query, &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    // ruleid: rust-sql-injection
    Ok(sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM users WHERE name = '{name}' ORDER BY {dir}"))))
}

fn sqli_allowlist_other_var(name: &str, dir: &str) -> Result<sqlx::Query, &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    // ruleid: rust-sql-injection
    Ok(sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM users WHERE name = '{name}'"))))
}

fn sqli_allowlist_positional_extra(name: &str, dir: &str) -> Result<sqlx::Query, &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    // ruleid: rust-sql-injection
    Ok(sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM users WHERE name = '{}' ORDER BY {}", name, dir))))
}

fn sqli_non_diverging_format(column: &str) -> sqlx::Query {
    const COLUMNS: &[&str] = &["id", "name"];
    if !COLUMNS.contains(&column) {
        tracing::warn!("bad column");
    }
    // ruleid: rust-sql-injection
    sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {column}")))
}

fn sqli_non_diverging_push_str(column: &str) -> sqlx::Query {
    const COLUMNS: &[&str] = &["id", "name"];
    if !COLUMNS.contains(&column) {
        tracing::warn!("bad column");
    }
    let mut query = String::from("SELECT id FROM users ORDER BY ");
    query.push_str(column);
    // ruleid: rust-sql-injection
    sqlx::query(sqlx::AssertSqlSafe(query))
}

fn sqli_query_builder_new(name: &str) {
    // ruleid: rust-sql-injection
    let _qb = sqlx::QueryBuilder::new(format!("SELECT id FROM users WHERE name = '{name}'"));
}

async fn sqli_query_builder_push(axum::extract::Query(clause): axum::extract::Query<String>) {
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users WHERE ");
    // ruleid: rust-sql-injection
    qb.push(clause);
}

fn sqli_query_builder_push_fmt(name: &str) {
    let mut qb = QueryBuilder::new("SELECT id FROM users");
    // ruleid: rust-sql-injection
    qb.push(" WHERE name = ").push(format!("'{name}'"));
    // ruleid: rust-sql-injection
    qb.push(format_args!(" AND name = '{name}'"));
}

fn sqli_query_with(name: &str, args: PgArguments) {
    // ruleid: rust-sql-injection
    let _ = sqlx::query_with(sqlx::AssertSqlSafe(format!("SELECT id FROM users WHERE name = '{name}'")), args);
}

fn sqli_query_as_with(name: &str, args: PgArguments) {
    // ruleid: rust-sql-injection
    let _ = sqlx::query_as_with::<_, User, _>(sqlx::AssertSqlSafe(format!("SELECT id FROM users WHERE name = '{name}'")), args);
}

fn sqli_query_scalar_with(name: &str, args: PgArguments) {
    // ruleid: rust-sql-injection
    let _ = sqlx::query_scalar_with::<_, i64, _>(sqlx::AssertSqlSafe(format!("SELECT count(*) FROM {name}")), args);
}

async fn sqli_direct_extractor(Query(sql): Query<String>) {
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(sql));
}

fn sqli_ok_allowlist_inline(column: &str) -> Result<sqlx::Query, &'static str> {
    const COLUMNS: &[&str] = &["id", "name"];
    if !COLUMNS.contains(&column) {
        return Err("no such column");
    }
    // ok: rust-sql-injection
    Ok(sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {column}"))))
}

fn sqli_ok_allowlist_bail(column: &str) -> anyhow::Result<sqlx::Query> {
    const COLUMNS: &[&str] = &["id", "name"];
    if !COLUMNS.contains(&column) {
        anyhow::bail!("no such column");
    }
    // ok: rust-sql-injection
    Ok(sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {}", column))))
}

fn sqli_ok_allowlist_push_str(column: &str) -> Result<sqlx::Query, &'static str> {
    const COLUMNS: &[&str] = &["id", "name"];
    if !COLUMNS.contains(&column) {
        return Err("no such column");
    }
    let mut query = String::from("SELECT id FROM users ORDER BY ");
    query.push_str(column);
    // ok: rust-sql-injection
    Ok(sqlx::query(sqlx::AssertSqlSafe(query)))
}

async fn sqli_ok_query_builder(Query(name): Query<String>) {
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users");
    // ok: rust-sql-injection
    qb.push(" WHERE name = ").push_bind(name);
}

async fn sqli_ok_vec_push(Query(item): Query<String>) {
    let mut items = Vec::new();
    // ok: rust-sql-injection
    items.push(item);
}

async fn sqli_ok_allowlist_qb_push(Query(dir): Query<String>) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir.as_str()) {
        return Err("bad dir");
    }
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users ORDER BY id ");
    // ok: rust-sql-injection
    qb.push(dir);
    Ok(())
}

fn sqli_ok_two_allowlisted(col: &str, dir: &str, n: usize) -> Result<(), &'static str> {
    const COLUMNS: &[&str] = &["id", "name"];
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !COLUMNS.contains(&col) {
        return Err("bad column");
    }
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {col} {dir}")));
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {} {}", col, dir)));
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {} {dir}", col)));
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir} LIMIT {PAGE}")));
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir} LIMIT {n}")));
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {} LIMIT {}", dir, n)));
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT '{{}}' FROM {} ORDER BY id {dir}", "users")));
    Ok(())
}

fn sqli_ok_two_allowlisted_in_one_check(col: String, dir: String) -> Result<(), &'static str> {
    const COLUMNS: &[&str] = &["id", "name"];
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !COLUMNS.contains(&col.as_str()) || !DIRS.contains(&dir.as_str()) {
        return Err("bad order");
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {col} {dir}")));
    let mut query = String::from("SELECT id FROM users ORDER BY ");
    query.push_str(&col);
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(query));
    Ok(())
}

fn sqli_one_of_two_unchecked(col: &str, dir: &str, name: &str) -> Result<(), &'static str> {
    const COLUMNS: &[&str] = &["id", "name"];
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !COLUMNS.contains(&col) {
        return Err("bad column");
    }
    if !DIRS.contains(&dir) && name.is_empty() {
        return Err("bad dir");
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {col} {dir}")));
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {} {}", col, dir)));
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {col} {}", dir)));
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM {1} ORDER BY {0}", col, name)));
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM {t} ORDER BY {col}", t = name)));
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!(concat!("SELECT id ", "FROM {}"), name)));
    Ok(())
}

fn sqli_nested_return_in_check(dir: &str, user: &str) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        if user == "admin" {
            return Err("bad dir");
        }
        tracing::warn!("bad dir");
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    let mut query = String::from("SELECT id FROM users ORDER BY id ");
    query.push_str(dir);
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(query));
    Ok(())
}

fn sqli_error_not_returned_in_check(dir: &str) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        Err::<(), _>("bad dir").unwrap_or_default();
        Err("bad dir").or_else(log_error);
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_ok_error_returned_in_check(dir: &str) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        Err("bad dir")?;
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

async fn sqli_inner_loop_break_in_check(Query(dir): Query<String>, rows: Vec<Row>) {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir.as_str()) {
        for _row in rows {
            break;
        }
    }
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users ORDER BY id ");
    // ruleid: rust-sql-injection
    qb.push(&dir);
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
}

fn sqli_reassigned_after_check(mut dir: &str, user: &str) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    dir = user;
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    let mut query = String::from("SELECT id FROM users ORDER BY id ");
    query.push_str(dir);
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(query));
    Ok(())
}

fn sqli_shadowed_after_check(dir: &str, user: &str) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    let dir = user;
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {}", dir)));
    Ok(())
}

async fn sqli_reassigned_in_branch(Query(mut dir): Query<String>, Query(raw): Query<String>) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir.as_str()) {
        return Err("bad dir");
    }
    if raw.len() > 3 {
        dir = raw;
    }
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users ORDER BY id ");
    // ruleid: rust-sql-injection
    qb.push(dir);
    Ok(())
}

fn sqli_rebound_after_check(dir: &str, rows: &[&str], pair: (&str, &str)) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    for dir in rows {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    }
    if let Some(dir) = rows.first() {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    }
    let (dir, _) = pair;
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_number_rebound_to_text(n: usize, rows: &[&str]) {
    for n in rows {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    }
    let n = rows[n];
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
}

fn sqli_number_rebound_by_let_else(n: usize, names: &[String]) -> Result<(), &'static str> {
    let Some(n) = names.get(n) else {
        return Err("no name");
    };
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {}", n)));
    Ok(())
}

async fn sqli_number_rebound_by_pattern(n: usize, mut names: Names) {
    if let Ok(n) = names.find(n).await {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    }
    while let Some(n) = names.next() {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    }
    match names.find(n).await {
        Ok(n) => {
            // ruleid: rust-sql-injection
            let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
        }
        Err(_) => {}
    }
    match names.find(n).await {
        Err(_) => {}
        Ok(n) => {
            // ruleid: rust-sql-injection
            let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
        }
    }
    match names.first() {
        Some(n) if n.len() > 3 => {
            // ruleid: rust-sql-injection
            let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
        }
        _ => {}
    }
    match names.longest() {
        n => {
            // ruleid: rust-sql-injection
            let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
        }
    }
    for (_, n) in names.iter().enumerate() {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    }
    for (n, _) in names.pairs() {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
}

fn sqli_number_rebound_by_closure(n: usize, names: &[String]) {
    names.iter().for_each(|n| {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    });
    names.iter().for_each(|n: &String| {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    });
    names.iter().enumerate().for_each(|(_, n)| {
        // ruleid: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    });
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
}

fn sqli_changed_in_inner_block(mut dir: &str, rows: &[&str]) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    if rows.is_empty() {
        tracing::info!("no rows");
    } else {
        dir = rows[0];
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_changed_in_for(mut dir: &str, rows: &[&str]) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    for row in rows {
        dir = row;
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_changed_in_while(mut dir: &str, rows: &[&str]) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    while rows.len() > 3 {
        dir = rows[0];
        break;
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_changed_in_loop(mut dir: &str, rows: &[&str]) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    loop {
        dir = rows[0];
        break;
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_changed_in_block(mut dir: &str, rows: &[&str]) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    {
        dir = rows[0];
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_ok_other_name_changed_in_inner_block(dir: &str, rows: &[&str]) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    let mut last = "";
    let mut text = String::new();
    for row in rows {
        last = row;
        text.push_str(row);
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    tracing::info!(last, text);
    Ok(())
}

fn sqli_rebound_by_let_else_after_check(dir: &str, rows: &[&str]) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        return Err("bad dir");
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    let Some(dir) = rows.first() else {
        return Err("no row");
    };
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_inserted_after_check(mut dir: String, user: &str) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir.as_str()) {
        return Err("bad dir");
    }
    dir.insert_str(0, user);
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_appended_in_branch_after_check(mut dir: String, user: &str) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir.as_str()) {
        return Err("bad dir");
    }
    if user.len() > 3 {
        dir.push_str(user);
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_ok_check_panics(dir: &str) {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        panic!("bad dir {dir}");
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
}

fn sqli_ok_check_exits(dir: &str) {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        eprintln!("bad dir");
        std::process::exit(2);
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
}

fn sqli_ok_check_exits_imported(dir: &str) {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        process::exit(2)
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
}

fn sqli_exit_that_returns(dir: &str) {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir) {
        exit_later(2);
        metrics::exit(2);
    }
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
}

fn sqli_ok_number_checked(n: usize) -> Result<(), &'static str> {
    if let Some(n) = n.checked_sub(1) {
        // ok: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    }
    let Some(n) = n.checked_add(1) else {
        return Err("too many");
    };
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
    Ok(())
}

fn sqli_ok_number_clamped(n: usize) {
    let n = n.min(100);
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {n}")));
}

fn sqli_appended_after_check(mut dir: String, user: &str) -> Result<(), &'static str> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    if !DIRS.contains(&dir.as_str()) {
        return Err("bad dir");
    }
    dir.push_str(user);
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_ok_check_logs_then_returns(raw: &str) -> Result<(), Rejected> {
    const DIRS: &[&str] = &["ASC", "DESC"];
    let dir = raw.trim();
    if !DIRS.contains(&dir) {
        tracing::warn!("bad dir");
        return Err(Rejected { field: "dir" });
    }
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY id {dir}")));
    Ok(())
}

fn sqli_ok_check_in_loop(columns: &[&str]) {
    const COLUMNS: &[&str] = &["id", "name"];
    for column in columns {
        if !COLUMNS.contains(&column) {
            continue;
        }
        // ok: rust-sql-injection
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT {column} FROM users")));
    }
}

async fn sqli_ok_number(Path(id): Path<i64>, Query(limit): Query<usize>, Path((org, user)): Path<(Uuid, u32)>) {
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users WHERE id = ");
    // ok: rust-sql-injection
    qb.push(id).push(org).push(user);
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users LIMIT {limit}")));
}

async fn sqli_text_beside_number(Path((id, name)): Path<(i64, String)>) {
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users WHERE id = ");
    // ruleid: rust-sql-injection
    qb.push(name);
}

async fn sqli_ok_own_text(Query(p): Query<Params>) {
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users ORDER BY ");
    // ok: rust-sql-injection
    qb.push(p.sort.as_sql());
    // ok: rust-sql-injection
    let _ = sqlx::query(p.sort.sql());
    // ok: rust-sql-injection
    let _ = sqlx::query(p.sort.statement());
    let mut query = String::from("SELECT id FROM users ORDER BY ");
    query.push_str(p.sort.as_sql());
    // ok: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(query));
}

async fn sqli_ok_bound(Query(p): Query<Params>, pool: PgPool, mut conn: PgConnection) {
    let q = sqlx::query("SELECT id FROM users WHERE name = $1").bind(p.name);
    // ok: rust-sql-injection
    let _ = pool.execute(q).await;
    let like = sqlx::query("SELECT id FROM users WHERE name LIKE $1").bind(format!("%{}%", p.name));
    // ok: rust-sql-injection
    let _ = conn.fetch_one(like).await;
}

async fn sqli_bound_beside_dynamic_text(name: &str, table: &str) {
    // ruleid: rust-sql-injection
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM {table} WHERE name = $1"))).bind(name);
}

async fn sqli_bound_value_pushed(Query(name): Query<String>) {
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users WHERE name = ");
    qb.push_bind(&name);
    // ruleid: rust-sql-injection
    qb.push(name);
}

async fn sqli_ok_not_sql(Json(job): Json<Job>, pool: WorkerPool, executor: Executor, client: SearchClient) {
    // ok: rust-sql-injection
    pool.execute(job).await;
    // ok: rust-sql-injection
    executor.execute(job.command).await;
    // ok: rust-sql-injection
    client.query(job.request).await;
}

async fn sqli_extractor_asserted(Query(sql): Query<String>, pool: PgPool) {
    // ruleid: rust-sql-injection
    let _ = pool.execute(sqlx::AssertSqlSafe(sql.clone())).await;
    // ruleid: rust-sql-injection
    let _ = sqlx::raw_sql(AssertSqlSafe(sql)).execute(&pool).await;
}

fn sqli_builder_with_arguments(name: &str, args: PgArguments) {
    // ruleid: rust-sql-injection
    let _ = sqlx::QueryBuilder::with_arguments(format!("SELECT id FROM users WHERE name = '{name}'"), args);
    // ruleid: rust-sql-injection
    let _ = QueryBuilder::<Postgres>::with_arguments(format!("SELECT id FROM users WHERE name = '{name}'"), args);
    // ok: rust-sql-injection
    let _ = sqlx::QueryBuilder::with_arguments("SELECT id FROM users WHERE name = $1", args);
}

fn sqli_builder_separated(names: &[String]) {
    let mut qb = sqlx::QueryBuilder::<Postgres>::new("SELECT id FROM users WHERE name IN (");
    let mut list = qb.separated(", ");
    for name in names {
        // ok: rust-sql-injection
        list.push_bind(name);
        // ruleid: rust-sql-injection
        list.push(format!("'{name}'"));
        // ruleid: rust-sql-injection
        list.push_unseparated(format!("'{name}'"));
    }
    // ruleid: rust-sql-injection
    qb.separated(", ").push(format!("'{}'", names[0]));
}

fn sqli_builder_parameter(qb: &mut QueryBuilder<'_, Postgres>, name: &str) {
    // ruleid: rust-sql-injection
    qb.push(format!(" AND name = '{name}'"));
    // ok: rust-sql-injection
    qb.push(" AND name = ").push_bind(name);
}

fn sqli_builder_parameter_qualified<'a>(name: &str, qb: &mut sqlx::QueryBuilder<'a, sqlx::Postgres>) -> bool {
    // ruleid: rust-sql-injection
    qb.push(format!(" AND name = '{name}'"));
    true
}

fn sqli_builder_owned(mut qb: QueryBuilder<Postgres>, name: &str) {
    // ruleid: rust-sql-injection
    qb.push(format!(" AND name = '{name}'"));
}

fn cmd_flag_ce(dir: &str) {
    // ruleid: rust-command-injection
    let _ = Command::new("sh").arg("-ce").arg(format!("ls {dir}")).output();
}

fn cmd_windows(dir: &str) {
    // ruleid: rust-command-injection
    let _ = Command::new("cmd").arg("/C").arg(format!("dir {dir}")).output();
    // ruleid: rust-command-injection
    let _ = Command::new("cmd.exe").arg("/c").arg(format!("dir {dir}")).output();
}

async fn cmd_extractor(axum::extract::Query(script): axum::extract::Query<String>) {
    // ruleid: rust-command-injection
    let _ = Command::new("sh").arg("-c").arg(script).output();
}

fn cmd_args_vec(dir: &str) {
    // ruleid: rust-command-injection
    let _ = Command::new("sh").args(vec!["-c", &format!("ls {dir}")]).output();
}

fn cmd_args_vec_var(dir: &str) {
    let script = format!("ls {dir}");
    // ruleid: rust-command-injection
    let _ = Command::new("sh").args(vec!["-c", &script]).output();
}

fn cmd_ok_args_vec_positional(dir: &str) {
    // ok: rust-command-injection
    let _ = Command::new("sh").args(vec!["-c", "ls -- \"$1\"", "sh", &format!("{dir}/logs")]).output();
}

fn cmd_chained_env_between(dir: &str) {
    // ruleid: rust-command-injection
    let _ = Command::new("sh").arg("-c").env("LC_ALL", "C").arg(format!("ls {dir}")).output();
}

fn cmd_ok_positional_arg(dir: &str) {
    // ok: rust-command-injection
    let _ = Command::new("sh").arg("-c").arg("ls -- \"$1\"").arg("sh").arg(format!("{dir}/logs")).output();
}

async fn ssrf_qualified_extractor(axum::extract::Query(url): axum::extract::Query<String>, client: reqwest::Client) {
    // ruleid: rust-ssrf
    let _ = client.get(url).send().await;
}

async fn ssrf_optional_query(OptionalQuery(url): OptionalQuery<String>, client: reqwest::Client) {
    // ruleid: rust-ssrf
    let _ = client.get(url).send().await;
}

async fn ssrf_raw_query(RawQuery(raw): RawQuery, client: reqwest::Client) {
    if let Some(url) = raw {
        // ruleid: rust-ssrf
        let _ = client.get(url).send().await;
    }
}

async fn ssrf_raw_form(RawForm(raw): RawForm, client: reqwest::Client) {
    let url = String::from_utf8_lossy(&raw);
    // ruleid: rust-ssrf
    let _ = client.get(url.as_ref()).send().await;
}

async fn ssrf_original_uri(OriginalUri(uri): OriginalUri, client: reqwest::Client) {
    // ruleid: rust-ssrf
    let _ = client.get(uri.to_string()).send().await;
}

async fn ssrf_req_headers_get(req: Request, client: reqwest::Client) {
    if let Some(target) = req.headers().get("x-target") {
        // ruleid: rust-ssrf
        let _ = client.get(target.to_str().unwrap_or_default()).send().await;
    }
}

async fn ssrf_headers_index(headers: HeaderMap, client: reqwest::Client) {
    let target = headers["x-target"].to_str().unwrap_or_default();
    // ruleid: rust-ssrf
    let _ = client.get(target).send().await;
}

async fn ssrf_hyper_request(Query(target): Query<String>, client: HyperClient) {
    // ruleid: rust-ssrf
    let req = hyper::Request::builder().method("GET").uri(target).body(Body::empty()).unwrap();
    let _ = client.request(req).await;
}

async fn ssrf_ok_hyper_static_uri(Json(payload): Json<String>, client: HyperClient) {
    // ok: rust-ssrf
    let req = hyper::Request::builder().uri("https://api.example.com/events").body(payload).unwrap();
    let _ = client.request(req).await;
}

async fn ssrf_hyper_try(Query(target): Query<String>, client: HyperClient) -> Result<(), Error> {
    // ruleid: rust-ssrf
    let req = Request::builder().uri(target).body(Body::empty())?;
    let _ = client.request(req).await?;
    Ok(())
}

async fn ssrf_hyper_try_context(Query(target): Query<String>, client: HyperClient) -> anyhow::Result<()> {
    // ruleid: rust-ssrf
    let req = http::Request::builder().method("GET").uri(&target).body(Body::empty()).context("build")?;
    client.request(req).await?;
    Ok(())
}

async fn ssrf_hyper_method_try(Query(target): Query<String>, client: HyperClient) -> Result<(), Error> {
    // ruleid: rust-ssrf
    let mut req = Request::get(target).body(Body::empty())?;
    req.headers_mut().clear();
    let _ = client.request(req).await?;
    Ok(())
}

async fn ssrf_hyper_method_unwrap(Query(target): Query<String>, client: HyperClient) {
    // ruleid: rust-ssrf
    let req: Request<Body> = Request::post(target).body(Body::empty()).unwrap();
    let _ = client.request(req).await;
}

async fn ssrf_hyper_inline_try(Query(target): Query<String>, client: HyperClient) -> Result<(), Error> {
    // ruleid: rust-ssrf
    client.request(Request::builder().uri(&target).body(Body::empty())?).await?;
    // ruleid: rust-ssrf
    let _ = client.request(hyper::Request::get(&target).body(Body::empty())?).await?;
    // ruleid: rust-ssrf
    let _ = client.request(Request::get(&target).body(Body::empty()).unwrap()).await?;
    Ok(())
}

async fn ssrf_hyper_request_in_match(Query(target): Query<String>, client: HyperClient) -> Result<(), Error> {
    // ruleid: rust-ssrf
    let req = Request::builder().uri(target).body(Body::empty())?;
    match client.request(req).await {
        Ok(answer) => drop(answer),
        Err(error) => return Err(error),
    }
    Ok(())
}

async fn ssrf_hyper_request_in_if_let(Query(target): Query<String>, client: HyperClient) -> Result<(), Error> {
    // ruleid: rust-ssrf
    let req = Request::builder().uri(target).body(Body::empty())?;
    if let Ok(answer) = client.request(req).await {
        drop(answer);
    }
    Ok(())
}

async fn ssrf_hyper_request_in_if(Query(target): Query<String>, client: HyperClient) -> Result<(), Error> {
    // ruleid: rust-ssrf
    let req = Request::get(target).body(Body::empty())?;
    if client.request(req).await.is_ok() {
        tracing::info!("sent");
    }
    Ok(())
}

async fn ssrf_hyper_request_in_let_else(Query(target): Query<String>, client: HyperClient) -> Result<(), Error> {
    // ruleid: rust-ssrf
    let req = Request::get(target).body(Body::empty())?;
    let Ok(answer) = client.request(req).await else {
        return Ok(());
    };
    drop(answer);
    Ok(())
}

async fn ssrf_ok_hyper_request_in_match(Query(target): Query<String>, client: HyperClient) -> Result<(), Error> {
    let body = Body::from(target);
    // ok: rust-ssrf
    let req = Request::builder().uri("https://api.example.com/events").body(body)?;
    match client.request(req).await {
        Ok(answer) => drop(answer),
        Err(error) => return Err(error),
    }
    Ok(())
}

async fn ssrf_ok_hyper_try(Json(payload): Json<String>, client: HyperClient) -> Result<(), Error> {
    // ok: rust-ssrf
    let req = Request::builder().uri("https://api.example.com/events").body(payload.clone())?;
    client.request(req).await?;
    // ok: rust-ssrf
    client.request(Request::post("https://api.example.com/events").body(payload)?).await?;
    Ok(())
}

async fn path_qualified(axum::extract::Path(name): axum::extract::Path<String>) {
    // ruleid: rust-path-traversal
    let _ = std::fs::read_to_string(name);
}

async fn path_ok_number(Path(id): Path<u32>) {
    // ok: rust-path-traversal
    let _ = std::fs::read(format!("reports/{id}.csv"));
}

async fn path_raw_query(RawQuery(raw): RawQuery) {
    if let Some(name) = raw {
        // ruleid: rust-path-traversal
        let _ = std::fs::read_to_string(name);
    }
}

async fn path_raw_query_inline_fmt(RawQuery(Some(name)): RawQuery) {
    // ruleid: rust-path-traversal
    let _ = std::fs::read_to_string(format!("uploads/{name}"));
}

async fn path_req_header(req: Request) {
    if let Some(name) = req.headers().get("x-file") {
        // ruleid: rust-path-traversal
        let _ = std::fs::read(name.to_str().unwrap_or_default());
    }
}

async fn path_headers_index(headers: HeaderMap) {
    let name = headers["x-file"].to_str().unwrap_or_default();
    // ruleid: rust-path-traversal
    let _ = std::fs::read(name);
}

async fn path_open_options(Path(name): Path<String>) {
    // ruleid: rust-path-traversal
    let _ = std::fs::OpenOptions::new().read(true).open(name);
}

async fn path_file_options(Path(name): Path<String>) {
    // ruleid: rust-path-traversal
    let _ = tokio::fs::File::options().write(true).open(name).await;
}

async fn path_open_options_split(Path(name): Path<String>) {
    let mut opts = OpenOptions::new();
    opts.read(true);
    // ruleid: rust-path-traversal
    let _ = opts.open(name);
}

async fn path_ok_open_options(Path(name): Path<String>) {
    if let Some(base) = std::path::Path::new(&name).file_name() {
        // ok: rust-path-traversal
        let _ = std::fs::OpenOptions::new().read(true).open(base);
    }
}

// A helper of the same file hands the text on.
fn run_text(text: &str) {
    // ruleid: rust-sql-injection
    let _ = sqlx::query(text);
}

async fn sql_helper(Query(name): Query<String>) {
    run_text(&format!("DELETE FROM users WHERE name = '{name}'"));
}

fn run_program(program: &str) {
    // ruleid: rust-command-injection
    let _ = std::process::Command::new("sh").arg("-c").arg(program).output();
}

async fn command_helper(Query(program): Query<String>) {
    run_program(&program);
}

async fn fetch_page(client: &reqwest::Client, url: &str) {
    // ruleid: rust-ssrf
    let _ = client.get(url).send().await;
}

async fn ssrf_helper(State(client): State<reqwest::Client>, Query(url): Query<String>) {
    fetch_page(&client, &url).await;
}

fn read_file(name: &str) {
    // ruleid: rust-path-traversal
    let _ = std::fs::read(name);
}

async fn path_helper(Path(name): Path<String>) {
    read_file(&name);
}

fn read_page(name: &str) {
    // ok: rust-path-traversal
    let _ = std::fs::read(name);
}

async fn path_helper_ok(Path(_name): Path<String>) {
    read_page("page.html");
}
