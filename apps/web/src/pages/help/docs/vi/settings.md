# Cài đặt

Nhấp vào ảnh đại diện của bạn ở góc dưới bên trái và chọn **Cài đặt**.

Khi thanh bên đang mở, nhấn `/` để tìm các trang bạn có quyền truy cập hoặc mục như “mật khẩu” hay “ngôn ngữ”. Nhấn `↓` để đến kết quả đầu tiên và `Enter` để mở.

- **Tài khoản**: tên hiển thị của bạn (hiện cho cộng tác viên, trong bình luận và trong lịch sử), màu ảnh đại diện của bạn (cũng là màu con trỏ của bạn trong trình soạn thảo; **Tự động** là màu do ColTex chọn), và mật khẩu của bạn. Khi đổi mật khẩu, bạn có thể đăng xuất trên các thiết bị khác. Mật khẩu cần từ 8 ký tự trở lên, có một chữ hoa, một chữ thường và một chữ số; ký hiệu là không bắt buộc. Mức đánh giá hiện ra khi bạn gõ (yếu, trung bình, khá, mạnh) tăng theo độ dài và ký hiệu. Đăng ký và việc quản trị viên đặt lại mật khẩu cũng theo cùng quy tắc. Chỉ quản trị viên mới đổi được email đăng nhập của bạn. Xác minh 2 bước và hoạt động đăng nhập của bạn cũng nằm trên trang này (xem bên dưới). Nhấn ảnh đại diện trong **Tài khoản** để tải lên, thay hoặc xóa ảnh.
- **Giao diện** — Có 6 giao diện và 14 ngôn ngữ. Trước khi đăng nhập, ColTex dùng ngôn ngữ và chế độ sáng hoặc tối của trình duyệt. Sau đó, ngôn ngữ và giao diện đã lưu trong tài khoản được ưu tiên. Trang PDF vẫn có nền trắng.
- **Dịch vụ đồng bộ**: kết nối tài khoản Zotero của bạn (xem [Tài liệu tham khảo](#/help/references)), và tạo cũng như thu hồi token git (xem [Tệp](#/help/files)): mỗi token dùng cho Git, MCP hoặc cả hai, đọc và ghi hoặc chỉ đọc, cho tất cả hoặc một số dự án của bạn, có thời hạn. Hãy dùng một token cho mỗi máy tính, để có thể thu hồi riêng từng token.
- **Nhóm**: các nhóm bạn tham gia, lời mời đang chờ trả lời và tạo nhóm mới; xem bên dưới.
- **Agent**: mức dùng AI của bạn trong 7, 30 hoặc 90 ngày qua (yêu cầu, token, chi phí, theo ngày và theo mô hình) và phần còn lại trong giới hạn của bạn (khi bạn có tác tử AI), những gì tác tử AI được phép thay đổi thay bạn (**Quyền**), và kết nối các tác tử AI của riêng bạn qua **MCP**, kèm token của chúng; xem [Tác tử AI](#/help/ai).
- **Skill AI** (khi bạn có tác tử AI): skill của riêng bạn, các skill tích hợp sẵn, và cuộc trò chuyện với tác tử AI để viết skill; xem [Tác tử AI](#/help/ai).

## Nhóm

**Cài đặt → Nhóm** liệt kê các nhóm bạn tham gia. Có thể chia sẻ một dự án với cả nhóm (xem [Cộng tác](#/help/collaboration)), và quản trị viên chia sẻ mẫu với các nhóm (xem [Mẫu](#/help/templates)).

- Ai cũng có thể tạo nhóm: **Tạo nhóm** rồi đặt tên. Bạn là chủ sở hữu.
- Chủ sở hữu mời bất kỳ ai có tài khoản trên máy chủ này qua **Mời ai đó theo tên hoặc email**. Người đó nhận thông báo và tham gia bằng **Tham gia** trong mục **Lời mời** ở trang này, hoặc từ chối bằng **Từ chối**. Trước đó họ hiện là **Đã mời**, và chủ sở hữu có thể **Rút lại lời mời**.
- Trong menu ⋯ của một thành viên, chủ sở hữu có thể **Đặt làm chủ sở hữu** (hoặc **Đặt làm thành viên**) và **Xóa**. Menu ⋯ của nhóm có **Đổi tên** và **Xóa nhóm** cho chủ sở hữu, cùng **Rời nhóm**.
- Nhóm luôn có chủ sở hữu: chủ sở hữu cuối cùng phải đặt người khác làm chủ sở hữu trước khi rời đi, hoặc xóa nhóm.
- Rời nhóm, bị xóa khỏi nhóm hoặc nhóm bị xóa khiến bạn mất các dự án được chia sẻ với nhóm, trừ những dự án bạn được thêm riêng.

## Xác minh 2 bước

Khi bật xác minh 2 bước, sau mật khẩu, việc đăng nhập sẽ yêu cầu một mã từ ứng dụng xác thực trên điện thoại của bạn (Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden…). Đây là lựa chọn của riêng bạn; không ai khác bật được thay bạn.

1. Trong **Cài đặt → Tài khoản**, ở mục **Xác minh 2 bước**, nhấp **Bật** và nhập mật khẩu của bạn.
2. Quét mã QR bằng ứng dụng (hoặc nhập khóa thiết lập vào ứng dụng), rồi nhập mã 6 chữ số mà ứng dụng hiển thị.
3. Lưu 10 **mã khôi phục** (sao chép, hoặc tải xuống dưới dạng tệp). Nếu mất điện thoại, mỗi mã giúp bạn đăng nhập một lần thay cho mã từ ứng dụng. Các mã chỉ hiển thị lúc này.

Khi đăng nhập, sau mật khẩu, hãy nhập mã từ ứng dụng, hoặc nhấp **Dùng mã khôi phục**. **Không hỏi lại trên thiết bị này trong 30 ngày** bỏ qua bước nhập mã trong trình duyệt đó. **Tạo mã khôi phục mới** thay thế các mã cũ (hãy cất giữ các mã mới); **Tắt** quay lại chỉ dùng mật khẩu. Token Git và MCP vẫn hoạt động như trước.

> Mất cả điện thoại lẫn mã khôi phục? Quản trị viên hệ thống có thể tắt xác minh 2 bước cho tài khoản của bạn trên máy chủ (`coltex reset-2fa <email>`); sau đó bạn đăng nhập bằng mật khẩu và có thể bật lại.

## Hoạt động đăng nhập

**Hoạt động đăng nhập** ở cuối **Cài đặt → Tài khoản** liệt kê các lần đăng nhập vào tài khoản của bạn, mới nhất trước: thời điểm, kết quả (đã đăng nhập, sai mật khẩu, sai mã, bị từ chối), trình duyệt và hệ điều hành, và địa chỉ cùng vị trí của nó: mạng cục bộ, Tailscale, hoặc với địa chỉ trên internet là quốc gia, vùng, thành phố và nhà mạng. Vị trí được tra từ một cơ sở dữ liệu trên máy chủ; địa chỉ không bao giờ được gửi đi nơi khác để tra cứu. Bản ghi được giữ 90 ngày.

Cài đặt trình soạn thảo (cỡ chữ, màu, Vim…) nằm trong **Cài đặt** ở cuối thanh bên trái của trình soạn thảo; xem [Trình soạn thảo](#/help/editor).
