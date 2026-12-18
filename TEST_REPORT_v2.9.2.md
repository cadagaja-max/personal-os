# v2.9.2 起動案内検証
比較元 PERSONAL_OS_v2_9_1_RC2.zip（45ファイル）。公開中の版は取得できず、公開前に更新画面で差分確認が必要。
変更 README.md、app-info.json、app.js、automation.js、index.html、personal-test.js、style.css、sw.js、sync28.js。追加 TEST_REPORT_v2.9.2.md。削除なし。
- Chromium、通信を模擬。MERU STATS v1.9.2で架空明細１件 → 別領域０件 → 元の領域１件 → PCの同じ領域から母艦経由１件。
- 模擬iPhone/iPad 320、390、768、1024pxでHOMEからの案内、閉じた場合の設定・履歴保持、APPSで中止、明示操作時だけWeb版が開くことを確認。
- 模擬３環境でPERSONAL TEST各20/20。暗号化同期の送信直後の503、非表示からの復帰、一時的な読取エラー、権限エラー時の停止を確認。
- iOS・iPadOS実機、新版の本番配信、実Drive・GitHub書込は未検証。ホーム画面版とWeb版の保存領域を結合する機能は含まない。
