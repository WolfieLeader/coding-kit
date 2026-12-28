use std::marker::PhantomData;

#[derive(Debug)]
pub struct Hmac<D>(PhantomData<D>);

impl<D> Hmac<D> {
    pub fn new_from_slice(_key: &[u8]) -> Result<Self, String> {
        Ok(Self(PhantomData))
    }

    pub fn update(&mut self, _data: &[u8]) {}

    #[must_use]
    pub fn finalize(self) -> [u8; 32] {
        [0_u8; 32]
    }
}
