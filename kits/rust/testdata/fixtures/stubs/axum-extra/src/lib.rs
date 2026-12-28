pub mod extract {
    pub mod cookie {
        use std::fmt;
        use std::marker::PhantomData;

        #[derive(Clone, Copy, Debug)]
        pub enum SameSite {
            Strict,
            Lax,
            None,
        }

        #[derive(Clone, Debug, Default)]
        pub struct Cookie<'c>(PhantomData<&'c str>);

        impl<'c> Cookie<'c> {
            pub fn build<C: Into<Cookie<'c>>>(base: C) -> CookieBuilder<'c> {
                CookieBuilder(base.into())
            }

            #[must_use]
            pub fn value(&self) -> &str {
                ""
            }
        }

        impl<N: Into<String>, V: Into<String>> From<(N, V)> for Cookie<'_> {
            fn from(_pair: (N, V)) -> Self {
                Self(PhantomData)
            }
        }

        impl fmt::Display for Cookie<'_> {
            fn fmt(&self, into: &mut fmt::Formatter<'_>) -> fmt::Result {
                into.write_str(self.value())
            }
        }

        #[derive(Clone, Debug)]
        pub struct CookieBuilder<'c>(Cookie<'c>);

        impl<'c> CookieBuilder<'c> {
            #[must_use]
            pub fn path(self, _path: &str) -> Self {
                self
            }

            #[must_use]
            pub fn http_only(self, _value: bool) -> Self {
                self
            }

            #[must_use]
            pub fn secure(self, _value: bool) -> Self {
                self
            }

            #[must_use]
            pub fn same_site(self, _value: SameSite) -> Self {
                self
            }

            #[must_use]
            pub fn removal(self) -> Self {
                self
            }

            #[must_use]
            pub fn build(self) -> Cookie<'c> {
                self.0
            }
        }

        #[derive(Clone, Debug, Default)]
        pub struct CookieJar(Cookie<'static>);

        impl CookieJar {
            #[must_use]
            pub fn get(&self, _name: &str) -> Option<&Cookie<'static>> {
                Some(&self.0)
            }
        }
    }
}
