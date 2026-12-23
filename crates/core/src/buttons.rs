use serde::{Deserialize, Serialize};

/// 動作に割り当てられるボタン。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Button {
    Lb,
    Rb,
    Lt,
    Rt,
    A,
    B,
    X,
    Y,
    Up,
    Down,
    Left,
    Right,
    Ls,
    Rs,
    Start,
    Back,
    Guide,
}

impl Button {
    pub const ALL: [Button; 17] = [
        Button::Lb,
        Button::Rb,
        Button::Lt,
        Button::Rt,
        Button::A,
        Button::B,
        Button::X,
        Button::Y,
        Button::Up,
        Button::Down,
        Button::Left,
        Button::Right,
        Button::Ls,
        Button::Rs,
        Button::Start,
        Button::Back,
        Button::Guide,
    ];

    /// XInput の `wButtons` のビット。トリガーはビットを持たない。
    fn xinput_mask(self) -> u16 {
        match self {
            Button::Up => 0x0001,
            Button::Down => 0x0002,
            Button::Left => 0x0004,
            Button::Right => 0x0008,
            Button::Start => 0x0010,
            Button::Back => 0x0020,
            Button::Ls => 0x0040,
            Button::Rs => 0x0080,
            Button::Lb => 0x0100,
            Button::Rb => 0x0200,
            Button::Guide => 0x0400,
            Button::A => 0x1000,
            Button::B => 0x2000,
            Button::X => 0x4000,
            Button::Y => 0x8000,
            Button::Lt | Button::Rt => 0,
        }
    }
}

/// パッドから読んだままの値。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct RawPad {
    pub buttons: u16,
    pub left_trigger: u8,
    pub right_trigger: u8,
}

/// 押されているボタンの集まり。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Buttons(u32);

impl Buttons {
    const PULL: u8 = 100;
    const RELEASE: u8 = 60;

    /// `previous` は1つ前の状態。引き始めと戻しで境目を変え、浅い引きの揺れを1回に数える。
    pub fn read(raw: RawPad, previous: Buttons) -> Self {
        Button::ALL
            .into_iter()
            .filter(|&button| {
                let pulled = |value: u8| {
                    let edge = if previous.contains(button) { Self::RELEASE } else { Self::PULL };
                    value >= edge
                };
                match button {
                    Button::Lt => pulled(raw.left_trigger),
                    Button::Rt => pulled(raw.right_trigger),
                    _ => raw.buttons & button.xinput_mask() != 0,
                }
            })
            .collect()
    }

    pub fn contains(self, button: Button) -> bool {
        self.0 & (1 << button as u32) != 0
    }

    pub fn iter(self) -> impl Iterator<Item = Button> {
        Button::ALL.into_iter().filter(move |&button| self.contains(button))
    }
}

impl FromIterator<Button> for Buttons {
    fn from_iter<I: IntoIterator<Item = Button>>(buttons: I) -> Self {
        Buttons(buttons.into_iter().fold(0, |bits, button| bits | 1 << button as u32))
    }
}
