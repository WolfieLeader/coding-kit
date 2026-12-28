#[derive(Clone, Copy, Debug)]
pub struct Choice(bool);

impl From<Choice> for bool {
    fn from(choice: Choice) -> Self {
        choice.0
    }
}

pub trait ConstantTimeEq {
    fn ct_eq(&self, other: &Self) -> Choice;
}

impl ConstantTimeEq for [u8] {
    fn ct_eq(&self, other: &Self) -> Choice {
        Choice(self == other)
    }
}

impl ConstantTimeEq for u8 {
    fn ct_eq(&self, other: &Self) -> Choice {
        Choice(self == other)
    }
}
