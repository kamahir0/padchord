use std::time::Instant;

use padbar_core::{Action, Config, RawPad};
use padbar_settings::PadView;

const LB: u16 = 0x0100;
const BACK: u16 = 0x0020;

struct Screen {
    view: PadView,
    config: Config,
}

impl Screen {
    fn new(config: Config) -> Self {
        let mut screen = Screen { view: PadView::default(), config };
        screen.press([0, 0]);
        screen
    }

    /// 2台のパッドのボタンを渡し、画面で光る動作を受け取る。
    fn press(&mut self, pads: [u16; 2]) -> Vec<Action> {
        self.view.update(&self.config, Instant::now(), |slot| {
            pads.get(slot as usize).map(|&buttons| RawPad { buttons, ..RawPad::default() })
        });
        self.view.fired().to_vec()
    }
}

#[test]
fn screen_judges_chords_like_the_daemon() {
    let mut screen = Screen::new(Config::default());
    assert_eq!(screen.press([LB, 0]), []);
    assert_eq!(screen.press([LB | BACK, 0]), [], "押す順が逆");
    screen.press([0, 0]);
    assert_eq!(screen.press([BACK, LB]), [], "別々のパッド");
    screen.press([0, 0]);
    screen.press([BACK, 0]);
    assert_eq!(screen.press([BACK | LB, 0]), [Action::Screenshot]);
    assert_eq!(screen.press([BACK | LB, 0]), [Action::Screenshot], "押している間は見せ続ける");
    assert_eq!(screen.press([BACK, 0]), []);
}

#[test]
fn chords_can_be_tried_while_paused() {
    let mut screen = Screen::new(Config { enabled: false, ..Config::default() });
    screen.press([BACK, 0]);
    assert_eq!(screen.press([BACK | LB, 0]), [Action::Screenshot]);
}
