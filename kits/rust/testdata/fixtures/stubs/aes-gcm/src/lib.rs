#[derive(Debug)]
pub struct Error;

#[derive(Debug)]
pub struct Nonce<'a>(pub &'a [u8]);

impl<'a> Nonce<'a> {
    #[must_use]
    pub fn from_slice(slice: &'a [u8]) -> Self {
        Self(slice)
    }
}

impl AsRef<[u8]> for Nonce<'_> {
    fn as_ref(&self) -> &[u8] {
        self.0
    }
}

pub mod aead {
    use super::Error;

    pub trait Aead {
        fn encrypt(&self, nonce: impl AsRef<[u8]>, plaintext: &[u8]) -> Result<Vec<u8>, Error>;
        fn decrypt(&self, nonce: impl AsRef<[u8]>, ciphertext: &[u8]) -> Result<Vec<u8>, Error>;
    }
}

#[derive(Debug)]
pub struct Aes256Gcm;

impl aead::Aead for Aes256Gcm {
    fn encrypt(&self, _nonce: impl AsRef<[u8]>, plaintext: &[u8]) -> Result<Vec<u8>, Error> {
        Ok(plaintext.to_vec())
    }

    fn decrypt(&self, _nonce: impl AsRef<[u8]>, ciphertext: &[u8]) -> Result<Vec<u8>, Error> {
        Ok(ciphertext.to_vec())
    }
}
