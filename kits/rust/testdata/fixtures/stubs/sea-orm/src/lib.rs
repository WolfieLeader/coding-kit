pub type DbErr = String;

#[derive(Debug)]
pub struct DatabaseConnection;

#[derive(Debug, Default)]
pub struct Condition;

impl Condition {
    #[must_use]
    pub fn all() -> Self {
        Self
    }

    #[must_use]
    #[allow(clippy::should_implement_trait)]
    pub fn add<T>(self, _filter: T) -> Self {
        self
    }
}

#[derive(Debug, Default)]
pub struct DeleteMany;

impl DeleteMany {
    #[must_use]
    pub fn filter<T>(self, _filter: T) -> Self {
        self
    }

    pub async fn exec(self, _db: &DatabaseConnection) -> Result<u64, DbErr> {
        Ok(0)
    }
}

pub trait EntityTrait {
    #[must_use]
    fn delete_many() -> DeleteMany {
        DeleteMany
    }
}
