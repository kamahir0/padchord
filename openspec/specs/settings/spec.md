# settings Specification

## Purpose

常駐の状態とパッドの反応を目で確かめ、ボタンの割り当てを変えるための画面。必要なときだけ開き、閉じれば何も残さない。

## Requirements

### Requirement: 今の状態が分かる

常駐が動いているか、パッドがつながっているか、どのボタンが押されているかを表示しなければならない (MUST)。（要件: C5）

#### Scenario: ボタンを押してみる

- **WHEN** 設定画面を開いてパッドのボタンを押す
- **THEN** 押しているボタンが画面に出て、割り当てた同時押しがそろうとそのボタンの行が光る
- **検証**: 自動 screen_shows_pressed_buttons_and_matched_action
- **検証**: 手動 M3

#### Scenario: 常駐が止まっている

- **WHEN** 常駐が動いていない状態で画面を開く
- **THEN** 止まっていることと、起動するボタンを表示する
- **検証**: 自動 stopped_daemon_offers_start_button

#### Scenario: 押しても動かない状態で試す

- **WHEN** 止まっている、一時停止中、パッドがつながっていない、のどれかの状態で画面を見る
- **THEN** 動くときと同じ見た目にはせず、動かない理由を伝える
- **検証**: 自動 screen_never_claims_to_work_when_it_does_not

#### Scenario: 片方のボタンだけを押す

- **WHEN** 割り当てたボタンだけを押す、または逆の順で押す
- **THEN** 動いたようには見せず、正しい押し方を伝える
- **検証**: 自動 screen_judges_chords_like_the_daemon
- **検証**: 自動 pressing_only_the_action_button_tells_what_is_missing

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

### Requirement: 閉じたら残らない

画面を閉じたら、設定画面のプロセスを残してはならない (MUST NOT)。（要件: C6）

#### Scenario: 画面を閉じる

- **WHEN** 設定画面を閉じる
- **THEN** 設定画面のプロセスがすべて終わり、常駐は動き続ける
- **検証**: 自動 real_windows_leaves_no_process_after_closing_settings
- **検証**: 手動 M4

### Requirement: 直前30秒録画の前提を案内する

直前30秒録画に Windows の設定が要ることを伝え、その設定画面を開けなければならない (MUST)。（要件: C1, C5）

#### Scenario: 直前30秒が保存されない

- **WHEN** 利用者が設定画面で `Win+Alt+G` の行を見る
- **THEN** 必要な Windows の設定が書かれており、ボタンでその設定を開ける
- **検証**: 自動 replay_row_explains_windows_setting
- **検証**: 手動 M5

### Requirement: 送るキーの意味が分かる

Game Bar の初期設定のキーには、何が起きるかを添えなければならない (MUST)。（要件: C1, C5、合意: bind-any-key）

#### Scenario: 初めて画面を開く

- **WHEN** 初期設定のまま画面を見る
- **THEN** スクショ、録画の開始/停止、直前30秒の保存が、どのボタンで動くか分かる
- **検証**: 自動 known_keys_are_explained

#### Scenario: 自分で決めたキーを見る

- **WHEN** Game Bar の初期設定にないキーの行を見る
- **THEN** 何が起きるかを決めつけず、Game Bar の側での割り当てで決まることを伝える
- **検証**: 自動 known_keys_are_explained
