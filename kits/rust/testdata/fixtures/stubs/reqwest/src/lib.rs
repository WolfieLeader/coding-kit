use std::time::Duration;

#[derive(Clone, Debug)]
pub struct Certificate;

#[derive(Clone, Debug)]
pub struct Response;

#[derive(Clone, Debug)]
pub struct RequestBuilder;

impl RequestBuilder {
    pub async fn send(self) -> Result<Response, String> {
        Ok(Response)
    }
}

#[derive(Clone, Debug)]
pub struct ClientBuilder;

impl ClientBuilder {
    #[must_use]
    pub fn new() -> Self {
        Self
    }

    #[must_use]
    pub fn timeout(self, _timeout: Duration) -> Self {
        self
    }

    #[must_use]
    pub fn connect_timeout(self, _timeout: Duration) -> Self {
        self
    }

    #[must_use]
    pub fn https_only(self, _enabled: bool) -> Self {
        self
    }

    #[must_use]
    pub fn danger_accept_invalid_certs(self, _accept: bool) -> Self {
        self
    }

    #[must_use]
    pub fn danger_accept_invalid_hostnames(self, _accept: bool) -> Self {
        self
    }

    #[must_use]
    pub fn tls_danger_accept_invalid_certs(self, _accept: bool) -> Self {
        self
    }

    #[must_use]
    pub fn tls_danger_accept_invalid_hostnames(self, _accept: bool) -> Self {
        self
    }

    #[must_use]
    pub fn add_root_certificate(self, _cert: Certificate) -> Self {
        self
    }

    pub fn build(self) -> Result<Client, String> {
        Ok(Client)
    }
}

impl Default for ClientBuilder {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Clone, Debug)]
pub struct Client;

impl Client {
    #[must_use]
    pub fn new() -> Self {
        Self
    }

    #[must_use]
    pub fn builder() -> ClientBuilder {
        ClientBuilder
    }

    #[must_use]
    pub fn get(&self, _url: impl AsRef<str>) -> RequestBuilder {
        RequestBuilder
    }

    #[must_use]
    pub fn post(&self, _url: impl AsRef<str>) -> RequestBuilder {
        RequestBuilder
    }

    #[must_use]
    pub fn request(&self, _method: &str, _url: impl AsRef<str>) -> RequestBuilder {
        RequestBuilder
    }
}

impl Default for Client {
    fn default() -> Self {
        Self::new()
    }
}

pub async fn get(_url: impl AsRef<str>) -> Result<Response, String> {
    Ok(Response)
}

#[cfg(feature = "blocking")]
pub mod blocking {
    #[derive(Clone, Debug)]
    pub struct ClientBuilder;

    impl ClientBuilder {
        #[must_use]
        pub fn danger_accept_invalid_certs(self, _accept: bool) -> Self {
            self
        }

        #[must_use]
        pub fn danger_accept_invalid_hostnames(self, _accept: bool) -> Self {
            self
        }

        #[must_use]
        pub fn tls_danger_accept_invalid_certs(self, _accept: bool) -> Self {
            self
        }

        #[must_use]
        pub fn tls_danger_accept_invalid_hostnames(self, _accept: bool) -> Self {
            self
        }
    }

    #[derive(Clone, Debug)]
    pub struct Client;

    impl Client {
        #[must_use]
        pub fn new() -> Self {
            Self
        }

        #[must_use]
        pub fn builder() -> ClientBuilder {
            ClientBuilder
        }
    }

    impl Default for Client {
        fn default() -> Self {
            Self::new()
        }
    }

    pub fn get(_url: impl AsRef<str>) -> Result<super::Response, String> {
        Ok(super::Response)
    }
}
