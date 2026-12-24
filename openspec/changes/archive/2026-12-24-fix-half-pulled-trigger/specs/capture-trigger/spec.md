# Spec Delta

## MODIFIED Requirements

### Requirement: 通常操作では反応しない

決められた同時押し以外では、何も送ってはならない (MUST NOT)。（根幹: C7）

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
