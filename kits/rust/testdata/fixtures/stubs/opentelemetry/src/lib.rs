#[derive(Clone, Debug)]
pub struct Value;

impl From<String> for Value {
    fn from(_value: String) -> Self {
        Self
    }
}

impl From<i64> for Value {
    fn from(_value: i64) -> Self {
        Self
    }
}

#[derive(Clone, Debug)]
pub struct KeyValue;

impl KeyValue {
    #[must_use]
    pub fn new(_key: &'static str, _value: impl Into<Value>) -> Self {
        Self
    }
}

pub mod trace {
    use crate::KeyValue;

    pub trait Span {
        fn set_attribute(&mut self, attribute: KeyValue);
    }
}

pub mod metrics {
    use crate::KeyValue;

    #[derive(Clone, Debug)]
    pub struct Counter<T>(T);

    impl Counter<u64> {
        pub fn add(&self, _value: u64, _attributes: &[KeyValue]) {}
    }
}
