#[derive(Debug)]
pub struct Library;

impl Library {
    /// # Safety
    ///
    /// The library's own code runs when it is loaded.
    pub unsafe fn new(_filename: impl AsRef<std::ffi::OsStr>) -> Result<Self, String> {
        Ok(Self)
    }
}
