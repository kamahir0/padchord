# settings Specification

## Purpose

常駐の状態とパッドの反応を目で確かめ、ボタンの割り当てを変えるための画面。必要なときだけ開き、閉じれば何も残さない。

## Requirements

### Requirement: 今の状態が分かる

常駐が動いているか、パッドがつながっているか、どのボタンが押されているかを表示しなければならない (MUST)。（根幹: C5）

#### Scenario: ボタンを押してみる

- **WHEN** 設定画面を開いてパッドのボタンを押す
- **THEN** 押しているボタンが画面に出て、割り当てた同時押しがそろうと対応する動作が光る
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

- **WHEN** 動作のボタンだけを押す、または逆の順で押す
- **THEN** 動いたようには見せず、正しい押し方を伝える
- **検証**: 自動 screen_judges_chords_like_the_daemon
- **検証**: 自動 pressing_only_the_action_button_tells_what_is_missing

### Requirement: 割り当てを変えられる

「押しながら」のボタン、各動作のボタン、送るキーを選べなければならない (MUST)。変更はその場で保存する。（根幹: C5）

#### Scenario: ボタンを変える

- **WHEN** 録画のボタンを RB から Y に変える
- **THEN** 保存の操作なしで保存され、開き直しても Y のままになる
- **検証**: 自動 saved_settings_are_read_back
- **検証**: 自動 changing_a_button_saves_immediately

#### Scenario: 同じボタンを2つの動作に選ぶ

- **WHEN** 別の動作で使っているボタンを選ぶ
- **THEN** 保存せず、どの動作と重なっているかを伝える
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

### Requirement: 閉じたら残らない

画面を閉じたら、設定画面のプロセスを残してはならない (MUST NOT)。（根幹: C6）

#### Scenario: 画面を閉じる

- **WHEN** 設定画面を閉じる
- **THEN** 設定画面のプロセスがすべて終わり、常駐は動き続ける
- **検証**: 手動 M4

### Requirement: 直前30秒録画の前提を案内する

直前30秒録画に Windows の設定が要ることを伝え、その設定画面を開けなければならない (MUST)。（根幹: C1, C5）

#### Scenario: 直前30秒が保存されない

- **WHEN** 利用者が設定画面で直前30秒録画の欄を見る
- **THEN** 必要な Windows の設定が書かれており、ボタンでその設定を開ける
- **検証**: 自動 replay_row_explains_windows_setting
- **検証**: 手動 M5
