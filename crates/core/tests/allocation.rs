//! 常駐が毎秒60回ほど通る処理で、メモリを確保しないことを確かめる。
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::time::{Duration, Instant};

use padchord_core::{Config, PadSet, RawPad};

thread_local! {
    static ALLOCATIONS: Cell<usize> = const { Cell::new(0) };
}

struct Counting;

// SAFETY: 数えるほかは、標準のものにそのまま任せる。
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.with(|count| count.set(count.get() + 1));
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        unsafe { System.dealloc(pointer, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

#[test]
fn polling_does_not_allocate() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let start = Instant::now();
    let before = ALLOCATIONS.get();
    for frame in 0..1000 {
        // −を押したまま、割り当てのないボタンを押す。−がないと、割り当てを探す手前で終わってしまう。
        let buttons = 0x0020 | (0x1000 * (frame % 16) as u16);
        let raw = RawPad { buttons, left_trigger: frame as u8, right_trigger: 0 };
        let fired =
            pads.poll(&config, start + Duration::from_millis(16 * frame), |slot| (slot == 0).then_some(raw));
        assert!(fired.is_empty());
    }
    assert_eq!(ALLOCATIONS.get() - before, 0);
}
