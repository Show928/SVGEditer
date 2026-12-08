# 実装進捗ログ

このファイルは作業回ごとの変更・検証・未解決事項を時系列で記録する。現行の優先順位とチェック状態は [PLAN.md](PLAN.md) を正本とする。

## 2026-12-08 — プレビュー品質のCI回帰ゲート

### 変更内容

- `tests/editor-freehand-e2e.test.cjs` にプレビュー品質の数値回帰ゲートを追加。
- 70 profile／210 trial／browserのRGBA・alpha-mask・対称Chamfer指標について、最悪profileを基準にCIで上限／下限を判定する。
- 初回コミット `db5afb3` では、閾値設定をブロック内に宣言したため結果レポートから参照できずCIが失敗。変数を関数スコープへ移動し、スキップ時の参照も安全な形に修正した。
- 修正コミット: [`0205fc9`](https://github.com/Show928/SVGEditer/commit/0205fc95432160d2c0e7a021eeaf56d3fe26726b)。

### 品質ゲート

| 指標 | CI上限／下限 |
|---|---:|
| 最小 per-profile alpha-mask IoU P50 | 0.85以上 |
| 最大 alpha-mask mismatch P95 | 1.5%以下 |
| 最大 visible-pixel RGB MAE P95 | 4以下 |
| 最大 RGB pixel mismatch P95（channel差4超） | 80%以下 |
| 最大 symmetric Chamfer mean distance P95 | 1.5 px以下 |
| 最大 contour distance P95 | 1.5 px以下 |
| 最大 contour distance P95の最大値 | 5 px以下 |

### 2026-12-08 の実測値

| 指標 | Chromium | WebKit tablet viewport |
|---|---:|---:|
| 最小 IoU P50 | 0.94 | 0.88 |
| 最大 alpha mismatch P95 | 0.24% | 1.01% |
| 最大 RGB MAE P95 | 0.72 | 2.75 |
| 最大 RGB pixel mismatch P95 | 8.5% | 74.77% |
| 最大 Chamfer mean distance P95 | 0.21 px | 0.94 px |
| 最大 contour distance P95 | 1 px | 1 px |
| 最大 contour distance P95の最大値 | 3 px | 4 px |
| 中央プレビュー点数削減率 | 56.15% | 56.15% |

全指標が上記CI品質ゲートを通過。比較対象はOffscreenCanvas Workerの圧縮プレビューと、圧縮前採用点から生成したrawPoints SVG。RGB MAEは両側で可視の画素だけを対象にし、RGB mismatchは1画素内のいずれかのRGB channel差が4を超える場合に数える。

### 検証結果

- [x] Playwright Chromium／WebKit E2E: 成功（17 scenarios）。
- [x] 10 preset × 7 fixture × 3 trial: 70 profile／210 trial per browser。
- [x] 本番Geometry Worker browser integration: 成功（14 scenarios）。
- [x] inline JavaScript: 41ブロックの構文検査成功。
- [x] preview decimator回帰: 20 tests成功。
- [x] Geometry Worker lifecycle回帰: 55 assertions／8 scenarios成功。
- [x] GitHub Actions CI: [run 48026903734](https://github.com/Show928/SVGEditer/actions/runs/48026903734) 成功。
- [x] GitHub Pages: [run 48026900920](https://github.com/Show928/SVGEditer/actions/runs/48026900920) 成功。

### 制約・未解決

- WebKitはLinux上のtablet viewport＋touch設定であり、iPad Safariではない。描画入力は合成fixtureまたはbrowser-generated mouse PointerEventであり、Apple Pencil実機入力ではない。
- 7 fixtureの「1秒・5秒・15秒」は公称時間を持つ合成データ。実時間の入力・15秒連続描画・メモリ増加を測定した結果ではない。
- raster比較は320×180のtest canvas。deviceScaleFactor／高解像度／GPU scanout／実画面の表示完了は評価していない。
- Worker error／messageerror／freeze／resumeは合成イベント注入であり、ブラウザ自然発火の障害統合試験ではない。
- CIの成功は品質回帰ゲート通過を示すだけで、P0のiPad実機Pointer Capture検証を完了したものではない。

### 次回の優先作業

1. iPad Safari + Apple Pencilでpointercancel／lostpointercapture／blur／画面非表示を実測する。
2. 実機検証と並行し、ブラウザE2Eに合成pointercancel／lostpointercapture後の即時再描画とcleanup検査を追加する。
3. 高解像度／deviceScaleFactor／表示倍率違いのRGBA・輪郭比較を追加する。
4. 保存／再読込後と、対称描画・消しゴム・Undo／Redo後の確定輪郭比較を追加する。

