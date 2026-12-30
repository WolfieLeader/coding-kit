use std::borrow::Cow;
use std::marker::PhantomData;
use std::ops::{Deref, DerefMut};
use std::sync::Arc;

pub type Error = String;

#[derive(Debug)]
pub struct Row;

#[derive(Debug)]
pub struct Postgres;

#[derive(Clone, Debug)]
pub struct Pool;

pub type PgPool = Pool;

impl Pool {
    pub async fn begin(&self) -> Result<Transaction<'static, Postgres>, Error> {
        Ok(Transaction(PgConnection, PhantomData))
    }

    #[must_use]
    pub fn size(&self) -> u32 {
        0
    }
}

#[derive(Debug)]
pub struct PgConnection;

#[derive(Debug)]
pub struct Transaction<'c, DB>(PgConnection, PhantomData<&'c DB>);

impl<DB> Transaction<'_, DB> {
    pub async fn commit(self) -> Result<(), Error> {
        Ok(())
    }
}

impl<DB> Deref for Transaction<'_, DB> {
    type Target = PgConnection;

    fn deref(&self) -> &PgConnection {
        &self.0
    }
}

impl<DB> DerefMut for Transaction<'_, DB> {
    fn deref_mut(&mut self) -> &mut PgConnection {
        &mut self.0
    }
}

/// What can run a query: a pool or a connection, and no transaction itself.
pub trait Executor {}

impl Executor for &Pool {}
impl Executor for &mut PgConnection {}

#[derive(Debug)]
pub struct Query;

impl Query {
    #[must_use]
    pub fn bind<T>(self, _val: T) -> Self {
        self
    }

    pub async fn execute(self, _db: impl Executor) -> Result<u64, Error> {
        Ok(0)
    }

    pub async fn fetch_all(self, _db: impl Executor) -> Result<Vec<Row>, Error> {
        Ok(Vec::new())
    }
}

/// A query whose rows have the type `T`.
#[derive(Debug)]
pub struct QueryAs<T>(PhantomData<T>);

impl<T> QueryAs<T> {
    #[must_use]
    pub fn bind<V>(self, _val: V) -> Self {
        self
    }

    pub async fn fetch_one(self, _db: impl Executor) -> Result<T, Error> {
        Err("no row".to_owned())
    }
}

/// Marks SQL text as audited safe against SQL injection, matching `sqlx 0.9`.
/// Only `&'static str` and explicit `AssertSqlSafe<T>` implement it.
pub trait SqlSafeStr {}

impl SqlSafeStr for &'static str {}

/// Explicit opt-out wrapper for dynamic SQL strings. It derives nothing and takes the same types as
/// `AssertSqlSafe` in `sqlx-core` 0.9.1, `src/sql_str.rs`.
pub struct AssertSqlSafe<T>(pub T);

impl SqlSafeStr for AssertSqlSafe<&str> {}
impl SqlSafeStr for AssertSqlSafe<String> {}
impl SqlSafeStr for AssertSqlSafe<Box<str>> {}
impl SqlSafeStr for AssertSqlSafe<Arc<str>> {}
impl SqlSafeStr for AssertSqlSafe<Arc<String>> {}
impl SqlSafeStr for AssertSqlSafe<Cow<'static, str>> {}

#[derive(Debug)]
pub struct QueryBuilder;

impl QueryBuilder {
    #[must_use]
    pub fn new(_sql: impl Into<String>) -> Self {
        Self
    }

    pub fn push(&mut self, _sql: impl std::fmt::Display) -> &mut Self {
        self
    }

    pub fn push_bind<T>(&mut self, _val: T) -> &mut Self {
        self
    }

    pub fn build(&mut self) -> Query {
        Query
    }

    pub fn build_query_as<T>(&mut self) -> QueryAs<T> {
        QueryAs(PhantomData)
    }

    pub fn build_query_scalar<T>(&mut self) -> QueryAs<T> {
        QueryAs(PhantomData)
    }
}

#[must_use]
pub fn query(_sql: impl SqlSafeStr) -> Query {
    Query
}

#[must_use]
pub fn query_as<T>(_sql: impl SqlSafeStr) -> QueryAs<T> {
    QueryAs(PhantomData)
}

#[must_use]
pub fn query_scalar<T>(_sql: impl SqlSafeStr) -> QueryAs<T> {
    QueryAs(PhantomData)
}

#[must_use]
pub fn query_with<A>(_sql: impl SqlSafeStr, _arguments: A) -> Query {
    Query
}

#[must_use]
pub fn query_as_with<T, A>(_sql: impl SqlSafeStr, _arguments: A) -> QueryAs<T> {
    QueryAs(PhantomData)
}

#[must_use]
pub fn query_scalar_with<T, A>(_sql: impl SqlSafeStr, _arguments: A) -> QueryAs<T> {
    QueryAs(PhantomData)
}

#[must_use]
pub fn raw_sql(_sql: impl SqlSafeStr) -> Query {
    Query
}

#[macro_export]
macro_rules! query {
    ($sql:expr $(, $value:expr)* $(,)?) => {
        $crate::query($sql)$(.bind($value))*
    };
}

#[macro_export]
macro_rules! query_as {
    ($row:path, $sql:expr $(, $value:expr)* $(,)?) => {
        $crate::query_as::<$row>($sql)$(.bind($value))*
    };
}
