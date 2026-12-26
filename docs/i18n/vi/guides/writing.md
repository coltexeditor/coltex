# Viết và phản biện bài báo

[Tất cả tài liệu](../README.md) · [Tạo nhóm nghiên cứu](./teams.md)

## Bắt đầu bản thảo

Chọn **Dự án mới** để bắt đầu với một bài viết trống hoặc một trong 60 mẫu có sẵn thuộc 12 lĩnh vực. Để chuyển bài viết từ Overleaf, hãy tải tệp ZIP mã nguồn rồi nhập vào ColTex. Bạn có thể liên kết tệp từ dự án khác hoặc từ URL và dùng thẻ để sắp xếp dự án.

Bạn có thể chuyển đổi giữa chế độ chỉnh sửa mã nguồn và chế độ trực quan. Dùng dàn ý để chuyển giữa các mục, kéo thẻ để sắp xếp lại tệp và mở **Tìm kiếm** để thay thế văn bản trong toàn dự án. Trình chỉnh sửa cũng hỗ trợ xem trước phương trình, kiểm tra chính tả, đếm từ và các tổ hợp phím kiểu Vim hoặc Emacs.

| Thao tác | Phím tắt |
| --- | --- |
| Mở tệp tại một dòng cụ thể | Nhấn `Ctrl+P` hoặc `⌘P` rồi nhập `main.tex:42` |
| Chuyển đến dòng khác trong tệp hiện tại | Nhập `:42` trong cùng hộp chọn |
| Tìm lệnh | Nhập `>` trong hộp chọn hoặc nhấn `Ctrl+K` hay `⌘K` |
| Tìm vị trí con trỏ trên PDF | `Ctrl+Alt+J` hoặc `⌘⌥J` |
| Quay về mã nguồn | Nhấp đúp vào PDF |

## Kiểm tra kết quả biên dịch

**Cài đặt dự án → Tài liệu chính** mặc định là Tự động. ColTex làm theo chỉ thị `% !TeX root` hợp lệ, dùng tài liệu độc lập đang mở hoặc tài liệu chính có chứa chương đang xem. Nếu một chương có nhiều tài liệu cha, ColTex ưu tiên tài liệu mặc định của dự án trong số đó, sau đó đến `main.tex`, rồi đến đường dẫn có ít cấp thư mục nhất và cuối cùng là thứ tự bảng chữ cái. Chọn cố định một tài liệu chính nếu muốn dùng tài liệu đó trong toàn dự án.

Hệ thống chọn pdfLaTeX, XeLaTeX hoặc LuaLaTeX dựa trên tài liệu. Bạn cũng có thể tự chọn trong cài đặt dự án. Việc biên dịch dùng latexmk trong container không có kết nối mạng. Trình xem PDF hỗ trợ tìm kiếm, thu phóng, xem hai trang đối diện, mở cửa sổ riêng và chuyển qua lại giữa mã nguồn và PDF bằng SyncTeX.

Nhấp vào trạng thái biên dịch bên dưới PDF để xem lỗi và cảnh báo. Nếu biên dịch thất bại, bản PDF của lần biên dịch thành công gần nhất vẫn hiển thị. Xem nhật ký gốc để biết chi tiết. Trong **Tệp biên dịch**, bạn có thể xem trước, sao chép hoặc tải xuống các tệp như `output.bbl`, hoặc tải tất cả các tệp có sẵn dưới dạng ZIP.

## Trích dẫn và chia sẻ

- Thêm trích dẫn từ các tệp `.bib` trong dự án. Tìm trên Crossref và arXiv hoặc dán DOI hay mã arXiv vào **Tài liệu tham khảo**. Kết nối Zotero trong **Cài đặt → Dịch vụ đồng bộ** để nhập và đồng bộ thư viện hoặc bộ sưu tập.
- Dùng **Chia sẻ** để cấp [vai trò trong dự án](./teams.md#chia-sẻ-dự-án-với-nhóm). Bạn có thể thảo luận về một dòng trong bình luận, nhắc tên người cộng tác hoặc dùng trò chuyện trong dự án. Trong **Duyệt**, hãy chấp nhận hoặc từ chối các thay đổi được theo dõi. Dùng **Lịch sử** để so sánh các phiên bản, lưu một mốc kèm lời nhắn hoặc hoàn tác những thay đổi của một phiên bản.
- Để làm việc trên máy cục bộ, tạo mã truy cập Git trong **Dịch vụ đồng bộ** rồi sao chép dự án bằng địa chỉ trong **Cài đặt dự án**. Người chỉnh sửa và chủ sở hữu có thể đẩy thay đổi vào `main`. Nếu dự án dùng chung đã thay đổi kể từ lần kéo gần nhất, Git sẽ từ chối lần đẩy. Hãy kéo những thay đổi mới nhất, giải quyết mọi xung đột rồi đẩy lại. Xem [Cầu nối Git](../operations/git-bridge.md).
- Chuyển bản thảo sang mẫu của một tạp chí khác hoặc xuất dưới dạng PDF, tệp ZIP mã nguồn hay tài liệu Word.

## Xem lại bản nháp của AI

Chọn văn bản trong mã nguồn hoặc PDF rồi chọn **Hỏi Agent**. Bạn có thể thêm nhiều đoạn trích, đính kèm lỗi từ nhật ký biên dịch hoặc trích một phần câu trả lời để hỏi tiếp. Trò chuyện trong dự án được chia sẻ với người cộng tác. Các cuộc hội thoại với Agent chỉ có trong tài khoản của bạn. Bạn có thể tìm theo tiêu đề, chuyển đến một lượt trao đổi, mở **Chỉ tác tử** để có thêm không gian hoặc dùng `/compact` để tóm tắt cuộc trò chuyện dài.

| Quyền | Cách xử lý bản nháp |
| --- | --- |
| Thủ công (Mặc định) | Tác tử AI biên dịch thử bản nháp riêng tư. Trong **Duyệt**, hãy so sánh **Thay đổi mới nhất** với **Tất cả thay đổi**, chọn các chỉnh sửa rồi nhấp vào **Áp dụng mục đã chọn**. |
| Tự động | Tác tử AI áp dụng bản nháp sau khi trả lời. Nếu có xung đột chỉnh sửa hoặc quá trình bị dừng, bản nháp sẽ được giữ lại để bạn duyệt. |
| Toàn quyền | Cho phép thêm việc xóa, di chuyển và đổi tên tệp ngay lập tức mà không qua bản nháp. |

ColTex lưu một phiên bản trước khi áp dụng bản nháp, biên dịch lại rồi quay về trạng thái trước đó nếu kết quả biên dịch kém hơn. Sau khi áp dụng, bạn có thể dùng **Hoàn tác**.

Các nhà cung cấp bên ngoài có thể nhận được câu lệnh của bạn và nội dung liên quan trong dự án. Tìm kiếm trên web mặc định tắt. Khi bạn bật tính năng này trong trình đơn mô hình, truy vấn được gửi đến dịch vụ tìm kiếm đã cấu hình hoặc công cụ tìm kiếm của mô hình. Chuyển cuộc trò chuyện hoặc tải lại trang sẽ tắt tìm kiếm. Bạn phải duyệt thủ công khi tìm kiếm đang bật. Nếu cuộc trò chuyện đã dùng nội dung web, yêu cầu duyệt thủ công vẫn áp dụng sau khi tắt tìm kiếm.

Dùng **Cài đặt → Skill AI** để tạo hoặc nhập các chỉ dẫn có thể tái sử dụng theo định dạng Agent Skills. Gọi một skill bằng `/name`. Để dùng tác tử bên ngoài qua MCP, hãy tạo mã truy cập giới hạn phạm vi trong **Dịch vụ đồng bộ** và làm theo hướng dẫn ở **Cài đặt → Agent**. Ở chế độ Thủ công, chỉnh sửa qua MCP trên tệp hiện có sẽ trở thành đề xuất được theo dõi. Tệp mới được tạo trực tiếp.

<!-- source-sha256: c77b14612e35454992dd508e52cf10126c254fe2753313ec383287a2bd3691ef -->
