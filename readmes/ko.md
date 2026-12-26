<h1 align="center">ColTex</h1>
<p align="center">
  <strong>AI 에이전트를 내장한 자체 호스팅 협업 LaTeX 편집기</strong><br>
  공동 저자와 실시간으로 논문을 쓰고 본문에 댓글을 달아 수정 사항을 논의하면서 옆에 표시되는 PDF로 편집 결과를 확인하세요.
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./ja.md"><kbd>日本語</kbd></a>
  <a href="./ko.md"><kbd><b>한국어</b></kbd></a>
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
  <a href="https://coltexeditor.github.io/ko/">공식 사이트 및 데모</a> · <a href="#quick-start">빠른 시작</a> · <a href="#configure">협업</a> · <a href="https://coltexeditor.github.io/ko/docs/">가이드</a> · <a href="../CHANGELOG.md">변경 기록</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="최신 릴리스"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## 빠른 시작

초대를 받았다면 브라우저에서 링크를 여세요. 서버 운영자만 ColTex를 설치하면 됩니다.

표준판에는 Linux 또는 macOS, Docker, CPU 2코어, 메모리 4 GB가 필요합니다. 여유 공간은 20 GB를 권장합니다.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

언어와 TeX Live 버전을 선택하세요. 설치가 끝나면 터미널에 표시된 주소를 열어 관리자 계정을 만드세요. 원격 접속에는 HTTPS, Tailscale 또는 Cloudflare Tunnel을 사용하세요.

호스트에서 `http://localhost:3690` 을 엽니다. 기본 설정에서는 LAN에서도 접속할 수 있습니다. 이 컴퓨터로 제한하려면 `.env` 파일에 `COLTEX_BIND=127.0.0.1` 값을 설정하고 `coltex start` 명령을 실행하세요. 터널과 리버스 프록시도 비활성화하세요.

<a id="why"></a>
<a id="features"></a>
## 집필과 참고문헌

Overleaf ZIP 파일을 가져오거나 IEEE, ACM, Springer LNCS, Elsevier, REVTeX 등 60개 템플릿 중 하나로 시작하세요. 투고할 학술지가 바뀌면 원고를 새 템플릿으로 변환할 수 있습니다. PDF, 소스 ZIP 또는 Word 문서로 내보낼 수 있습니다.

- **편집기** — 소스 편집기(CodeMirror)와 비주얼 편집기. Overleaf의 표 편집기와 그림 대화 상자, 도구 모음, 기호 팔레트, 개요, 이동 경로를 갖추었습니다.
- **작성 도구** — LaTeX 자동 완성, 코드 검사, 수식 미리 보기, 여러 언어의 맞춤법 검사, 단어 수, 프로젝트 전체 검색 및 바꾸기, Vim 또는 Emacs 키.
- **빠른 이동** — 탭을 끌어 순서를 바꾸세요. `Ctrl+P`(Mac은 `⌘P`)를 누른 뒤 `main.tex:42`를 입력하면 42행으로 이동하고 `>`를 입력하면 명령을 검색할 수 있습니다.
- **참고문헌** — 프로젝트의 `.bib` 파일에서 인용하거나 DOI와 arXiv ID를 붙여 넣어 문헌을 추가하세요. Crossref와 arXiv 검색, Zotero 컬렉션 동기화도 지원합니다.

## 컴파일과 PDF 미리보기

- **프로젝트 설정** — 장을 열면 해당 장을 포함하는 기본 문서를 자동으로 찾습니다. 프로젝트 설정에서 기본 문서를 고정할 수도 있습니다.
- **컴파일러** — 전체 TeX Live에서 latexmk로 컴파일합니다. 엔진(pdfLaTeX, XeLaTeX 또는 LuaLaTeX)은 문서를 보고 고르며, 중국어(ctex, xeCJK)도 지원합니다.
- **소스와 PDF** — 양방향 SyncTeX를 지원하는 PDF 미리 보기(별도 창에서도 가능). 컴파일 오류는 소스에 밑줄로 표시되며 알기 쉬운 설명이 붙습니다.
- **PDF** — PDF 검색, 확대·축소, 두 페이지 나란히 보기를 지원합니다. 컴파일 상태를 클릭하면 오류, 경고, 원본 로그를 확인하고 `output.bbl` 등의 빌드 파일을 다운로드할 수 있습니다.

<a id="configure"></a>
## 협업

공동 저자의 커서를 실시간으로 보고 댓글이나 프로젝트 채팅에서 논의하세요. 수정 제안을 수락하거나 거절하고 기록에서 버전을 비교하세요.

- **초대** — 관리자가 새 구성원마다 일회용 초대 링크를 발급합니다. 팀 관리자는 직접 초대한 구성원을 관리합니다.
- **그룹** — 연구실에서 학위 논문 템플릿을 공유하면 학생마다 별도의 프로젝트를 만들 수 있습니다. 공동 집필할 논문을 같은 그룹에 공유하면 새 구성원도 해당 프로젝트에서 그룹의 권한을 물려받습니다.
- **공유** — 공동 저자에게는 편집 권한을 주고 다른 동료는 검토자로 초대할 수 있습니다. 검토자가 댓글을 달거나 수정을 제안하면 편집자가 반영할 내용을 결정합니다.
- **기록** — 투고 전에 설명과 함께 버전을 저장하세요. 기록에서 특정 버전의 변경만 되돌리면 이후에 편집한 내용 중 충돌하지 않는 부분은 유지됩니다.
- **Git** — 개인 토큰으로 프로젝트를 복제해 로컬에서 편집하세요. 공동 저자가 브라우저에서 작업했다면 변경 사항을 먼저 가져온 다음 `main`에 푸시하세요.
- **저장 및 복구** — 서버에 변경 사항이 저장됐는지 확인하세요. 연결이 끊기면 브라우저에 복구용 사본이 남을 수 있습니다.
- **저장소 및 백업** — WebDAV 폴더(Nextcloud, NAS 등)로 매일 또는 매주 백업합니다.
- **유지 관리** — ColTex CLI로 서비스를 확인하고 중단된 업데이트를 복구하며 시작 오류를 진단할 수 있습니다.

## AI 에이전트

소스나 PDF에서 문단을 선택해 AI 에이전트에게 수정을 요청하세요. 수동 모드에서는 개인 초안을 시험 컴파일한 뒤 변경 내용을 검토할 수 있습니다. 컴파일 로그를 바탕으로 오류 원인을 찾을 수도 있습니다.

- **대화와 인용** — 여러 구절을 한 번에 인용하거나 답변 일부를 선택해 추가 질문을 하세요. 대화 검색, 특정 대화 차례로 이동, 전체 화면, 컨텍스트 사용량 확인을 지원합니다. 긴 대화는 `/compact`로 요약하세요.
- **권한** — 수동 모드에서는 최근 변경과 전체 대기 목록을 전환하며 선택한 항목만 적용합니다. 자동 모드는 답변이 끝나면 초안을 적용합니다. 전체 액세스에서는 파일 삭제, 이동, 이름 변경도 즉시 실행할 수 있습니다.
- **컴파일 확인** — 적용할 때는 먼저 버전을 저장하고 다시 컴파일합니다. 빌드 결과가 나빠지면 변경 내용이 자동으로 되돌려집니다.
- **Skill** — 연구실의 작성 규칙을 Skill로 저장하고 모든 프로젝트에서 `/lab-style`으로 불러오세요.
- **AI 서비스** — 관리자는 API 키나 지원되는 구독 계정으로 모델을 연결하거나 직접 호스팅하는 Ollama와 vLLM을 사용할 수 있습니다.
- **모델 선택** — 모델 자동 선택 시 Judge가 요청을 Light 또는 Strong으로 보냅니다. 관리자는 역할별 추론 강도를 설정하고 검증된 [Pi 런타임](../docs/i18n/ko/operations/pi-runtime.md) 버전으로 전환할 수 있습니다.
- **AI 그룹** — AI 그룹별 모델 접근 권한과 개인별 사용량을 관리하고 일간, 주간 또는 월간 한도를 설정하세요.
- **MCP** — 접근 범위를 제한한 토큰으로 Codex, Claude Code 또는 Cursor를 연결하세요. 수동 모드에서는 기존 파일에 대한 편집이 수정 제안으로 표시됩니다.

웹 검색은 기본적으로 꺼져 있습니다. 현재 대화에서 켜면 수동 검토가 필수이며, 웹 콘텐츠를 사용한 대화는 검색을 꺼도 수동 검토가 필요합니다.

프로젝트와 이력은 내 서버에 저장되고 TeX는 네트워크가 차단된 컨테이너에서 실행됩니다. 외부 AI 서비스에 프롬프트와 관련 프로젝트 내용이, 검색 서비스에 검색어가 전달될 수 있습니다.

<a id="guides"></a>
## 가이드

[공식 웹사이트에서 온라인 문서를 확인하세요](https://coltexeditor.github.io/ko/docs/). 사용 중인 버전의 안내는 프로필 메뉴에서 **도움말 문서**를 여세요.

[집필 및 검토](../docs/i18n/ko/guides/writing.md) · [팀 설정](../docs/i18n/ko/guides/teams.md) · [운영 및 유지 관리](../docs/i18n/ko/guides/maintenance.md) · [전체 문서](../docs/i18n/ko/README.md) · [소스에서 빌드 (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## 감사의 말

- [Overleaf](https://github.com/overleaf/overleaf)(AGPL-3.0) — ColTex는 Overleaf의 로그 파서와 설명, LaTeX 언어 지원, 비주얼 편집기, 표 편집기, 맞춤법 검사, 단어 수 기능을 이식했습니다. 이식한 모든 파일은 [NOTICE](../NOTICE)에 나열되어 있습니다.
- [Pi](https://github.com/earendil-works/pi)(`pi-ai`, `pi-agent-core`) — AI 에이전트를 뒷받침하는 모델 제공업체 연결과 에이전트 루프.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck)(AGPL-3.0) — 제공업체 상태 추적과 자동 모델 선택은 이 프로젝트를 바탕으로 했습니다.
- [Yjs](https://github.com/yjs/yjs)와 [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons)(MIT) — 제공업체 로고. 상표는 각 소유자에게 있으며 서비스를 식별하는 용도로만 사용합니다.

<a id="license"></a>
## 라이선스

[AGPL-3.0](../LICENSE). 수정한 ColTex를 네트워크로 다른 사람에게 제공한다면 그 소스 코드를 제공해야 합니다. 서드파티 코드는 각자의 라이선스를 따릅니다. [NOTICE](../NOTICE)를 참고하세요.
