# Spec Delta

## REMOVED Requirements

### Requirement: 送れるキーを限る

**Reason**: 危険の中心は「好きなキー」ではなく「1回の操作でたくさん送れること」だった。固定の一覧では、Game Bar に登録済みのキーを使えない。

**Migration**: 下の「1回の操作で送るのは1組のキーだけ」に置き換える。

## ADDED Requirements

### Requirement: 1回の操作で送るのは1組のキーだけ

1つのボタンに割り当てられるのは、修飾キーと、ほかのキー1つの組み合わせだけでなければならない (MUST)。文字列、連打、連続した操作を設定に書けてはならない (MUST NOT)。（根幹: C7）

#### Scenario: 続けて打つキーを設定ファイルに書く

- **WHEN** 設定ファイルに、修飾キーではないキーを2つ以上並べる、またはキーの一覧を書く
- **THEN** 設定全体を無効とみなし、送らない
- **検証**: 自動 only_single_chords_are_accepted

#### Scenario: 知らない項目を設定ファイルに書く

- **WHEN** 設定ファイルに、決められていない項目を書く
- **THEN** 設定全体を無効とみなす
- **検証**: 自動 unknown_settings_are_rejected
