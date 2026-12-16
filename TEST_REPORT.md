# v1.1 検証報告（2026-12-16）
- 基準：添付 personal-os-main.zip / v1.0.1。既存の `personal-os:workspace:v1`、`personal-os:device:v1`、manifest、アイコンを維持。履歴のみ別キー。
- 合格：node --check（app.js、update.js、sw.js）、配布ZIP整合性。
- 合格：Nodeの模擬APIテストにて実際のテストZIP展開、CRC、app-info識別、Drive退避呼出し、差分、blob SHA照合、候補への単一コミット、元ツリー復旧、main不変、PAT非保存を確認。相対パス・秘密文字列・大文字小文字違い重複・CRC不一致を拒否することも確認。
- 制限：Chromiumでページ起動を試みたが環境ポリシー ERR_BLOCKED_BY_ADMINISTRATOR により未実行。画面上の操作、PWAキャッシュ更新、実Google Drive/GitHub API、iPhone/iPad実機、既存設定の画面での回帰テストは未確認。模擬API結果を実接続成功とはみなさない。
- 本番書込・公開操作は実装せず、テストリポジトリに固定。実機でテストを完了後、次版で本番候補更新・公開保留を検討。

## v1.1.1 不具合修正検証
- 原因：update.js 内の GitHub HEAD 取得関数 head が画面見出し生成 head を隠蔽し、Promise の展開で描画エラー。branchHead に改名。
- 合格：全JS構文、模擬DOMでHOME→DEV→UPDATE描画・テストZIP取込・自動対象選択・DEV各画面・例外時のナビ復帰。端末保存への書込みなし。
- 合格：模擬APIによる一括更新・復旧・main不変、ZIP危険パス等拒否の再検証。
- Chromiumは環境ポリシーで起動ページがブロックされ、実ブラウザ・iPhone/iPad・実APIは未確認。
