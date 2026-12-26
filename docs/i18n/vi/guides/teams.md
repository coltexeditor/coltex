# Tạo nhóm nghiên cứu

[Tất cả tài liệu](../README.md) · [Viết và phản biện bài báo](./writing.md)

Một phòng nghiên cứu có thể mời các nhà nghiên cứu một lần, chia sẻ bài viết với nhóm của phòng và chỉ cấp cho người phản biện quyền truy cập bài viết đó. Bắt đầu bằng cách mở **Cài đặt** từ trình đơn ảnh đại diện.

## Mời người dùng vào máy chủ

Tài khoản đầu tiên là quản trị viên hệ thống. Trong **Quản lý người dùng → Lời mời**, hãy tạo liên kết dùng một lần, đặt thời hạn và nếu cần, giới hạn liên kết cho một địa chỉ email. Sao chép liên kết ứng với địa chỉ mà người nhận có thể truy cập. Bạn có thể thu hồi liên kết chưa dùng ngay trên trang này.

Quản trị viên hệ thống quản lý toàn bộ bản cài đặt và có thể chỉ định quản trị viên phụ trách từng nhóm. Quản trị viên nhóm có thể mời thành viên và quản lý những người mình đã mời. Người đã có tài khoản có thể chuyển thẳng đến bước nhận lời mời vào nhóm.

## Chia sẻ dự án với nhóm

1. Bất kỳ ai có tài khoản đều có thể mở **Cài đặt → Nhóm**, tạo nhóm và mời các tài khoản hiện có bằng tên hoặc địa chỉ email.
2. Người được mời chấp nhận lời mời trong **Nhóm → Lời mời**. Lời mời đang chờ không cấp quyền truy cập nhóm.
3. Trong dự án, chủ sở hữu mở **Chia sẻ**, chọn một nhóm mình tham gia, chọn vai trò rồi nhấp vào **+**. Chủ sở hữu cũng có thể mời trực tiếp từng tài khoản.

| Vai trò trong dự án | Thành viên có thể làm gì |
| --- | --- |
| Người xem | Đọc, bình luận, biên dịch và tải xuống |
| Người duyệt | Ngoài các thao tác trên, có thể đề xuất chỉnh sửa văn bản dưới dạng thay đổi được theo dõi |
| Người chỉnh sửa | Chỉnh sửa trực tiếp và quản lý tệp, chấp nhận hoặc từ chối đề xuất |
| Chủ sở hữu | Quản lý thành viên, chuyển quyền sở hữu và xóa dự án |

Thành viên mới được hưởng vai trò của nhóm ngay khi tham gia. Khi rời nhóm, họ mất quyền truy cập được cấp qua nhóm đó. Bạn có thể cấp riêng cho một thành viên vai trò khác và quyền này không phụ thuộc vào tư cách thành viên nhóm. Để gỡ quyền truy cập của một người, hãy kiểm tra cả mục của nhóm lẫn mục cá nhân trong **Chia sẻ**.

Quản trị viên có thể công bố dự án mình sở hữu dưới dạng mẫu và chia sẻ với các nhóm mình tham gia. Phòng nghiên cứu có thể duy trì một mẫu luận văn chung để từng thành viên bắt đầu dự án độc lập từ mẫu đó.

## Cho phép nhóm sử dụng AI

Nhóm AI kiểm soát mô hình và hạn mức sử dụng độc lập với việc chia sẻ dự án.

1. Quản trị viên hệ thống kết nối nhà cung cấp trong **Cài đặt → Quản lý AI → Dịch vụ AI**. Các lựa chọn gồm khóa API, đăng nhập bằng tài khoản thuê bao được hỗ trợ và điểm cuối tự lưu trữ như Ollama, vLLM hoặc LM Studio.
2. Trong **Mức dùng & quyền truy cập AI**, hãy tạo nhóm AI, chọn mô hình và thêm thành viên. Theo dõi mức sử dụng của từng người và đặt hạn mức theo ngày, tuần hoặc tháng. Chỉ quản trị viên hệ thống mới có thể dùng tác tử AI tích hợp mà không thuộc nhóm AI nào.
3. Để chọn mô hình tự động, hãy cấu hình mô hình phân loại, mô hình nhẹ và mô hình mạnh rồi đặt mức suy luận cho từng mô hình. Mô hình phân loại chuyển yêu cầu đến mô hình nhẹ hoặc mô hình mạnh. Xem [hướng dẫn về Pi](../operations/pi-runtime.md) để biết cách chọn môi trường chạy.

Quyền trong dự án vẫn có hiệu lực. Người xem hoặc người duyệt có quyền truy cập AI có thể đặt câu hỏi, nhưng tác tử AI tích hợp không thể thay họ sửa dự án đó.

## Quản lý máy chủ

- Trong **Tài khoản**, bạn có thể thiết lập xác minh 2 bước và xem hoạt động đăng nhập của mình. Quản trị viên hệ thống có thể xem các lần đăng nhập trên toàn hệ thống và kết thúc phiên trong **Đăng nhập**.
- **Tổng quan** hiển thị tổng mức sử dụng CPU và bộ nhớ của máy chủ ColTex, trình biên dịch, PostgreSQL và Valkey.
- Dùng **Mạng** để quản lý Tailscale và Cloudflare Tunnel. Trong **Lưu trữ & sao lưu**, bạn có thể lên lịch sao lưu WebDAV và bật mã hóa nếu cần. Xem [lưu trữ dự án](../operations/storage.md) và [sao lưu](../operations/backups.md) để biết cách dùng bộ nhớ cục bộ hoặc kho tương thích S3 và cách khôi phục dữ liệu.

<!-- source-sha256: b9a2db8c45a7cdd251c12fca48eacae923fae9dddec07b5d158699c1a902fcfa -->
