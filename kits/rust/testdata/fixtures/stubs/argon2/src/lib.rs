#[derive(Debug)]
pub struct Error;

#[derive(Debug, Default)]
pub struct Argon2;

impl Argon2 {
    pub fn hash_password(&self, _password: &[u8], _salt: &str) -> Result<String, Error> {
        Ok(String::new())
    }
}
