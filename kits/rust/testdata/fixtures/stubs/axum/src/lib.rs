#[derive(Debug)]
pub struct Query<T>(pub T);

#[derive(Debug)]
pub struct Path<T>(pub T);

#[derive(Debug)]
pub struct Json<T>(pub T);

#[derive(Debug)]
pub struct Form<T>(pub T);

pub mod body {
    #[derive(Debug)]
    pub struct Body;

    pub async fn to_bytes(_body: Body, _limit: usize) -> Result<Vec<u8>, String> {
        Ok(Vec::new())
    }
}

pub mod extract {
    pub use crate::{Form, Path, Query};

    pub mod ws {
        use crate::response::Response;

        #[derive(Debug)]
        pub struct Message(pub String);

        impl From<String> for Message {
            fn from(text: String) -> Self {
                Self(text)
            }
        }

        #[derive(Debug)]
        pub struct WebSocket;

        impl WebSocket {
            pub async fn send(&mut self, message: Message) -> Result<(), String> {
                Err(message.0)
            }
        }

        #[derive(Debug)]
        pub struct WebSocketUpgrade;

        impl WebSocketUpgrade {
            pub fn on_upgrade<C, F>(self, _callback: C) -> Response
            where
                C: FnOnce(WebSocket) -> F,
                F: Future<Output = ()>,
            {
                Response(String::new())
            }
        }
    }
}

pub mod http {
    #[derive(Clone, Copy, Debug)]
    pub struct StatusCode(pub u16);

    impl StatusCode {
        pub const OK: Self = Self(200);
        pub const BAD_REQUEST: Self = Self(400);
        pub const FORBIDDEN: Self = Self(403);
        pub const INTERNAL_SERVER_ERROR: Self = Self(500);
    }

    #[derive(Clone, Debug)]
    pub struct HeaderValue(String);

    impl HeaderValue {
        pub fn to_str(&self) -> Result<&str, std::fmt::Error> {
            Ok(&self.0)
        }
    }

    #[derive(Clone, Debug)]
    pub struct HeaderMap(Option<HeaderValue>);

    impl HeaderMap {
        #[must_use]
        pub fn get(&self, _name: &str) -> Option<&HeaderValue> {
            self.0.as_ref()
        }
    }
}

pub mod response {
    #[derive(Debug)]
    pub struct Html<T>(pub T);

    #[derive(Debug)]
    pub struct Redirect(String);

    impl Redirect {
        #[must_use]
        pub fn to(uri: &str) -> Self {
            Self(uri.to_owned())
        }

        #[must_use]
        pub fn location(&self) -> &str {
            &self.0
        }
    }

    #[derive(Debug)]
    pub struct Response(pub String);

    impl Response {
        #[must_use]
        pub fn builder() -> Builder {
            Builder
        }
    }

    #[derive(Debug)]
    pub struct Builder;

    impl Builder {
        #[must_use]
        pub fn status(self, _code: u16) -> Self {
            self
        }

        pub fn body(self, body: String) -> Result<Response, String> {
            Ok(Response(body))
        }
    }

    /// The real one is for what an answer can be made of, and not for every type.
    pub trait IntoResponse {}

    impl<T> IntoResponse for T {}
}
