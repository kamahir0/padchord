## MODIFIED Requirements

### Requirement: 閉じたら残らない

画面を閉じたら、設定画面のプロセスを残してはならない (MUST NOT)。（根幹: C6）

#### Scenario: 画面を閉じる

- **WHEN** 設定画面を閉じる
- **THEN** 設定画面のプロセスがすべて終わり、常駐は動き続ける
- **検証**: 自動 real_windows_leaves_no_process_after_closing_settings
- **検証**: 手動 M4
