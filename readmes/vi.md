<h1 align="center">ColTex</h1>
<p align="center">
  <strong>Trình soạn thảo LaTeX cộng tác tự lưu trữ, có sẵn tác tử AI</strong><br>
  Cùng viết bài theo thời gian thực, thảo luận các chỉnh sửa ngay trong văn bản và kiểm tra bố cục trên bản PDF bên cạnh.
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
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
  <a href="./vi.md"><kbd><b>Tiếng Việt</b></kbd></a>
  <a href="./id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/vi/">Trang chủ và bản demo</a> · <a href="#quick-start">Bắt đầu nhanh</a> · <a href="#configure">Cộng tác</a> · <a href="https://coltexeditor.github.io/vi/docs/">Hướng dẫn</a> · <a href="../CHANGELOG.md">Nhật ký thay đổi</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Phiên bản mới nhất"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Bắt đầu nhanh

Đã nhận lời mời? Chỉ cần mở liên kết trong trình duyệt. Chỉ người vận hành máy chủ mới cần cài ColTex.

Bản tiêu chuẩn cần Linux hoặc macOS, Docker, 2 lõi CPU và 4 GB bộ nhớ. Nên dành 20 GB dung lượng trống.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Chọn ngôn ngữ và phiên bản TeX Live. Sau khi cài đặt xong, hãy mở địa chỉ hiển thị trong cửa sổ dòng lệnh để tạo tài khoản quản trị. Dùng HTTPS, Tailscale hoặc Cloudflare Tunnel khi truy cập từ xa.

Trên máy chủ, mở `http://localhost:3690`. Các máy trong mạng LAN cũng có thể truy cập cổng này. Để giới hạn truy cập ở máy này, đặt `COLTEX_BIND=127.0.0.1` trong `.env` rồi chạy `coltex start`. Tắt cả đường hầm và proxy ngược.

<a id="why"></a>
<a id="features"></a>
## Soạn thảo và tài liệu tham khảo

Nhập tệp ZIP từ Overleaf hoặc chọn một trong 60 mẫu, bao gồm IEEE, ACM, Springer LNCS, Elsevier và REVTeX. Khi đổi tạp chí, bạn có thể chuyển bản thảo sang mẫu mới. Xuất bài viết dưới dạng PDF, tệp ZIP chứa mã nguồn hoặc tài liệu Word.

- **Trình soạn thảo** — Trình soạn thảo mã nguồn (CodeMirror) và trình soạn thảo trực quan với trình chỉnh sửa bảng và hộp thoại chèn hình của Overleaf, thanh công cụ, bảng ký hiệu, dàn ý và đường dẫn điều hướng.
- **Công cụ viết** — Tự động hoàn thành LaTeX, kiểm tra mã, xem trước công thức, kiểm tra chính tả cho nhiều ngôn ngữ, đếm từ, tìm và thay thế trên toàn dự án, và tổ hợp phím Vim hoặc Emacs.
- **Điều hướng** — Kéo các thẻ để sắp xếp lại. Nhấn `Ctrl+P` (`⌘P` trên Mac) rồi nhập `main.tex:42` để đến dòng 42 hoặc `>` để tìm lệnh.
- **Tài liệu tham khảo** — Trích dẫn từ tệp `.bib`, dán DOI hoặc mã arXiv, hay tìm trên Crossref và arXiv. Đồng bộ bộ sưu tập Zotero để cập nhật danh mục tài liệu tham khảo.

## Biên dịch và xem trước PDF

- **Cài đặt dự án** — Khi bạn mở một chương, ColTex tự tìm tài liệu chính chứa chương đó. Bạn cũng có thể chỉ định tài liệu chính trong cài đặt dự án.
- **Trình biên dịch** — Biên dịch bằng latexmk trên TeX Live đầy đủ. Trình biên dịch (pdfLaTeX, XeLaTeX hoặc LuaLaTeX) được chọn dựa trên tài liệu, kể cả tiếng Trung (ctex, xeCJK).
- **Mã nguồn và PDF** — Xem trước PDF với SyncTeX theo cả hai chiều, kể cả trong một cửa sổ riêng. Lỗi biên dịch được gạch chân trong mã nguồn, kèm gợi ý bằng ngôn ngữ dễ hiểu.
- **PDF** — Tìm kiếm trong PDF, thu phóng hoặc đọc hai trang cạnh nhau. Nhấn vào trạng thái biên dịch để xem lỗi, cảnh báo và nhật ký đầy đủ hoặc tải các tệp như `output.bbl`.

<a id="configure"></a>
## Cộng tác

Theo dõi con trỏ của đồng tác giả, thảo luận qua bình luận hay trò chuyện trong dự án, chấp nhận hoặc từ chối đề xuất. So sánh các phiên bản trong lịch sử.

- **Lời mời** — Quản trị viên tạo liên kết dùng một lần cho từng người. Quản trị viên nhóm quản lý những người mình mời.
- **Nhóm** — Phòng nghiên cứu có thể chia sẻ mẫu luận văn với nhóm để mỗi sinh viên tạo một dự án riêng. Khi cả nhóm cùng viết chung một bài báo, thành viên mới sẽ kế thừa vai trò của nhóm trong dự án được chia sẻ.
- **Chia sẻ** — Cấp quyền chỉnh sửa cho đồng tác giả và mời một đồng nghiệp duyệt bài. Người duyệt có thể bình luận và đề xuất thay đổi. Biên tập viên quyết định đề xuất nào được áp dụng.
- **Lịch sử** — Lưu phiên bản kèm ghi chú trước khi nộp bài. Trong lịch sử, bạn có thể hoàn tác thay đổi của một phiên bản mà vẫn giữ các chỉnh sửa về sau không xung đột.
- **Git** — Dùng mã truy cập cá nhân để sao chép dự án và chỉnh sửa trên máy. Nếu đồng tác giả đã sửa trên trình duyệt, hãy kéo các thay đổi về trước khi đẩy lên `main`.
- **Lưu và khôi phục** — Kiểm tra xem máy chủ đã lưu thay đổi chưa. Khi mất kết nối, trình duyệt có thể giữ một bản sao cục bộ.
- **Lưu trữ & sao lưu** — sao lưu hằng ngày hoặc hằng tuần vào một thư mục WebDAV (Nextcloud, NAS…).
- **Bảo trì** — Dùng CLI ColTex để kiểm tra dịch vụ, tiếp tục cập nhật bị gián đoạn và chẩn đoán lỗi khởi động.

## Tác tử AI

Chọn đoạn văn trong mã nguồn hoặc PDF và yêu cầu tác tử AI chỉnh sửa. Ở chế độ thủ công, tác tử biên dịch thử bản nháp riêng trước khi bạn duyệt. Tác tử cũng có thể tìm nguyên nhân lỗi từ nhật ký biên dịch.

- **Hội thoại** — Trích nhiều đoạn trong một câu hỏi hoặc chọn một phần câu trả lời để hỏi tiếp. Tìm cuộc trò chuyện, chuyển đến một lượt, mở toàn màn hình, xem mức sử dụng ngữ cảnh và tóm tắt cuộc trò chuyện dài bằng `/compact`.
- **Quyền hạn** — Ở chế độ thủ công, bạn có thể xem các thay đổi mới nhất hoặc tất cả thay đổi đang chờ và áp dụng phần đã chọn. Chế độ tự động áp dụng bản nháp khi trả lời xong. Toàn quyền còn cho phép xóa, di chuyển và đổi tên tệp ngay lập tức.
- **Kiểm tra biên dịch** — Khi áp dụng, một phiên bản được lưu trước và dự án được biên dịch lại. Nếu kết quả biên dịch tệ hơn, thay đổi sẽ tự động được hoàn nguyên.
- **Skill** — Lưu quy tắc viết của nhóm thành một skill và gọi bằng `/lab-style` trong mọi dự án.
- **Dịch vụ AI** — Quản trị viên có thể kết nối mô hình bằng khóa API, gói đăng ký được hỗ trợ hoặc máy chủ riêng chạy Ollama hay vLLM.
- **Chọn mô hình** — Khi chọn mô hình tự động, Judge chuyển từng yêu cầu đến Light hoặc Strong. Quản trị viên đặt mức suy luận cho từng vai trò và chuyển giữa các phiên bản [môi trường chạy Pi](../docs/i18n/vi/operations/pi-runtime.md) đã kiểm thử.
- **Nhóm AI** — Quản lý quyền dùng mô hình theo nhóm, theo dõi mức dùng từng người và đặt hạn mức theo ngày, tuần hoặc tháng.
- **MCP** — Kết nối Codex, Claude Code hoặc Cursor bằng mã truy cập có phạm vi giới hạn. Ở chế độ thủ công, các chỉnh sửa trên tệp hiện có được ghi nhận dưới dạng đề xuất.

Tìm kiếm web mặc định tắt. Khi bật cho cuộc trò chuyện hiện tại, bạn phải duyệt thủ công. Nếu cuộc trò chuyện đã dùng nội dung web thì vẫn phải duyệt sau khi tắt tìm kiếm.

Máy chủ lưu dự án và lịch sử. TeX chạy trong vùng chứa không có kết nối mạng. Nhà cung cấp AI bên ngoài có thể nhận lời nhắc và nội dung liên quan của dự án. Dịch vụ tìm kiếm nhận truy vấn.

<a id="guides"></a>
## Hướng dẫn

[Đọc tài liệu trực tuyến trên trang web của chúng tôi](https://coltexeditor.github.io/vi/docs/). Để xem hướng dẫn cho phiên bản đang dùng, hãy mở **Tài liệu trợ giúp** từ menu ảnh đại diện.

[Viết và duyệt](../docs/i18n/vi/guides/writing.md) · [Cài đặt nhóm](../docs/i18n/vi/guides/teams.md) · [Vận hành và bảo trì](../docs/i18n/vi/guides/maintenance.md) · [Tất cả tài liệu](../docs/i18n/vi/README.md) · [Dựng từ mã nguồn (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## Lời cảm ơn

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — ColTex chuyển thể bộ phân tích nhật ký và các gợi ý, hỗ trợ ngôn ngữ LaTeX, trình soạn thảo trực quan, trình chỉnh sửa bảng, kiểm tra chính tả và đếm từ của Overleaf. Mọi tệp được chuyển thể đều được liệt kê trong [NOTICE](../NOTICE).
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — các nhà cung cấp mô hình và vòng lặp tác tử đứng sau tác tử AI.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — việc theo dõi tình trạng nhà cung cấp và tự động chọn mô hình được chuyển thể từ dự án này.
- [Yjs](https://github.com/yjs/yjs) và [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — logo của các nhà cung cấp. Nhãn hiệu thuộc về chủ sở hữu của chúng và chỉ dùng để nhận diện dịch vụ.

<a id="license"></a>
## Giấy phép

[AGPL-3.0](../LICENSE). Nếu bạn vận hành một bản ColTex đã sửa đổi cho người khác qua mạng, bạn phải cung cấp cho họ mã nguồn của bản đó. Mã của bên thứ ba giữ giấy phép riêng; xem [NOTICE](../NOTICE).
