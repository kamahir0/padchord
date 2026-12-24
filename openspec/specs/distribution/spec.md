# distribution Specification

## Purpose

1つのインストーラーを実行するだけで使える状態にし、以後は PC を起動するだけで動くようにする。更新と削除も、跡を残さず1回の操作で済ませる。

## Requirements

### Requirement: 入れるだけで使える

インストーラーを1回実行したら、再起動や追加の設定なしで使えなければならない (MUST)。（要件: C4, C5）

#### Scenario: 初めて入れる

- **WHEN** インストーラーを実行し、許可を1回押す
- **THEN** 常駐が動き始め、スタートメニューに設定画面が現れる
- **検証**: 自動 installer_registers_and_removes_everything
- **検証**: 自動 real_windows_starts_the_daemon_after_install
- **検証**: 手動 M1

#### Scenario: ゲームをするのとは別のアカウントで許可する

- **WHEN** 標準ユーザーでサインインし、別の管理者のパスワードで許可する
- **THEN** 何も変えずに、使えない理由を伝えて終わる
- **検証**: 自動 installer_stops_for_a_different_account

#### Scenario: 入れたのに動き始めない

- **WHEN** セキュリティ機能などに止められて、常駐が動き始めない
- **THEN** 「もう使えます」とは出さず、確かめることを伝える
- **検証**: 自動 installer_reports_when_the_daemon_does_not_start

### Requirement: 起動するだけで動く

Windows にサインインしたら、許可ダイアログを出さずに管理者権限で常駐しなければならない (MUST)。（要件: C3, C4）

#### Scenario: PC を再起動する

- **WHEN** PC を再起動してサインインする
- **THEN** 何も押さずに、パッドの操作が効く
- **検証**: 自動 task_starts_when_the_same_user_signs_in
- **検証**: 手動 M6

#### Scenario: 長く動かし続ける

- **WHEN** 何日も電源を入れたままにする、または電源ケーブルを抜く
- **THEN** 常駐は止まらない
- **検証**: 自動 task_never_stops_by_itself

### Requirement: 書き換えられない場所に置く

管理者権限で動くファイルは、通常権限で書き換えられない場所に置き、起動する場所を環境変数で指定してはならない (MUST NOT)。（要件: C7）

#### Scenario: 登録された内容を見る

- **WHEN** 自動起動の登録内容を見る
- **THEN** Program Files の下の、変数を含まない完全なパスが書かれている
- **検証**: 自動 task_runs_fixed_path_with_highest_privilege
- **検証**: 自動 real_windows_accepts_the_task

#### Scenario: 通常権限で書き換えようとする

- **WHEN** 管理者ではない利用者が、入れたファイルを書き換えようとする
- **THEN** 権限がなく、書き換えられない
- **検証**: 自動 real_windows_keeps_files_unwritable_for_users

### Requirement: 更新と削除ができる

新しいインストーラーを上から実行すれば更新でき、削除すれば自動起動もプログラムも残してはならない (MUST NOT)。（要件: C5）

#### Scenario: 動いたまま更新する

- **WHEN** 常駐と設定画面が動いている状態で、もう一度インストーラーを実行する
- **THEN** 新しいファイルに置き換わり、常駐が動き直す。ボタンの設定は変わらない
- **検証**: 自動 installer_updates_while_running

#### Scenario: 削除する

- **WHEN** Windows の「アプリ」から削除する
- **THEN** 常駐が止まり、自動起動の登録と Program Files のファイルが消える。ボタンの設定は残る
- **検証**: 自動 installer_registers_and_removes_everything
- **検証**: 自動 real_windows_removes_everything

### Requirement: 組み込んだライブラリの表示を付ける

配布するプログラムには、組み込んだライブラリの著作権表示とライセンスを付けなければならない (MUST)。

#### Scenario: 入れたフォルダを見る

- **WHEN** インストーラーで入れた場所を開く
- **THEN** 組み込んだライブラリの名前、著作権表示、ライセンスを書いたファイルがある
- **検証**: 自動 installer_includes_license_notices
