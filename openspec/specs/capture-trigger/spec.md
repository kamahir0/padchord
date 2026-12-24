# capture-trigger Specification

## Purpose

パッドの同時押しを見分けて、割り当てたキーを送る。Xbox Game Bar の録画とスクショは、このキーで呼び出す。ゲームの通常操作では反応せず、意図した1回の操作に1回だけ応える。

## Requirements

### Requirement: 同時押しに割り当てたキーを送る

「押したままにするボタン」を押した状態で別のボタンを押すと、そのボタンに割り当てたキーを送らなければならない (MUST)。（要件: C1, C2、合意: bind-any-key）

#### Scenario: 初期設定で操作する

- **WHEN** −を押しながら LB、RB、RT を順に押す
- **THEN** Game Bar の初期設定でスクショ、録画の開始/停止、直前30秒の保存に当たるキーを、この順に1回ずつ送る
- **検証**: 自動 default_chords_trigger_each_action
- **検証**: 自動 default_keys_match_game_bar
- **検証**: 自動 pad_input_reaches_other_programs_as_hotkeys

#### Scenario: 割り当てを足して操作する

- **WHEN** X に `Ctrl+Shift+F12` を割り当て、−を押しながら X を押す
- **THEN** `Ctrl+Shift+F12` を1回送る
- **検証**: 自動 added_binding_sends_its_own_keys
- **検証**: 自動 changed_settings_apply_without_restart

#### Scenario: 管理者権限で動くゲームの上で操作する

- **WHEN** 管理者権限のゲームが前面にある状態で操作する
- **THEN** Game Bar が反応する
- **検証**: 手動 M2

#### Scenario: 「押しながら」に HOME を選ぶ

- **WHEN** 設定で HOME を選び、HOME を押しながら別のボタンを押す
- **THEN** 割り当てたキーを送る
- **検証**: 自動 guide_can_be_the_hold_button

### Requirement: 通常操作では反応しない

決められた同時押し以外では、何も送ってはならない (MUST NOT)。（要件: C7）

#### Scenario: 動作のボタンだけを押す

- **WHEN** −を押さずに LB、RB、RT を押す
- **THEN** 何も送らない
- **検証**: 自動 action_button_alone_does_nothing

#### Scenario: 動作のボタンを先に押している

- **WHEN** LB を押したまま、後から −を押す
- **THEN** 何も送らない
- **検証**: 自動 hold_button_pressed_later_does_nothing

#### Scenario: 押したまま接続する

- **WHEN** −と LB を押した状態でパッドがつながる
- **THEN** 押し直すまで何も送らない
- **検証**: 自動 buttons_held_at_connection_do_nothing
- **検証**: 手動 M8

#### Scenario: トリガーを半分引いたまま接続する

- **WHEN** −を押し、RT を反応する手前まで引いた状態でパッドがつながり、RT の引き具合が揺れる
- **THEN** RT を戻して引き直すまで何も送らない
- **検証**: 自動 trigger_half_pulled_at_connection_does_nothing
- **検証**: 手動 M8

#### Scenario: 別々のパッドで押す

- **WHEN** 1台目の −と、2台目の LB を同時に押す
- **THEN** 何も送らない
- **検証**: 自動 chords_do_not_span_pads

### Requirement: 1回の操作に1回だけ応える

押し続けや接点の揺れで、同じ動作を重ねて呼び出してはならない (MUST NOT)。（要件: C1）

#### Scenario: 押し続ける

- **WHEN** 同時押しのまま離さない
- **THEN** 最初の1回だけ送る
- **検証**: 自動 fires_once_while_held

#### Scenario: 押した直後に接点が揺れる

- **WHEN** 300ミリ秒以内に、同じボタンが離れてまた押されたと読める
- **THEN** 2回目は送らない
- **検証**: 自動 bounce_does_not_toggle_recording_twice

#### Scenario: 1台のパッドが2台に見える

- **WHEN** 仮想パッドを作るソフトが動いていて、同じ操作が2つの番号から届く
- **THEN** 1回だけ反応する
- **検証**: 自動 mirrored_pad_fires_once

#### Scenario: 間を空けて押し直す

- **WHEN** −を押したまま、300ミリ秒より後に同じボタンを押し直す
- **THEN** もう一度送る
- **検証**: 自動 fires_again_after_cooldown

#### Scenario: トリガーを浅く引いて揺れる

- **WHEN** RT の引き具合が、反応する深さの前後で揺れる
- **THEN** 1回の引きとして扱う
- **検証**: 自動 trigger_wobble_counts_as_one_pull

### Requirement: 修飾キーを残さない

ショートカットを送った後に、キーが押されたままの状態を残してはならない (MUST NOT)。（要件: C7）

#### Scenario: ショートカットを送る

- **WHEN** どの動作のショートカットを送っても
- **THEN** 押したキーを、押したのと逆の順にすべて離す
- **検証**: 自動 every_pressed_key_is_released_in_reverse
- **検証**: 自動 no_key_stays_down_after_sending

#### Scenario: Game Bar が取りこぼさない長さで押す

- **WHEN** ショートカットを送る
- **THEN** すべてのキーがそろった状態を一定時間保ってから離す
- **検証**: 自動 keys_are_held_before_release
