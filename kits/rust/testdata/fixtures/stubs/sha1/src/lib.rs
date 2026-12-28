#[derive(Debug, Default)]
pub struct Sha1;

impl Sha1 {
    #[must_use]
    pub fn digest(_data: impl AsRef<[u8]>) -> [u8; 20] {
        [0_u8; 20]
    }
}
