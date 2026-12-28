#[derive(Debug, Default)]
pub struct Md5;

impl Md5 {
    #[must_use]
    pub fn digest(_data: impl AsRef<[u8]>) -> [u8; 16] {
        [0_u8; 16]
    }
}

#[derive(Debug, Default)]
pub struct Context;

#[must_use]
pub fn compute(_data: impl AsRef<[u8]>) -> [u8; 16] {
    [0_u8; 16]
}
