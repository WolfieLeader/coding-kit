//! Code that a careless Opengrep rule reports. Opengrep reads this file; nothing compiles it.

pub async fn bound_like(pool: &sqlx::Pool, q: &str) -> Result<Vec<User>, sqlx::Error> {
    sqlx::query("SELECT id FROM users WHERE name LIKE $1").bind(format!("%{q}%")).fetch_all(pool).await
}

pub async fn bound_typed_like(pool: &sqlx::Pool, q: &str) -> Result<Option<User>, sqlx::Error> {
    sqlx::query_as::<_, User>("SELECT id FROM users WHERE name LIKE $1").bind(format!("%{q}%")).fetch_one(pool).await
}

pub async fn driver_parameter(client: &Client, q: &str) {
    client.query("SELECT id FROM users WHERE name LIKE $1", &[&format!("%{q}%")]).await;
}

pub async fn cache_key(redis: &Redis, id: u64) {
    let key = format!("user:{id}");
    redis.query(&key, 1).await;
}

pub async fn cache_client_key(redis_client: &Redis, id: u64) {
    let key = format!("user:{id}");
    redis_client.query(&key, 1).await;
}

pub fn literal_push() -> sqlx::Query {
    let mut query = String::from("SELECT id FROM users");
    query.push_str(" WHERE active");
    sqlx::query(sqlx::AssertSqlSafe(query))
}

pub fn shell_without_a_script(dir: &str) -> std::io::Result<std::process::Output> {
    let mut cmd = Command::new("sh");
    cmd.arg("deploy.sh");
    cmd.arg(format!("--dir={dir}"));
    cmd.output()
}

pub fn value_beside_the_script(dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("sh").current_dir(dir).arg("-c").arg("ls -- \"$1\"").arg("sh").arg(format!("{dir}/logs")).output()
}

pub async fn cache_get(Path(id): Path<String>, cache: Cache) -> Option<Item> {
    cache.get(&id)
}

pub async fn map_get(Query(id): Query<String>, map: HashMap<String, Item>) -> Option<Item> {
    map.get(&id).cloned()
}

pub async fn store_put(Path(id): Path<String>, store: Store) {
    store.put(id).await;
}

pub async fn repo_delete(Json(b): Json<Body>, repo: Repo) {
    repo.delete(b.id).await;
}

pub async fn redis_get(Path(id): Path<String>, redis_client: Redis) -> Option<Item> {
    redis_client.get(&id).await
}

pub async fn header_of_a_request(Query(name): Query<String>, req: Request) -> Option<String> {
    req.headers().get(&name).cloned()
}

pub async fn capture_of_our_own(Path(n): Path<u32>) -> std::io::Result<Vec<u8>> {
    let day = today();
    tracing::info!(n);
    std::fs::read(format!("reports/{day}.csv"))
}

pub async fn capture_with_a_similar_name(Path(id): Path<u32>) -> std::io::Result<Vec<u8>> {
    let day = today();
    tracing::info!(id);
    std::fs::read(format!("video/{day}/id/{{id}}.mp4"))
}

pub fn split_script_arguments(dir: &str) -> std::io::Result<std::process::Output> {
    let mut cmd = Command::new("sh");
    cmd.arg("-c");
    cmd.arg("ls -- \"$1\"");
    cmd.arg("sh");
    cmd.arg(format!("{dir}/logs"));
    cmd.output()
}

pub fn pushed_constants(ascending: bool) -> sqlx::Query {
    let mut query = String::from("SELECT id FROM users");
    query.push_str(ONLY_ACTIVE);
    query.push_str(if ascending { " ORDER BY id" } else { " ORDER BY id DESC" });
    sqlx::query(sqlx::AssertSqlSafe(query))
}

pub fn pushed_from_our_list(column: &str) -> Result<sqlx::Query, &'static str> {
    const COLUMNS: &[&str] = &["id", "name"];
    if !COLUMNS.contains(&column) {
        return Err("no such column");
    }
    let mut query = String::from("SELECT id FROM users ORDER BY ");
    query.push_str(column);
    Ok(sqlx::query(sqlx::AssertSqlSafe(query)))
}

pub async fn path_after_file_name(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    let Some(base) = std::path::Path::new(&name).file_name() else { return Ok(Vec::new()) };
    let base = base.to_string_lossy();
    std::fs::read(format!("uploads/{base}"))
}

pub fn text_that_is_no_query(name: &str) -> String {
    let mut text = String::from("hello ");
    text.push_str(name);
    text
}

pub fn search_text(index: &Index, name: &str) {
    let mut text = String::from("name:");
    text.push_str(name);
    index.query(&text, 10);
}

pub async fn path_same_name_checked(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    let Some(name) = std::path::Path::new(&name).file_name() else { return Ok(Vec::new()) };
    std::fs::read(format!("uploads/{}", name.display()))?;
    let path = std::path::Path::new("uploads").join(name);
    std::fs::read(path)
}

pub async fn path_same_name_captured(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    let name = safe_path(&name);
    std::fs::read(format!("uploads/{name}"))
}

pub async fn path_same_name_in_branch(Path(name): Path<String>) -> std::io::Result<Vec<u8>> {
    if let Some(name) = std::path::Path::new(&name).file_name().and_then(OsStr::to_str) {
        return std::fs::read(format!("uploads/{name}"));
    }
    Ok(Vec::new())
}

pub async fn ssrf_same_name_checked(Query(url): Query<String>, client: reqwest::Client) {
    let url = safe_url(&url);
    client.get(url).send().await;
}

pub async fn path_resolved(Path(name): Path<String>, root: PathBuf) -> std::io::Result<Vec<u8>> {
    let Ok(path) = tokio::fs::canonicalize(root.join(&name)).await else { return Ok(Vec::new()) };
    if !path.starts_with(&root) {
        return Ok(Vec::new());
    }
    std::fs::read(&path)
}

pub async fn path_resolved_in_branch(Path(name): Path<String>, root: PathBuf) -> std::io::Result<Vec<u8>> {
    let path = root.join(&name).canonicalize()?;
    if path.starts_with(&root) {
        return std::fs::read(&path);
    }
    Ok(Vec::new())
}
