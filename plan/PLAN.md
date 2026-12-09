# SVG Studio 現行実装計画

- 最終更新: 2026-12-09
- 対象リポジトリ: `Show928/SVGEditer`
- 現行ビルド: `v295.4.0`
- 正本: リポジトリ直下の `index.html`
- バージョン保存先: `versions/vX.Y.Z/`
- 運用: `main` へ直接反映。機能開発ブランチは作成しない。

> このファイルを現行の作業計画の唯一の入口とする。過去版の計画・実装記録は各バージョンフォルダに保存し、現在の未完了項目はここで管理する。

## 1. 現在地

v295.4.0 は、品質基準型の多チャンネル圧縮に時間依存pressure smoothingと可変幅輪郭の二次曲線化を加え、プレビュー末尾と最終flushの点列を一致させた。確定SVGも圧縮後の共通点列を使用し、入力点数・描画点数・点列sourceを記録する。CI全工程とPages公開は成功済み。2026-12-09の実入力ペンログ（pen 38 stroke／18,658 samples、coalesced比率76.12%）を分析したが、per-sample pressure／線幅時系列とズーム情報がないため、線幅揺れ・画質低下の原因は未確定。高解像度・ズーム倍率・DPR別・iPad実機検証は未完了。

| 領域 | 現在の実装状況 | 残作業 |
|---|---|---|
| 入力サンプル | coalesced sample と PointerEvent終端サンプルを収集 | iPad実機で cancel / lost-capture / touch干渉を確認 |
| プレビュー | OffscreenCanvas Worker とSVG fallbackを用意 | iPad実機で遅延・長時間負荷を測定 |
| 品質圧縮 | 多チャンネル誤差、48点逐次窓、固定点数上限なし。10プリセット×7 fixture×3試行／browserのRGBA・alpha-mask・対称Chamfer比較をCI化し、品質閾値をChromium／WebKitで通過 | 高解像度・DPR違い、ズーム100〜800%、実入力密度・長時間負荷、実機表示の比較 |
| ペン補正・線幅・ズーム | v295.4.0で時間依存pressure smoothing、可変幅輪郭の二次曲線化、プレビュー末尾と最終flushの共通圧縮、確定SVGへの共通点列採用を実装。CI／Pages成功。実入力ログを集計済み | sampleRate等の計測定義、per-sample pressure／線幅profile、640×360／1280×720、倍率100〜800%、DPR 1〜3、iPad実機比較 |
| 最終SVG | 圧縮後の共通点列から生成。元入力点数・描画点数・sourceを属性記録。端点不一致時はraw inputへfallback。Chromium／WebKit path parity、Undo／Redo、対称、消しゴム分割をUI E2Eで確認 | 長い実入力・保存／再読込後の形状と線幅、既存プロジェクト互換性の追加確認 |
| Worker確定処理 | 本番Geometry Workerのerror / messageerror / timeout / lifecycle fallbackを実装。Chromium／WebKitの実Worker試験と実アプリUI E2EをCI追加 | 自然発火イベント・実iPad Safariを確認 |
| キャンセル | 状態遷移と共通cleanupを実装、CI回帰テスト成功 | iPad実機でPointer Capture・cancel順序を確認 |
| 診断 | opt-in Profilerと座標を含めないペンログを実装 | iPadで採取し実測値を記録 |
| 公開 | `main/index.html` を公開対象として管理 | GitHub Pagesの公開設定・公開URLを確認 |

## 2. 絶対に維持する設計ルール

1. 入力間隔の判定は圧縮後の最後の保持点ではなく、最後に採用した入力点を基準にする。
2. 採用入力点は `rawPoints` に保持する。採用しなかった全ハードウェアサンプルまで無条件に保存する意味ではない。
3. v295.4.0以降は、プレビューと確定SVGに同じflush済み圧縮点列を使用する。共通圧縮が例外・端点不一致等で安全確認できない場合は、保持している `rawPoints` へfallbackする。
4. `rawPoints` は採用入力の基準データとしてストローク処理中に保持し、確定SVGのgeometryは共通圧縮点列から `symmetryPointSets()`、geometry Worker、または同じ点列を使うmain-thread fallbackへ渡して生成する。SVGには入力点数・描画点数・sourceを記録し、全raw配列は重複保存しない。
5. Worker停止・非対応・異常時も、採用入力点を失わずに同期fallbackへ移行する。
6. 筆圧・速度・傾き・twist・接線圧の入力値や既存のブラシ形状ロジックを、性能目的だけで無断簡略化しない。
7. バージョンの保存スナップショットは作成後に上書きしない。修正はルートの `index.html` に反映し、次版フォルダへ保存する。

## 3. 優先作業

### P0 — ペンのキャンセル処理を一元化

**状態: コード実装済み・Chromium合成UI E2E成功・実機検証待ち**

**現状と変更内容**

- `transitionFreehandLifecycle()` を追加し、`active → finalizing → completed/failed` または `active → cancelled` の一方向遷移にした。
- `onPointerCancel()` のfreehand分岐は、`cancelFreehand()` に委譲する。blur／visibilitychangeも同じPointer Cancel経路を通る。
- `onPointerCaptureLost()` は対象Pointer IDが操作を所有している場合だけキャンセルする。
- 共通cleanupは状態遷移を先に確保し、draftとpointer operationを解除してからPointer Captureを解放する。lostpointercaptureの再入を無害化する。
- cleanupではProfiler終了、preview rAF停止、Worker／SVG preview消去、draft破棄、履歴rollback、Capture解放、FramePriority終了を行う。
- pointerupの最終サンプル採取・確定準備で例外が発生した場合も、共通cleanupまたは失敗終了経路へ移行する。
- 非同期確定中は状態が `finalizing` となるため、後着のcancelが確定処理を二重実行しない。

**コード実装タスク**

- [x] freehandの終了状態を明示し、同じ状態から二度終端遷移できないようにする。
- [x] `pointercancel`、`lostpointercapture`、`blur`、`visibilitychange` を共通cleanupへ接続する。
- [x] cleanupを冪等化し、Pointer Capture解放前に操作所有権を解除する。
- [x] 最終サンプル／確定準備の例外経路を追加する。
- [x] 状態遷移・二重終了拒否・pointercancel委譲・lost-capture所有権ガードをNode.js回帰テストに追加する。
- [x] Playwright Chromium実アプリUIで実際のmouse pointerをCaptureした状態から、合成 `pointercancel` と合成 `lostpointercapture` 単独の2経路を確認。pointercancel直後のlostpointercapture重複も発火させ、draft破棄、確定パス0、Geometry Worker要求0、preview pending／表示残留0、Pointer Capture解放、Profiler／FramePriority interaction終了、履歴整合を確認。
- [x] 両キャンセル経路の直後に新規ストロークを確定し、Geometry Worker使用とUndo／Redo復旧を確認する。

**実機での残り確認**

- [ ] iPadでpointercancel後のlostpointercaptureが連続しても二重終了しないこと。
- [ ] Capture解放時のlostpointercapture再入、blur、画面非表示を実機で確認する。
- [ ] キャンセル直後に新しいストロークを開始でき、preview／Profiler／FramePriorityが残留しないこと。
- [ ] pointerup後の非同期finalization中にタッチや画面切替が発生しても、確定結果・履歴が壊れないこと。

**判定:** コード構造・Node.js回帰テスト・Chromium実アプリUIの合成pointercancel／lostpointercapture E2Eは通過。イベントハンドラーへの合成dispatchとブラウザの実pointer capture状態は検証したが、ブラウザが自然発火するイベント順序、iPad Safari／Apple Pencil、タッチ干渉は未実施。P0全体を実機合格とは扱わない。

### P1 — geometry Workerの異常系・ライフサイクル検証

**実装済みの保護**

- 本番Geometry Workerの `error` / `messageerror` / 12秒timeout処理、Worker世代ガード、pending要求のfallback解決。
- `visibilitychange`、`freeze`、`resume`、`pagehide`、`pageshow` の状態管理。
- 診断Workerでは `message` / `messageerror` / timeout / close / postMessage例外が共通settlement関数を使い、pending要求を一度だけ解決する。
- 診断Workerの共通settlement、二重応答拒否、messageerror一括rejectをNode.js回帰テストで確認。

**追加検証**

- [x] CIのfake Worker harnessで本番Geometry Worker factoryの正常応答、error、messageerror、12秒timeout、postMessage例外、不正payload、constructor失敗、backoff後の再生成、旧世代応答の拒否を検査する。
- [x] 同じ入力点配列を同期fallbackへ渡し、点数・座標を保持することを検査する。
- [x] Playwright実アプリUI E2Eで新規2Dプロジェクト作成→鉛筆ツール→ブラウザPointerEvent描画→本番Geometry Worker／同期fallback→SVG commit→Undo／Redoを確認（Chromium 5ケース、WebKit 1ケース）。
- [x] Worker確定中の保存待ち（遅延応答→timeout fallback→save完了）と、保存後の2プロジェクト切替・SVGパス分離をChromiumで確認。
- [ ] ブラウザが自然発火するWorker error／messageerrorとタブfreeze／resumeイベントを、実アプリUI上で確認する。
- [x] Playwrightで実アプリの「Worker復旧・ページライフサイクル診断」UIを操作し、13結果行を取得。独立Blob Workerのecho、並列24要求、遅延応答、Worker error、再生成、timeout、close、保留要求解放、8回の再生成、Production Workerの復旧ポリシーを確認（診断全体は実機・長時間試験の警告を含むpartial。失敗項目なし）。
- [x] Playwright実アプリUI E2EでWorkerのerror／messageerrorイベントをWorkerのEventTargetへdispatchし、fallback確定後の別ストロークで新しいGeometry Workerが再生成されることをChromiumで確認する。
- [x] error／messageerror／timeout／postMessage例外の後に新規ストロークを確定し、終了済み旧Workerへ遅延messageイベントをdispatchしても現行SVGへ混入しないことを確認する。
- [x] documentのfreeze／resumeイベントをdispatchし、Lifecycle handlerによるGeometry Worker終了・resume解除・Worker再生成後の再描画をPlaywrightで確認する。
- [x] Playwrightで固定の合成入力点4点・同一GPenスタイルを用い、本番Geometry Workerと同期fallbackの最終path文字列が完全一致することを実アプリAPIで比較。Worker error注入時のfallback、Worker再生成後の再一致も確認し、pending要求は0。実ストロークの採用rawPointsは既存UI E2Eでfallbackへ維持されることを確認済み。
- [x] Worker確定中の保存要求がfinalizationを待ち、保存後のプロジェクト切替で元プロジェクトのパスを保持し、別プロジェクトへ混入しないことをPlaywrightで検証する。

**境界:** Worker fixture試験では本番factory・幾何関数を実ブラウザWorker上で実行。UI E2Eでは実アプリのプロジェクト作成モーダル、鉛筆ツール、ブラウザポインター描画、最終SVG commit、Undo／Redo、保存待ち、プロジェクト切替後のSVG分離、障害後のWorker再生成と再描画、旧Workerメッセージ遮断、freeze／resume後の再描画、オンスクリーンWorker診断UI、安定性回帰UI、本番Worker／同期fallbackの完全一致を検証した。追加の全プリセット監査では標準7種＋CI用カスタム3種を対象に、3入力fixture×10プリセットをChromiumとWebKitでパス文字列比較し、ChromiumではWorker error後のfallback30組・再生成後のWorker30組も確認した。さらに本番preview Worker sourceとstreaming compressorを使用し、128 raw points／プリセットで10プリセット×3 trialsのOffscreenCanvasプレビューとrawPoints SVGを320×180上で描画、全57,600 alpha画素（threshold 16）を比較した。プリセット別IoU中央値の最小はChromium 0.99／WebKit 0.95、プリセット別P95不一致率の最大は0.03%／0.19%、プレビュー点数削減率中央値は9.923%。これはテストキャンバス全体のalpha-only差であり、RGB色差・高解像度倍率・GPU scanout・画面表示完了を測定したものではない。error／messageerrorとfreeze／resumeはテストからEventTarget／documentへdispatchした合成イベントであり、ブラウザが自然発火したものではない。timeout／postMessage例外もテスト用に注入している。入力はbrowser-generated mouse PointerEventsでありApple Pencil／実スタイラスではない。WebKitもLinux上のiPadサイズ・タッチ設定で、実iPad Safariではない。自然発火イベント、実際のタブfreeze／resume統合、実機iPad検証は未完了。

### P1 — ペン補正・線幅安定化・ズーム品質

**状態: v295.4.0第一段階実装・CI全工程成功・Pages公開成功。実入力ログ分析済み。計測定義の確認、線幅時系列、高解像度／倍率／DPR・実機検証は未完了**

**2026-12-09 実入力ログから確認したこと**

- 124 strokes（pen 38、touch 86）、droppedEntries 0。penは38件すべてterminal=up、touchは74 up／12 cancel。
- penは18,658 samples／4,456 Pointer events。coalesced samplesは14,202点で、sampleCountの76.12%。penのsampleRate中央値（ログ記録値）は511.265/s、sampleCount中央値は85点／stroke。
- pen pressureは18,658 samples中18,586がnon-zero（99.61%）。tiltは38件すべてobserved。twistは全件no-nonzero-signal。
- 長い3ストローク（92／81／85）がpen sampleCountの約60.7%を占める。
- touchの12 cancelはすべてtouch入力。pen cancelは0件。touch時間区間の重なり28組はpointerId非記録のため同時操作とは断定しない。
- ログにruntime entry、per-sample timestamp／pressure系列、座標、パス、SVG、zoom、DPR、Canvas寸法はない。線幅の原因・ズーム画質の原因・機種を特定する材料は不足。

**計測上の注意**

- 最長stroke 92のsampleRateは480.58/s、interSampleGapMs.meanは4.17ms・count 4,440。sampleCount 5,062とgap countが一致しない。定義・対象母集団をコードで確認するまで、これらを物理デバイスのサンプリングHzとして扱わない。
- このログは入力取得の診断であり、線幅の安定性やズーム品質の合格試験ではない。
- 詳細集計・制約・次の診断設計は [PEN-QUALITY-PLAN.md](PEN-QUALITY-PLAN.md) と [PROGRESS.md](PROGRESS.md) に記録した。




**v295.4.0 第一段階のコード変更**

- [x] 入力点から確定SVGまでの現行経路を追跡し、プレビュー圧縮点列と確定rawPointsが異なることを確認。
- [x] 時間間隔に応じた筆圧平滑化を追加。小さな変動は抑え、大きな圧力変化は追従する。
- [x] 可変幅ブラシ輪郭の左右境界を、端点を保つ二次曲線で連結。
- [x] プレビュー中の未確定末尾ブロックも確定時と同じ圧縮関数で簡略化。
- [x] finalizationでは圧縮器をflushし、端点一致を確認してから共通点列を確定SVGへ使用。安全条件に合わない場合は入力点へfallback。
- [x] SVG metadataに入力点数・描画点数・点列sourceを記録。raw sample全配列はSVGへ複製しない。
- [x] CI全工程成功：Chromium／WebKit Geometry Worker統合14 scenarios、freehand UI E2E 18 scenarios、inline JS 41ブロック、圧縮30 checks、Worker lifecycle 55 assertions／8 scenarios。Pages build/deployも成功。
- [ ] 640×360／1280×720、倍率100〜800%、DPR 1〜3の追加計測。iPad Safari／Apple Pencilの実機検証。


**確認済みの第一段階結果**

- 圧縮単体テスト: 直線9,000点→2点、曲線121点→41点（最大誤差0.1252 CSS px）、高詳細fixture 3,000点→3,000点保持、逐次入力9,000点→189点。
- 実アプリE2E: Chromium／WebKitで確定strokeに `quality-compressed` sourceと点数metadataを確認。短い描画試験では13入力点／13描画点で、品質条件を満たす点は保持される。
- 10プリセットの320×180合成比較はChromium／WebKitの品質ゲートを通過。高解像度・倍率・DPR・実機の品質証明ではない。

**解決したい問題**

- 描画自体は動作しているが、ストローク内で線幅が細かく変動する。
- ズーム時のプレビュー品質が低い。
- 補正のなめらかさを維持しながら、不要な打点をさらに減らしたい。

**設計方針**

- 入力点・補正済み点・描画に使う共通点列を分離する。
- 座標、筆圧、実効線幅、tilt、twist、接線圧、時刻を点単位で保持する。
- 補正後に、中心線誤差と線幅／ブラシ属性誤差を同時に評価して間引く。
- v295.4.0では操作中のrawPointsを保ち、確定時にflushした共通圧縮点列を最終SVGにも使用する。プレビュー末尾も同じ圧縮関数で表示する。元の全サンプル配列はSVGへ重複保存せず、入力点数・描画点数・採用経路を属性に記録する。
- ズーム時は低解像度Canvas画像を単純拡大せず、viewport transformとdevicePixelRatioを考慮して再描画する。
- 圧縮点列の端点が元の入力端点と一致しない場合はrawPointsへ安全にfallbackする。Workerと同期fallbackには同じ確定点列を渡す。

**実装順**

1. 入力収集→rawPoints→補正→プレビュー圧縮→ブラシ幅→Geometry Worker→確定SVGのデータフローを調査する。
2. 同一入力ストロークで、点数・線幅プロファイル・プレビュー／確定SVGの差を記録する。
3. inputSamples／correctedSamples／strokePointsの共通データモデルを比較実装する。
4. 中心線、線幅、筆圧・tilt・twist等の多チャンネル誤差に基づき、一体で点を間引く。
5. プレビューと確定線へ同じstrokePointsを接続し、Worker／同期fallbackの一致を確認する。
6. ズーム100／200／400／800%、DPR 1／2／3、高解像度Canvasで画質を比較する。
7. 一定筆圧・筆圧ピーク・テーパー、対称描画、消しゴム、Undo／Redo、保存／再読込を回帰する。

**合格条件**

- 直線・滑らかな曲線の点数を減らしながら、曲率・角・線幅の重要点を保持する。
- 一定筆圧fixtureの線幅揺れを現行比で減らし、意図的な筆圧変化は維持する。
- previewと確定SVGが同じstrokePointsを使用し、既存のRGBA・alpha・輪郭品質ゲートを通過する。
- 高倍率でもプレビューがぼやけず、確定ベクター線の輪郭品質が維持される。
- 保存／再読込・Undo／Redo・対称・消しゴムで確定形状と線幅が維持される。

詳細仕様・fixture・指標・フェーズは [ペン補正・線幅・ズーム品質 改善仕様案](PEN-QUALITY-PLAN.md) を参照。数値閾値は現行ベースラインを再計測して決め、旧方式の点数削減率を新方式の実績として流用しない。

### P2 — プレビュー品質・長時間入力の検証

**実装済みの保護**

- [x] 固定2,400点のプレビュー上限を使用しない。
- [x] 24,000点超の固定stride間引きを使用しない。
- [x] 中心線、筆圧、幅寄与、傾き、twist、接線圧、速度など複数チャンネルの誤差を評価する。
- [x] 48点単位の逐次処理窓を使う。48点は窓サイズであり、ストローク全体の上限ではない。
- [x] 元の採用入力点数を保持し、確定SVGは品質圧縮済み共通点列を使う。
- [x] 圧縮に失敗した窓は元点を保持する。

**追加検証**

- [x] Playwright実ブラウザで標準ブラシ7種＋CIカスタム3種（計10）の3 fixture（計30組）を比較。Chromium・WebKit双方でfreehand preview SVG path、同期fallback path、本番Geometry Worker pathの文字列完全一致を確認。ChromiumではWorker error注入後の30組fallback、Worker再生成後の30組も一致。
- [x] 本番OffscreenCanvas preview Worker sourceと48点streaming compressorを使い、10プリセット×7 fixture×3 counterbalanced trial（70 profile／210 trial／browser）で、320×180の全RGBA画素とalpha maskをrawPoints SVGと比較。RGB MAEは両方が可視の画素上、輪郭距離は対称8-neighbor Chamfer距離変換で計測。圧縮点数が実際に削減されるtrialも確認。
- [x] fixtureを滑らかな曲線（1秒・128点）、直線（5秒・256点）、円弧（5秒・256点）、微振動（1秒・256点）、筆圧・傾きピーク（15秒相当・1,024点）、左右対称（5秒・256点）、4分割放射対称（5秒・256点）へ拡張。時間は合成fixtureの公称時間であり、15秒間の実時間入力を再現したものではない。
- [x] CI品質ゲートを追加。各profileの試行P95を集約し、最悪profileで判定する。alpha-mask IoU P50の最小値は0.85以上、alpha-mask不一致P95は1.5%以下、可視画素RGB MAE P95は4以下、RGB mismatch P95（いずれかのRGB channel差が4超）は80%以下、対称Chamfer平均距離P95は1.5px以下、輪郭距離P95は1.5px以下、最大距離P95は5px以下。
- [x] 2026-12-08 CI実測値：Chromiumは最小IoU 0.94、最大alpha不一致P95 0.24%、最大RGB MAE P95 0.72、最大RGB mismatch P95 8.5%、最大Chamfer平均P95 0.21px／輪郭P95 1px／最大距離3px。WebKitはそれぞれ0.88、1.01%、2.75、74.77%、0.94px／1px／4px。両browserで上記品質ゲートを通過。
- [x] 実アプリUI E2Eで左右対称描画、ベクター消しゴム分割、Undo／Redo、Worker確定待ちの保存要求、プロジェクト切替後のパス分離を確認。これはUI・履歴・保存待ちの検査であり、保存ファイル再読込後の輪郭差計測とは区別する。
- [ ] 640×360／1280×720等の高解像度、deviceScaleFactor／表示倍率違いでも同じRGBA・alpha・輪郭指標を計測する。
- [ ] 対称描画・消しゴム分割・保存／再読込・Undo／Redo後の確定SVG輪郭を、プレビューと同じラスタ／Chamfer手順で比較する。
- [ ] 1秒・5秒・15秒の実時間入力、高密度連続入力で点欠落・終端ずれ・メモリ増加を計測する。合成fixtureの公称時間だけでは長時間安定性を判定しない。
- [ ] 実機のGPU scanout、画面表示完了、iPad実表示色差は実機で確認する。CIの320×180 test canvas結果で代替しない。


### P3 — 実機診断とプライバシー

- [x] 明示的に有効化した場合だけProfilerを採取する仕組みを用意。
- [x] ペンログから座標、パス、SVG本文、プロジェクト名、ファイル名、デバイス識別子を除外。
- [ ] iPad実機でProfilerとペンログを採取する。
- [ ] 入力サンプル数、プレビュー描画遅延、Worker/fallback比率、finalization時間、cancel/lost-capture件数を記録する。
- [ ] 通常操作時の性能と診断ON時の計測負荷を分けて評価する。

## 4. 回帰テストマトリクス

| 操作・条件 | 確認すること |
|---|---|
| 通常のpointerup | terminal sampleを取り込み、確定・履歴commitが1回 |
| pointercancel | draft破棄、履歴rollback、cleanupが1回 |
| pointerup直後のlostpointercapture | 二重確定しない |
| pointercancel直後のlostpointercapture | 二重キャンセルしない |
| blur / visibility hidden | preview・capture・interactionが残らない |
| Worker正常応答 | Worker pathとfallback pathの形状一致 |
| Worker error / messageerror / timeout | pending解消後にfallbackし、二重commitしない |
| freeze / pagehide / resume | 復帰後に新しい描画ができる |
| プロジェクト切替中の確定 | 旧ドキュメントの結果を新規ドキュメントへ追加しない |
| 筆圧・傾き・twist変化 | チャンネル変化に伴う輪郭を保持 |
| 高倍率・CSS zoom | 座標と画面スケールの一貫性 |
| 対称描画・消しゴム | 全パスの形状・履歴が整合 |
| 保存／再読込・Undo/Redo | 確定SVGとメタデータが保持される |

## 5. リリース判定

### CIで確認する項目

- [x] inline JavaScript構文検査
- [x] 品質圧縮の合成データ回帰テスト
- [x] 最終形状が `rawPoints` を使うことのソース回帰検査
- [x] v295.3.2のtitle / meta / body / runtime audit IDの整合性検査
- [x] freehand lifecycleの状態遷移・pointercancel委譲・lost-capture所有権ガードの回帰テスト
- [x] Worker診断pending settlementのmessage／messageerror／timeout／二重応答回帰テスト
- [x] Worker診断のmessage／messageerror／timeout／closeを一度だけsettleする純粋関数回帰テスト
- [x] 本番Geometry Worker factoryのfake Worker故障注入・retry・stale generation・fallback入力保持テスト
- [x] Playwright Chromium／WebKitの本番Geometry Worker fixtureテスト（正常応答、error、messageerror、timeout、postMessage例外、constructor失敗、paused lifecycle、fallback輪郭一致）
- [x] Playwright実アプリUI E2E（プロジェクト作成、鉛筆ポインター描画、Worker正常系・fallback系、SVG commit、Undo／Redo、保存待ちとプロジェクト切替のデータ分離、障害後のWorker再生成と旧メッセージ遮断、freeze／resume後の再描画、pointercancel／lostpointercaptureの2経路と重複cleanup・直後の再描画、診断UI 2種、固定入力・固定スタイルの本番Worker／fallback完全一致、Worker形状一致18回反復、全7標準＋3 CIカスタムプリセットの3 fixture×30ケース／ブラウザ比較、ChromiumでWorker error後fallback・再生成後の再比較。Chromium 14結果行＋WebKit 2結果行）

### 実機確認が必要な項目

- [ ] iPadでの通常描画・高倍率・長時間描画
- [ ] pointercancel、lost-capture、タッチとの干渉
- [ ] iPad実機で全ブラシプリセットの最終輪郭・プレビュー差を実画面で比較（自動320×180 alpha-mask試験はChromium／WebKitで完了、実機確認は未完了）
- [ ] Worker異常系とfallback
- [ ] 消しゴム、保存／再読込、Undo/Redo
- [ ] GitHub Pagesの公開URLで上記を再確認

**CIが成功しても、上記の実機項目が終わるまでは描画品質検証済みとは判定しない。**

## 6. 次の作業順

1. **診断計測の定義確認:** sampleRate、interSampleGapMs、eventCount、sampleCount、coalescedSampleCountの算出箇所・対象サンプル母集団をコードで確認し、診断仕様に明記する。今回のログではsampleRateとgap統計のカウント対象が一致していないため、定義を確認するまで物理サンプリングHzと解釈しない。
2. **線幅の時系列計測:** 座標・パス・SVG本文・デバイス識別子を既定では記録せず、同一fixtureに対するraw／corrected／compressedの点数、pressure profile、実効線幅profile、プレビュー反映遅延を比較できる診断を追加する。
3. **補正・間引きの品質比較:** 一定筆圧、緩やかな筆圧変化、短い筆圧ピーク、低速／高速、微振動を分け、線幅変動量・ピーク保持・追従遅延・形状誤差・削減率を測る。座標と幅チャンネルは点単位で一体評価する。
4. **ズーム原因の切り分け:** 同じストロークをCanvas backing store、DPR、viewport transform、ラスタcache、確定SVGの各経路で比較し、原因を特定してから修正する。
5. **高解像度回帰:** 640×360／1280×720、zoom 100／200／400／800%、DPR 1／2／3でRGBA・alpha・輪郭・線幅を比較する。320×180のCI合格を高解像度合格の代用にしない。
6. **P0 iPad実機検証:** iPad Safari + Apple Pencilで通常描画、pointercancel／lostpointercapture／blur／画面非表示、タッチ干渉、キャンセル後の再描画、線幅安定性、ズーム輪郭を記録する。今回のpen pointerログだけでは機種・OSを確認できないため、実機検証完了とは扱わない。
7. **Worker自然イベント・保存回帰:** ブラウザ自然発火のWorker error／messageerror、実際のfreeze／resumeを確認し、保存／再読込、Undo／Redo、対称描画、消しゴム分割後の形状・線幅を比較する。
8. 各作業の開始時にPLANの該当項目と着手状態を更新し、完了時にPROGRESSへ変更・検証・制約・コミット・CI／Pages結果を追記する。PLANの次作業とチェック状態も同じ作業回で整合させる。
9. 次の機能版へ進む前に未完了の実機検証を明示し、合格した版だけをversionsへ保存する。


## 7. バージョン資料

- [v295.2 計画アーカイブ](old/versions/v295.2/PLAN.md)
- [v295.3 実装計画](old/versions/v295.3/PLAN.md)
- [v295.3.1 パッチ計画](old/versions/v295.3.1/PLAN.md)
- [v295.3.1 実装記録](../versions/v295.3.1/IMPLEMENTATION.md)
- [v295.3.2 パッチ計画](old/versions/v295.3.2/PLAN.md)
- [v295.3.2 実装記録](../versions/v295.3.2/IMPLEMENTATION.md)
- [v295.3 品質比較](../versions/v295.3/COMPARISON.md)
- [回帰テスト](../tests/preview-decimator.test.cjs)
