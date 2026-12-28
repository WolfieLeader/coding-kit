pub fn _use<T>(_: &T) {}

#[macro_export]
macro_rules! _consume {
    () => {};
    ($msg:literal $(, $arg:expr)* $(,)?) => {
        let _ = ::std::format_args!($msg $(, $arg)*);
    };
    ($k:ident = ? $v:expr $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
    ($k:ident = % $v:expr $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
    ($k:ident = $v:expr $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
    ($k:literal = ? $v:expr $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
    ($k:literal = % $v:expr $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
    ($k:literal = $v:expr $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
    (? $v:ident $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
    (% $v:ident $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
    ($v:ident $(, $($rest:tt)*)?) => {
        $crate::_use(&$v);
        $crate::_consume!($($($rest)*)?);
    };
}

#[macro_export]
macro_rules! info {
    ($($tt:tt)*) => {{ $crate::_consume!($($tt)*); }};
}

#[macro_export]
macro_rules! warn {
    ($($tt:tt)*) => {{ $crate::_consume!($($tt)*); }};
}

#[macro_export]
macro_rules! error {
    ($($tt:tt)*) => {{ $crate::_consume!($($tt)*); }};
}

#[macro_export]
macro_rules! debug {
    ($($tt:tt)*) => {{ $crate::_consume!($($tt)*); }};
}

#[macro_export]
macro_rules! trace {
    ($($tt:tt)*) => {{ $crate::_consume!($($tt)*); }};
}
