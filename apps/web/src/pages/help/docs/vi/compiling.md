# Biên dịch và PDF

Nhấp **Biên dịch lại** hoặc nhấn `Mod+S` / `Mod+Enter`. Tự động biên dịch được bật sẵn và sẽ biên dịch khi bạn ngừng gõ.

## Trình biên dịch và tài liệu chính

Cài đặt dự án có **Trình biên dịch** và **Tài liệu chính**:

- **Tự động** (mặc định cho dự án mới): được chọn ở mỗi lần biên dịch dựa trên tài liệu. XeLaTeX khi phần mở đầu (cùng các tệp nó `\input` và các tệp `.sty`/`.cls` riêng của dự án) nạp `ctex`, `xeCJK`, `fontspec`, `unicode-math` và các gói tương tự, hoặc lớp là `ctexart`/`ctexbook` v.v.; LuaLaTeX khi nó nạp `luacode` hoặc `luatexja`; còn lại là pdfLaTeX. Một dòng đầu tiên `% !TEX program = xelatex`, hoặc một tệp `latexmkrc` trong dự án, sẽ quyết định thay.
- **pdfLaTeX**: lựa chọn thông thường cho tài liệu tiếng Anh.
- **XeLaTeX**: cần cho tiếng Trung (ctex) và phông chữ hệ thống.
- **LuaLaTeX**: cũng hỗ trợ phông chữ hệ thống.

Khi chọn một trình biên dịch cụ thể, trình đó luôn được dùng, không tự phát hiện.

> Với tiếng Trung, hãy nạp `\usepackage[UTF8]{ctex}` (hoặc dùng lớp `ctexart`) và Tự động sẽ chuyển sang XeLaTeX. Văn bản tiếng Trung không có ctex sẽ lỗi dưới pdfLaTeX với thông báo “Unicode character … not set up for use with LaTeX”.

Trong **Tài liệu chính**, chế độ tự động ưu tiên chỉ thị `% !TeX root` hợp lệ rồi đến tài liệu độc lập đang mở. Nếu nhiều tài liệu cùng chứa một chương, hệ thống ưu tiên tài liệu mặc định của dự án trong số đó, tiếp theo là `main.tex`, đường dẫn ít cấp nhất và thứ tự chữ cái. Lựa chọn cố định áp dụng cho cả dự án.

Việc biên dịch dùng TeX Live đầy đủ với latexmk, công cụ chạy LaTeX, BibTeX/Biber và tạo chỉ mục bao nhiêu lần cần thiết. Quá trình biên dịch chạy cách ly, không có truy cập mạng, và shell escape bị hạn chế.

## Tùy chọn biên dịch

Mũi tên cạnh **Biên dịch lại** có:

- **Tự động biên dịch**: biên dịch khi bạn ngừng gõ (mỗi dự án chỉ một lần biên dịch tại một thời điểm, dù bao nhiêu người đang gõ).
- **Chế độ biên dịch**: Bình thường hoặc Nhanh [nháp]. Chế độ nháp bỏ qua hình ảnh và nhanh hơn.
- **Xử lý lỗi biên dịch**: dừng ở lỗi đầu tiên, hoặc cố biên dịch dù có lỗi.
- **Xóa bộ nhớ đệm và biên dịch lại**: khi kết quả biên dịch có vẻ sai, xóa các tệp phụ trợ và biên dịch lại từ đầu.

Các tùy chọn này được lưu theo từng dự án trong trình duyệt này.

## Nhật ký

Trạng thái biên dịch bên dưới PDF cho biết số lỗi và cảnh báo. Nhấp vào đó để xem lỗi, cảnh báo và các vấn đề dàn trang.

- mỗi mục có thông báo LaTeX, và với các vấn đề thường gặp còn có giải thích (chẳng hạn thiếu gói thì nêu tên gói cần thêm);
- nhấp vào một mục để nhảy tới tệp và dòng của nó;
- nhật ký gốc cũng có ở đó, và AI có thể giải thích hoặc sửa các lỗi.

Tìm theo thông báo, lệnh hoặc `file.tex:42`. Nhấn Enter để đến kết quả tiếp theo có vị trí trong mã nguồn hoặc Shift+Enter để về kết quả trước.

Mở **Tệp biên dịch** để xem trước, sao chép hoặc tải xuống các tệp của lần biên dịch này như `output.aux` và `output.bbl`.

Liên kết trong nhật ký đến tệp biên dịch hiện có sẽ mở đúng dòng trong bản xem trước chỉ đọc.

Bạn có thể tải xuống từng tệp hoặc chọn **ZIP** để tải xuống tất cả các tệp hiện có của lần biên dịch này. Bản xem trước tải 2 MiB đầu tiên. Bạn có thể tải phần tiếp theo hoặc toàn bộ tệp. **Sao chép tất cả** sẽ tải toàn bộ tệp trước khi sao chép. Trong bản xem trước, nhấn `Mod+F` để tìm trong phần văn bản đã tải.

Khi gửi bài cho tạp chí, nếu BibTeX đã tạo môi trường `thebibliography` trong `output.bbl`, bạn có thể dùng môi trường đó thay cho `\bibliography{…}` trong bản sao của bản thảo. Cách này không áp dụng cho định dạng `.bbl` của Biber.

> Khi biên dịch thất bại, PDF của lần biên dịch thành công gần nhất vẫn được giữ trên màn hình.

## Giữa mã nguồn và PDF

- **Mã nguồn → PDF**: khi con trỏ ở trong mã nguồn, nhấp **Định vị** trên thanh PDF (hoặc “Đến vị trí trong PDF” trong menu chuột phải); PDF sẽ cuộn tới đó và tô sáng vị trí.
- **PDF → mã nguồn**: nhấp đúp vào PDF; trình soạn thảo mở tệp tại dòng đó.
- **Liên kết trong PDF**: trích dẫn, tham chiếu đến hình, bảng, phương trình, mục và mục lục sẽ nhảy đến đúng chỗ trong PDF (cần `hyperref`); địa chỉ web mở trong thẻ mới.

## Bố cục

Nhấn `Mod+P` để mở tệp gần đây hoặc tìm theo đường dẫn. Kéo thẻ để sắp xếp. Khi quay lại, vị trí con trỏ và vị trí cuộn được khôi phục.

Nhập `chapter.tex:42` để mở tệp ở dòng 42 hoặc `:42` để đến dòng đó trong tệp hiện tại. Nhập `>` để tìm lệnh hoặc mở bảng lệnh bằng `Mod+K`. `Mod+Alt+J` hiển thị vị trí con trỏ trong PDF. Mỗi thẻ soạn thảo điều khiển cửa sổ PDF riêng.

Nhấn Enter để xác nhận số trang. Dùng − và + hoặc nhấn phần trăm để chọn tỉ lệ (**Vừa chiều rộng** / **Vừa trang**). Kéo thanh bên dưới và bên phải khi phóng to. Dùng kính lúp để tìm trong PDF (`Enter` để tới, `Shift+Enter` để lùi). Nhật ký và tệp biên dịch mở bên dưới PDF.

Chọn **Hai trang cạnh nhau** trong trình đơn thu phóng. Mỗi cửa sổ giữ nguyên cách hiển thị khi biên dịch lại.

Trình đơn chế độ xem bên phải thanh PDF hiển thị **Chỉ trình soạn thảo**, **Trình soạn thảo & PDF** cạnh nhau hoặc **Chỉ PDF**; trình duyệt này ghi nhớ lựa chọn. Kéo đường phân cách hết sang một bên cũng sẽ ẩn khung bên đó.

Chọn **Xem** → **Chỉ tác tử**. Dùng **Duyệt** để xem thay đổi chờ duyệt và **Quay lại trình soạn thảo** để về bố cục trước.

- Khi chỉ có trình soạn thảo, **Biên dịch lại** và bộ chuyển đó nằm ở cuối thanh công cụ của trình soạn thảo.
- **Đến vị trí trong PDF** từ trình soạn thảo sẽ hiện PDF khi nó đang ẩn.
- Trong cửa sổ hẹp (máy tính bảng hoặc điện thoại) chỉ đủ chỗ cho một khung tại một thời điểm, và các bảng bên (tệp, tìm kiếm…) sẽ che trình soạn thảo khi mở.

## PDF trong cửa sổ riêng

**Mở PDF trong cửa sổ mới** (trong trình đơn chế độ xem) mở PDF trong một cửa sổ riêng mà bạn có thể chuyển sang màn hình khác:

- Cửa sổ trình soạn thảo bỏ khung PDF và trình soạn thảo chiếm trọn cửa sổ; **Biên dịch lại** chuyển xuống cuối thanh công cụ của trình soạn thảo.
- Cửa sổ PDF có Biên dịch lại, trạng thái biên dịch, đến vị trí trong PDF và tải xuống. Nhấp đúp vào PDF ở đó sẽ nhảy tới mã nguồn trong cửa sổ trình soạn thảo.
- **Hiện PDF tại đây** trên thanh công cụ của trình soạn thảo, hoặc đóng cửa sổ, sẽ đưa khung PDF trở lại.

## Tải xuống

- Thanh PDF tải xuống PDF hiện tại.
- Nút tải xuống ở đầu cây thư mục tải các tệp mã nguồn của dự án dưới dạng .zip.
- Trong danh sách dự án, menu của một dự án (⋯) có **Tải xuống PDF**, sẽ biên dịch dự án trước, và **Tải xuống .zip** cho toàn bộ tệp mã nguồn.

## Xuất sang Word

Một số tạp chí chỉ nhận tệp Word. **Xuất sang Word…** trong menu của dự án (⋯) ở danh sách dự án, hoặc trong **Thao tác** của cài đặt dự án, chuyển dự án thành tệp .docx.

- Trang tiêu đề lấy từ chính tài liệu: tiêu đề, tác giả, đơn vị công tác, tác giả liên hệ, tóm tắt và từ khóa, với các lớp mà tính năng chuyển mẫu đọc được (Springer Nature `sn-jnl`, Elsevier, Elsevier CAS, OUP, BMC, IEEE, ACM, LNCS, REVTeX, `article`).
- Công thức toán trở thành phương trình Word. Word đánh số hình và bảng, hình PDF và EPS được chuyển thành ảnh, còn phương trình có số vẫn giữ số của mình nên `\eqref` vẫn trỏ đúng.
- Bảng trở thành bảng Word có thể chỉnh sửa, kể cả các ô đã gộp. Danh mục tài liệu tham khảo nằm ở chỗ của phần thư mục, dưới tiêu đề của nó (References hoặc tiêu đề do tài liệu đặt), và các trích dẫn liên kết đến mục tương ứng.
- **Kiểu trích dẫn**: **Giống tài liệu** theo kiểu tài liệu tham khảo mà tài liệu đang dùng. Bạn cũng có thể chọn APA, Vancouver, AMA, IEEE, Nature hoặc Chicago, hay một tệp `.csl` đã tải lên dự án.
- **Mẫu Word**: tải mẫu Word (`.docx`) của tạp chí lên dự án rồi chọn ở đây; tài liệu sẽ dùng các kiểu định dạng của mẫu đó. Mục này chỉ hiện khi dự án có tệp `.docx`.
- Hãy kiểm tra kết quả trước khi gửi: macro tự định nghĩa và bảng phức tạp có thể cần chỉnh lại trong Word. Hình vẽ TikZ không được chuyển đổi: hãy biên dịch chúng thành ảnh rồi chèn ảnh đó vào.
