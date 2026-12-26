<h1 align="center">ColTex</h1>
<p align="center">
  <strong>AI エージェントを内蔵した、セルフホスト型の共同編集 LaTeX エディター</strong><br>
  共著者とリアルタイムで論文を執筆し、本文にコメントを付けて修正案を話し合い、隣に表示される PDF で組版を確認できます。
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./ja.md"><kbd><b>日本語</b></kbd></a>
  <a href="./ko.md"><kbd>한국어</kbd></a>
  <a href="./es.md"><kbd>Español</kbd></a>
  <a href="./fr.md"><kbd>Français</kbd></a><br>
  <a href="./de.md"><kbd>Deutsch</kbd></a>
  <a href="./pt-BR.md"><kbd>Português (Brasil)</kbd></a>
  <a href="./it.md"><kbd>Italiano</kbd></a>
  <a href="./ru.md"><kbd>Русский</kbd></a>
  <a href="./tr.md"><kbd>Türkçe</kbd></a>
  <a href="./vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/ja/">公式サイト・デモ</a> · <a href="#quick-start">クイックスタート</a> · <a href="#configure">共同作業</a> · <a href="https://coltexeditor.github.io/ja/docs/">ガイド</a> · <a href="../CHANGELOG.md">変更履歴</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="最新リリース"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## クイックスタート

招待を受けた方はブラウザーでリンクを開くだけです。インストールはサーバーの管理者だけが行います。

標準版には Linux または macOS、Docker、CPU 2 コア、メモリ 4 GB が必要です。空き容量は 20 GB を推奨します。

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

言語と TeX Live のエディションを選びます。インストールが完了したら、ターミナルに表示されたアドレスを開き、管理者アカウントを作成します。リモート接続には HTTPS、Tailscale または Cloudflare Tunnel を使います。

ホストでは `http://localhost:3690` を開きます。初期設定では LAN からも接続できる場合があります。この端末に限定するには `.env` に `COLTEX_BIND=127.0.0.1` を設定し、`coltex start` を実行します。トンネルとリバースプロキシも無効にします。

<a id="why"></a>
<a id="features"></a>
## 執筆と参考文献

Overleaf の ZIP を読み込むか、IEEE、ACM、Springer LNCS、Elsevier、REVTeX など 60 種類のテンプレートから選んで執筆を始めます。投稿先を変えるときは、新しい雑誌のテンプレートに原稿を変換できます。PDF、ソースの ZIP、Word 文書として書き出せます。

- **エディター** — ソースエディター（CodeMirror）と、Overleaf の表エディターと図のダイアログ、ツールバー、記号パレット、アウトライン、パンくずリストを備えたビジュアルエディター。
- **執筆支援** — LaTeX の補完、コードチェック、数式プレビュー、多言語のスペルチェック、単語数、プロジェクト全体の検索と置換、Vim や Emacs のキーバインド。
- **移動と検索** — タブをドラッグして並べ替えられます。`Ctrl+P`（Mac は `⌘P`）の後に `main.tex:42` と入力して 42 行目へ移動し、`>` でコマンドを検索できます。
- **参考文献** — プロジェクトの `.bib` から引用できます。DOI や arXiv ID を貼り付けるか、Crossref や arXiv で検索して文献を追加します。Zotero のコレクションとも同期できます。

## コンパイルと PDF プレビュー

- **プロジェクト設定** — 章を開くと、その章を読み込むメイン文書が自動で選ばれます。プロジェクト設定で固定することもできます。
- **コンパイラー** — 完全な TeX Live 上の latexmk でコンパイルします。エンジン（pdfLaTeX、XeLaTeX、LuaLaTeX）は中国語（ctex、xeCJK）も含めて文書から自動で選ばれます。
- **ソースと PDF** — 双方向の SyncTeX に対応した PDF プレビュー。別ウィンドウでも表示できます。コンパイルエラーはソースに下線で示され、わかりやすいヒントが付きます。
- **PDF** — PDF の検索、拡大縮小、見開き表示に対応。コンパイル状態をクリックするとエラーや警告、ログ全文を確認でき、`output.bbl` などの生成ファイルをダウンロードできます。

<a id="configure"></a>
## 共同作業

共同執筆者のカーソルを見ながら、コメントやチャットで相談し、提案を承認または却下します。履歴で保存済みの版を比較できます。

- **招待** — 管理者が新しいメンバーごとに使い切りの招待リンクを発行します。チーム管理者は自分が招待した人を管理します。
- **グループ** — 研究室で学位論文のテンプレートを共有すると、学生はそれぞれ独立したプロジェクトを作成できます。共同執筆する論文を同じグループで共有すれば、新しいメンバーはそのプロジェクトでのグループの権限を引き継ぎます。
- **共有** — たとえば共著者には編集権限を与え、別の同僚をレビュアーとして招待できます。レビュアーはコメントや修正案を送り、編集者が採用する変更を選びます。
- **履歴** — 投稿前に説明付きの版を保存できます。履歴から特定の版の変更だけを取り消し、後から加えた競合しない編集を残せます。
- **Git** — 個人用トークンでプロジェクトをクローンしてローカルで編集できます。ブラウザーで加えられた変更があれば、先にプルしてから `main` にプッシュしてください。
- **保存と復元** — サーバーへの保存状況を確認できます。切断時はブラウザーに復元用のコピーが残ることがあります。
- **ストレージとバックアップ** — WebDAV のフォルダー（Nextcloud、NAS など）への毎日または毎週のバックアップ。
- **保守** — ColTex CLI でサービスの確認、中断した更新の復旧、起動障害の診断ができます。

## AI エージェント

ソースや PDF の段落を選択し、AI エージェントに推敲を依頼できます。手動モードでは自分だけの下書きで試しにコンパイルしてから変更を確認できます。コンパイルログからエラーの原因も調べられます。

- **会話と引用** — 複数の箇所をまとめて引用したり、回答の一部を選んで追加質問したりできます。履歴検索、指定の発言への移動、全画面表示、コンテキスト使用量の確認に対応し、長い会話は `/compact` で要約できます。
- **権限** — 手動では直近の変更と未適用の変更全体を切り替えて必要なものだけ適用できます。自動では回答後に下書きを適用します。フルアクセスではファイルの削除、移動、名前変更が即時に実行されます。
- **コンパイル結果の確認** — 適用時には先にバージョンを保存して再コンパイルし、ビルド結果が悪化した場合は変更を自動でロールバックします。
- **Skill** — 研究室の執筆規則を Skill として保存すると、どのプロジェクトからも `/lab-style` で呼び出せます。
- **AI サービス** — 管理者は API キーや対応するサブスクリプションでモデルを接続できます。自前の Ollama や vLLM も利用できます。
- **モデルの選択** — 自動選択では Judge がリクエストを Light または Strong に振り分けます。管理者は役割ごとの推論レベルを設定し、検証済みの [Pi ランタイム](../docs/i18n/ja/operations/pi-runtime.md)を切り替えられます。
- **AI グループ** — AI グループ別のモデル権限と、ユーザー別の使用量集計および日・週・月単位の上限設定に対応します。
- **MCP** — アクセス範囲を限定したトークンで Codex、Claude Code、Cursor を接続できます。手動モードでは、既存ファイルへの編集は修正案として記録されます。

ウェブ検索は既定でオフです。現在の会話で有効にすると手動確認が必須になり、ウェブの情報を取り込んだ会話ではオフに戻しても確認が必要です。

プロジェクトと履歴はサーバーに保存され、TeX はネットワークから隔離したコンテナで動きます。外部 AI には指示や関連するプロジェクトの内容が、検索サービスには検索語が送られることがあります。

<a id="guides"></a>
## ガイド

[公式サイトのオンラインドキュメント](https://coltexeditor.github.io/ja/docs/)をご覧ください。お使いのバージョンの説明は、アバターメニューの**ヘルプドキュメント**から開けます。

[執筆とレビュー](../docs/i18n/ja/guides/writing.md) · [チーム設定](../docs/i18n/ja/guides/teams.md) · [運用とメンテナンス](../docs/i18n/ja/guides/maintenance.md) · [ドキュメント一覧](../docs/i18n/ja/README.md) · [ソースからのビルド (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## 謝辞

- [Overleaf](https://github.com/overleaf/overleaf)（AGPL-3.0） — ColTex は、そのログパーサーとヒント、LaTeX の言語サポート、ビジュアルエディター、表エディター、スペルチェック、単語数を移植しています。移植したファイルはすべて [NOTICE](../NOTICE) に記載しています。
- [Pi](https://github.com/earendil-works/pi)（`pi-ai`、`pi-agent-core`） — AI エージェントを支えるモデルプロバイダーとエージェントループ。
- [PilotDeck](https://github.com/OpenBMB/PilotDeck)（AGPL-3.0） — プロバイダーの健全性の追跡とモデルの自動選択は、これを改変したものです。
- [Yjs](https://github.com/yjs/yjs) と [Hocuspocus](https://github.com/ueberdosis/hocuspocus)、[CodeMirror](https://codemirror.net)、[PDF.js](https://mozilla.github.io/pdf.js/)、[better-auth](https://www.better-auth.com)、[shadcn/ui](https://ui.shadcn.com)、[TeX Live](https://tug.org/texlive/)。
- [Lobe Icons](https://github.com/lobehub/lobe-icons)（MIT） — プロバイダーのロゴ。商標はそれぞれの所有者に帰属し、サービスを識別するためにのみ使用しています。

<a id="license"></a>
## ライセンス

[AGPL-3.0](../LICENSE)。改変した ColTex をネットワーク経由で他の人に提供する場合は、そのソースコードを提供しなければなりません。サードパーティのコードはそれぞれのライセンスに従います。[NOTICE](../NOTICE) を参照してください。
