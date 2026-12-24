## MODIFIED Requirements

### Requirement: 割り当てを変えられる

押したままにするボタンと、ボタンごとに送るキーを変えられなければならない (MUST)。割り当ては足すことも消すこともできる。変更はその場で保存する。（要件: C5、合意: bind-any-key, register-keys-one-by-one）

#### Scenario: ボタンを変える

- **WHEN** `Win+Alt+R` を送るボタンを RB から Y に変える
- **THEN** 保存の操作なしで保存され、開き直しても Y のままになる
- **検証**: 自動 saved_settings_are_read_back
- **検証**: 自動 changing_a_button_saves_immediately

#### Scenario: 同じボタンを2つの動作に選ぶ

- **WHEN** 別の行で使っているボタンを選ぶ
- **THEN** 保存せず、重なっている行を示して伝える
- **検証**: 自動 duplicate_buttons_are_rejected
- **検証**: 自動 conflict_is_explained_and_not_saved

#### Scenario: 重なりがあるまま一時停止する

- **WHEN** ボタンの重なりを直さないまま「パッドで操作する」をオフにする
- **THEN** オン/オフだけがすぐに保存され、常駐は反応しなくなる
- **検証**: 自動 pausing_works_even_while_buttons_conflict

#### Scenario: 初期設定に戻す

- **WHEN** 「初期設定に戻す」を押す
- **THEN** ボタンと送るキーが初期設定に戻る。オン/オフは変わらず、直後なら取り消せる
- **検証**: 自動 reset_can_be_undone_and_keeps_the_pause

#### Scenario: 設定ファイルが壊れている

- **WHEN** 読めない設定ファイルがある状態で画面を開く
- **THEN** 初期設定を表示して、そのことを伝える。利用者が変えるまでファイルは上書きしない
- **検証**: 自動 broken_settings_are_reported_not_overwritten

#### Scenario: キーを押して登録する

- **WHEN** 「送るキー」を押してから、登録したいキーを押す
- **THEN** 押したキーの組み合わせが、その行に保存される。直後なら取り消せる
- **検証**: 自動 pressing_keys_registers_them
- **検証**: 自動 recorder_reads_modifiers_and_one_key
- **検証**: 自動 raw_keyboard_input_is_given_up_while_capturing
- **検証**: 自動 real_windows_registers_pressed_keys

#### Scenario: キーを1つずつ押して登録する

- **WHEN** 登録中に、`Win`、`Alt`、`R` を、1つずつ押しては離す
- **THEN** 押すたびに、それまでの修飾キーが画面に出て、`R` を押すと `Win+Alt+R` が登録される
- **検証**: 自動 keys_can_be_pressed_one_at_a_time
- **検証**: 自動 pressed_modifiers_are_shown_while_recording
- **検証**: 自動 keys_pressed_one_at_a_time_reach_no_other_program
- **検証**: 自動 real_windows_registers_pressed_keys
- **検証**: 手動 M7

#### Scenario: 押し間違えてやり直す

- **WHEN** 登録中に `Win` を押して離し、`Esc` を押す
- **THEN** 押した分が消え、登録は続く。もう一度 `Esc` を押すとやめる
- **検証**: 自動 escape_starts_over_after_released_modifiers
- **検証**: 自動 holding_escape_starts_over_only_once

#### Scenario: Shift を押しながらテンキーを押す

- **WHEN** NumLock がオンのとき、`Ctrl` と `Shift` を押さえてテンキーの 1 を押す
- **THEN** ほかのプログラムに届くのと同じ `Ctrl+End` が登録される
- **検証**: 自動 shift_lifted_by_windows_is_not_registered
- **検証**: 手動 M7

#### Scenario: Game Bar が使っているキーを登録する

- **WHEN** 登録中に `Win+Alt+R` を押す
- **THEN** 録画は始まらず、`Win+Alt+R` が登録される
- **検証**: 自動 keys_are_captured_without_reaching_other_programs
- **検証**: 手動 M7

#### Scenario: 登録を始めるために押したキーが残っている

- **WHEN** Enter を押したままにして登録を始める
- **THEN** その Enter は登録されない
- **検証**: 自動 keys_held_before_recording_are_ignored

#### Scenario: 登録をやめる

- **WHEN** 修飾キーを何も押していないときに `Esc` を押す、画面のどこかを押す、別のウィンドウに移る、または手を止めて15秒たつ
- **THEN** 割り当ては変わらず、キーボードは元どおり使える
- **検証**: 自動 cancelling_keeps_the_binding
- **検証**: 自動 escape_alone_cancels
- **検証**: 自動 presses_count_retries_but_not_repeats
- **検証**: 自動 keyboard_works_again_after_capturing
- **検証**: 手動 M7

#### Scenario: 登録中にパッドを操作する

- **WHEN** 登録中に、割り当て済みの同時押しをする
- **THEN** 常駐が送ったキーは登録されず、登録は続く
- **検証**: 自動 pad_input_is_not_registered_while_capturing

#### Scenario: 登録できないキーを押す

- **WHEN** 登録中に CapsLock や音量のキーを押す
- **THEN** 割り当ては変えず、使えないキーだと伝える。そのまま続けて、別のキーを登録できる
- **検証**: 自動 unsupported_key_is_explained
- **検証**: 自動 unsupported_key_does_not_end_the_recording
- **検証**: 自動 next_key_clears_the_rejection

#### Scenario: 割り当てを足す

- **WHEN** 「追加」を押して、キーを押す
- **THEN** まだ使っていないボタンに、そのキーが割り当てられる
- **検証**: 自動 binding_can_be_added

#### Scenario: 割り当てを消す

- **WHEN** 行を消す
- **THEN** その割り当てだけがなくなる。直後なら取り消せる
- **検証**: 自動 binding_can_be_removed_and_restored
- **検証**: 自動 double_click_removes_only_one_row
