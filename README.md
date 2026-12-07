# SVGEditer

SVG Studio の GitHub Pages 公開用リポジトリです。

## 現在の構成

- `index.html`: SVG Studio v295.3（品質基準型圧縮はプレビュー専用。最終SVGは圧縮前の採用入力点から生成）
- `versions/v295.3/`: v295.3 の実装計画と設計記録
- `tests/preview-decimator.test.cjs`: プレビュー圧縮と最終形状の分離を検証するテスト

バージョンはブランチではなく `versions/vX.Y.Z/` フォルダで管理し、公開対象はルートの `index.html` とします。更新は既定ブランチへ直接反映します。

## GitHub Pages

リポジトリの **Settings → Pages** で、公開元を **Deploy from a branch**、ブランチを **main**、フォルダーを **/(root)** に設定してください。

Pages の設定が完了すると、公開URLは通常 `https://show928.github.io/SVGEditer/` になります。公開の反映と実機での動作確認は、別途確認が必要です。
