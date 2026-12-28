#[derive(Debug)]
pub struct Query;

impl Query {
    #[must_use]
    pub fn bind<T>(self, _val: T) -> Self {
        self
    }

    pub async fn execute(self, _pool: &Pool) -> Result<u64, String> {
        Ok(0)
    }

    pub async fn fetch_all(self, _pool: &Pool) -> Result<Vec<Row>, String> {
        Ok(Vec::new())
    }
}

#[derive(Debug)]
pub struct Row;

#[derive(Debug)]
pub struct Pool;

#[must_use]
pub fn query(_sql: &str) -> Query {
    Query
}

#[must_use]
pub fn query_as(_sql: &str) -> Query {
    Query
}

#[must_use]
pub fn query_scalar(_sql: &str) -> Query {
    Query
}

#[must_use]
pub fn raw_sql(_sql: &str) -> Query {
    Query
}
