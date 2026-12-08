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


## 2026-12-08 — Freehand pointer cancellation UI E2E

### 変更内容

- `tests/editor-freehand-e2e.test.cjs` にChromium実アプリUIのキャンセル試験を追加。
- 実際のmouse pointerをSVG root上でCaptureして描画中に、合成 `pointercancel` をdispatchするケースと、合成 `lostpointercapture` を直接dispatchするケースを分けて検証。
- pointercancelケースでは続けてlostpointercaptureもdispatchし、二重cleanupが起きないことを確認。
- cleanup後に新しい通常ストロークを作成し、本番Geometry Workerでの確定とUndo／Redoを検証。
- 実装コミット: [`bf00d8b`](https://github.com/Show928/SVGEditer/commit/bf00d8b057acb30e0cbd5acee3e8615099301354)。
- 初回の検証コミット [`9164b58`](https://github.com/Show928/SVGEditer/commit/9164b58cbbcf0f9af4097b23a89bc04c80100e3b) では、テストヘルパーが返さない `pathCount` を参照してassertが失敗。キャンセルcleanupと新しい描画ヘルパー自体は完了していた。検査値を実際の戻り値 `acceptedRawSamples`／`finalPathLength`／`workerJobs` に合わせ、[`d326999`](https://github.com/Show928/SVGEditer/commit/d326999e68401f2e462da712cb466d2162ebb857) で修正。

### 検証結果

- [x] `pointercancel` 後のcleanup: history aligned、finalization pending false、Geometry Worker pending 0、preview pending／visible content 0、FramePriority interaction 0、Pointer Capture解放、確定パス0。
- [x] `pointercancel` に続く `lostpointercapture` でも二重cleanup・余分なcommitが発生しない。
- [x] `lostpointercapture` 単独起点でも同じcleanup状態になる。
- [x] 2経路それぞれのキャンセル直後に新規ストロークを確定。13 raw samples保持、確定path length 679、Geometry Worker job 1、Undo／Redo成功。
- [x] Playwright Chromium／WebKit E2E: 成功（18 result rows。新規cancel試験はChromium）。
- [x] 本番Geometry Worker browser integration: 14 scenarios成功。
- [x] inline JavaScript 41ブロック、preview decimator 20 tests、Geometry Worker lifecycle 55 assertions／8 scenarios成功。
- [x] GitHub Actions CI: [run 48028237181](https://github.com/Show928/SVGEditer/actions/runs/48028237181) 成功。
- [x] GitHub Pages: [run 48028235810](https://github.com/Show928/SVGEditer/actions/runs/48028235810) 成功。

### 制約・未解決

- PointerEventはPlaywrightからdispatchした合成イベント。pointerId 1のブラウザmouse pointer Capture状態は確認したが、ブラウザ自然発火のcancel／lost-capture順序を検証したものではない。
- iPad Safari + Apple Pencil、指タッチ干渉、blur／visibility hiddenの自然発生、実機長時間描画は未確認。P0の実機確認は残る。
- 既存のP2計測制約（320×180 test canvas、実時間長時間入力・高解像度／DPR・GPU scanout未評価）は継続。

### 次回の優先作業

1. iPad Safari + Apple Pencilでpointercancel／lostpointercapture／blur／画面非表示の自然発火順序と再描画を実測する。
2. iPad実機のProfiler／ペンログで入力サンプル数、プレビュー遅延、Worker／fallback比、finalization時間、cancel件数を測る。
3. 高解像度／deviceScaleFactor／表示倍率違いのRGBA・輪郭比較を追加する。
4. 保存／再読込後と、対称描画・消しゴム・Undo／Redo後の確定輪郭比較を追加する。
