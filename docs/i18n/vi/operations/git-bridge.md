# Đồng bộ dự án bằng Git

[Tất cả tài liệu](../README.md) · [Vận hành máy chủ](./operations.md)

Sao chép URL dùng để nhân bản kho từ cài đặt dự án (`<your ColTex address>/api/git/<project id>.git`). Nhập tên người dùng bất kỳ và dùng mã truy cập cá nhân từ **Cài đặt → Dịch vụ đồng bộ** làm mật khẩu. Chọn quyền truy cập Git và giới hạn phạm vi ở những dự án cần dùng. Mã chỉ dành cho MCP không thể xác thực Git. Dùng trình quản lý thông tin xác thực của hệ điều hành và tránh đưa mã truy cập vào URL.

- Bạn cần quyền truy cập dự án để sao chép kho và kéo thay đổi. Mã chỉ đọc là đủ.
- Để đẩy thay đổi, bạn cần mã có quyền ghi và vai trò chủ sở hữu hoặc người chỉnh sửa. Cả phạm vi của mã lẫn quyền hiện tại của bạn trong dự án đều phải cho phép thao tác này.
- Hệ thống chỉ chấp nhận đẩy theo kiểu fast-forward vào `main`. Hãy kéo và hợp nhất các thay đổi đã thực hiện trong trình duyệt trước khi đẩy lại.
- Nếu xác thực thất bại, hãy kiểm tra mục đích, hạn dùng và phạm vi của mã. Thu hồi mã bị mất trong **Dịch vụ đồng bộ**. Thay mã hết hạn hoặc đã bị thu hồi và xóa thông tin cũ khỏi trình quản lý thông tin xác thực.

Nếu dùng proxy ngược, hãy bảo đảm `/api/git/` chấp nhận phần thân yêu cầu có dung lượng lớn để có thể đẩy hình ảnh và tệp PDF.

<!-- source-sha256: dce5b7e9262b3529db461c49a92b8a5a2fb160dc01e5cf4ab70ebaa4bdf46f55 -->
