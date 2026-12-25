# Tác tử AI

Mở **Agent** bên trái. Quản trị viên cấp quyền dùng mô hình. **Trò chuyện** được chia sẻ với nhóm dự án. Chỉ bạn xem được hội thoại với Agent.

## Tác tử AI làm được gì

Chọn một câu trong mã nguồn hoặc PDF và nhấn **Hỏi Agent**. Lặp lại để thêm nhiều đoạn. Chọn một phần câu trả lời và nhấn **Hỏi tiếp** để hỏi tiếp. Mở danh sách trên ô nhập để kiểm tra hoặc nhấn × để bỏ từng đoạn. Chỉ chọn văn bản thì chưa đính kèm. Nhấn vào tham chiếu như `main.tex:12` để mở mã nguồn.

- Trả lời câu hỏi về LaTeX và giải thích đoạn mã đã chọn.
- Giải thích hoặc sửa lỗi biên dịch (nhật ký cũng có nút “Sửa bằng AI”).
- Viết lại, trau chuốt hoặc dịch đoạn đã chọn.
- Cho cái nhìn tổng quan về dự án, tìm các nhãn không được tham chiếu, v.v.
- Xem các trang PDF để kiểm tra bố cục, như hình và bảng có nằm trong cột không, công thức có tràn ra không (với các mô hình xem được ảnh).

Tin nhắn kèm đường dẫn tệp và dòng con trỏ nếu có. Nhấn số lỗi để loại thông tin chẩn đoán hoặc dùng nút cạnh từng lỗi trong nhật ký để hỏi riêng. Thêm trích đoạn sẽ tắt chẩn đoán. Nhấn số lỗi để bật lại.

Trong một tin nhắn, tác tử AI có thể làm tối đa 60 bước (đọc, sửa, biên dịch, tìm kiếm…). Khi đến giới hạn, nó dừng lại và cho bạn biết đã làm gì và còn lại gì; gửi “tiếp tục” để nó làm tiếp.

## Quyền

Đổi **Quyền** trong **Cài đặt** → **Agent** hoặc trình đơn mô hình. Quyền đang áp dụng nằm dưới ô nhập. Tránh sửa cùng dòng một lúc.

- **Thủ công** (mặc định): thay đổi của tác tử AI được đưa vào một bản nháp, và không có gì thay đổi cho đến khi bạn áp dụng.
  1. **Duyệt** — **Thay đổi mới nhất** hiển thị các thay đổi trong lần chỉnh sửa bản nháp gần nhất. **Tất cả thay đổi** hiển thị mọi thay đổi đang chờ duyệt. Nhấn số dòng để đến bản gốc. Nếu bản gốc chưa thay đổi, bạn có thể từ chối hoặc chọn lại chỉnh sửa ngay cạnh dòng trong chế độ mã. Tệp chỉ thay đổi khi bạn áp dụng phần đã chọn. Dùng mũi tên để xem lần lượt các chỉnh sửa, bình luận hoặc khác biệt trong lịch sử.
  2. Chọn chỉnh sửa trong **Tất cả thay đổi** rồi nhấn **Áp dụng mục đã chọn**. Các thay đổi không được chọn sẽ bị loại bỏ.
  3. **Áp dụng mục đã chọn** lưu một phiên bản, áp dụng thay đổi rồi biên dịch. Nếu số lỗi tăng hoặc PDF biến mất, chỉ các thay đổi có thể hoàn tác an toàn mới được hoàn tác. Kiểm tra xung đột trong kết quả. Dừng biên dịch kiểm tra vẫn giữ các thay đổi đã áp dụng.
  4. **Hoàn tác** bỏ qua các tệp xung đột. Xem thẻ kết quả để biết thay đổi nào đã được hoàn tác.
- **Tự động** — Bản nháp được áp dụng khi trả lời xong với cùng bước kiểm tra và tùy chọn hoàn tác. Nếu bạn dừng câu trả lời hoặc ai đó sửa cùng dòng, bản nháp sẽ chờ xét duyệt.
- **Toàn quyền**: như Tự động, và tác tử AI còn có thể xóa, di chuyển và đổi tên tệp. Các thao tác này diễn ra ngay, không qua bản nháp; một phiên bản được lưu trước thao tác đầu tiên trong mỗi câu trả lời. Câu trả lời liệt kê chúng cùng với các tệp đã thay đổi.

Người xem và người duyệt có thể hỏi tác tử AI, nhưng nó không thể thay đổi gì thay họ.

## Web

Tìm kiếm web mặc định tắt. Bạn có thể bật cho cuộc trò chuyện hiện tại trong menu mô hình của tác tử. Chuyển cuộc trò chuyện hoặc tải lại trang sẽ tắt tính năng này.

Khi bạn bật tính năng này, tác tử AI có thể tìm trên web và đọc trang web: hướng dẫn tác giả hiện hành của một tạp chí, ghi chú phát hành của một gói, một nguồn để kiểm chứng một nhận định. Các mô hình của Anthropic, OpenAI và ChatGPT dùng tìm kiếm tích hợp của chính chúng; các mô hình khác dùng dịch vụ tìm kiếm mà quản trị viên đã kết nối. Những gì nó tìm và các trang nó đọc hiện thành các bước trong cuộc trò chuyện, và nó cho biết câu trả lời dựa trên những trang nào.

Dịch vụ tìm kiếm nhận truy vấn. Hãy tránh thông tin mật. Công cụ tìm kiếm bên ngoài của ColTex giới hạn truy vấn ở 128 ký tự.

Ai cũng có thể viết trang web, và trong đó có thể có những chỉ dẫn nhằm đánh lừa tác tử AI. Khi bật tìm kiếm hoặc khi cuộc trò chuyện chứa kết quả web, bạn phải duyệt thay đổi thủ công và tác tử không thể xóa hay di chuyển tệp. Các công cụ AI của bạn (MCP) vẫn theo quyền bạn đặt.

## Mô hình và suy nghĩ

- Chọn mô hình ở cuối bảng. Với **Tự động**, ColTex chọn mô hình nhẹ hoặc mạnh tùy theo câu hỏi.
- Khi chọn mô hình thủ công, bạn có thể đặt mức suy nghĩ trong cùng menu nếu mô hình hỗ trợ. Ở chế độ **Tự động**, quản trị viên đặt mức riêng cho từng vai trò trong ba vai trò.

## Cuộc trò chuyện và ngữ cảnh

- Các cuộc trò chuyện được lưu cho riêng bạn, theo từng dự án (người khác không bao giờ thấy). **Cuộc trò chuyện mới** bắt đầu một cuộc khác; **Cuộc trò chuyện** liệt kê các cuộc trước: mở, đổi tên hoặc xóa chúng. Mở lại một cuộc trò chuyện sẽ tiếp tục từ chỗ đã dừng; bản nháp chưa được áp dụng sẽ không được giữ, nên khi rời khỏi một cuộc trò chuyện có bản nháp, bạn sẽ được hỏi trước.
- Tìm theo tiêu đề trong **Cuộc trò chuyện**. Di chuột lên vạch bên trái để xem trước câu hỏi, rồi nhấn để chuyển đến đó. Có thể sao chép từng khối mã hoặc toàn bộ câu trả lời cuối.
- Chọn **Xem** → **Chỉ tác tử**. Dùng **Duyệt** để xem thay đổi chờ duyệt và **Quay lại trình soạn thảo** để về bố cục trước.
- Vòng tròn bên dưới ô nhập tin nhắn cho biết cuộc trò chuyện đang dùng bao nhiêu phần cửa sổ ngữ cảnh của mô hình (vd. `12k / 200k`). Nó chuyển sang màu hổ phách ở mức 70% và màu đỏ ở mức 90%.
- **Ngữ cảnh** hiển thị mức dùng và giới hạn. Tổng token tính cho cả cuộc trò chuyện. Tốc độ đầu ra (tok/s, kể cả chờ) và tỉ lệ trúng bộ nhớ đệm tính cho yêu cầu gần nhất. Trên màn hình hẹp, chạm **Ngữ cảnh**. Dấu gạch ngang nghĩa là thiếu dữ liệu.
- Xem hạn mức trong trình đơn mô hình và mức dùng 7, 30 hoặc 90 ngày trong **Cài đặt** → **Agent**. Khi hết hạn mức, hãy chờ kỳ sau.
- Gõ `/` trong ô nhập tin nhắn để dùng lệnh:
  - `/compact`: tóm tắt cuộc trò chuyện đến lúc này và tiếp tục từ bản tóm tắt, giải phóng ngữ cảnh. Các tin nhắn vẫn hiển thị; tác tử AI nhớ chúng qua bản tóm tắt.
  - `/new`: bắt đầu cuộc trò chuyện mới.
  - `/chats`: các cuộc trò chuyện trước.
- Ô nhập tin nhắn cao dần theo nội dung bạn gõ. Kéo mép trên để làm nó cao hơn (được ghi nhớ trong trình duyệt này, cả trong trò chuyện dự án); nhấp đúp vào mép để trở lại như cũ.

## Skill

Skill là một bộ hướng dẫn cho một công việc bạn làm đi làm lại, ví dụ “rút gọn tóm tắt cho vừa giới hạn của tạp chí” hoặc “kiểm tra mọi hình đều được tham chiếu”. Skill dùng định dạng Agent Skills (một tệp `SKILL.md` gồm tên, mô tả và hướng dẫn), nên các skill viết cho tác tử AI khác cũng dùng được ở đây.

- **Skill của bạn** nằm trong **Cài đặt → Skill AI**; chỉ bạn thấy chúng, và bạn có thể dùng chúng trong mọi dự án.
- Thêm các skill bạn đã có bằng **Nhập**: **Tải tệp lên** nhận một tệp `SKILL.md` cùng các tệp tham khảo của nó, hoặc một tệp `.zip` chứa các thư mục skill; **Tải thư mục lên** nhận thư mục của một skill, hoặc một thư mục chứa nhiều skill. Các script trong skill được giữ dưới dạng văn bản để tác tử AI đọc; không có gì trong skill bị chạy.
- Dùng một skill bằng cách gõ `/` và chọn nó, rồi thêm tin nhắn của bạn (`/polish-abstract keep it under 200 words`). Tác tử AI cũng đọc phần mô tả và tự nạp một skill khi yêu cầu của bạn phù hợp.
- Hãy nhờ tác tử AI biến một việc thành skill (“lưu cách chúng ta vừa sửa tài liệu tham khảo thành một skill”): nó soạn nháp skill trong cuộc trò chuyện, và bạn sửa hoặc lưu vào skill của bạn.
- Trong **Cài đặt → Skill AI**, các skill của bạn được liệt kê ở bên trái; chọn một skill để đọc hướng dẫn và tệp tham khảo của nó, hoặc **Tạo bằng AI** để mở cuộc trò chuyện với tác tử AI nhằm viết skill (**Cải thiện trong cuộc trò chuyện** trên một skill của bạn sẽ bắt đầu một tin nhắn về skill đó). Cuộc trò chuyện làm theo skill tích hợp sẵn **skill-creator**: nó hỏi bạn sẽ dùng skill ra sao, soạn nháp skill (kèm tệp tham khảo khi hữu ích), và có thể thử bản nháp trên đoạn văn bản bạn dán vào. Bản nháp chỉ được lưu khi bạn lưu; lưu với một tên bạn đã dùng sẽ hỏi trước khi thay thế. Cuộc trò chuyện được giữ cho đến khi bạn bắt đầu cuộc mới.
- ColTex có sẵn các skill tích hợp (liệt kê trong **Tích hợp sẵn**). Bạn có thể đọc và tải chúng xuống nhưng không thay đổi được; một skill của riêng bạn trùng tên sẽ được dùng thay thế.
  - **skill-creator**: viết skill (cuộc trò chuyện về skill làm theo nó).
  - **template-conversion**: hoàn tất việc chuyển mẫu: hỏi tạp chí hoặc hội nghị, tra cứu hướng dẫn tác giả và chỉnh bài cho phù hợp (**Mở và sửa bằng AI** sau khi chuyển sẽ dùng nó).

## Công cụ AI của riêng bạn (MCP)

Các công cụ AI như Claude Code, Codex, Cursor, VS Code (Copilot), Windsurf, Gemini CLI, Cline hay OpenCode có thể làm việc trực tiếp trên các dự án của bạn: liệt kê dự án, đọc và tìm trong tệp, chỉnh sửa tệp, biên dịch và đọc nhật ký, xem lịch sử, và đọc, thêm, trả lời bình luận. ColTex là một máy chủ MCP cho chúng, với một địa chỉ duy nhất cho mọi dự án của bạn; công cụ nêu tên dự án mà nó làm việc.

Trong **Cài đặt → Agent**, ở mục **Công cụ AI của bạn (MCP)**, chọn công cụ của bạn ở bên trái và làm theo ba bước: địa chỉ, một token (**Tạo token**; token chỉ hiện một lần), và cấu hình để sao chép, với cả hai đã được điền sẵn. Bất kỳ công cụ nào khác kết nối tới máy chủ MCP qua HTTP với một header chứa token cũng dùng được (**Khác**). Các ứng dụng chỉ chấp nhận máy chủ đăng nhập qua OAuth (như custom connector của Claude hoặc ChatGPT) hiện chưa kết nối được.

Những gì công cụ của bạn được phép thay đổi theo quyền của bạn trong **Cài đặt → Agent**:

- **Thủ công** (mặc định): chỉnh sửa của chúng trở thành đề xuất của bạn, mà bạn và cộng tác viên chấp nhận hoặc từ chối trong **Duyệt**. Tệp mới được tạo trực tiếp.
- **Tự động**: chỉnh sửa của chúng được áp dụng trực tiếp, như của chính bạn. Nếu theo dõi thay đổi đang bật cho bạn, chúng vẫn là đề xuất.
- **Toàn quyền**: như Tự động, và chúng còn có thể xóa, di chuyển và đổi tên tệp.

Trước thay đổi đầu tiên của một công cụ sau một khoảng thời gian, trạng thái của dự án được lưu thành một phiên bản, để bạn có thể quay lại. Công cụ của người duyệt chỉ có thể đề xuất thay đổi, công cụ của người xem chỉ có thể đọc và bình luận.

### An toàn

- Bất kỳ ai có token của bạn đều hành động với tư cách là bạn: hãy giữ nó như mật khẩu, và thu hồi nó trong danh sách token khi không còn cần (mỗi công cụ hoặc máy tính một token sẽ giúp việc này dễ dàng). Khi tạo, hãy chỉ cấp cho mỗi token những gì nó cần:
  - **Dùng cho**: Git, MCP, hoặc cả hai. Token chỉ tạo cho MCP không thể clone hay push, và ngược lại.
  - **Quyền truy cập**: **Chỉ đọc** cho phép công cụ liệt kê, đọc, tìm kiếm và biên dịch, nhưng không thay đổi tệp hay bình luận (và cho phép git clone và pull, không cho push), bất kể quyền của bạn là gì.
  - **Dự án**: tất cả dự án của bạn, hoặc chỉ những dự án bạn chọn; với token, các dự án khác coi như không tồn tại.
  - **Hết hạn**: sau 30 ngày, 90 ngày, một năm, hoặc không bao giờ. Token đã hết hạn sẽ ngừng hoạt động; hãy thu hồi nó và tạo token mới.
- ColTex chỉ trả lời công cụ của bạn; nó không bao giờ kết nối tới các máy chủ MCP khác. Công cụ của bạn còn làm được gì khác (một trình duyệt qua Playwright MCP, một terminal, các dịch vụ khác) là do công cụ và cài đặt của chính nó quyết định. Văn bản, bình luận và nhật ký của một dự án có thể do cộng tác viên của bạn viết, nên một công cụ đọc chúng có thể bị yêu cầu, ngay trong văn bản đó, làm điều gì đó bằng các khả năng khác của nó. ColTex yêu cầu các công cụ coi nội dung dự án là nội dung, không phải chỉ dẫn, nhưng chỉ công cụ của bạn mới thực thi được điều đó: hãy giữ bật các bước xác nhận của chính công cụ cho những thao tác bên ngoài ColTex, và dùng **Thủ công** khi công cụ còn có trình duyệt hoặc terminal.
- Một công cụ có trình duyệt đã đăng nhập vào ColTex sẽ hành động với toàn bộ quyền của bạn qua các trang web, không qua MCP, nên quyền ở trên không giới hạn nó ở đó. Hãy để những công cụ như vậy dùng một hồ sơ trình duyệt chưa đăng nhập.
