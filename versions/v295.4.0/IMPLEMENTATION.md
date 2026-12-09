# SVG Studio v295.4.0 実装記録

## 目的

描画中の線幅の細かな変動を抑え、補正のなめらかさを保ちながら不要な打点を減らす。プレビューと確定SVGが別々の点列を使う不一致を解消する。

## 実装範囲

### 1. 筆圧の時間依存平滑化

- `smoothPressureChannel()` を追加。
- 前サンプルからの経過時間とpressureSmoothingを使い、微細な圧力変動を平滑化。
- 大きな圧力変化には応答係数を上げ、筆圧ピークを過度に遅らせない。
- 実筆圧センサーによる実機上の幅変動は未測定。

### 2. 可変幅ブラシ輪郭の曲線化

- `smoothOutlineEdgeCommands()` を追加。
- ブラシ輪郭の左右境界を二次曲線で接続し、直線セグメント由来の細かな角張りを抑える。
- Geometry Worker、同期fallback、Preview Workerで同じヘルパーを使用。

### 3. プレビューと確定線の点列統一

- `getStrokeCompressorPreviewPoints()` が未確定tailも同じcompressorで圧縮。
- finalization時はcompressorをflushし、始点・終点参照が入力と一致する場合にその圧縮点列を確定geometryへ採用。
- 端点条件が満たされないときはraw inputへfallback。
- SVG metadataに入力点数、描画点数、point sourceを記録。
- rawPointsの全配列をSVG metadataへ重複保存しない。

## 保持したもの

- 入力の採用サンプルはストローク処理中に `rawPoints` として保持。
- Undo/Redo・対称描画・消しゴム分割・Worker fallbackの既存処理は維持。
- 共通点列を受け取るWorkerと同期fallbackを回帰テスト。