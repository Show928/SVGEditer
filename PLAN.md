# SVG Studio 現行実装計画

- 最終更新: 2026-12-08
- 対象リポジトリ: `Show928/SVGEditer`
- 現行ビルド: `v295.3`
- 正本: リポジトリ直下の `index.html`
- バージョン保存先: `versions/vX.Y.Z/`
- 運用: `main` へ直接反映。機能開発ブランチは作成しない。

> このファイルを現行の作業計画の唯一の入口とする。過去版の計画・実装記録は各バージョンフォルダに保存し、現在の未完了項目はここで管理する。

## 1. 現在地

v295.3 では、品質基準型ストローク圧縮をライブプレビュー専用に分離した。確定SVGは圧縮前の採用入力点 `rawPoints` から生成する。

| 領域 | 現在の実装状況 | 残作業 |
|---|---|---|
| 入力サンプル | coalesced sample と PointerEvent終端サンプルを収集 | iPad実機で cancel / lost-capture / touch干渉を確認 |
| プレビュー | OffscreenCanvas Worker とSVG fallbackを用意 | iPad実機で遅延・長時間負荷を測定 |
| 品質圧縮 | 多チャンネル誤差、48点の逐次窓、固定点数上限なし | 全プリセットで表示輪郭と確定輪郭を比較 |
| 最終SVG | 圧縮前の採用入力点から生成 | 全プリセット・対称描画・消しゴムで視覚比較 |
| Worker確定処理 | error / messageerror / timeout / lifecycle fallbackを実装 | 実機で異常系と復帰を確認 |
| キャンセル | lost-capture等の二重処理ガードあり | freehandキャンセルのcleanup経路を一元化 |
| 診断 | opt-in Profilerと座標を含めないペンログを実装 | iPadで採取し実測値を記録 |
| 公開 | `main/index.html` を公開対象として管理 | GitHub Pagesの公開設定・公開URLを確認 |

## 2. 絶対に維持する設計ルール

1. 入力間隔の判定は圧縮後の最後の保持点ではなく、最後に採用した入力点を基準にする。
2. 採用入力点は `rawPoints` に保持する。採用しなかった全ハードウェアサンプルまで無条件に保存する意味ではない。
3. 品質圧縮器はライブプレビュー専用とする。圧縮点列を最終SVG、SVG metadata、Undo/Redoの確定データへ流用しない。
4. 最終パスは `rawPoints` から `symmetryPointSets()`、geometry Worker、または同じ入力を使うmain-thread fallbackへ渡して生成する。
5. Worker停止・非対応・異常時も、採用入力点を失わずに同期fallbackへ移行する。
6. 筆圧・速度・傾き・twist・接線圧の入力値や既存のブラシ形状ロジックを、性能目的だけで無断簡略化しない。
7. バージョンの保存スナップショットは作成後に上書きしない。修正はルートの `index.html` に反映し、次版フォルダへ保存する。

## 3. 優先作業

### P0 — ペンのキャンセル処理を一元化

**現状の確認**

- `cancelFreehand()` にはProfiler終了、プレビュー予約停止、描画レイヤー消去、ドラフト／履歴破棄、Pointer Capture解放、FramePriority終了がある。
- 一方、`onPointerCancel()` の `drawFreehand` 分岐はこれらの一部を個別実行しており、共通cleanupを通っていない。
- `onPointerCaptureLost()` はPointer IDがまだ操作を所有する場合だけキャンセルへ委譲する。通常のpointerup後のlost-captureによる二重処理を避けるガードは存在する。
- `blur` と `visibilitychange` もアクティブ操作のキャンセルへ接続されている。

**実装タスク**

- [ ] freehandの終了状態を `active` / `finalizing` / `completed` / `cancelled` として管理し、終了を一度だけ許可する。
- [ ] `pointercancel`、`lostpointercapture`、`blur`、`visibilitychange` から同じ冪等cleanupへ合流させる。
- [ ] cleanupでProfiler終了、preview rAF停止、Worker／SVG preview消去、draft破棄、履歴rollback、Pointer Capture解放、FramePriority終了を一度だけ行う。
- [ ] Capture解放が再度lostpointercaptureを発生させても、再入・二重終了しないことを確認する。
- [ ] pointerup後の非同期finalization中に、遅れて届くcancelイベントが確定済みストロークを取り消さないことを確認する。

**合格条件**

- どの終了経路でもストロークの最終状態が一つだけになる。
- Profiler終了、履歴処理、FramePriority終了が重複しない。
- preview frame、active draft、対象Worker pending、Pointer Captureが残留しない。
- キャンセル後に新しいペン入力を直ちに開始できる。

### P1 — geometry Workerの異常系・ライフサイクル検証

**実装済みの保護**

- Workerの `error` / `messageerror`、要求timeout、世代番号による古いWorker応答の排除。
- Worker停止時にpending要求を解決してmain-thread fallbackへ移行する経路。
- `visibilitychange`、`freeze`、`resume`、`pagehide`、`pageshow` の状態管理。

**追加検証**

- [ ] 正常応答、error、messageerror、12秒timeoutをそれぞれ再現する。
- [ ] 異常終了直後に別ストロークを描き、古い応答が混入しないことを確認する。
- [ ] 非表示・freezeから復帰した後にWorkerが再利用／再生成できることを確認する。
- [ ] Worker失敗時と非対応時の最終SVGが、同一の `rawPoints` とスタイルから生成されることを比較する。
- [ ] プロジェクト切替中に古い確定結果が新しいドキュメントへ追加されないことを確認する。

### P2 — プレビュー品質・長時間入力の検証

**実装済みの保護**

- [x] 固定2,400点のプレビュー上限を使用しない。
- [x] 24,000点超の固定stride間引きを使用しない。
- [x] 中心線、筆圧、幅寄与、傾き、twist、接線圧、速度など複数チャンネルの誤差を評価する。
- [x] 48点単位の逐次処理窓を使う。48点は窓サイズであり、ストローク全体の上限ではない。
- [x] 圧縮前の採用入力点を最終SVGへ渡す。
- [x] 圧縮に失敗した窓は元点を保持する。

**追加検証**

- [ ] 全ブラシプリセットで、Worker preview・SVG fallback・最終SVGのラスタ画像を比較する。
- [ ] 直線、円弧、急カーブ、細かい振動、急な筆圧変化、傾き・twist変化を比較する。
- [ ] 対称描画、消しゴムによる分割、保存／再読込、Undo/Redo後の輪郭を比較する。
- [ ] 1秒・5秒・15秒・高密度入力で、点欠落、終端ずれ、メモリ増加を確認する。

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
- [x] v295.3のtitle / meta / body / runtime audit IDの整合性検査

### 実機確認が必要な項目

- [ ] iPadでの通常描画・高倍率・長時間描画
- [ ] pointercancel、lost-capture、タッチとの干渉
- [ ] 全ブラシプリセットの最終輪郭ラスタ比較
- [ ] Worker異常系とfallback
- [ ] 消しゴム、保存／再読込、Undo/Redo
- [ ] GitHub Pagesの公開URLで上記を再確認

**CIが成功しても、上記の実機項目が終わるまでは描画品質検証済みとは判定しない。**

## 6. 次の作業順

1. P0のキャンセルcleanupを一元化し、状態遷移の回帰テストを追加する。
2. P1のWorker異常系テストを追加する。
3. P2の全プリセット輪郭ラスタ比較を実施する。
4. iPad実機で入力・キャンセル・長時間描画・保存復元を確認する。
5. 結果をこの計画と該当バージョンの `VALIDATION.md` に記録する。
6. 合格後にのみ次版フォルダを作り、ルートの `index.html` を更新する。

## 7. バージョン資料

- [v295.2 計画アーカイブ](versions/v295.2/PLAN.md)
- [v295.3 実装計画](versions/v295.3/PLAN.md)
- [v295.3 実装記録](versions/v295.3/IMPLEMENTATION.md)
- [v295.3 品質比較](versions/v295.3/COMPARISON.md)
- [回帰テスト](tests/preview-decimator.test.cjs)
