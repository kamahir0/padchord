# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: 3つの動作を呼び出す`
- TO: `### Requirement: 同時押しに割り当てたキーを送る`

## MODIFIED Requirements

### Requirement: 同時押しに割り当てたキーを送る

「押したままにするボタン」を押した状態で別のボタンを押すと、そのボタンに割り当てたキーを送らなければならない (MUST)。（根幹: C1, C2）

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
