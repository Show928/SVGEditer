# SVG Studio v295.3.1 パッチ計画

- 版: v295.3.1
- 基準版: v295.3
- 目的: freehandストロークの終了・キャンセル処理を一元化し、重複終了と状態残留を防ぐ
- 実装対象: ルートの `index.html`
- 保存版: `versions/v295.3.1/index.html`

## 変更内容

- [x] freehand lifecycleを `active` / `finalizing` / `completed` / `cancelled` / `failed` で管理
- [x] 二重終端遷移を拒否
- [x] `pointercancel` を共通の `cancelFreehand()` へ集約
- [x] `lostpointercapture` のPointer ID所有権ガードを維持
- [x] blur／visibilitychangeの中断を共通キャンセル経路に接続
- [x] Pointer Capture解放前にactive draftとpointer operationを解除
- [x] pointerup最終サンプル／確定準備の例外を安全に終了
- [x] Worker確定中のlate cancelを終端状態で拒否
- [x] lifecycle状態遷移とイベント経路のソース回帰テストを追加

## 残る実機受け入れ試験

- [ ] iPadでpointercancel直後のlostpointercapture重複を確認
- [ ] Capture解放に伴うlostpointercapture再入を確認
- [ ] blur／visibility hidden後の再描画を確認
- [ ] finalization中の画面切替・タッチ干渉を確認
- [ ] キャンセル後にpreview frame、Worker処理、FramePriority、履歴状態が残らないことを確認

## リリース判定

CIの構文検査とNode.js回帰テストは成功。ブラウザのPointer Captureイベント順序とiPad実機の操作検証が未完了のため、実機検証済みリリースとは表記しない。

## 関連資料

- [現行の全体計画](../../../PLAN.md)
- [実装記録](../../../../versions/v295.3.1/IMPLEMENTATION.md)
- [検証記録](../../../../versions/v295.3.1/VALIDATION.md)
- [v295.3基準版](../../../../versions/v295.3/index.html)
