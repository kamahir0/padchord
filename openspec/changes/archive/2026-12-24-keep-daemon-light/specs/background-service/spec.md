# Spec Delta

## ADDED Requirements

### Requirement: 軽いまま常駐する

常駐は、ゲームの動きに影響しない軽さを保たなければならない (MUST)。（要件: C8、合意: keep-daemon-light）

#### Scenario: パッドをつながずに置いておく

- **WHEN** パッドをつながずに20秒置く
- **THEN** 使う CPU は1コアの0.15%以下、専用のメモリは4MB以下に収まる
- **検証**: 自動 real_windows_daemon_stays_light
- **検証**: 自動 empty_slots_are_read_once_a_second_without_pads

#### Scenario: パッドをつないで遊ぶ

- **WHEN** パッドを1台つなぎ、ふつうに操作する
- **THEN** 状態を読んで判定する間、新しいメモリを確保しない。一度も使っていない番号は3秒に1回だけ見る
- **検証**: 自動 polling_does_not_allocate
- **検証**: 自動 empty_slots_are_read_rarely
- **検証**: 手動 M9

#### Scenario: 遊んでいる途中で、別の番号につなぎ直す

- **WHEN** 1台だけつないでいたパッドが外れ、別の番号でつながる
- **THEN** 1秒ほどで気づく
- **検証**: 自動 reconnected_pad_is_found_within_a_second

#### Scenario: 2台のうち1台が一瞬切れる

- **WHEN** 仮想パッドなど別の番号がつながったまま、使っていたパッドが切れて、同じ番号に戻る
- **THEN** 1秒ほどで気づく
- **検証**: 自動 dropped_pad_is_found_within_a_second_beside_another
