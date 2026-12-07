# SVGEditer

SVG Studio の GitHub Pages 公開用リポジトリです。

## 現在の構成

- `index.html`: SVG Studio v295.1.1（iOS座標変換ホットフィックス）
- `実装計画/v295.2-安定化計画.md`: 次期 v295.2 の安定化実装計画

## GitHub Pages

リポジトリの **Settings → Pages** で、公開元を **Deploy from a branch**、ブランチを **main**、フォルダーを **/(root)** に設定してください。

Pages の設定が完了すると、公開URLは通常 `https://show928.github.io/SVGEditer/` になります。公開の反映とアクセス確認はまだ完了していません。

v295.1.1では、CSS拡大率を含む表示矩形とSVG viewBoxから入力座標・画面倍率を算出します。筆圧・入力点・確定形状の生成処理は変更していません。iOS実機での最終確認は未完了です。v295.2の安定化実装は別計画として継続します。
