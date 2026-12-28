#[derive(Clone, Debug)]
pub struct Url(String);

impl Url {
    pub fn parse(input: &str) -> Result<Self, String> {
        Ok(Self(input.to_owned()))
    }

    pub fn join(&self, input: &str) -> Result<Self, String> {
        Ok(Self(format!("{}{input}", self.0)))
    }

    #[must_use]
    pub fn host_str(&self) -> Option<&str> {
        self.0.split('/').nth(2)
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}
