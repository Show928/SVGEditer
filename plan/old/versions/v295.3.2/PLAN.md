# SVG Studio v295.3.2 パッチ計画

- 版: v295.3.2
- 基準版: v295.3.1
- 目的: Worker診断用要求キューのmessage／messageerror／timeout／close処理を一度だけsettleする
- 対象: 診断用Worker管理関数 `makeWorker()` とテスト
- 最終SVG生成、入力採取、Production Geometry Workerの幾何ロジックは変更しない

## 変更内容

- [x] pending requestの一件settlement helperを追加
- [x] pending全件reject helperを追加
- [x] message応答時は一件settle、タイマー解除、pending削除を共通化
- [x] messageerror／error／closeは全pendingを共通reject
- [x] timeoutとpostMessage例外は一件settleを使用
- [x] 二重／遅延応答による二重settleを拒否
- [x] クロスレルムErrorでもmessage情報を保持できるよう判定を変更
- [x] Node.js回帰テストでresolve、二重応答、messageerror一括reject、timeoutを検査

## 未完了の確認

- [ ] ブラウザ上の診断UIでmessageerrorを含むWorker異常系を実行
- [ ] 本番Geometry Workerのerror／messageerror／timeout時のfallbackと復帰を確認
- [ ] Worker終了直後の連続ストロークで古い応答が混入しないことを確認
- [ ] タブ非表示・freezeからの復帰を確認

## 境界

今回のsettlement helperは診断用Workerに適用した。Production Geometry Workerの処理経路は変更していない。ソース回帰テスト成功をもって、実ブラウザのmessageerrorイベント実発生や本番Worker統合動作の検証済みとは扱わない。

## 関連資料

- [現行の全体計画](../../../PLAN.md)
- [実装記録](../../../../versions/v295.3.2/IMPLEMENTATION.md)
- [検証記録](../../../../versions/v295.3.2/VALIDATION.md)
- [基準版 v295.3.1](../../../../versions/v295.3.1/index.html)
