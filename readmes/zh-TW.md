<h1 align="center">ColTex</h1>
<p align="center">
  <strong>自行架設的多人協作 LaTeX 編輯器，內建 AI 智能體</strong><br>
  與共同作者即時編輯論文，在原文旁討論修改，對照編譯後的 PDF 檢查排版。
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd><b>繁體中文</b></kbd></a>
  <a href="./ja.md"><kbd>日本語</kbd></a>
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
  <a href="https://coltexeditor.github.io/zh-tw/">官網與示範</a> · <a href="#quick-start">快速開始</a> · <a href="#configure">協作</a> · <a href="https://coltexeditor.github.io/zh-tw/docs/">使用指南</a> · <a href="../CHANGELOG.md">更新紀錄</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="最新版本"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## 快速開始

收到邀請了嗎？用瀏覽器開啟邀請連結即可，只有架設伺服器的人需要安裝 ColTex。

標準版需要 Linux 或 macOS、Docker、2 核心 CPU 和 4 GB 記憶體，建議預留 20 GB 磁碟空間。

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

選擇語言和 TeX Live 版本。安裝完成後，開啟終端機顯示的網址，建立管理員帳號。遠端存取請使用 HTTPS、Tailscale 或 Cloudflare Tunnel。

在本機開啟 `http://localhost:3690`。預設情況下，區域網路內的其他裝置也可能連上這個連接埠。若只允許本機存取，請在 `.env` 中設定 `COLTEX_BIND=127.0.0.1`，再執行 `coltex start`。若已啟用通道或反向代理，也請關閉。

<a id="why"></a>
<a id="features"></a>
## 撰寫與參考文獻

匯入 Overleaf 專案 ZIP，或從 60 個內建範本中挑選，包括 IEEE、ACM、Springer LNCS、Elsevier 和 REVTeX。改投其他期刊時，可以將現有稿件轉換成目標期刊的範本。完成後可匯出 PDF、原始碼 ZIP 或 Word 文件。

- **編輯器** — 原始碼編輯器（CodeMirror）和視覺化編輯器，包含 Overleaf 的表格編輯器與插圖對話框、工具列、符號面板、大綱和路徑導覽。
- **寫作工具** — LaTeX 自動完成、語法檢查、公式預覽、多語言拼字檢查、字數統計、整個專案的搜尋與取代，以及 Vim 或 Emacs 按鍵配置。
- **快速導覽** — 拖曳分頁調整檔案順序。按 `Ctrl+P`（Mac 為 `⌘P`），輸入 `main.tex:42` 跳到第 42 行，或輸入 `>` 尋找指令。
- **參考文獻** — 從專案的 `.bib` 檔插入引用，貼上 DOI 或 arXiv 編號新增條目，也能搜尋 Crossref 和 arXiv。匯入 Zotero 分類後，按一下「從 Zotero 重新整理」即可更新專案中的書目。

## 編譯與 PDF 預覽

- **專案設定** — 編輯章節時，ColTex 會自動找出包含該章節的主文件。也可在專案設定中指定主文件。
- **編譯器** — 在完整的 TeX Live 上以 latexmk 編譯。引擎（pdfLaTeX、XeLaTeX 或 LuaLaTeX）會依文件自動選擇，包括中文（ctex、xeCJK）。
- **雙向定位** — PDF 預覽支援雙向 SyncTeX，也可以在獨立視窗中開啟。編譯錯誤會在原始碼中加上底線，並附上淺顯易懂的提示。
- **PDF** — 搜尋、縮放 PDF 或並排閱讀兩頁。按一下編譯狀態即可檢視錯誤與警告、閱讀原始記錄檔，或下載 `output.bbl` 等編譯產物。

<a id="configure"></a>
## 協作

即時查看協作者的游標，用註解討論段落，在專案聊天室協調分工。逐一接受或拒絕修訂，或在版本記錄中比較差異。

- **邀請** — 管理員為每位新成員建立一次性邀請連結。團隊管理員可管理自己邀請的成員。
- **群組** — 研究室可以共用一份學位論文範本，讓每位同學各自建立獨立專案。合寫論文時，也可以將同一個專案分享給群組，新成員加入後會自動取得群組在該專案中的權限。
- **共用** — 例如，讓共同作者編輯論文，並邀請另一位同事擔任審閱者。審閱者可以加註解或提出修訂建議，由編輯者決定採用哪些修改。
- **版本記錄** — 投稿前可儲存附有說明的版本。若要撤銷某次修改，可在版本記錄中單獨還原該次變更，保留後續與它不衝突的編輯。
- **Git** — 使用個人權杖將專案複製到本機編輯。如果同事已在瀏覽器中修改專案，請先拉取變更，再推送至 `main`。
- **儲存與復原** — 查看伺服器是否已儲存最新變更。連線中斷時，瀏覽器可能會保留一份可供復原的本機副本。
- **儲存空間與備份** — 每天或每週備份到 WebDAV 資料夾（Nextcloud、NAS…）。
- **執行個體維護** — 透過 ColTex 命令列檢查服務、復原中斷的更新並排查啟動問題。

## AI 智能體

在原始碼或 PDF 中選取段落，請 AI 智能體潤飾。在手動模式下，智能體會先在私人草稿中修改並試編譯，供你檢閱。也能請它根據編譯記錄檔找出錯誤原因。

- **對話與引用** — 一次提問可引用多段原文，亦可選取部分回覆繼續追問。支援搜尋歷史對話、跳至指定回合、全螢幕對話及查看上下文用量。使用 `/compact` 可摘要長對話。
- **權限** — 手動模式可切換檢視最新修改與所有待審修改，選擇要套用的內容。自動模式在回覆結束後套用草稿。完整存取還允許立即刪除、移動及重新命名檔案。
- **編譯檢查** — 套用前會先儲存一個版本並重新編譯。如果編譯結果變差，變更會自動復原。
- **Skill** — 將研究團隊的寫作規範儲存為 Skill，取名 `lab-style`。在任何專案中輸入 `/lab-style` 即可呼叫。
- **AI 服務** — 管理員可透過 API 金鑰或支援的訂閱帳號連接模型，也可使用自行架設的 Ollama 或 vLLM 等服務。
- **自動選模** — 自動選擇模型時，Judge 會將請求分配給 Light 或 Strong。管理員可分別設定三個角色的思考強度，並切換經過測試的 [Pi 執行環境版本](../docs/i18n/zh-TW/operations/pi-runtime.md)。
- **AI 使用者群組** — 依 AI 群組分配模型權限，按使用者統計用量，並設定每日、每週或每月上限。
- **MCP** — 使用限定存取範圍的權杖連接 Codex、Claude Code 或 Cursor。手動模式下，對現有檔案的修改會以修訂建議呈現。

網路搜尋預設關閉，可在目前的對話中開啟。啟用期間須手動審核。對話若已使用網頁內容，關閉搜尋後仍須手動審核。

專案和版本記錄存放在你的伺服器上，TeX 在無法連網的隔離容器中編譯。外部 AI 服務可能收到提示詞及相關專案內容。搜尋服務會收到查詢字詞。

<a id="guides"></a>
## 使用指南

[前往官網查閱線上文件](https://coltexeditor.github.io/zh-tw/docs/)。使用 ColTex 時，點選頭像開啟**說明文件**，即可查看目前版本的說明。

[撰寫與檢閱](../docs/i18n/zh-TW/guides/writing.md) · [團隊設定](../docs/i18n/zh-TW/guides/teams.md) · [運行與維護](../docs/i18n/zh-TW/guides/maintenance.md) · [文件目錄](../docs/i18n/zh-TW/README.md) · [從原始碼建置 (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## 致謝

- [Overleaf](https://github.com/overleaf/overleaf)（AGPL-3.0） — ColTex 移植了它的記錄檔解析器與提示、LaTeX 語言支援、視覺化編輯器、表格編輯器、拼字檢查和字數統計。每個移植的檔案都列在 [NOTICE](../NOTICE) 中。
- [Pi](https://github.com/earendil-works/pi)（`pi-ai`、`pi-agent-core`） — AI 智能體背後的模型供應商串接和代理迴圈。
- [PilotDeck](https://github.com/OpenBMB/PilotDeck)（AGPL-3.0） — 供應商健康狀態追蹤和自動選擇模型改編自它。
- [Yjs](https://github.com/yjs/yjs) 和 [Hocuspocus](https://github.com/ueberdosis/hocuspocus)、[CodeMirror](https://codemirror.net)、[PDF.js](https://mozilla.github.io/pdf.js/)、[better-auth](https://www.better-auth.com)、[shadcn/ui](https://ui.shadcn.com)、[TeX Live](https://tug.org/texlive/)。
- [Lobe Icons](https://github.com/lobehub/lobe-icons)（MIT） — 供應商圖示。商標屬於各自的擁有者，僅用於識別服務。

<a id="license"></a>
## 授權條款

[AGPL-3.0](../LICENSE)。如果你透過網路為他人提供修改過的 ColTex，就必須向他們提供原始碼。第三方程式碼保留各自的授權條款；請見 [NOTICE](../NOTICE)。
