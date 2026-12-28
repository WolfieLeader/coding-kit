#[derive(Clone, Debug, Default)]
pub struct Value;

pub fn _use<T>(_: &T) {}

pub fn from_slice<T: Default>(_slice: &[u8]) -> Result<T, String> {
    Ok(T::default())
}

#[macro_export]
macro_rules! json {
    ({ $($k:tt : $v:expr),* $(,)? }) => {{
        $($crate::_use(&$v);)*
        $crate::Value
    }};
    ([ $($v:expr),* $(,)? ]) => {{
        $($crate::_use(&$v);)*
        $crate::Value
    }};
    ($e:expr) => {{
        $crate::_use(&$e);
        $crate::Value
    }};
}
