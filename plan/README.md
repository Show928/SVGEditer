# 計画・作業ナビゲーション

SVG Studio の計画書は、このフォルダを唯一の入口として管理します。

## まず読むファイル

- **[現行計画（唯一の正本）](PLAN.md)** — 現在地、優先順位、未完了タスク、テスト、リリース条件、次の作業順
- **[実装進捗ログ](PROGRESS.md)** — 作業回ごとの変更・検証・未解決事項\n- [ペン補正・線幅・ズーム品質 改善仕様案](PEN-QUALITY-PLAN.md) — 共通打点化、線幅安定化、ズーム描画の設計と検証基準
- [過去計画アーカイブ](old/README.md) — 旧計画・旧版計画の参照先

## 現在の状態

- 現行ビルド: `v295.3.2`
- 公開・編集対象: リポジトリルートの `index.html`
- 作業ブランチ: `main`（直接反映）
- 現在の最優先: **P0 iPad実機でのキャンセル／Pointer Capture検証**
- 次点: P1 ペン補正・線幅・ズーム品質の原因調査と共通strokePoints方式の比較設計、P1 Worker自然発火イベント、P2 v295.4.0のCI確認、次に高解像度／DPR・保存再読込後の輪郭比較

## 次の作業（着手順）

1. iPad Safari + Apple Pencilでpointercancel、lostpointercapture、blur、画面非表示の自然な発生順序を記録する。
2. 実機でキャンセル後の再描画、preview／Profiler／FramePriorityの残留有無とタッチ干渉を確認する。
3. ペン入力から確定SVGまでのデータフローを調査し、線幅揺れとズーム画質の原因を特定する。
4. 座標・線幅・ブラシ属性を共通点列strokePointsで補正・間引きし、プレビューと確定線へ共有する方式を比較実装する。
5. 本番Geometry Workerの自然発火error／messageerrorとタブfreeze／resumeを確認する。
6. 高解像度・DPR・表示倍率違いの計測と、保存再読込後の確定輪郭比較を追加する。
7. 各作業後に [実装進捗ログ](PROGRESS.md) へ変更・検証・残課題を追記し、[現行計画](PLAN.md) を更新する。

> Chromiumではpointercancel／lostpointercaptureの合成UI E2Eを通過済み。実機のApple Pencilイベント順序・iPad Safari動作を検証したという意味ではありません。

## 迷ったときのルール

- 現在のタスク・チェック状態は `plan/PLAN.md` だけを更新する。
- `plan/old/` は履歴専用。チェック状態を現行進捗として再利用しない。
- バージョン固有の実装・検証記録は `versions/vX.Y.Z/` に保存する。
- 公開するアプリはルートの `index.html`。計画フォルダをPagesの公開元に変更しない。
