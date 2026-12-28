#[derive(Debug)]
pub struct Error;

#[derive(Clone, Copy, Debug)]
pub enum Algorithm {
    HS256,
    RS256,
    ES256,
}

#[derive(Debug)]
pub struct Header {
    pub alg: Algorithm,
}

impl Header {
    #[must_use]
    pub fn new(alg: Algorithm) -> Self {
        Self { alg }
    }
}

impl Default for Header {
    fn default() -> Self {
        Self::new(Algorithm::HS256)
    }
}

#[derive(Debug)]
pub struct EncodingKey;

#[derive(Debug)]
pub struct DecodingKey;

#[derive(Debug)]
pub struct Validation {
    pub validate_exp: bool,
    pub validate_aud: bool,
}

impl Validation {
    #[must_use]
    pub fn new(_alg: Algorithm) -> Self {
        Self {
            validate_exp: true,
            validate_aud: true,
        }
    }

    pub fn insecure_disable_signature_validation(&mut self) {}
}

#[derive(Debug)]
pub struct TokenData<T> {
    pub claims: T,
}

pub fn encode<T>(_header: &Header, _claims: &T, _key: &EncodingKey) -> Result<String, Error> {
    Ok(String::new())
}

pub fn decode<T: Default>(
    _token: &str,
    _key: &DecodingKey,
    _validation: &Validation,
) -> Result<TokenData<T>, Error> {
    Ok(TokenData {
        claims: T::default(),
    })
}

pub mod dangerous {
    use super::{Error, TokenData};

    pub fn insecure_decode<T: Default>(_token: &str) -> Result<TokenData<T>, Error> {
        Ok(TokenData {
            claims: T::default(),
        })
    }
}
