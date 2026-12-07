# SVGEditer

SVG Studio の GitHub Pages 公開用リポジトリです。

## 現在の構成

- `index.html`: SVG Studio v295.3（PR #2・Draft・実機検証前）
- `実装計画/v295.3-品質基準型ストローク圧縮実装計画.md`: 点数上限なしの品質基準型圧縮計画

## GitHub Pages

リポジトリの **Settings → Pages** で、公開元を **Deploy from a branch**、ブランチを **main**、フォルダーを **/(root)** に設定してください。

Pages の設定が完了すると、公開URLは通常 `https://show928.github.io/SVGEditer/` になります。公開の反映とアクセス確認はまだ完了していません。

v295.3はPR #2のDraftブランチで検証中です。ストローク全体の固定点数上限を廃止し、中心線・筆圧・線幅・傾き・twist・速度の誤差を基準に実データを段階圧縮します。GitHub Actions Run #16の構文検査・12項目の合成テストは成功しました。実機での輪郭・筆圧・Undo/Redo確認前のため、main / Pagesには未反映です。
