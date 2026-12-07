# SVG Studio v295.2 安定化実装計画

- 作成日: 2026-12-07
- 対象ベース: v295.1
- 元リポジトリ: `Show928/openai`
- 元ブランチ: `plan/v295-performance-optimization`
- 元PR: [PR #2](https://github.com/Show928/openai/pull/2)
- 対象ソース: `SVG_Studio_v295_1_Stylus_Preview_Localized.html`
- ソースBlob SHA: `eb122d322be89a44ce01410bdbddd8c7f1dcf720`
- v295.1のPR head: `d238c0834876289d9853b751889e81868a716bf5`

## 1. 目的

v295.1の描画品質と入力経路を維持したまま、スタイラス描画の開始・継続・終了・キャンセル、および非同期の確定処理を安定化する。P1の描画負荷最適化を拡大する前に、入力状態・プレビュー状態・履歴・Worker状態が必ず整合して終了することを優先する。

## 2. 変更しないもの

次の処理は本計画の対象外とし、実装前後の比較で同一性を確認する。

- `collectPointerSamples()` と coalesced / terminal sample の取得規則
- `appendFreehandPoint()` の点追加、画面ピクセル基準の最小距離、速度計算
- 筆圧・傾き・twist等のサンプル値と平滑化
- `symmetryPointSets()` による対称変換
- `smoothFreehandPoints()`、`brushOutlineData()` の確定形状ロジック
- Workerが返す確定パスとメインスレッドfallbackの幾何計算
- 保存データ、Undo/Redoに保持する入力点・スタイル
- タッチ／マウスの既存Workerプレビュー経路

プレビュー専用の表示処理を変更する場合も、元の `freehandDraft.points` と確定パス生成への入力には適用しない。

## 3. v295.1ソースで確認した状態

### 3.1 入力と終了

- `beginFreehand()` は描画ドラフト、履歴スナップショット、Profilerストローク、FramePriority interactionを開始し、Pointer Captureを要求する。
- `onPointerUp()` は最終イベントを `appendFreehandPoint(..., {final:true})` に渡してから `finishFreehand()` を開始する。
- `onPointerCancel()` は `drawFreehand` の場合、プレビュー予約をキャンセルし、ドラフトと履歴スナップショットを破棄し、FramePriority interactionを終了する。
- `onPointerCaptureLost()` は、そのPointer IDがまだ操作を所有している場合に限って `onPointerCancel()` に委譲する。
- `blur` と `visibilitychange` でもアクティブ操作をキャンセルする。

### 3.2 安定化候補

- `cancelFreehand()` には `penPerformanceProfiler.finishStroke('cancelled', ...)` と `clearPenPreviewRenderer()` がある一方、`onPointerCancel()` の `drawFreehand` 分岐は同じ共通処理を直接呼んでいない。キャンセル時の終了記録とクリーンアップの責務が複数箇所に分かれているため、共通の終了処理へ整理する。
- `pointerup`、`pointercancel`、`lostpointercapture`、`blur`、タブ非表示が近接・重複した場合に、確定／キャンセル／interaction終了が二重実行されないことを状態遷移として検証する。
- `finishFreehand()` はWorker確定処理を非同期で待つ。Worker応答、エラー、12秒タイムアウト、ページのfreeze/pagehide、プロジェクト切替時に、pending要求・履歴・interactionが残らないことを検証する。
- v295.1ログの `runtime:true` はシステムイベントの記録設定であり、フレーム時間の計測そのものではない。性能の良し悪しは別途Profilerの各ステージで測る。

## 4. 実装フェーズ

### P0 — 終了処理の一元化

1. スタイラスストロークの終了状態を、少なくとも `active` / `finalizing` / `completed` / `cancelled` で明示する。
2. 正常終了は最終サンプルを取り込んでから一度だけ確定処理へ進める。
3. キャンセル経路は共通のcleanup関数へ集約し、Profiler終了記録、プレビュー予約停止、SVG/Workerプレビュー消去、ドラフト破棄、履歴スナップショット破棄、FramePriority interaction終了を一度だけ実行する。
4. `pointercancel` と `lostpointercapture` が続けて届いても二重終了しないことを保証する。
5. synthetic cancellation（blur / visibilitychange）時のPointer Capture解放を安全に扱う。既に解放済み・所有していないIDへの解放失敗は無害にする。

### P1 — 非同期確定とWorkerライフサイクル

1. Worker応答、Worker error、messageerror、timeout、freeze、pagehide、resumeを個別にテストする。
2. ひとつの要求IDにつきPromise解決・pending削除・timer解除が一度だけになることを確認する。
3. 古いWorker世代から遅れて届いた応答が新しいストロークに混入しないことを確認する。
4. プロジェクト切替後に旧プロジェクトの確定結果が新しいドキュメントへ追加されない既存ガードを維持する。
5. fallback時も同じ全入力点・同じスタイルから確定パスを生成する。点の間引き、品質低下、筆圧／傾きの簡略化は行わない。

### P2 — プレビュー状態と長時間描画

1. v295.1のスタイラス専用SVGレイヤーを再利用し、描画終了・キャンセル・ツール切替・ドキュメント切替で残留しないことを確認する。
2. requestAnimationFrameの予約が最大1件に保たれ、終了後に予約済みコールバックが古いドラフトを描画しないことを確認する。
3. 1秒・5秒・15秒、および9,000サンプル以上の長時間描画で、点の欠落・終端ずれ・入力状態の残留がないことを確認する。
4. 本フェーズではプレビューLOD・サンプル間引き・入力レート制限を追加しない。

### P3 — 診断可能性

1. 明示的にProfilerを開始した場合のみ、終了理由（up / cancel / lost-capture / blur / hidden / interrupted）を記録する。
2. `completed` / `cancelled` のストローク件数、プレビュー予約残数、Worker pending数、FramePriority interaction残数を確認できるようにする。
3. 座標、筆跡、SVG内容、プロジェクト名、ファイル名、デバイス識別子は診断ログへ追加しない。
4. 計測OFF時のhot pathに不要な時計取得やオブジェクト割当を追加しない。

## 5. 回帰テストマトリクス

| 条件 | 確認内容 |
|---|---|
| 通常のpointerup | 最終サンプル取り込み、確定1回、履歴1回 |
| pointercancel | ドラフト破棄、履歴未確定、キャンセル記録1回 |
| pointerup直後のlostpointercapture | 二重確定・二重終了なし |
| pointercancel直後のlostpointercapture | 二重キャンセルなし |
| 描画中のwindow blur | ドラフト・予約フレーム・interactionの残留なし |
| 描画中のvisibility hidden | 同上。表示復帰後に新規描画できる |
| Pointer Capture要求失敗 | 所有者状態が壊れず、安全に終了できる |
| Worker正常応答 | Workerパスの確定結果と既存形状が一致 |
| Worker error / messageerror | pending解消後にfallbackし、二重コミットしない |
| Worker timeout | pending解消、fallback、履歴整合性 |
| freeze / pagehide / resume | pending処理とWorker再生成の整合性 |
| プロジェクト切替中の確定 | 旧プロジェクト結果を新ドキュメントへ追加しない |
| 対称描画 | すべての対称パスの始点・終点・形状を維持 |
| 筆圧・傾き変化 | 入力サンプルと確定パスの筆圧・傾き表現を維持 |
| Undo / Redo・保存再読込 | 確定パス・履歴・スタイルの整合性 |

## 6. 合格条件

- 通常終了とキャンセルのどちらも、最終状態が必ず一つに確定する。
- 同一ストロークに対して確定・キャンセル・Profiler終了・FramePriority終了が二重実行されない。
- 終了後に `freehandDraft`、`pointerOperation`、予約済みpreview frame、該当Worker pending、FramePriority interactionが残らない。
- `appendFreehandPoint()` に渡る入力イベントとサンプル内容がベースラインと一致する。
- 確定パスの入力点・スタイル・生成結果がベースラインと一致する。
- 既存のJavaScript構文検査、既存self-test、回帰テストに合格する。
- 実機で短・中・長ストローク、キャンセル、画面切替、Worker fallbackを確認するまではDraftのままとする。

## 7. リリースとPages配置

新リポジトリ `SVGEditer` のルート構成は次を想定する。

```text
SVGEditer/
├── index.html
├── README.md
└── 実装計画/
    └── v295.2-安定化計画.md
```

- `index.html` は元リポジトリのv295.1 HTMLをそのまま配置する。今回の安定化が完了する前に、v295.1の内容をv295.2と表記しない。
- Pagesはデプロイ元ブランチのルートを公開対象にする。
- v295.2は別ファイルで作って比較可能にし、テスト通過後に `index.html` の更新を行う。
- 元リポジトリのPR #2、v295、v295.1は比較・ロールバック用として変更しない。

## 8. 現在の進捗

- [x] 元PR #2、対象ブランチ、v295.1 HTMLをGitHubから確認
- [x] v295.1の入力・キャンセル・Worker確定経路を確認
- [x] 安定化計画を作成
- [x] GitHubに新規 `SVGEditer` リポジトリを作成
- [x] `index.html` を `main` へコミット
- [x] 本計画を `実装計画/` へ配置
- [x] v295.1.1: iOS向けに表示矩形/viewBox基準の入力座標・画面倍率へ統一
- [x] CSS拡大率50倍、viewBox余白、preserveAspectRatio="none"の座標自己テストを追加
- [x] inline JavaScript構文検査のGitHub Actionsを追加
- [ ] iOS実機でペン・消しゴム・ズーム倍率別の動作確認
- [ ] GitHub Pagesを有効化して公開URLを確認
- [ ] v295.2安定化実装・回帰テスト・実機検証

注: 現時点で `index.html` はv295.1.1です。GitHub Pagesの公開設定・公開URLでの実機確認は未完了です。


## 9. v295.1.1 iOS座標変換ホットフィックス（2026-12-07）

### 背景

v295.1は `createRootPointerMapper()`、`rawRootPoint()`、`screenScale()` の主要経路でSVG `getScreenCTM()` を使用していた。iOS WebKitでは、SVGの描画経路やHTML祖先側のCSS transform / zoomの組み合わせによって、CTMが画面上の実表示倍率を反映しない場合がある。WebKitのSafari 27.0変更履歴には、この種の `getScreenCTM()` のCSS transform / zoom反映問題の修正が記載されているが、実環境のWebView・表示経路差も考慮し、アプリ側ではCTM単独に依存しない方式とする。

### 変更

- `createSvgViewportTransform()` を追加し、`getBoundingClientRect()` とSVG `viewBox`、`preserveAspectRatio` から実表示変換を算出する。
- `createRootPointerMapper()` は表示矩形基準を優先し、利用できない場合だけ従来のCTM変換へfallbackする。
- `rawRootPoint()` を同じmapperへ接続し、他のポインター操作とペン入力の座標変換方式を統一する。
- `screenScale()` も同じ表示変換から算出し、ペンの画面ピクセル基準サンプル間隔と消しゴム半径を揃える。
- タッチ／マウスのWorkerプレビューへ渡すSVG→プレビューCanvas行列も、同じ表示変換から組み立てる。
- CSS 50倍拡大、viewBoxの上下余白、`preserveAspectRatio="none"` の自己テストを追加した。
- ビルド識別子を `v295.1.1` とした。

### 非変更範囲

`collectPointerSamples()`、`appendFreehandPoint()` のサンプル処理、筆圧・傾き補正、対称処理、`brushOutlineData()`、確定パスの生成およびWorker/fallbackの幾何処理は変更していない。

### 検証上の注意

自己テストはコード内に追加済み。GitHub ActionsでHTML内JavaScriptの構文検査を実施する。実機iPadでの入力・消去・ズーム別テストはまだ未実施であり、このホットフィックスをiOSで完全検証済みとは扱わない。
