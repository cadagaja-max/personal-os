# v2.8.1 検証記録
手元のv2.8候補と比較。43ファイル。変更9、追加1、削除なし。
変更 README.md、app-info.json、app.js、automation.js、data.js、index.html、personal-test.js、sw.js、sync28.js
追加 TEST_REPORT_v2.8.1.md
- 模擬Driveと隔離Chromium。旧検証グループのPCを確認し、旧ブラウザと異なる保存領域でiPhone・iPadを申請、管理PCで承認。照合番号間違い・役割違いを拒否。送信後に503を返した場合の読み直しと追加POSTなしを確認。新しいiPhoneへ入れ替え、旧端末の状態表示とiPadの承認維持を確認。過去履歴不足、共有化、署名不一致で停止。
- ４プロファイルでPERSONAL TEST 15/15。架空の設定文字列を保持。模擬Driveの新規登録記録に検査用の名称・メモ・秘密鍵を含まないことを確認。
- 実機・Safari・実Drive・GitHub・実配信・復旧は未検証。公開中のソースとの一致は未確認。設定同期への新登録の適用はまだ行っていない。
- ローカルのv2.8でZIP取込・対象・差分を確認。JS全件構文検査、ZIP検査、幅320・390・768・1280pxの７画面、Service Worker切り替えとオフライン起動、設定の文字列一致、暗号化検査に合格。
