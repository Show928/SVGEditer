# SVG Studio v295.4.0 検証記録

## GitHub Actions

- [CI: Validate HTML inline JavaScript](https://github.com/Show928/SVGEditer/actions/runs/48228057643)
- [GitHub Pages build and deployment](https://github.com/Show928/SVGEditer/actions/runs/48228056310)

全工程成功:

- Production Geometry Worker Chromium／WebKit: 14 scenarios
- Editor freehand UI E2E: 18 scenarios
- Inline JavaScript syntax: 41 blocks
- Stroke compression regression: 30 checks
- Geometry Worker lifecycle: 55 assertions／8 scenarios

## 圧縮・描画品質fixture

| 指標 | 結果 |
|---|---:|
| 直線fixture | 9,000 → 2 points |
| 曲線fixture | 121 → 41 points |
| 曲線最大誤差 | 0.1252 CSS px |
| 高詳細fixture | 3,000 → 3,000 points |
| 逐次fixture | 9,000 → 189 points |
| Chromium最小alpha-mask IoU P50 | 0.95 |
| Chromium最大alpha-mask mismatch P95 | 0.27% |
| Chromium最大visible RGB MAE P95 | 0.80 |
| Chromium最大RGB pixel mismatch P95 | 7.71% |
| Chromium最大contour mean distance P95 | 0.21 px |
| Chromium最大contour P95 distance | 1 px |
| Chromium最大contour distance | 3 px |
| 点数削減率中央値（fixture） | 59.82% |

WebKit tablet viewportの同320×180 fixture: 最小IoU P50 0.88、alpha mismatch P95 1.01%、visible RGB MAE P95 2.75、RGB pixel mismatch P95 74.87%、contour mean P95 0.94 px、contour P95 1 px、最大contour distance 4 px。設定済みCI品質閾値を通過。

UI E2Eの短い描画試験では入力13点／描画13点であり、点の削減は行われなかった。

## 実機・高倍率に関する未検証項目

- [ ] 640×360、1280×720での品質比較
- [ ] 100%、200%、400%、800% zoomでのプレビュー再描画品質
- [ ] DPR 1、2、3でのCanvas backing store比較
- [ ] 筆圧一定時の実際の線幅揺れ
- [ ] Apple PencilとiPad Safariでのキャンセル・描画・拡大表示
- [ ] ブラウザ自然発火のWorker異常イベント・freeze／resume

## 制約

- 画像比較は320×180の合成fixture。高解像度・実機の表示品質保証ではない。
- Worker error／messageerrorとdocument freeze／resumeはテストからdispatchしたイベント。
- WebKitはiPadサイズviewport・touch設定のテストで、物理的なiPadではない。
- 実筆圧センサー・Apple Pencilでは測定していない。
- Pages成功は公開ビルド／デプロイ処理の成功を示す。iPad Safariでの実動作確認とは異なる。