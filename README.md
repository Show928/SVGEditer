# SVGEditer

SVG Studio の GitHub Pages 公開用リポジトリです。

## 現在の構成

- `index.html`: SVG Studio v295.2（PR #1・Draft・実機検証前）
- `実装計画/v295.2-安定化計画.md`: 終了処理・Worker lifecycleの安定化計画
- `実装計画/v295.2-ペンプレビュー負荷削減.md`: ペン描画プレビューの負荷削減計画

## GitHub Pages

リポジトリの **Settings → Pages** で、公開元を **Deploy from a branch**、ブランチを **main**、フォルダーを **/(root)** に設定してください。

Pages の設定が完了すると、公開URLは通常 `https://show928.github.io/SVGEditer/` になります。公開の反映とアクセス確認はまだ完了していません。

v295.2はPR #1のDraftブランチで検証中です。GitHub Actionsの構文・点列簡略化・Workerソース構文テストは成功していますが、iOS実機での描画・消しゴム・Undo/Redo確認前のため、main / Pagesには未反映です。
