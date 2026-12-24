# PadChord

ゲームパッドの同時押し（chord）でキーを送り、Xbox Game Bar の録画とスクショを呼び出す、Windows 用の小さな常駐ツール。

| 操作（初期設定） | 送るキー | Game Bar の動作 |
|---|---|---|
| −（BACK）を押しながら LB | `Win+Alt+PrtScn` | スクショ |
| −（BACK）を押しながら RB | `Win+Alt+R` | 録画の開始 / 停止 |
| −（BACK）を押しながら RT | `Win+Alt+G` | 直前30秒を保存 |

ボタンと送るキーは自由に変えたり足したりできる。キーは、設定画面で実際に押して登録する。同時に押しても、Win や Ctrl から1つずつ順に押してもよい。
1回の操作で送るのは、キーの組み合わせ1つだけ。文字列や連打は送れない。

Steam は要らない。管理者権限で動くゲームの上でも効く。

## 入れ方

1. [Releases](https://github.com/kamahir0/padchord/releases/latest) から `PadChord-Setup-<版>.exe` をダウンロードする
2. ふだんゲームをするアカウント（管理者）で実行し、許可ダイアログで「はい」を押す
3. 終わり。以後は PC を起動するだけで使える

署名のない exe なので、初回に「Windows によって PC が保護されました」と出ることがある。
上の Releases から入手したものだと分かっていれば、「詳細情報」→「実行」で進む。
公開しているインストーラーは、このリポジトリのソースから GitHub Actions が作っている。次のコマンドで確かめられる。

```bash
gh attestation verify PadChord-Setup-<版>.exe --repo kamahir0/padchord
```

次の PC では使えない。

- Windows 11 の「スマート アプリ コントロール」がオン。署名のない exe を止め、アプリごとに許す方法がない
- Windows 11 の「管理者保護」がオン（既定はオフ）
- ゲームをするアカウントが管理者ではない

使えるのは、入れたアカウント1つだけ。

ボタンやキーを変えたいときは、スタートメニューの「PadChord」を開く。
Game Bar 側でショートカットを変えているなら、同じキーを「送るキー」に登録する。閉じれば画面のプロセスは消え、常駐だけが残る。

やめるときは Windows の「アプリ」から削除する。設定（`%APPDATA%\PadChord`）と画面の一時データ（`%LOCALAPPDATA%\local.padchord.settings`）は残る。

オンラインゲームでは、キー送信ツールの利用が規約に触れないか先に確かめること。

## 開発

- 守るべきこと: [REQUIREMENTS.md](REQUIREMENTS.md)
- 進め方: [docs/workflow.md](docs/workflow.md)
- 人間が実物で確かめる項目: [docs/manual-check.md](docs/manual-check.md)
- 変更履歴: [CHANGELOG.md](CHANGELOG.md)

ビルドには、Node.js 22.20 以降と、次のどちらかを使う。

- Apple シリコンの Mac（macOS 26 以降）
- x86_64 の Linux（Ubuntu 24.04 以降。`libwebkit2gtk-4.1-dev` を入れておく）

```bash
npm install
./scripts/setup-toolchain.sh   # Windows 向けの道具を .toolchain/ に入れる。PC 本体は変えない
npm run verify                 # 経緯・仕様・テストの検査と自動テスト
./scripts/build-windows.sh     # dist/ にインストーラーを作る
```

### 公開する

1. `Cargo.toml` の `version` を上げ、`CHANGELOG.md` に `## <版>` の節を足してコミットする
2. `v<版>` のタグを付けて送る。`main` の CI が本物の Windows でも確かめたインストーラーを、作り直さずに Releases へ載せる

```bash
git tag v<版> && git push origin main v<版>
```

## ライセンス

[MIT](LICENSE)。組み込んだライブラリのライセンスは、インストール先の `THIRD-PARTY-LICENSES.txt` にある。
