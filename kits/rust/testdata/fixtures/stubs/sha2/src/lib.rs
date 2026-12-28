#[derive(Debug, Default)]
pub struct Sha256;

impl Sha256 {
    #[must_use]
    pub fn digest(_data: impl AsRef<[u8]>) -> [u8; 32] {
        [0_u8; 32]
    }
}
