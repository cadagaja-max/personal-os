# PERSONAL OS v1.2 検証報告（2026-12-16）

基準：PERSONAL_OS_v1_1_1.zip（前回配布ファイル）。公開ソースの直接照合はWebのアクセス制限・DNS制限により未完了。現行公開版の表示はユーザーのスクリーンショットでv1.1、UPDATE画面・実更新・復旧は正常。公開コードの完全一致は未確認。

## 実行した検査
- node --check：app.js、update.js、release.js、sw.js 全件成功。
- 実行コードをNode VM上の模擬DOMと模擬GitHub/Pages APIでテスト（実ネット接続なし）。HOME/APPS/DATA/SETTINGS/DEV/IDEA/LIBRARY/UPDATE/RELEASEの描画、実行時版表記、ZIP取込済み表示、接続共有、公開設定読込、候補取下げ・登録、正式公開、配信未一致→一致、直前公開前の設定復旧、元のファイルハッシュ一致、外部変更での非fast-forward拒否、未確定履歴の状態照会、書込み先がrelease-test/release.jsonのみ、PAT非保存を確認。
- 既存UPDATE CENTERの模擬API回帰：ZIP解凍/CRC・対象判別、Drive退避、差分確認、候補ブランチへの一括更新、復旧、main不変、PAT非保存。相対パス・秘密文字列・重複パス・CRC不正の拒否を確認。
- 既存のworkspace/device/update-journal保存キー、アイコン、manifest、CSS、ワークスペース形式を維持。release-journalは別キー。変更ファイルはREADMEに記載。

## 未検証と制約
Chromiumでのブラウザ検証を試したが、localhostおよび模擬URLのナビゲーションはERR_BLOCKED_BY_ADMINISTRATORで失敗。実ブラウザ表示、Service Workerキャッシュ移行、iPhone/iPad/PCでのv1.2操作、実際のGitHub書込み・Pages配信、他端末での切替は未検証。今回の公開管理は既存Release Test v1.0/v1.1に限定。本番アプリの任意ZIP更新・先行配信・正式公開や実データ互換性は未実装／未検証。Google Driveの自動同期も未実装。現在公開中のソースと配布済みv1.1.1の完全一致は確認できていないため、公開ソースの退避・差異確認後に更新すること。
