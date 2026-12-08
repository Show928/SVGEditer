# v295.2 安定化計画 — アーカイブ

- 元計画作成日: 2026-12-07
- アーカイブ整理日: 2026-12-08
- 対象リポジトリ: `Show928/SVGEditer`
- 状態: **過去計画。現行の作業指示としては使用しない。**
- 現行の作業計画: リポジトリルートの [PLAN.md](../../../PLAN.md)

## 当時の目的

v295.1を基準として、スタイラス描画の開始・継続・終了・キャンセルと、非同期確定処理を安定化する計画だった。入力品質を維持し、キャンセル・Worker異常時に入力点や履歴を壊さないことを主目的としていた。

## 現行コードとの照合結果

| 当時の計画項目 | 現行mainでの状態 |
|---|---|
| pointerupの終端サンプル採取 | 実装済み。coalesced sampleとdispatch event終端を照合 |
| lostpointercaptureの二重キャンセル防止 | 実装済み。現在のPointer IDが操作を所有する場合のみcancelへ委譲 |
| blur / visibility hiddenでの操作キャンセル | 実装済み |
| geometry Workerのerror / messageerror / timeout | 実装済み |
| 古いWorker世代の応答排除 | generationによるガードを実装 |
| freeze / resume / pagehide / pageshow | lifecycle管理とfallbackを実装 |
| preview点列の固定上限撤廃と品質圧縮 | v295.3で実装 |
| 圧縮前の採用入力点による最終SVG生成 | v295.3で実装 |
| freehand cancel cleanupの共通化 | **未完了**。pointercancel分岐がcancelFreehand()と異なるcleanupを持つ |
| iPad実機・全ブラシ輪郭比較 | **未完了** |

この表はソースコードの確認結果であり、実機での動作確認済みを意味しない。

## 原文の保存

当時の前提、フェーズ、テストマトリクス、進捗チェックを含む元文書は [ORIGINAL_PLAN.md](ORIGINAL_PLAN.md) にそのまま保存する。そこに記載された旧リポジトリ名、旧ブランチ、当時のビルド番号、チェック状態は、2026-12-07時点の履歴情報としてのみ参照する。

## 今後の運用

- 現行タスクの追加・完了はルートの `PLAN.md` を更新する。
- バージョン固有の当時の計画は該当する `versions/vX.Y.Z/` の下に保存する。
- アーカイブ内のチェックボックスを現在の進捗として更新しない。
