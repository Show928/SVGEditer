# SVGEditer

SVG Studio の GitHub Pages 公開用リポジトリです。

## まずここを見る

**作業途中から参加する場合は、最初に [plan/README.md](plan/README.md) を開いてください。**

- **[plan/PLAN.md](plan/PLAN.md)**: 現行の唯一の計画。現在地、P0〜P3、未完了タスク、テスト状況、リリース条件、次の作業順
- **[plan/PROGRESS.md](plan/PROGRESS.md)**: 作業回ごとの実装・検証ログ
- [plan/old/README.md](plan/old/README.md): 過去計画のアーカイブ案内。旧計画はここから参照
- [index.html](index.html): GitHub Pagesで公開する最新版（現在 v295.3.2）

## リポジトリ構成

```text
SVGEditer/
├── index.html                 # 公開対象の最新版
├── README.md                  # リポジトリ入口・案内
├── plan/
│   ├── README.md              # 作業開始時のナビゲーション
│   ├── PLAN.md                # 現行計画の唯一の正本
│   ├── PROGRESS.md            # 作業回ごとの実装・検証ログ
│   └── old/                   # 過去計画専用（現行タスクでは使わない）
│       ├── README.md
│       └── versions/          # 旧版の計画・原文
├── versions/                  # 固定スナップショット・実装／検証記録
└── tests/                     # 回帰テスト
```

## 次に行うこと

1. **P0:** iPad実機 + Apple Pencilでcancel／lostpointercapture／再描画を検証
2. **P1:** 本番Geometry Workerの自然発火異常イベントとページ休止・復帰を検証
3. **P2:** 高解像度／DPR・保存再読込後の確定輪郭比較を追加
4. **P3:** iPad実測のProfiler／ペン診断ログを記録
5. 実機受け入れ後にリリース条件を判定

詳細な手順・未完了チェックは [現行計画](plan/PLAN.md) を参照してください。

## 運用ルール

- 現行計画・優先順位は `plan/PLAN.md`、作業回ごとの履歴は `plan/PROGRESS.md` に記録します。
- `plan/old/` は履歴専用です。過去のチェック状態を現在の進捗として扱いません。
- バージョン固有の `IMPLEMENTATION.md`／`VALIDATION.md`／`COMPARISON.md` と保存版コードは `versions/vX.Y.Z/` に置きます。
- 公開・編集対象はルートの `index.html`。Pagesの公開元は `main / (root)` のままです。
- 更新は `main` に直接反映し、保存済みバージョンスナップショットは上書きしません。

## GitHub Pages

リポジトリの **Settings → Pages** で、公開元を **Deploy from a branch**、ブランチを **main**、フォルダーを **/(root)** に設定します。計画用の `plan/` フォルダは公開元に変更しません。
