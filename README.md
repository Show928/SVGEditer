# SVGEditer

SVG Studio の GitHub Pages 公開用リポジトリです。

## 現在の構成

- `index.html`: 公開対象となる最新版。現在は SVG Studio v295.3
- `versions/v295.3/index.html`: v295.3 の固定スナップショット
- `versions/v295.3/README.md`: バージョンの概要と復元方法
- `versions/v295.3/IMPLEMENTATION.md`: 実装仕様・検証状況
- `versions/v295.3/COMPARISON.md`: 旧圧縮方式との比較と品質改善記録
- `tests/preview-decimator.test.cjs`: 圧縮品質と最終SVGの入力点保持を検査する回帰テスト

## バージョン管理方針

- ブランチではなく `versions/vX.Y.Z/` フォルダで版を管理します。
- リリース時点の `index.html` を同じバージョンフォルダに保存し、確定後はスナップショットを変更しません。
- 公開・作業対象はルートの `index.html` です。更新は `main` に直接反映します。
- 次版は `versions/v295.4/` のような新しいフォルダを作り、既存版は履歴として残します。
- 旧Draft PRのブランチを新しい実装の作業元にはしません。

## v295.3 の描画精度方針

- 採用した入力点は `rawPoints` に保持します。
- 品質基準型圧縮はWorker／SVGフォールバックのライブプレビュー専用です。
- 最終SVGの形状・メタデータは圧縮前の採用入力点から生成します。
- CIの合格は構文・合成点列テストの結果であり、iPad実機の輪郭一致や性能を証明するものではありません。

## GitHub Pages

リポジトリの **Settings → Pages** で、公開元を **Deploy from a branch**、ブランチを **main**、フォルダーを **/(root)** に設定してください。

Pages の公開反映とiPad実機での描画確認は、別途確認が必要です。
