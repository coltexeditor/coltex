<h1 align="center">ColTex</h1>
<p align="center">
  <strong>自托管的多人协作 LaTeX 编辑器，内置 AI 智能体</strong><br>
  与合作者实时编辑论文，在原文旁讨论修改，对照编译后的 PDF 检查排版。
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd><b>简体中文</b></kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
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
  <a href="https://coltexeditor.github.io/zh-cn/">官网与演示</a> · <a href="#quick-start">快速开始</a> · <a href="#configure">协作</a> · <a href="https://coltexeditor.github.io/zh-cn/docs/">使用指南</a> · <a href="../CHANGELOG.md">更新日志</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="最新版本"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## 快速开始

已收到邀请？用浏览器打开邀请链接即可，只有部署服务的人需要安装 ColTex。

标准版需要 Linux 或 macOS、Docker、2 核 CPU 和 4 GB 内存，建议预留 20 GB 磁盘空间。

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

选择语言和 TeX Live 版本。安装完成后，打开终端显示的地址，创建管理员账号。远程访问请使用 HTTPS、Tailscale 或 Cloudflare Tunnel。

在本机打开 `http://localhost:3690`。默认情况下，局域网内的其他设备也可能访问这个端口。如需仅限本机访问，在 `.env` 中设置 `COLTEX_BIND=127.0.0.1`，再运行 `coltex start`。如已启用隧道或反向代理，也请关闭。

<a id="why"></a>
<a id="features"></a>
## 写作与参考文献

可以导入 Overleaf 项目 ZIP，也可以从 IEEE、ACM、Springer LNCS、Elsevier、REVTeX 等 60 个内置模板中选择一个开始写作。转投其他期刊时，可将现有稿件转换为新期刊的格式。完成后可导出 PDF、源码 ZIP 或 Word 文档。

- **编辑器** — 在源码和可视化编辑之间切换。可以在源码里补全 LaTeX 命令，也可以直接编辑表格、插入图片，用文档大纲在章节间跳转。
- **写作工具** — 写作时可以预览公式、检查拼写、统计字数，或在整个项目中搜索替换。支持 Vim 和 Emacs 键位。
- **快速定位** — 拖动标签页调整文件顺序。按 `Ctrl+P`（Mac 上为 `⌘P`），输入 `main.tex:42` 直达第 42 行，或输入 `>` 查找命令。
- **参考文献** — 从项目的 `.bib` 文件中插入引用，粘贴 DOI 或 arXiv 编号添加条目，也可以搜索 Crossref 和 arXiv。导入 Zotero 分类后，点击“从 Zotero 刷新”即可更新项目中的书目。

## 编译与 PDF 预览

- **项目设置** — 编辑章节时，ColTex 会自动查找包含它的主文档。也可指定一个主文档，让每次编译都使用它。
- **编译器** — ColTex 根据文档自动选择 pdfLaTeX、XeLaTeX 或 LuaLaTeX，在 TeX Live 中用 latexmk 编译。支持 ctex 和 xeCJK，也可在项目设置中指定编译器。
- **双向定位** — 用 SyncTeX 从源码跳到对应的 PDF 页面，或双击 PDF 中的段落返回源码。预览也能在单独的窗口中打开。
- **PDF** — 在 PDF 中搜索、缩放或双页并排阅读。点击编译状态查看错误和警告、阅读原始日志，或下载 `output.bbl` 等构建文件。

<a id="configure"></a>
## 协作

合写论文时，可以实时看到彼此的光标。想讨论某句话的措辞，选中原文，在批注中 @ 同事。要商量整篇论文的分工，可以直接用项目聊天。

- **邀请** — 管理员通过一次性链接邀请新成员。团队管理员可以管理自己邀请的成员。
- **小组** — 课题组可以共享一份学位论文模板，每位同学从模板创建自己的独立项目。合写论文时，也可以把同一个项目分享给小组，新成员入组后会自动获得该小组在项目中的权限。
- **项目权限** — 共同作者可以直接编辑，审阅者可以提出修订建议，由编辑者逐条接受或拒绝。只读成员也可以留下批注。
- **历史版本** — 投稿前保存一个带说明的版本，返修后可以与投稿版对照。也能单独撤销某次修改，保留后续与它不冲突的改动。
- **Git** — 使用个人令牌将项目克隆到本地编辑。如果同事已在浏览器里修改了项目，先拉取他们的改动，再推送到 `main`。
- **保存与恢复** — 查看服务器是否已保存最新修改。连接中断时，浏览器可能会保留一份可供恢复的本地副本。
- **存储与备份** — 每天或每周备份到 WebDAV 文件夹（Nextcloud、NAS 等）。
- **实例维护** — 通过 ColTex 命令行检查服务、恢复中断的升级和排查启动故障。

## AI 智能体

在源码或 PDF 里选中段落，请 AI 智能体润色，也可以让它根据日志排查编译错误。手动模式下，它会先在私有草稿中修改并试编译，供你审阅。

- **对话与引用** — 一次提问可引用多段原文，也可以选中回答片段继续追问。支持搜索历史对话、跳转到指定轮次、全屏对话和查看上下文占用。用 `/compact` 可压缩长对话。
- **权限** — 手动模式可切换查看最新修改和全部待审修改，按需选择要应用的内容。自动模式在回答结束后应用草稿。完全访问还允许立即删除、移动和重命名文件。
- **编译检查** — 应用草稿前，ColTex 会保存一个版本，应用后重新编译。如果错误数增加或 PDF 无法生成，系统会自动回退本次修改，跳过期间发生冲突的文件。
- **Skill** — 把课题组的写作规范保存为 Skill，取名 `lab-style`。在任意项目中输入 `/lab-style` 即可调用。
- **模型接入** — 可以使用 API 密钥、受支持的订阅账号，也可以接入自己部署的 Ollama 或 vLLM 服务。
- **自动选模** — Judge 将请求分配给 Light 或 Strong。管理员可分别设置三个角色的思考强度，也能切换经过测试的 [Pi 运行时版本](../docs/i18n/zh-CN/operations/pi-runtime.md)。
- **AI 用户组** — 管理员可以单独分配模型权限，按人查看用量，并设置每日、每周或每月限额。项目共享权限与 AI 权限相互独立。
- **MCP** — 可以用限定访问范围的令牌接入 Codex、Claude Code 或 Cursor。手动模式下，对已有文件的修改会作为修订建议显示。

联网搜索默认关闭，可在当前对话中开启。开启期间强制手动审核。如果对话已使用网页内容，关闭搜索后仍需手动审核。

项目和历史版本存放在你的服务器上，TeX 在断网的隔离容器中编译。外部 AI 服务可能接收提示词和相关项目内容。联网搜索会将查询词发送给搜索服务。

<a id="guides"></a>
## 使用指南

[前往官网查阅在线文档](https://coltexeditor.github.io/zh-cn/docs/)。已在使用 ColTex？点击头像，打开**帮助文档**，即可查看当前版本的说明。

[写作与审阅](../docs/i18n/zh-CN/guides/writing.md) · [团队设置](../docs/i18n/zh-CN/guides/teams.md) · [运行与维护](../docs/i18n/zh-CN/guides/maintenance.md) · [文档目录](../docs/i18n/zh-CN/README.md) · [从源码构建 (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## 致谢

- [Overleaf](https://github.com/overleaf/overleaf)（AGPL-3.0） — ColTex 移植了它的日志解析和提示、LaTeX 语言支持、可视化编辑器、表格编辑器、拼写检查和字数统计。每个移植的文件都列在 [NOTICE](../NOTICE) 里。
- [Pi](https://github.com/earendil-works/pi)（`pi-ai`、`pi-agent-core`） — 为 AI 智能体提供模型接入和工具调用。
- [PilotDeck](https://github.com/OpenBMB/PilotDeck)（AGPL-3.0） — ColTex 的模型服务健康检查和自动选模功能改编自该项目。
- [Yjs](https://github.com/yjs/yjs) 和 [Hocuspocus](https://github.com/ueberdosis/hocuspocus)、[CodeMirror](https://codemirror.net)、[PDF.js](https://mozilla.github.io/pdf.js/)、[better-auth](https://www.better-auth.com)、[shadcn/ui](https://ui.shadcn.com)、[TeX Live](https://tug.org/texlive/)。
- [Lobe Icons](https://github.com/lobehub/lobe-icons)（MIT） — 模型服务商的图标。商标归各自所有者，仅用于标识所选的服务。

<a id="license"></a>
## 许可证

[AGPL-3.0](../LICENSE)。如果你通过网络向他人提供修改过的 ColTex，必须向他们提供相应的源代码。第三方代码保留各自的许可证，见 [NOTICE](../NOTICE)。
