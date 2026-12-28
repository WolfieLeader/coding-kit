pub mod signal {
    pub async fn ctrl_c() -> std::io::Result<()> {
        Ok(())
    }

    pub mod unix {
        #[derive(Clone, Copy, Debug)]
        pub struct SignalKind;

        impl SignalKind {
            #[must_use]
            pub const fn hangup() -> Self {
                Self
            }

            #[must_use]
            pub const fn interrupt() -> Self {
                Self
            }

            #[must_use]
            pub const fn terminate() -> Self {
                Self
            }
        }

        #[derive(Debug)]
        pub struct Signal;

        impl Signal {
            pub async fn recv(&mut self) -> Option<()> {
                Some(())
            }
        }

        pub fn signal(_kind: SignalKind) -> std::io::Result<Signal> {
            Ok(Signal)
        }
    }
}
