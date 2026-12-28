#[derive(Clone, Copy, Debug, Default)]
pub struct Compression;

pub mod read {
    use std::io::{self, Read};

    use super::Compression;

    #[derive(Debug)]
    pub struct GzDecoder<R>(R);

    impl<R: Read> GzDecoder<R> {
        pub fn new(reader: R) -> Self {
            Self(reader)
        }
    }

    impl<R: Read> Read for GzDecoder<R> {
        fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
            self.0.read(into)
        }
    }

    #[derive(Debug)]
    pub struct GzEncoder<R>(R);

    impl<R: Read> GzEncoder<R> {
        pub fn new(reader: R, _level: Compression) -> Self {
            Self(reader)
        }
    }

    impl<R: Read> Read for GzEncoder<R> {
        fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
            self.0.read(into)
        }
    }
}
