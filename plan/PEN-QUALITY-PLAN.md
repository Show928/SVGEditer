# ペン補正・線幅安定化・ズーム品質 改善仕様案

- 作成日: 2026-12-09
- 対象ビルド: v295.4.1（描画品質改善の基準実装はv295.4.0）
- 状態: **v295.4.0の描画第一段階を維持。v295.4.1でペンログ計測定義と回帰テストを追加。線幅時系列、倍率別・高解像度・DPR別・iPad実機検証は未完了。**
- 対象: ペン入力、ライブプレビュー、確定SVG、Undo/Redo、保存／再読込

## 1. 背景と解決したい問題

現在、ペン描画そのものは動作している一方、次の見た目の問題が報告されている。

1. ストローク中に線幅が細かく変動し、意図しない細い／太い部分が生じる。
2. ズームすると表示の輪郭が粗くなり、拡大表示の品質が低い。
3. 打点を減らしたいが、単純に点を削ると補正のなめらかさや筆圧による形状が崩れる懸念がある。

今回の目的は、補正を弱めて処理を軽くすることではない。**補正後の線のなめらかさを維持しながら、座標と線幅を同じ点単位で整理し、プレビューと確定線に共通の少ない打点を使うこと**である。

## v295.4.0 実装状況

- smoothPressureChannelを追加。PointerEventの時間差を使った一次平滑化と、急な筆圧変化への応答補正を行う。
- ブラシの左右輪郭境界をsmoothOutlineEdgeCommandsの二次曲線で接続。Worker／同期fallback／プレビューWorkerのすべてへ同じ関数を埋め込む。
- getStrokeCompressorPreviewPointsは未確定末尾も圧縮し、最終flushと同じcanonical pointsを返す。
- finishFreehandは圧縮後の共通点列を最終SVGへ採用。始点・終点の参照一致が確認できない場合はraw inputへfallbackする。
- SVGに入力点数・描画点数・点列sourceを属性保存。raw sample全配列を重複保存しない。
- このcommitのCI結果は未確認。既存320×180品質ゲートは過去の試験で通過済みだが、新しい変更を含む最終確認と高解像度条件の合格は別途確認する。

## 2. 基本方針

### 採用候補

- 入力座標、筆圧、線幅、傾き、twist、接線圧、時刻などを、点ごとに一体のデータとして扱う。
- まず座標と線幅の揺れを補正し、その後、形状と線幅の両方を評価して不要な点を間引く。
- 間引き後の共通点列を、ライブプレビューと最終SVG生成の両方へ渡す。
- 元の採用入力点はストローク操作中・finalization中に保持する。確定SVGには全配列を重複保存せず、入力点数と確定描画点数を属性記録する。必要に応じて別の診断fixtureで元配列を比較する。
- ズーム中に低解像度のプレビュー画像を単純拡大せず、現在の表示倍率とdevicePixelRatioに応じて再描画する。

### 避けること

- 一定間隔で機械的に点を削る。
- ストローク全体に一律の最大点数を設ける。
- 座標だけを間引き、線幅や筆圧の配列を別の基準で間引く。
- 筆圧を一律に平滑化して、意図した強弱や筆圧ピークを消す。
- プレビュー用に間引いた点列と確定SVG用の点列を、別々の条件で再計算する。
- ズーム時に古い低解像度Canvas画像を拡大表示し続ける。

## 3. データ構造案

点ごとに関連情報をまとめ、各チャンネルの対応関係を失わないようにする。

| 段階 | データ名（案） | 内容 | 用途 |
|---|---|---|---|
| 1 | inputSamples | 採用した入力サンプル。座標・筆圧・傾き・twist・接線圧・時刻など | 入力の基準データ、比較、診断 |
| 2 | correctedSamples | 補正済みの座標と、補正後の筆圧／線幅等を持つ点列 | 平滑化後の形状評価 |
| 3 | strokePoints | 形状誤差と線幅誤差を同時に評価して間引いた共通点列 | プレビューと最終SVGの共通入力 |

strokePointsの1点は、最低限次の情報を一緒に保持する。

- x、y
- pressure
- width（ブラシ形状に反映される実効線幅）
- tiltX、tiltY
- twist
- tangentialPressure
- timestampまたはストローク内の正規化位置
- 必要な場合は接線・速度などの派生値

重要なのは、x/y配列とwidth配列を独立して削減しないこと。**1つの点を保持するか削除するかを決め、その点に属する属性を同じ判断で保持する。**

既存のrawPointsは、現在の意味（採用した入力点）を急に変更しない。移行時にはinputSamples等へ役割を明確化し、最終線に使う共通点列strokePointsとは区別する。

## 4. 処理パイプライン案

1. **入力収集**  
   PointerEventおよびcoalesced samplesから、採用する入力点と属性を取得する。始点・終点の扱いは維持する。

2. **補正**  
   座標の微振動と線幅の細かな揺れを抑える。速度に応じて平滑化量を調整し、低速時の小さな揺れは抑え、高速時は追従遅延を抑える候補として、One Euro Filter等の適応型フィルターを比較する。採用アルゴリズムは実測後に決める。

3. **線幅の安定化**  
   生の筆圧と表示に使う実効線幅を分ける。小さな圧力ノイズを抑える一方、意図した筆圧変化・ピーク・テーパーは保持する。線幅だけを座標とは別のタイミングで再サンプリングしない。

4. **共通基準で間引き**  
   correctedSamplesからstrokePointsを作る。候補点の削除によって生じる中心線のずれと、線幅補間のずれを同時に評価する。どちらか一方でも許容誤差を超える場合は点を残す。

5. **プレビューと確定線の生成**  
   preview rendererとGeometry Worker／同期fallbackへ同じstrokePointsを渡す。描画器によるアンチエイリアス等の差はあり得るが、入力点列とブラシ属性は一致させる。

6. **保存・履歴**  
   Undo/Redo、保存／再読込後も確定形状を維持する。保存形式がstrokePointsを必要とする設計になる場合は、後方互換性とファイルサイズを先に検討する。SVG path自体に確定形状が十分に記録される場合、不要な重複データは保存しない。

## 5. 共通間引きの判定方法

### 5.1 評価する誤差

| 評価軸 | 判定内容 | 点を残す代表例 |
|---|---|---|
| 中心線 | 直線／曲線補間に対する位置のずれ | 強いカーブ、折れ、方向転換 |
| 線幅 | 前後点から補間した線幅と実測線幅との差 | 太さの山・谷、急な筆圧変化 |
| 筆圧 | 補間した筆圧プロファイルの差 | 意図的な筆圧ピーク、筆圧の段階変化 |
| 傾き・twist等 | ブラシ形状に影響する属性の差 | 楕円形状・方向性が変わる部分 |
| 時間・速度 | 入力速度や描画応答への影響 | 急加速・急減速、終端付近 |

誤差は平均化して相殺させず、各チャンネルの正規化誤差の最大値などを用いる。中心線は良好でも線幅が大きく変わる候補点は削除しない。

### 5.2 点を必ず保持する候補

- ストロークの始点と終点
- 曲率や方向が大きく変わる箇所
- 線幅・筆圧の局所的な山と谷
- ブラシ形状を変えるtilt／twist等の重要な変化点
- 対称描画・消しゴム分割など、形状処理の境界となる点
- ストリーミング処理の窓境界で、隣接窓との連続性を保証するために必要なアンカー

### 5.3 間引きの適応性

- 直線かつ線幅一定の区間では、点を大きく減らす。
- 曲率が大きい区間では、形状を守るため点を多く残す。
- 筆圧や線幅が変わる区間では、変化の位置と振幅を守る。
- 入力密度が高いだけを理由に点を削らず、視覚的・幾何的に冗長な点かで判定する。
- 固定点数上限は設けない。誤差条件を満たす範囲で削減する。

### 5.4 線幅の補間

保持点と保持点の間で線幅を補間する際は、中心線と同じストローク上のパラメータ（距離または曲線パラメータ）を使う。座標と太さが別の位置で補間される状態を作らない。

## 6. 線幅の細かな変動を抑える設計

1. 生筆圧、補正後筆圧、ブラシが実際に使う線幅を区別する。
2. センサーの微小ノイズに対しては適応的に平滑化する。
3. 筆圧変化のピークを過度に低くしない。立ち上がり・ピーク位置・戻りの遅れを測定する。
4. 最小幅・最大幅、筆圧カーブ、ブラシごとの幅寄与は既存仕様を維持する。
5. 座標フィルターと幅フィルターの遅延差によって、曲線上の太さの位置がずれないよう、ストローク位置に結び付けて補間する。
6. 筆圧一定のテストで線幅のばらつきを測定し、筆圧を意図的に変えたテストでは幅変化をどれだけ保持できたかを別々に評価する。

平滑化の強さは全ブラシ共通の固定値にせず、ブラシ特性や入力速度を考慮して検証する。ただし、ブラシごとの動作差を増やしすぎないようにする。

## 7. ズーム時の画質改善

### 7.1 原則

- 確定した線はベクター形状を維持し、拡大時に低解像度の確定画像へ置き換えない。
- プレビュー用Canvasは現在のviewportサイズとdevicePixelRatioを考慮して描画バッファを確保する。
- ズームやパンで表示変換が変わったら、古いラスタプレビューを単純拡大せず、現在の表示変換で再描画する。
- ドキュメント座標と画面座標の変換を明確にし、線幅・許容誤差・アンチエイリアスの基準を混同しない。
- 全キャンバスを過剰に高解像度化してメモリを増やすのではなく、可視領域・タイル単位の再描画も候補にする。

### 7.2 ズームと間引き誤差

間引きの位置誤差は画面上のピクセルを基準に管理する。ズーム倍率が高いほど、ドキュメント座標上で許容される誤差を小さくする。これにより、低倍率では不要な点を減らし、高倍率では細部を保持できる。

一方、devicePixelRatioはラスタ描画の実画素密度に反映する。ズーム倍率とdevicePixelRatioを同一の値として扱わず、次の2点を分けて測る。

- 幾何精度：画面上で中心線・線幅がどれだけずれるか
- ラスタ品質：Canvasの実画素密度と輪郭のアンチエイリアスが十分か

### 7.3 原因の切り分け

現在の画質低下が、プレビューCanvasの解像度不足、ズーム時のキャッシュ再利用、表示座標変換、確定SVGの生成、ブラシ輪郭生成のどこに起因するかは、コード調査と同じストロークの比較で特定する。原因を確認する前にCanvasの解像度だけを上げない。

## 8. テスト計画

### 8.1 入力fixture

| Fixture | 確認目的 |
|---|---|
| 長い直線・一定筆圧 | 冗長点の削減、線幅の安定 |
| 滑らかなBezier曲線 | 補正のなめらかさ |
| 小さな手振れを含む直線 | ノイズ抑制 |
| 鋭い角・S字・円弧 | 形状と曲率の保持 |
| 一定筆圧 | 線幅の不要な揺れ |
| ゆっくりした筆圧グラデーション | 幅変化の追従 |
| 短い筆圧ピーク・谷 | 重要な幅変化の保持 |
| 低速／高速の同一形状 | フィルター遅延と点数の差 |
| tilt／twist変化 | ブラシ形状の保持 |
| 始筆・終筆テーパー | 始点・終点の幅の保持 |
| 長時間・高密度入力 | メモリ、入力欠落、終端ずれ |
| 対称描画・消しゴム | 派生パスと分割後の形状整合 |

### 8.2 解像度・表示条件

- raster test canvas: 既存320×180に加え、640×360、1280×720
- zoom: 100%、200%、400%、800%を候補に比較
- devicePixelRatio: 1、2、3相当
- browser: Chromium、WebKit
- 描画状態: 入力中プレビュー、pointerup直後、確定後、保存／再読込後

実機iPad SafariとApple Pencilの検証はブラウザE2Eとは分けて実施する。

### 8.3 計測指標

- 点数：inputSamples、correctedSamples、strokePointsの各点数と削減率
- 中心線：alpha-mask IoU、輪郭差、対称Chamfer距離
- 色・ラスタ：visible-pixel RGB MAE、RGB mismatch
- 線幅：定幅区間の変動、意図した幅ピークの振幅・位置・遅延
- 応答：入力からプレビュー反映までの遅延、pointerupから確定までの時間
- 安定性：最大メモリ、長時間入力中の欠落、Worker pending、Undo/Redo・保存復元後の一致

既存のP2 CI品質ゲート（IoU、alpha mismatch、RGB MAE、輪郭距離等）は維持したうえで、線幅の独立指標と倍率別比較を追加する。線幅の数値閾値は、現行実装のベースラインを計測してから設定する。今回の仕様案だけを根拠に、未検証の合格数値は作らない。

## 9. 合格条件

- preview rendererとGeometry Worker／同期fallbackが同じstrokePointsを受け取る。
- 最終SVGの形状とプレビューの形状が、既存品質ゲートを満たす。
- 一定筆圧fixtureで線幅の不要な変動が現行比で減る。
- 意図的な筆圧変化・ピーク・テーパーの位置と大きさが許容範囲内で保持される。
- 滑らかな直線・曲線で点数を減らしつつ、角・曲率・線幅の重要点は保持される。
- 100〜800%の各倍率でプレビューの拡大ぼけ・輪郭劣化が発生しない。確定ベクター線も滑らかに拡大される。
- Undo/Redo、対称描画、消しゴム分割、保存／再読込で形状と線幅が維持される。
- 高密度・長時間入力でも点欠落、極端な遅延、メモリの異常増加がない。
- Chromium／WebKitのCIだけで実機合格と扱わず、iPad実機の結果を別に記録する。

## 10. 実装手順

### Phase 0 — 現状のデータフロー調査

- 入力収集、rawPoints、プレビュー圧縮、ブラシ幅算出、Geometry Worker、SVG確定の接続を図示する。
- 同じテストストロークを入力し、プレビューと確定線で点列・幅配列・ラスタ結果を比較する。
- ズーム時にどのラスタ／SVGが再利用され、どのタイミングで再描画されるかを特定する。
- 変更前の点数、幅変動、倍率別画質をベースラインとして記録する。

### Phase 1 — 共通データモデル

- inputSamples、correctedSamples、strokePointsの役割を分離する。
- 点単位で座標とブラシ属性を保持する型・純粋関数を導入する。
- 既存描画経路をすぐに置き換えず、同一入力から新旧結果を並行生成して比較する。

### Phase 2 — 補正と共通間引き

- 適応型座標フィルターと線幅安定化を比較・選定する。
- 中心線・線幅・ブラシ属性の多チャンネル誤差でstrokePointsを決める。
- プレビューと確定線が同じ点列を消費するよう接続する。
- Worker失敗時も同一strokePointsが同期fallbackへ渡ることを確認する。

### Phase 3 — ズーム描画

- Canvas backing store、devicePixelRatio、viewport transform、ズーム変更時の再描画を監査・修正する。
- 必要なら可視領域／タイル単位で描画する。
- 高倍率でプレビューと確定SVGの見た目を比較する。

### Phase 4 — 保存・回帰・段階適用

- 保存／再読込、Undo/Redo、対称描画、消しゴム分割を確認する。
- 既存ブラシプリセットとCIの合成fixtureをすべて回帰させる。
- 問題があれば旧処理へ戻せるよう、比較可能な段階導入とする。
- CIと実機の結果を記録してから標準処理へ切り替える。

## 11. 既存設計との整合・注意点

v295.3.2時点では、品質圧縮はライブプレビュー専用で、最終SVGは圧縮前の採用入力点rawPointsから生成していた。これは当時の確定形状情報を失わないためのルールである。

v295.4.0ではこの経路を一段進め、rawPointsを操作中の基準データとして保持したうえで、compressorをflushした共通点列をプレビュー末尾と最終SVG生成に使用する。始点・終点の整合性を確認できない場合はrawPointsへfallbackする。SVGには入力点数・描画点数・点列sourceを記録し、全raw配列は重複保存しない。

したがって、現在の実装ルールは「rawPointsを保持しながら、品質条件を満たしたflush済み圧縮点列で確定する」である。v295.3.2のrawPoints直接確定ルールを現行仕様として参照しないこと。新たな共通strokePointsモデルや追加圧縮を導入する際は、新旧点列比較、端点保護、線幅・ブラシ属性の品質ゲート、Worker／同期fallback一致、保存互換性を確認して段階導入する。

v295.4.0のCI fixtureにおける点数削減率や320×180品質値は、今回の実入力ペンログの線幅品質を証明するものではない。実入力ログには座標・パス・SVG本文・デバイス識別子・per-sample pressure系列が含まれないため、線幅揺れやズーム劣化の直接原因は別途計測する。

## 12. 2026-12-09 実入力ペンログ分析

### ログの概要

| 項目 | 値 |
|---|---:|
| Schema / version | svgstudio-pen-log v2 |
| Build | v295.4.0 |
| Entry数 | 125（session 1＋stroke 124） |
| droppedEntries | 0 |
| 最終strokeのelapsedMs | 140,588ms |
| Penストローク | 38 |
| Touchストローク | 86 |

ログのprivacy設定ではcoordinates、paths、svgContent、projectNames、fileNames、pointerIds、deviceIdentifiersが無効。記録にはsessionとstroke以外のruntime entryがない。

### 入力別集計

| 指標 | pen | touch |
|---|---:|---:|
| Stroke数 | 38 | 86 |
| terminal up | 38 | 74 |
| terminal cancel | 0 | 12 |
| eventCount合計 | 4,456 | 1,469 |
| sampleCount合計 | 18,658 | 2,428 |
| coalescedSampleCount | 14,202 | 959 |
| coalesced比率 | 76.12% | 39.50% |
| sampleRate中央値（ログ値） | 511.265/s | 91.96/s |
| sampleCount中央値／stroke | 85 | 17 |
| duration中央値 | 150.5ms | 233.5ms |

### Penの属性

- pressureは18,658サンプル中18,586サンプルが非ゼロ（99.61%）。strokeごとのpressure.maxの最大値は1.0、strokeごとのpressure.mean中央値は0.117。
- tiltは38 strokeすべてでobserved。
- twistは38 strokeすべてでno-nonzero-signal。今回の記録で非ゼロ値が観測されなかったという意味であり、デバイス非対応の証拠ではない。
- penのterminal cancelは0件。touchのcancelは12／86件（13.95%）で、すべてtouch入力。
- touchのストローク時間区間が重なる組は28組。pointerIdが記録されていないため、同時ポインターの実体や操作意図は確定できない。

### 長時間・高密度ストローク

| Stroke | Duration | Samples | Events | Log sampleRate |
|---|---:|---:|---:|---:|
| 92 | 10,533ms | 5,062 | 1,244 | 480.58/s |
| 81 | 8,034ms | 3,734 | 927 | 464.77/s |
| 85 | 5,291ms | 2,528 | 631 | 477.79/s |

上位3本のsampleCount合計は11,324で、pen全18,658サンプルの約60.7%。長時間fixtureでは短い線だけでなく、このような高密度ストロークを含める。

### 解釈と計測上の制約

1. pen入力点は十分に多く、sampleCountの76.12%がcoalesced samples。描画経路が通常イベントだけでなくcoalesced samplesを統合しているか、実際の採用点数と比較する。
2. pressureはほぼすべて非ゼロだが、ログはstroke単位の集計値のみ。時系列がないため、細かな線幅変動の原因が入力ノイズ、平滑化、pressure-to-width変換、輪郭生成のどこにあるかは判断できない。
3. 最長stroke 92では旧sampleRate 480.58/s、interSampleGapMs.mean 4.17ms・count 4,440。コード調査で、sampleRateは採用sampleCountをpointerdown〜終了handler間のperformance.now() durationで割った処理スループット、gap countは同一時計ソースで0〜10,000ms未満の隣接区間だけと確認した。負の差・10,000ms以上・時計ソース切替は除外される。個々の時刻を保存していない旧ログだけでは除外理由別の内訳は復元できない。いずれも物理デバイスのサンプリングHzではない。
4. runtime entryがないため、Profiler、frame time、Worker処理時間、メモリ、preview遅延は評価できない。
5. zoom、DPR、Canvas backing-store寸法、最終SVG輪郭、座標・パスがないため、ズーム時の画質低下原因は特定できない。
6. deviceIdentifiersが無効のため、pointerType=penは確認できるが、Apple PencilやiPadの機種・OSをこのログ単独で証明できない。

### このログから導く次の作業

- sampleRate／interSampleGapMs／eventCount／sampleCount／coalescedSampleCountの算出箇所と対象母集団を確認し、定義を文書化する。
- 同一fixtureでraw／corrected／compressedの点数、pressure profile、実効線幅profile、プレビュー反映遅延を比較する。
- 一定筆圧と意図的な筆圧変化を分離したfixtureで、線幅変動量・ピーク保持・追従遅延を計測する。
- 640×360／1280×720、zoom 100／200／400／800%、DPR 1／2／3でCanvas／SVG／cache経路を切り分ける。
- 実入力ログは診断の補助資料として扱い、機種・OS・ブラウザが別途確認できない場合はiPad／Apple Pencil実機検証完了とはしない。

今回のログ分析は入力経路の観測であり、描画品質の合格判定ではない。

## 13. 作業チェックリスト

- [x] 入力から確定SVGまでのデータフローをコード上で特定し、v295.4.0でpreview点列と確定点列をflush済み共通圧縮点列へ統一した。
- [ ] 線幅の細かな変動を再現するfixtureと、per-sample pressure／実効線幅の実入力ベースラインを作る。
- [x] 2026-12-09実入力ログのstroke数・sample数・coalesced比率・pressure／tilt要約を集計し、制約と未確認事項を記録する。
- [x] sampleRateとinterSampleGapMsの算出式・対象サンプル母集団をコードで確認し、診断仕様へ明記する（v295.4.1で追加フィールドも実装）。
- [ ] 座標・パスを既定では保存せずに、pressure／実効線幅時系列・点数・処理時間を比較できる診断を追加する。
- [ ] ズーム時の画質低下箇所をCanvas／SVG／キャッシュに分けて特定する。
- [ ] inputSamples／correctedSamples／strokePointsのデータモデルを設計する。
- [ ] 座標・線幅・ブラシ属性を共通判定で間引く純粋関数を実装する。
- [ ] 一定筆圧の線幅安定性と、筆圧ピーク保持のテストを追加する。
- [ ] プレビューと最終SVGで共通strokePointsを使う。
- [ ] 640×360／1280×720、100〜800% zoom、DPR 1〜3を比較する。
- [ ] 対称描画・消しゴム・Undo/Redo・保存／再読込を回帰する。
- [ ] CI品質ゲートとiPad実機結果を記録する。


## v295.4.0 実装チェック

- [x] rawPointsとpreview compressorの不一致を確認。
- [x] 時間依存pressure smoothingを実装。
- [x] ブラシ輪郭のquadratic smoothingを実装し、両Worker sourceへ登録。
- [x] preview pending tailをfinal flushと同じcompressorで簡略化。
- [x] final SVGへcanonical compressed pointsを採用し、端点不一致時はraw fallback。
- [x] input/render point countsとsourceをSVG metadataへ追加。
- [x] 単体テストとE2Eに圧縮点数・source metadataの検査を追加。
- [x] GitHub Actions CI全工程成功（run 48228057643）。
- [ ] 640×360／1280×720、倍率100〜800%、DPR 1〜3で再計測。
- [ ] iPad Safari・Apple Pencilで実線幅と拡大輪郭を確認。


## 14. 2026-12-11 — v295.4.1 ペンログ計測の定義

### 採用サンプル数とイベント数

- `eventCount` はpointer event handlerの処理数。
- `sampleCount` はイベントごとに採用したサンプル配列の要素数合計。coalesced APIから空配列が返る／APIがない場合はイベント本体を1点として採用する。
- `MAX_SAMPLES_PER_EVENT=512` を維持し、超過時は末尾512点を採用。除外したサンプルは `truncatedSampleCount` に計上する。
- 互換性のため従来の `coalescedSampleCount` は採用配列の先頭1件以外の合計として維持。上限で除外した件数を加えた観測総数は `reportedCoalescedSampleCount` に出す。

### スループットと時間差

- `sampleRate` は従来互換フィールド。式は `sampleCount / (durationMs / 1000)`。
- `durationMs` はpointerdown handlerで記録を開始してから、pointerup／cancel／lost-capture／interrupted等の終了handlerで確定するまでの `performance.now()` 経過時間。
- `sampleThroughputHz` は同じ式の明示名。`sampleRateBasis='accepted-samples-per-handler-duration'` を併記する。どちらも物理ペンセンサーのsampling frequencyを意味しない。
- `interSampleGapMs` は隣接する採用サンプルで時計ソースが同一、かつ `0 <= gap < 10000ms` の差だけを集計する。0msの差も有効値として含む。
- Event.timeStampが有限値でないサンプルはperformance.now()へfallbackする。異なる時計ソース間は差を計算せず、除外数を記録する。

### 追加フィールド

| フィールド | 意味 |
|---|---|
| `metricsVersion` | 計測フィールド定義の版（1）。schemaVersion 2と従来フィールドは維持。 |
| `sampleThroughputHz` | legacy `sampleRate` と同値。handler durationに対する採用サンプル処理スループット。 |
| `sampleRateBasis` | 上記の算出基準を示す固定文字列。 |
| `reportedCoalescedSampleCount` | 採用coalesced extras＋512件capで切り捨てた件数。 |
| `truncatedSampleCount` | 1イベントあたり512件capで採用対象外となったサンプル数。 |
| `sampleTiming.expectedIntervals` | `max(0, sampleCount - 1)`。 |
| `sampleTiming.measuredIntervals` | `interSampleGapMs.count` と同じ有効区間数。 |
| `sampleTiming.excludedIntervals` | 負値・10,000ms以上・時計ソース切替で除外した区間数。 |
| `sampleTiming.excludedNegativeIntervals` | 時刻が逆行した隣接区間数。 |
| `sampleTiming.excludedLongIntervals` | 10,000ms以上の隣接区間数。 |
| `sampleTiming.excludedClockSourceTransitions` | Event.timeStampとperformance.now()の切替境界数。 |
| `sampleTiming.eventTimestampSamples` | 有限のEvent.timeStampを持つ採用サンプル数。 |
| `sampleTiming.performanceFallbackSamples` | performance.now()を使った採用サンプル数。 |
| `sampleTiming.eventTimestampRangeMs` | 有限Event.timeStampの最大−最小。個別時刻は保存しない。 |
| `sampleTiming.truncatedSampleCount` | 上限で除外した件数（top-levelとの重複表示）。 |

`expectedIntervals = measuredIntervals + excludedIntervals` を回帰テストで検証する。座標・パス・SVG本文・pointerId・device識別子は引き続き記録しない。診断はstroke単位の集約値であり、per-sample pressure／実効線幅／preview lagの時系列計測は次段階に残る。


## 15. 2026-12-12 — 端末別ズーム画質のコード修正

- 従来の2DズームはHTML `#artboard` 全体にCSS `scale()` を適用していた。ブラウザー／GPUが合成レイヤーを低解像度で保持・再利用する経路が、端末差のあるぼやけの有力候補。
- v295.4.3では `sizeArtboard()` が計算した倍率前寸法をdatasetへ保持し、zoom倍率を掛けた実layout width／heightを設定する。CSS transformはtranslateによるパンだけに変更。
- SVGのviewBox・パス座標・ストロークgeometryは変更しない。高倍率でのSVG再描画をブラウザーのレイアウト／ペイント経路へ委ねる。
- Canvas Settingsによる再サイズとFullscreen fitもbase sizeを同期させ、2D artboardへscale transformを再適用しないようにした。3D sceneの変換は対象外。
- ライブペンWorkerのOffscreenCanvasは別経路。既存のDPR backing-store設定とadaptive qualityは変更していない。
- 新しいE2Eは100／200／400／800%、Chromium DPR1／3、WebKit DPR2でlayout寸法・translation-only transform・viewBox保持を確認する。実機GPU・iPad Safariの合格判定は別途実施する。
- ラスター画像の拡大は元画像の画素数に依存し、この変更で元解像度以上の情報は生成できない。
