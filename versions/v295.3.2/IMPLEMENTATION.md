# SVG Studio v295.3.2 実装記録

## 目的

Worker診断ハーネスが要求pendingを管理する経路で、message、messageerror、timeout、close、postMessage例外のsettlement処理を共通化する。

## 追加関数

### settleWorkerLifecyclePending

- 指定IDのpending entryがなければfalseを返す。
- pending Mapから先にentryを削除する。
- timerが存在すれば解除する。
- resolve／rejectを一度だけ呼ぶ。
- 遅れて届いた重複応答は何もせずfalseを返す。

### rejectWorkerLifecyclePending

- pending IDのスナップショットを使って各entryを一度ずつrejectする。
- error、messageerror、Worker closeで共通利用する。
- 処理した件数を返す。

## 適用箇所

- Worker `message`: resolve
- Worker `error` / `messageerror`: 全pendingをreject
- Worker close: 全pendingをreject
- request timeout: 対象IDだけreject
- postMessage同期例外: 対象IDだけreject

エラー判定では `instanceof Error` だけに依存せず、messageプロパティを持つError-like objectを保持する。異なるJavaScript realmのErrorもメッセージを失わないようにした。

## 変更していない範囲

- Production Pen Geometry Workerの要求キュー・幾何計算・fallback
- ペン入力サンプルの採取と圧縮処理
- freehand lifecycle（v295.3.1で実装）
- 最終SVGのrawPoints経路

したがって本変更は診断用Workerの管理・検査を堅牢化するものであり、本番Geometry Workerの異常系を実ブラウザで検証済みとするものではない。
