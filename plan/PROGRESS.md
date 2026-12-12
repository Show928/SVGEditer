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


## 2026-12-09 — ペン補正・線幅安定化・ズーム品質の改善仕様案

### 背景

- ユーザー報告: 描画機能は動作しているが、ストローク中の線幅が細かく変動し、ズーム時の画質が低い。
- 補正のなめらかさと少ない打点を両立するため、補正後の座標と線幅を同じ点単位で扱い、同じ基準で間引く方式を検討する。

### 記録した設計方針

- 採用入力点を元データとして保持し、補正済み点と描画用の共通点列を分離する。
- 共通点列strokePointsに座標・筆圧・実効線幅・tilt・twist・接線圧・時刻をまとめ、点の保持／削除を全属性で同期する。
- 中心線の位置誤差と線幅・ブラシ属性の補間誤差を同時評価し、どれかの誤差が許容値を超える点は残す。
- 始点・終点、曲率変化、線幅の山谷、意図した筆圧ピーク等を保護する。固定間隔・固定点数上限による単純削減はしない。
- 将来は同じstrokePointsをライブプレビューと確定SVG生成へ渡す構成を候補とする。既存のrawPoints確定経路は、新方式の比較・品質ゲート合格まで変更しない。
- ズーム時の画質低下はCanvas backing store、devicePixelRatio、viewport transform、ラスタキャッシュ、SVG確定経路を切り分け、原因に応じて可視領域を再描画する。
- 仕様書にデータモデル、処理順、共通間引きの判定、線幅安定化、ズーム描画、fixture、計測指標、合格条件、段階導入手順を記載した。

### 追加した文書

- [ペン補正・線幅・ズーム品質 改善仕様案](PEN-QUALITY-PLAN.md)
- [現行計画](PLAN.md) にP1の設計タスクと、既存rawPointsルールからの安全な移行条件を追記。

### 検証・未実施事項

- [x] 仕様書と現行計画への設計方針の記録。
- [ ] アプリ本体のコード調査・データフロー確認。
- [ ] 線幅揺れとズーム画質の原因特定。
- [ ] 共通strokePoints方式の比較実装。
- [ ] 線幅安定性、倍率別画質、点数削減、保存復元の回帰テスト。

今回の変更は計画文書のみ。アプリ本体、現行ビルド番号、描画ロジックは変更していない。旧CI品質値や既存の約56.15%プレビュー点数削減率は、新方式の達成値として扱わない。

### 次の作業

1. index.htmlの入力・補正・プレビュー圧縮・ブラシ幅・Geometry Worker・確定SVGのデータフローを確認する。
2. 同じストロークで一定筆圧の線幅変動とズーム倍率別のプレビュー／確定線を計測する。
3. 新旧の点列を比較するテストを作り、共通strokePoints方式を小さく実装する。


## 2026-12-09 — v295.4.0 ペン補正・共通圧縮点列の第一段階

### 現行コードで確認した原因

- 入力時にsmoothSampleChannelsがpressure／orientationを平滑化し、createStrokeCompressorStateが多チャンネル圧縮点列を保持する。
- OffscreenCanvas preview WorkerはgetStrokeCompressorPreviewPointsを描画する一方、finishFreehandは圧縮器をflushした後にdraft.points=draft.rawPoints.slice()としていた。したがって、プレビューと確定SVGは異なる点列で生成されていた。
- 圧縮器の未確定末尾はプレビュー時にそのまま連結され、確定時のflush後の圧縮結果と一致しない場合があった。
- brushOutlineDataは可変幅の左右境界を直線Lセグメントだけで結び、拡大時の輪郭が角張って見える要因になり得た。

### 実装した変更

- [x] smoothPressureChannelを追加。経過時間とpressureSmoothingに応じて小さな圧力ノイズを抑え、急な圧力変化には応答する。
- [x] smoothOutlineEdgeCommandsを追加し、左右の可変幅境界を二次曲線で滑らかに接続。Geometry WorkerとPreview Worker双方へ登録。
- [x] getStrokeCompressorPreviewPointsが未確定tailも同じcompressorで簡略化するよう変更。preview中と最終flushのcanonical point sequenceを一致させる。
- [x] finishFreehandはcompressor flush後の点列を確定SVGへ採用。始点・終点が元入力と一致しない場合はraw inputへfallback。
- [x] SVG path metadataに入力点数、確定描画点数、point sourceを記録。raw sample配列全体は重複保存しない。
- [x] UI E2Eに入力点数≧描画点数、描画点数metadataとの一致、quality-compressed／raw-fallbackの判定を追加。
- [x] 単体回帰に筆圧ノイズ抑制、急変追従、輪郭Qコマンド、preview tailとflushの一致を追加。

### 検証状況

- CI実行前。成功・失敗の結果はまだ記録しない。
- 既存320×180合成品質ゲートは旧commitで成功しているが、v295.4.0の変更を含む最終確認は未完了。
- 高解像度、倍率別、DPR別、iPad実機は未検証。

### 次の作業

1. 新commitでGitHub Actionsの全テストを実行。
2. 圧縮後の採用点数と元入力点数、alpha/RGB/輪郭指標、Worker/fallbackの同一形状を確認。
3. 640×360／1280×720、100〜800% zoom、DPR 1／2／3の比較試験を追加。
4. iPad実機で線幅の揺れと拡大時のベクター輪郭を確認。


### v295.4.0 CI初回失敗の原因と修正

- [x] 初回CIはGeometry Worker browser integration testで失敗。
- [x] ログで、テスト用に抽出した同期fallbackハーネスがsmoothOutlineEdgeCommandsを取り込まず、brushOutlineData実行時にReferenceErrorとなることを確認。
- [x] 本番Geometry WorkerとPreview Workerには同ヘルパーを含めていた。失敗箇所はアプリの実行経路ではなく、単体ブラウザ検証ハーネスの依存関数リストだった。
- [x] tests/geometry-worker-browser.test.cjsでsmoothOutlineEdgeCommandsをbrushOutlineDataより前に抽出するよう修正。
- [ ] 修正commitでCIを再実行し、残りのE2E・構文・圧縮・lifecycleテストを確認。


### v295.4.0 CI二回目の結果とテスト版数の修正

- [x] Geometry Worker browser integration test: 成功。
- [x] editor freehand UI E2E: 成功。
- [x] inline JavaScript syntax: 成功。
- [x] 圧縮回帰テストの失敗原因を特定。test file内のtitle／meta／body／BUILD／TITLE検査の正規表現がv295.3.2のまま残っていた。
- [x] 正規表現をv295.4.0・Width-Stable Vector Penへ更新。
- [x] CI step表示名もv295.4へ更新。
- [ ] 修正後CIで圧縮回帰・Worker lifecycleを含む全工程を確認。


### v295.4.0 CI三回目の結果とWorker lifecycleハーネス修正

- [x] Geometry Worker browser integration: 成功。
- [x] editor freehand Worker UI E2E: 成功。
- [x] 41 inline JavaScript blocksの構文検査: 成功。
- [x] preview-decimator: 30 checks成功。9,000点の直線は2点、121点の曲線は41点、3,000点の高詳細入力は3,000点保持、9,000点の逐次入力は189点。曲線最大誤差は0.1252 CSS px。
- [x] Worker lifecycle harnessが本番Worker source作成時にsmoothOutlineEdgeCommandsを参照できず失敗することを確認。production fallbackの関数不足ではなく、独立VMでhelperをロードしていないテスト依存漏れ。
- [x] tests/geometry-worker-lifecycle.test.cjsへ本番のsmoothOutlineEdgeCommands定義を抽出し、Worker factoryが参照できるよう追加。
- [ ] 修正後CIでWorker lifecycle全assertionと全体成功を再確認。

## 2026-12-09 — v295.4.0 最終CI・Pages成功と保存版確定

### 検証結果

- [x] Geometry Worker cross-browser integration: Chromium／WebKit合計14 scenarios成功。
- [x] 実アプリfreehand UI E2E: 18 scenarios成功。Worker fallback／再生成、save-wait、project switch、pointercancel／lostpointercapture、Undo／Redo、対称、消しゴム、診断を含む。
- [x] inline JavaScript 41ブロックの構文検査成功。
- [x] preview-decimator 30 checks成功。
- [x] Production Geometry Worker lifecycle 55 assertions／8 scenarios成功。
- [x] GitHub Pages build/deployment成功。

### 点数・品質fixtureの計測

| Fixture／指標 | 結果 |
|---|---:|
| 直線 | 9,000 → 2 points |
| 曲線 | 121 → 41 points |
| 曲線最大誤差 | 0.1252 CSS px |
| 高詳細入力 | 3,000 → 3,000 points（重要点を保持） |
| 逐次ストリーミング入力 | 9,000 → 189 points |
| Chromium最小alpha-mask IoU P50 | 0.95 |
| Chromium最大alpha-mask mismatch P95 | 0.27% |
| Chromium最大visible RGB MAE P95 | 0.80 |
| Chromium最大RGB pixel mismatch P95 | 7.71% |
| Chromium最大contour mean distance P95 | 0.21 px |
| Chromium最大contour P95 distance | 1 px |
| Chromium最大contour distance | 3 px |
| プレビュー点数削減率中央値（fixture） | 59.82% |

WebKitの同じ320×180 fixtureでは、最小IoU P50 0.88、最大alpha mismatch P95 1.01%、visible RGB MAE P95 2.75、RGB pixel mismatch P95 74.87%、contour mean P95 0.94 px、contour P95 1 px、最大contour distance 4 px。設定済み品質ゲートを通過。

UIの短い描画試験では13 input samples／13 render pointsで、点数は削減されなかった。これは形状・属性を保つため必要な点が残された結果で、全ストロークが同じ削減率になるわけではない。

### CI失敗と修正の履歴

- 初回: geometry worker browser harnessにsmoothOutlineEdgeCommands依存がなくReferenceError。テストhelper抽出を修正。
- 2回目: v295.3.2のtitle／build ID regexが残っていた。テスト・workflow step名をv295.4.0へ更新。
- 3回目: Worker lifecycle独立VMへ本番outline helperをロードしていなかった。harness dependenciesを修正。
- 最終コミット `8f25b1d` で全工程成功。

### 参照

- CI: https://github.com/Show928/SVGEditer/actions/runs/48228057643
- Pages: https://github.com/Show928/SVGEditer/actions/runs/48228056310
- 最終コードコミット: https://github.com/Show928/SVGEditer/commit/8f25b1d07e32a180fd357144e701661023691947

### 未検証範囲

- 320×180合成fixtureのみ。640×360／1280×720、100〜800% zoom、DPR 1〜3は未測定。
- error／messageerror／freeze／resumeはテストdispatch。ブラウザが自然発火したイベントではない。
- WebKitはiPad相当viewport・touch設定。物理iPad Safari／Apple Pencilではない。
- pressure smoothingの単体回帰は通過したが、実センサー値と実線幅揺れは実機未測定。
- 高解像度・ズーム再描画の追加実装・測定、iPad実機検証は継続課題。

この時点の固定版は `versions/v295.4.0/` に保存する。

## 2026-12-09 — v295.4.0 実入力ペンログ分析

### 対象ログ

- schema: svgstudio-pen-log v2
- build: v295.4.0
- sessionStartedAt: 2026-12-09T08:17:52.075Z
- createdAt: 2026-12-09T08:20:24.297Z
- entryCount: 125（session 1件＋stroke 124件）
- droppedEntries: 0
- ログ内の最終stroke elapsedMs: 140,588ms
- privacy設定によりcoordinates、paths、svgContent、projectNames、fileNames、pointerIds、deviceIdentifiersは記録されていない。

### 集計結果

| 指標 | pen | touch |
|---|---:|---:|
| ストローク数 | 38 | 86 |
| terminal=up | 38 | 74 |
| terminal=cancel | 0 | 12 |
| Pointer eventCount合計 | 4,456 | 1,469 |
| sampleCount合計 | 18,658 | 2,428 |
| coalescedSampleCount合計 | 14,202 | 959 |
| coalesced比率（sampleCount比） | 76.12% | 39.50% |
| sampleRate中央値（ログ記録値） | 511.265/s | 91.96/s |
| 1ストロークsampleCount中央値 | 85 | 17 |
| duration中央値 | 150.5ms | 233.5ms |

追加所見:

- penの全38ストロークでtilt statusはobserved。twistは38件すべてno-nonzero-signalで、非ゼロ値は観測されなかった。これはこのログで値が観測されなかったことを示し、ハードウェア非対応の証明ではない。
- penのpressure記録は18,658サンプル、nonZeroSamplesは18,586（99.61%）。ストローク単位のpressure.maxの最大は1.0。ストローク単位のpressure.meanの中央値は0.117。
- touchのpressureは全2,428サンプルで0。touchの12 cancelはすべてtouch入力であり、penのcancelは0件。
- touchストロークの時間区間が重なる組は28組。pointerIdが非記録のため、同時ポインターの実体や操作意図までは確定できない。
- penの長い3ストロークは、stroke 92: 10,533ms／5,062 samples、stroke 81: 8,034ms／3,734 samples、stroke 85: 5,291ms／2,528 samples。合計11,324 samplesで、penサンプル総数の約60.7%を占める。
- 最長stroke 92のsampleRateは480.58/s。これはsampleCountをduration秒で割った値と一致する。一方、同ストロークのinterSampleGapMsはmean 4.17ms・count 4,440で、sampleCount 5,062との差がある。全サンプルの時刻列がログに含まれないため、両指標の対象母集団・集計定義はコードで確認する必要がある。現段階で値を単純な矛盾や実機Hzとして扱わない。

### 分析上の結論

1. pen入力の取得量は多く、coalesced samplesがsampleCountの約76.1%を占める。描画処理が通常PointerEventだけを採用していないか、統合後の採用点数を確認する。
2. penのpressure値は大部分が非ゼロだが、このログはストローク単位の要約しか持たない。筆圧時系列と実効線幅時系列がないため、線幅の細かな揺れがセンサー由来か、平滑化・幅変換・輪郭生成由来かは特定できない。
3. 3本の長いストロークにpenサンプルの約60.7%が集中している。長時間・高密度入力fixtureでは、この密度を意識した処理負荷と圧縮品質の両方を評価する。
4. このログにはsessionとstroke以外のruntime entryがない。Profiler、frame time、Worker処理時間、メモリ、zoom、DPR、Canvas backing-store寸法は評価できない。
5. coordinates／paths／svgContent／deviceIdentifiersが無効化されているため、実際の中心線形状、輪郭、使用デバイスの機種は確認できない。今回のログだけでズーム画質の原因をCanvas、cache、SVGのいずれかに断定しない。
6. sampleRateとinterSampleGapMsは定義・対象サンプルをコードで確認する。per-sample timestampを含む診断を使わないまま、いずれかを実機の物理サンプリングHzとして公表しない。

### 次の作業

1. sampleRate、interSampleGapMs、eventCount、sampleCount、coalescedSampleCountの算出元と母集団をコードで追跡し、定義を文書化する。
2. 同一fixtureについてraw／corrected／compressedの点数、pressure profile、derived width profile、入力からプレビューまでの遅延を比較できる診断を追加する。座標・パス・SVG本文・デバイス識別子は引き続き既定で記録しない。
3. 一定筆圧と意図的な筆圧変化のfixtureで、線幅の変動量・ピーク保持・遅延を測る。
4. 640×360／1280×720、zoom 100／200／400／800%、DPR 1／2／3でCanvas／SVG／cacheの経路を切り分ける。
5. 実機で採取したpen pointerログはP0 iPad実機検証の補助資料とし、機種・OS・ブラウザが確認できない限りApple Pencil実機検証完了とは扱わない。

### 未変更・未確認

- 今回はログ分析と計画文書の更新のみ。アプリ本体のindex.html、描画アルゴリズム、v295.4.0保存版は変更していない。
- このログは入力取得の診断資料であり、描画品質の合格試験ではない。
- iPad Safari／Apple Pencilの自然イベント、実際の線幅プロファイル、ズーム画質、高解像度描画、Worker自然発火イベントは引き続き未検証。

## 2026-12-11 — 現行計画の簡潔化

### 変更内容

- `plan/PLAN.md` を、現在地・残作業・次の順序・完了条件が一目で分かる構成へ整理。
- 長い実装経緯や詳細なペン品質仕様は `PROGRESS.md` と `PEN-QUALITY-PLAN.md` に残し、現行計画との重複を削減。
- 優先順位をP0（iPad実機）／P1（診断計測）／P2（線幅・ズーム品質）／P3（Worker自然イベント・長時間安定性）／Releaseに集約。
- `main` への直接反映、毎回MD更新、CI／Pages／実機結果の区別、保存版を上書きしないルールを維持。

### 反映

- [x] `plan/PLAN.md` を更新。
- [x] 現行ビルドv295.4.0と未完了項目を維持。
- [x] 詳細仕様・ログ分析は `PEN-QUALITY-PLAN.md`、履歴は本ファイルに保持。
- [x] 新規ブランチを作らず、`main` に直接反映。

### 検証

- [x] GitHubから更新後のPLAN.mdを再取得して内容を確認。
- [x] 最新の計画整理コミットに対するpush workflow runは作成されていない（run一覧0件）。今回の変更はMarkdownのみで、アプリ本体・テスト・Pages設定に変更なし。したがってこの文書変更自体のCI／Pages成功とは表現せず、コードの最終確認結果（v295.4.0のCI・Pages成功）と区別する。

### コミット

- 計画整理: [167c134](https://github.com/Show928/SVGEditer/commit/167c134b7d10f0ca8557c40b162bbc89fad65258)

### 次の作業

1. `sampleRate` と `interSampleGapMs` の算出定義をコードで確認する。
2. raw／corrected／compressedの点数、pressure、実効線幅、プレビュー遅延を比較できる診断を設計する。
3. 一定筆圧・筆圧変化 fixtureの線幅品質比較を追加する。



## 2026-12-11 — ペンログ計測定義の確認（着手）

### 読み直した資料・調査範囲

- `plan/PLAN.md`、`plan/PROGRESS.md`、`plan/PEN-QUALITY-PLAN.md` を読み直し、P1先頭タスクの計測定義確認に着手。
- `index.html` の `SVGStudioPenLogger` と既存テスト構成を確認。
- 現行計測は `sampleCount`、`eventCount`、`coalescedSampleCount`、`sampleRate`、`interSampleGapMs` の算出経路を対象とする。

### 実装上の制約

- raw入力点・描画ロジックはこの段階で変更しない。既存ログの主要フィールドを互換維持し、計測の意味・除外数を追加フィールドで明示する。
- 座標、パス、SVG本文、ポインターID、デバイス識別子は追加記録しない。
- coalesced samplesの取得順・PointerEvent本体との関係は現行動作を変えず、実装で観測できる件数と上限超過を分けて示す。
- iPad実機検証や実センサーの物理サンプリング周波数を、このコード変更・CIだけで合格扱いにしない。

### 着手時点

- 現時点では計画・進捗MDのみ更新。コード変更・テスト実行はこれから。


## 2026-12-11 — ペンログ計測定義の明示（v295.4.1）

### コード調査で確定した現行定義

- `eventCount`: document captureで処理したpointerdown／move／up／cancel等のイベント回数。strokeの各イベントで1加算。
- `sampleCount`: 各イベントの `getCoalescedEvents()` から採用したサンプル数。配列が空・API非対応時はイベント本体1件を採用。1イベントあたり512件を超える場合は末尾512件のみ採用する。
- `coalescedSampleCount`: 各イベントで採用された配列の「先頭1件を除く数」の合計。512件上限で除外された数は従来この値に含まれない。
- `sampleRate`: `sampleCount / durationMs * 1000`。durationMsはpointerdown handler内で計測を開始し、pointerup／cancel等の終了handlerで確定した `performance.now()` の経過時間。物理デバイスのサンプリングHzではない。
- `interSampleGapMs`: 隣接採用サンプル間の時間差のうち、同じ時計ソースで `0 <= gap < 10,000ms` の区間だけを集計。負値、10,000ms以上、Event.timeStampとperformance.now()のソース切替は除外される。

### v295.4.1の実装

- 旧フィールド `sampleRate`／`sampleCount`／`coalescedSampleCount`／`interSampleGapMs` は維持。
- `sampleThroughputHz` と `sampleRateBasis` を追加し、旧sampleRateが「採用サンプル数／handler計測duration」であることを明示。
- `reportedCoalescedSampleCount` と `truncatedSampleCount` を追加。旧coalescedSampleCountとの互換性を保ちながら、512件上限で切り捨てられた件数を識別可能にした。
- `sampleTiming` に期待区間数・測定区間数・除外区間数、除外理由別件数、Event.timeStamp件数、performance.now fallback件数、Event.timeStampの値域幅を追加。個々のタイムスタンプや座標は保存しない。
- `metricsVersion: 1` をペンログpayloadへ追加。schemaVersion 2と従来フィールドは維持。
- `tests/pen-logger.test.cjs` を追加し、通常計測、逆行／長すぎる時間差、時計ソース切替、512件capを検査。GitHub Actions workflowにも実行stepを追加。
- アプリbuild識別子をv295.4.1へ更新。筆圧補正・ブラシ輪郭・SVG生成など描画経路は変更していない。

### 検証状態

- [x] コード上の計算式と採用母集団を確認。
- [x] 既存主要フィールドを維持し、追加診断を実装。
- [x] 4シナリオの回帰テストとCI実行stepを追加。
- [ ] v295.4.1 GitHub Actions CI結果を確認。
- [ ] iPad Safari／Apple Pencil実機での入力計測。ログ計算の検証とは別項目。

### 次の作業

- raw／corrected／compressedの点数、per-sample pressure、実効線幅、プレビュー反映遅延を比較する診断を追加する。
- 一定筆圧・意図的な筆圧変化・短いピークのfixtureを作り、線幅の変動量とピーク保持を計測する。


## 2026-12-11 — カスタムペン設定の初期化ボタン（着手）

### 目的・範囲

- ペン設定ダイアログに「初期設定に戻す」ボタンを追加する。
- 初期化対象は現在編集中のペン描画スタイル（色・太さ・平滑化・筆圧／速度・入り抜き・傾き・対称・消しゴムサイズ）。
- 初期値へ戻す操作はダイアログ内の未確定draftに適用し、「変更を保存」で永続化、「キャンセル」で開く前の設定へ復元する。
- 保存済みカスタムプリセット一覧と外部スタイラス入力設定（penInputConfig）は変更・削除しない。

### 実装予定・注意

- 初期スタイルを単一のDEFAULT_PEN_STYLE定数で定義し、起動時初期値と初期化操作で同じ値を共有する。
- 初期化操作後はペン設定UIを再構築して、各入力欄・プレビュー・選択中プリセットを同期する。初期化対象のpreset IDは解除する。
- ストローク生成、筆圧処理、圧縮、Worker、SVG出力経路は変更しない。
- E2Eで初期値反映、保存済みプリセット保持、外部入力設定保持、キャンセル復元、保存後の永続化を確認する。

### 着手時点

- 現行mainのv295.4.1とペン設定UI・保存方式を確認済み。
- この時点では計画・進捗MDのみ変更。アプリコードとテストはこれから。


### 実装内容（v295.4.2）

- [x] 初期値を `DEFAULT_PEN_STYLE` に集約し、起動時の初期スタイルと初期化処理で同じ定義を共有。
- [x] ペン設定ダイアログの基本タブに「初期設定に戻す」ボタンを追加。
- [x] 初期化はダイアログ内draftだけに適用し、カスタムプリセット選択IDを解除。保存済みカスタムプリセット一覧と `penInputConfig` は変更しない。
- [x] 保存は初期値を永続化。キャンセルはダイアログ開始時のスタイル・プリセット選択を復元。
- [x] アプリbuild識別子をv295.4.2へ更新。
- [x] E2Eに初期値反映／未保存状態／キャンセル復元／保存確定／カスタムプリセット保持／外部入力設定保持を追加。
- [x] 圧縮回帰テストのbuild metadata期待値をv295.4.2へ更新。

### 検証状態（確認中）

- [ ] GitHub Actions run 48795287316 全工程成功。
- [ ] E2EのChromium／WebKit設定ダイアログ操作が成功。
- [ ] GitHub Pages公開結果。
- ストローク生成、筆圧補正、圧縮、Worker、SVG path生成ロジックは変更していない。


## 2026-12-12 — 端末別ズーム画質の調査・安定化（着手）

### 調査対象・コード上の所見

- 2Dズームは `applyCanvasTransform()` がHTML要素 `#artboard` 全体へ `translate(...) scale(zoom/100)` を適用している。子のSVGはベクターだが、祖先HTML要素のCSS transformによってブラウザーが合成レイヤーを拡大再利用する場合、再ラスタライズのタイミング・品質がブラウザー／GPU／端末に依存し、拡大中または表示後にぼやける要因となり得る。
- `#canvasArea` は `display:grid; place-items:center; overflow:hidden`。アートボード寸法は `sizeArtboard()` がSVG viewBoxから計算し、幅・高さをCSS指定している。したがって、倍率をCSS scaleで表す必要はなく、基準幅・高さへzoom倍率を掛けたレイアウト寸法で表示し、translateはパン専用にできる。
- SVGのviewBox・オブジェクト座標は変更せず、レイアウト寸法を変更する方式ならSVGのベクター性を維持し、ブラウザーに表示倍率での再描画を促せる。
- `devicePixelRatio` に応じた `penPreviewQualityScale`／Adaptive Pen Quality Controllerは、ライブペンストロークのOffscreenCanvasプレビューに対する処理品質制御。完成済みアートボード全体のズーム品質制御とは別で、最終SVGを意図的に低解像度化するものではない。
- ライブペンWorker previewは独立Canvasで、現在の表示矩形とDPRからbacking store寸法を求める。これは描画中の一時プレビューに限った経路として、2Dアートボードのズーム変更とは分離する。
- GitHub Actions run #193（48795287316）と#196（48795524411）は、Geometry Worker browser integration stepで失敗し後続をskip。v295.4.2では `penStyle` を `DEFAULT_PEN_STYLE` 展開へ変更したが、同テストの抽出fixtureは旧来の単独 `penStyle` 宣言しか含まず、DEFAULT_PEN_STYLE依存を注入していない。テストハーネスの依存欠落を修正し、画質変更と独立にCIを復旧する。

### 実装方針

- `sizeArtboard()` が計算した幅・高さを倍率前のbase寸法として保持し、`applyCanvasTransform()` がbase寸法×zoomを設定する。CSS transformはtranslateだけにする。
- ズームの基準点、パン、Fit／実寸切替、Canvas Settingsによる再サイズ、プロジェクト切替、全画面モードとの整合性を保つ。
- CSS width／height transitionによる追従遅れを評価し、拡大表示での再描画が遅延しない設定へ調整する。
- 2D描画SVGのviewBox・path data・historyを変更しない。画像要素は元画像の画素数を超えて拡大すればぼやけるため、ベクター拡大改善とラスター素材の限界を区別する。
- 表示品質テストは同じSVG fixtureを用い、倍率100／200／400／800%、DPR1／2／3、Chromium／WebKitを比較。テストで確認できるのはブラウザー描画経路であり、実機GPU・iPad Safariの最終合格は別にする。

### 着手時点

- [x] mainのPLAN／PROGRESS／PEN-QUALITY-PLANを確認。
- [x] ズームCSS transform、基準アートボードサイズ、SVG viewBox、DPR／プレビュー品質制御を追跡。
- [x] 失敗CIの最初の失敗stepを特定。抽出fixtureのDEFAULT_PEN_STYLE依存漏れを修正対象として確認。
- [ ] 寸法ベースのズームへ変更。
- [ ] ズーム／DPR回帰テストとGeometry Workerテストfixtureを修正。


### v295.4.3 — 実装内容

- [x] 2DアートボードのズームをCSS `scale(zoom)` から、ベース寸法×倍率でlayout width／heightを更新する方式へ変更。
- [x] 2DアートボードのCSS transformをパン用translateのみに変更。SVG viewBox、path data、座標、履歴は書き換えない。
- [x] Canvas Settingsの再サイズ時にbase width／heightを更新し、現在のzoomを再適用。
- [x] `SVGStudioCanvasViewport` にbase寸法設定・表示メトリクスを追加。
- [x] 全画面モードの2Dアートボードもlayout寸法でfitし、CSS scaleへ戻らないよう変更。3Dシーンのズーム処理は従来方式を維持。
- [x] Geometry Worker browser test harnessへ `DEFAULT_PEN_STYLE` の依存注入を追加。v295.4.2で見つかったテストfixture欠落を修正。
- [x] E2Eへ100／200／400／800%のlayout寸法、translation-only transform、viewBox維持テストを追加。Chromium DPR 1／3、WebKit tablet DPR 2で実行する。
- [x] build metadataとpreview test期待値をv295.4.3へ統一。

### 検証・制約

- [ ] v295.4.3 GitHub Actions一式の成功。
- [ ] ブラウザーE2Eでのズーム・DPR別テスト成功。
- [ ] GitHub Pages公開成功。
- [ ] 実端末（iPad／PC／Android等）・実GPUでの目視検証。
- HTML/CSS transformのコード上の原因候補を是正したが、特定端末でのぼやけ全てを同原因と断定しない。bitmap画像は元画像の画素数以上に拡大するとぼやける。
- 実ブラウザーE2EはChromium／WebKitのブラウザー経路・DPR条件を確認するもので、実機Safari／GPUの代替ではない。


### v295.4.3 検証の追加記録（2026-12-12）

- [x] GitHub Actions run #204（48935321439）全工程成功。Geometry Worker browser integration 14シナリオ（Chromium／WebKit）成功。Freehand UI E2E 23シナリオ成功。ペンログ計測、inline JS構文、圧縮、Worker lifecycle回帰テストも成功。
- [x] E2Eのズーム確認結果：Chromium DPR 1／3、WebKit tablet viewport DPR 2で、100／200／400／800%を検査。アートボード幅・高さが倍率に追従し、2D transformにscale成分がなく、SVG viewBoxは不変。全テスト成功。
- [x] 同E2E内でカスタムペン初期化（draft／キャンセル／保存／プリセット維持／外部入力維持）も成功。
- [ ] 追加検証run #210（48935598780）：内部SVG領域の倍率比を、固定2pxの外枠差と分離して検査中。前段run #209（48935441395）はテストが枠線差を誤って倍率差と扱ったためE2E step失敗。アプリ側のGeometry Worker 14シナリオは成功。
- [ ] GitHub Pagesの公開反映確認。
- [ ] 実iPad Safari／実GPU／PC／Android端末での目視確認。PlaywrightのDPR指定・WebKit tablet viewportは実機検証ではない。

