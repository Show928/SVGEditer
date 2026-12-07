# SVGEditer

SVG Studio の GitHub Pages 公開用リポジトリです。

## 現在の構成

- `index.html`: SVG Studio v295.2（ペンプレビュー負荷削減・検証中）
- `実装計画/v295.2-安定化計画.md`: 次期 v295.2 の安定化実装計画

## GitHub Pages

リポジトリの **Settings → Pages** で、公開元を **Deploy from a branch**、ブランチを **main**、フォルダーを **/(root)** に設定してください。

Pages の設定が完了すると、公開URLは通常 `https://show928.github.io/SVGEditer/` になります。公開の反映とアクセス確認はまだ完了していません。

v295.2では、ペン・タッチ・マウスのプレビューをOffscreenCanvas Workerへ統一し、表示用点列のみを最大2,400点に制限します。入力点と確定形状の生成処理は保持します。iOS実機での描画・消しゴム・Undo/Redo確認前のため、この版は検証用ブランチにあります。
