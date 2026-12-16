# v1.8 AUTOMATION 検証報告
基準：前回配布済み PERSONAL_OS_v1_7.zip。公開中のapp-info.json取得を試みたがDNS解決不可。現行公開ソースとの完全一致は未確認。外部リポジトリ・Driveへの実書込は行っていない。

## 実施した検証
- 全JavaScriptのnode --check、ZIP CRC、HTML・Service Workerの版番号と参照先検査。
- Chromium：直接file URLは管理設定により拒否されたため、ローカルHTML・CSS・JSをabout:blankのDOMに直接読み込み、メモリ保存を模擬。HOME、APPS、ACTION、DATA、SETTINGS、DEV、UPDATE、RELEASE、IDEA、LIBRARY、DESIGN、BUILDER、HANDOVER、AUTOMATIONの14画面を描画。DEVからAUTOMATIONへの実ボタンクリック、描画エラーなしを確認。実配信環境、CSP、Service Worker、OAuth、PWAの実機動作とは異なる。
- Node VM：実物v1.7 ZIPの解析、アプリ識別とリポジトリ不一致の拒否、模擬GitHub API・模擬Drive保存。3種のバックアップ要求（元ZIP、現行ソースZIP、母艦設定JSON）、バックアップ失敗時の全GitHub書込停止、現行ソースZIPの再解析、候補作成、候補復旧、mainへの書込なし、main競合時の停止、候補ツリー不一致時の停止、通信断で結果未確定の履歴からの状態確認。Drive保存・ハッシュ読戻しは既存LC.storeOne実装を再利用（本試験では保存関数を模擬）。
- 既存設定キー・形式4・ロゴ資産・従来のUPDATE/RELEASE専用APIの維持をソースで確認。既存機能全般の詳細な回帰操作は未実施。

## 未検証・制約
- GitHub API／Google Drive APIの実接続、実書込・配信、複数端末、iPhone・iPadでのPWA動作は未検証。最初にテスト専用リポジトリで試す。現行メタデータ・データ形式一致が確認できたアプリのみ候補作成を許可。本番main書込・公開切替・自動Pages確認・候補版の起動・本人認証は未実装。候補ブランチも公開されるため機密は入れない。
- GitHubのトークン権限は対象リポジトリ限定、Contents read/write。実際の権限はGitHubが判定。トークンはメモリのみ。Drive標準クライアントIDは公開識別子であり秘密鍵・アクセストークンではない。認証期限切れは再認証。自動同期設定は変更しない。
- 退避上限：通常ファイル100件・合計20MB、ASCIIパス、ZIP20MB。ZIP内にないファイルは削除しない。設定退避は母艦のみ。個別アプリ内部データ・iOSショートカット本体は対象外。履歴は端末固有。通信断で未確定の場合は状態確認後に操作し、再送しない。
