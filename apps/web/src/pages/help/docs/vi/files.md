# Tệp

## Cây thư mục

- **Tệp mới** · **Thư mục mới** · **Tải tệp lên** · **Thêm tệp liên kết** · **Tải xuống mã nguồn** (.zip)
- Kéo đường phân cách trên **Dàn ý tệp**. Di chuột lên biểu tượng liên kết để xem nguồn và trạng thái đồng bộ. Khi trạng thái chưa rõ, chưa thể xác nhận bản sao mới nhất.
- Kéo một tệp vào thư mục để di chuyển nó; nhấp đúp vào tên để đổi tên. Các tệp được thả từ máy tính của bạn sẽ được tải lên.
- Nhấp chuột phải vào tệp hoặc thư mục để tạo, tải lên, đổi tên hoặc xóa.
- Một chấm màu cạnh tệp nghĩa là có người khác đang mở tệp đó.

Các tệp đã xóa có thể được lấy lại từ lịch sử.

## Tệp liên kết

Tệp liên kết đến từ nơi khác và có thể được làm mới từ nguồn của nó bất cứ lúc nào:

- **Từ dự án khác**: bất kỳ tệp nào của một dự án khác, hoặc PDF đã biên dịch của dự án đó (được biên dịch trước). Hữu ích cho hình dùng chung hoặc tệp `.bib` dùng chung, hoặc để dùng PDF của một dự án làm hình trong dự án khác.
- **Từ URL**: tải xuống từ một địa chỉ công khai (tối đa 50 MB). Không dùng được các địa chỉ trong mạng cục bộ hoặc mạng riêng.

> Tệp liên kết có dấu liên kết trong cây thư mục; di chuột qua để xem nguồn của nó. Nhấp chuột phải và chọn **Làm mới tệp liên kết** để tải lại. Muốn thêm hoặc làm mới, bạn phải có quyền truy cập dự án nguồn.

Kiểm tra nguồn và trạng thái. Khi có xung đột, chỉ xác nhận thay thế nếu có thể bỏ các thay đổi cục bộ. Nếu tệp lại thay đổi hoặc đang chờ đồng bộ, hãy kiểm tra lại sau rồi thử lại.

## Git

Mọi dự án đều có thể được clone, pull và push bằng git:

1. Tạo một token cho Git trong **Cài đặt → Dịch vụ đồng bộ** (token chỉ hiện một lần; hãy cất giữ). Token **Chỉ đọc** có thể clone và pull nhưng không push được.
2. Sao chép địa chỉ clone từ cài đặt dự án và chạy `git clone <address>`. Khi git hỏi, hãy dùng tên người dùng bất kỳ và token làm mật khẩu.
3. Commit cục bộ rồi `git push`: các thay đổi vào dự án ngay lập tức, nơi các cộng tác viên nhìn thấy chúng.

Cần biết:

- Mỗi dự án có một nhánh duy nhất, `main`.
- Nếu có người thay đổi dự án kể từ lần pull gần nhất của bạn, git sẽ từ chối push: hãy `git pull` trước, rồi push lại.
- Trước khi một lần push được áp dụng, trạng thái của dự án được lưu thành một phiên bản.
- Người duyệt và người xem không push được.
- Dùng trình quản lý thông tin xác thực của hệ thống. Giới hạn mã truy cập trong các dự án cần thiết và chọn quyền chỉ đọc nếu chỉ sao chép và kéo thay đổi về.
