# background-service Specification

## Purpose

管理者権限で静かに常駐し、パッドの操作を待つ。設定画面から変えた内容に追従し、管理者権限で動くことが PC の弱点にならないようにする。

## Requirements

### Requirement: 設定の変更に追従する

設定ファイルが変わったら、再起動なしで反映しなければならない (MUST)。（要件: C5）

#### Scenario: 設定画面でボタンを変える

- **WHEN** 常駐したまま、設定ファイルのボタンを変える
- **THEN** 数秒以内に新しいボタンで反応する
- **検証**: 自動 changed_settings_apply_without_restart

#### Scenario: 設定ファイルがない

- **WHEN** 入れた直後で、設定ファイルがまだない
- **THEN** 初期設定で動く
- **検証**: 自動 pad_input_reaches_other_programs_as_hotkeys

#### Scenario: 設定ファイルが壊れる

- **WHEN** 動いている間に、設定ファイルが読めない内容になる
- **THEN** 直前の設定のまま動き続ける
- **検証**: 自動 broken_settings_keep_the_last_good_ones

#### Scenario: 一時停止する

- **WHEN** 設定で「使う」をオフにする
- **THEN** 操作しても何も送らない
- **検証**: 自動 disabled_settings_send_nothing

### Requirement: 二重に動かない

同じ利用者の画面で、常駐は1つだけ動かなければならない (MUST)。（要件: C1）

#### Scenario: もう一度起動する

- **WHEN** 常駐が動いている間に、もう一度起動する
- **THEN** 後から起動したほうが何もせず終わる
- **検証**: 自動 second_daemon_exits

#### Scenario: 管理者権限なしで起動する

- **WHEN** 常駐の exe を直接開くなど、管理者権限なしで起動する
- **THEN** 何もせず終わり、管理者権限の常駐の起動を妨げない
- **検証**: 自動 unelevated_daemon_exits

### Requirement: 利用者の書ける場所に触れない

常駐は、通常権限で書き換えられる場所に書き込んではならず、設定ファイルの中身を記録に出してはならない (MUST NOT)。（要件: C7）

#### Scenario: 設定ファイルに読めない内容がある

- **WHEN** 設定ファイルが別のファイルへのリンクで、中身を設定として読めない
- **THEN** 記録には理由の種類だけを残し、中身は残さない
- **検証**: 自動 log_never_contains_settings_content

#### Scenario: 大きすぎるファイルを読まされる

- **WHEN** 設定ファイルが 64KB を超える
- **THEN** 中身にかかわらず無効とみなす
- **検証**: 自動 oversized_settings_are_rejected
- **検証**: 自動 oversized_file_is_not_read

### Requirement: 1回の操作で送るのは1組のキーだけ

1つのボタンに割り当てられるのは、修飾キーと、ほかのキー1つの組み合わせだけでなければならない (MUST)。文字列、連打、連続した操作を設定に書けてはならない (MUST NOT)。（要件: C7、合意: bind-any-key）

#### Scenario: 続けて打つキーを設定ファイルに書く

- **WHEN** 設定ファイルに、修飾キーではないキーを2つ以上並べる、またはキーの一覧を書く
- **THEN** 設定全体を無効とみなし、送らない
- **検証**: 自動 only_single_chords_are_accepted

#### Scenario: 知らない項目を設定ファイルに書く

- **WHEN** 設定ファイルに、決められていない項目を書く
- **THEN** 設定全体を無効とみなす
- **検証**: 自動 unknown_settings_are_rejected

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
