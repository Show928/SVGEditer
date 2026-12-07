# v295.3.2 検証記録

## CI

- [x] 41 inline JavaScriptブロックの構文検査
- [x] 品質圧縮の既存回帰テスト
- [x] v295.3.2 title／meta／body／runtime build IDの整合性
- [x] freehand lifecycle回帰テスト
- [x] Worker pending resolveとtimer解除
- [x] 二重／遅延message応答のsettlement拒否
- [x] messageerror時のpending一括reject
- [x] timeout時の対象pending reject

CI: [成功 run #47855775367](https://github.com/Show928/SVGEditer/actions/runs/47855775367) — inline JS syntax and Worker/stroke regression tests passed

## 未検証

- [ ] ブラウザ上でWorker診断UIを実行
- [ ] messageerrorイベントの実ブラウザ発火
- [ ] Production Geometry Workerの故障注入とSVG fallback
- [ ] iPad実機のタブ休止・復帰・長時間入力
- [ ] 全ブラシのWorker preview／SVG fallback／最終SVG輪郭比較

Node.js回帰テストはsettlement関数とソース経路を検査する。ブラウザの実イベントやProduction Geometry Workerの実行時異常を再現した統合試験ではない。
