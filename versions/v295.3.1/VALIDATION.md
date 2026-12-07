# v295.3.1 検証記録

## 自動検証

- [x] HTML内JavaScriptブロックの構文検査
- [x] ストローク圧縮の合成データ回帰テスト
- [x] v295.3.1 title／meta／body／runtime build identifierの整合性
- [x] freehand lifecycleのactive／finalizing／completed／cancelled／failed遷移
- [x] 二重キャンセルとfinalizing中のlate cancel拒否
- [x] pointercancelの共通cleanup委譲
- [x] lostpointercaptureのPointer ID所有権ガード
- [x] 最終サンプル例外時の共通cleanup経路

GitHub Actions: [CI run #47853868157 — syntax and regression tests passed](https://github.com/Show928/SVGEditer/actions/runs/47853868157)

## 未検証

- [ ] iPad実機でのPointer Capture／lostpointercapture実イベント順序
- [ ] cancel、blur、visibility hiddenの連続イベント
- [ ] タッチとの干渉、キャンセル後の連続描画
- [ ] Worker確定中の画面切替と保存／再読込
- [ ] 全ブラシプリセットの最終輪郭ラスタ比較

自動テストは状態遷移関数とソース経路を検査するもので、ブラウザのPointer Capture動作を実際に発生させる統合テストではない。
