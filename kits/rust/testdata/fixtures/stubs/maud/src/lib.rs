#[derive(Clone, Debug)]
pub struct PreEscaped<T>(pub T);

pub type Markup = PreEscaped<String>;

/// The real one is a procedural macro.
#[macro_export]
macro_rules! html {
    ($($page:tt)*) => {
        $crate::PreEscaped(String::from(stringify!($($page)*)))
    };
}
