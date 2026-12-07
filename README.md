# SVGEditer

SVG Studio の GitHub Pages 公開用リポジトリです。

## 現在の構成

- `index.html`: 公開対象の最新版（現在 v295.3.2）
- `PLAN.md`: 現行の唯一の実装計画・未完了タスク・リリース判定
- `versions/v295.2/`: v295.2安定化計画のアーカイブ
- `versions/v295.3/`: v295.3の固定スナップショットと品質改善記録
- `versions/v295.3.1/`: freehand終了処理を一元化したパッチ版の保存スナップショット・検証記録
- `versions/v295.3.2/`: Worker診断pending処理を一元化したパッチ版の保存スナップショット・検証記録
- `tests/preview-decimator.test.cjs`: 圧縮品質と最終SVGの入力点保持を検査する回帰テスト

## バージョン管理方針

- ブランチではなく `versions/vX.Y.Z/` フォルダで版を管理します。
- リリース時点の `index.html` と版固有の計画・検証記録を同じフォルダに保存します。
- 公開・作業対象はルートの `index.html` です。更新は `main` に直接反映します。
- 現行の未完了項目はルートの `PLAN.md` だけで管理します。過去版の計画は履歴資料として扱います。
- 次版は `versions/v295.4/` のような新しいフォルダを作り、既存版の保存スナップショットは変更しません。

## v295.3.1 の変更点

- freehandの終了状態を管理し、pointercancelと各種中断を共通cleanupへ統一。
- 二重終了防止と最終サンプル例外時の安全なキャンセルを追加。
- iPad実機でのPointer Capture順序とタッチ干渉は未検証。

## v295.3.2 の変更点

- Worker診断用pending要求のresolve／rejectを共通化。
- messageerror、timeout、close、二重応答時のsettlementを回帰テスト。
- Production Geometry Workerの実機異常系は未検証。

## v295.3 の描画精度方針

- 採用した入力点は `rawPoints` に保持します。
- 品質基準型圧縮はWorker／SVGフォールバックのライブプレビュー専用です。
- 最終SVGの形状・メタデータは圧縮前の採用入力点から生成します。
- CIの合格は構文・合成点列テストの結果であり、iPad実機の輪郭一致や性能を証明するものではありません。

## GitHub Pages

リポジトリの **Settings → Pages** で、公開元を **Deploy from a branch**、ブランチを **main**、フォルダーを **/(root)** に設定してください。

Pages の公開反映とiPad実機での描画確認は、別途確認が必要です。
