# このリポジトリで作業する Claude への指示

- 返事・コミットメッセージは日本語。利用者（まさしさん）は技術に詳しくないので、やさしい日本語で書く。
- これは「稼働人数管理」のスプレッドシートの Apps Script（プロジェクト「v1.4.2」）に足したファイル「退職者の入力リマインド」の控えと試験。サーバーのアプリではないので、自動の入れ替え（GitHub の main → サーバー）の対象ではない。
- 入れ方：`src/taishoku_remind.gs` を直して試験に合格させてから、Apps Script のファイル「退職者の入力リマインド」に貼り直す（Claude の打ち込みは Apps Script の画面で効かないので、「コピー」に入れて、まさしさんに ⌘A → ⌘V してもらう）。今のファイル（コード.gs・WKM_TaskAssist.gs・送信元確認.gs・WKM_SenderCheck.gs）には手を付けない。
- 試験：`node --test tests/*.test.js`（Node.js 24。追加の部品なし）。
- 鍵・パスワード・派遣スタッフの名前は置かない。試験の見本は、社員の名前も含めて架空の名前だけにする。置く前に `python3 ~/クロードコード/auto-deploy/tools/scan_secrets.py .` が0件であること。
- AI業務通知の鍵は、Apps Script のユーザー プロパティ `TRM_AI_TOKEN`（鍵をしまった m44468008 のアカウントだけが読める）にある。止めるときは `TRM_stop`。
- 設計書：`docs/superpowers/specs/2026-10-14-退職者の入力リマインド-設計書.md`
