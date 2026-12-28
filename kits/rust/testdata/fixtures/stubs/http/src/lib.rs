use std::fmt;

#[derive(Clone, Debug, Default)]
pub struct HeaderMap;

impl HeaderMap {
    #[must_use]
    pub fn get(&self, _key: &str) -> Option<&HeaderValue> {
        None
    }
}

#[derive(Clone, Debug)]
pub struct HeaderValue(String);

impl HeaderValue {
    #[must_use]
    pub fn to_str(&self) -> Result<&str, ()> {
        Ok(&self.0)
    }
}

#[derive(Clone, Debug)]
pub struct Uri(String);

impl Uri {
    #[must_use]
    pub fn path(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Uri {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

#[derive(Clone, Debug)]
pub struct Method(String);

impl fmt::Display for Method {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

#[derive(Debug)]
pub struct Request<T> {
    headers: HeaderMap,
    uri: Uri,
    method: Method,
    body: T,
}

impl<T> Request<T> {
    #[must_use]
    pub fn headers(&self) -> &HeaderMap {
        &self.headers
    }

    #[must_use]
    pub fn uri(&self) -> &Uri {
        &self.uri
    }

    #[must_use]
    pub fn method(&self) -> &Method {
        &self.method
    }

    #[must_use]
    pub fn body(&self) -> &T {
        &self.body
    }

    #[must_use]
    pub fn into_body(self) -> T {
        self.body
    }
}

#[derive(Debug)]
pub struct Response<T>(T);

impl<T> Response<T> {
    #[must_use]
    pub fn new(body: T) -> Self {
        Self(body)
    }
}
