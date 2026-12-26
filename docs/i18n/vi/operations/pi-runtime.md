# Quản lý môi trường chạy tác nhân AI

Quản trị viên hệ thống ColTex quản lý bộ máy AI trong **Dịch vụ AI → Môi trường chạy Pi**. Ảnh máy chủ chỉ chứa Pi 1.2.0. Phiên bản này hoạt động ngoại tuyến mà không cần khóa xác minh. Các phiên bản khác cần khóa công khai đáng tin cậy và kênh phát hành có chữ ký. Tính năng tự động cập nhật mặc định bị tắt. Không thể thay đổi khóa, kho lưu trữ hoặc URL gói trên trang web.

## Chuyển phiên bản

Khi bạn mở **Môi trường chạy Pi**, hệ thống chỉ đọc trạng thái cục bộ của máy chủ. Chọn **Kiểm tra cập nhật** để làm mới danh sách đã ký mà không cài đặt gì. Khi khởi động lại, máy chủ xác minh lại danh sách đã lưu. Quản trị viên có thể chọn bất kỳ phiên bản nào trong danh sách cho toàn bộ hệ thống. ColTex chỉ tải các gói còn thiếu sau khi bạn xác nhận chuyển đổi.

Trong **Quản lý phiên bản**, tìm theo số phiên bản và xem các thay đổi về mô hình. Xác nhận chuyển đổi để theo dõi quá trình tải xuống trong cùng hộp thoại. Nếu đã đóng hộp thoại, chọn **Xem tiến trình** để mở lại.

Bạn có thể tải Pi 1.11.0 và 1.12.0 khi cần sau khi các phiên bản này xuất hiện trong danh sách có chữ ký. Khi chọn phiên bản, máy chủ chỉ tải danh mục mô hình công khai. Hãy xem các thay đổi theo nhà cung cấp trước khi xác nhận. Việc so sánh bỏ qua các điểm cuối tùy chỉnh, không liên hệ nhà cung cấp và không kiểm tra quyền tài khoản. Bạn không thể chuyển nếu thiếu mô hình đã cấu hình cho định tuyến Auto.

Phiên bản đã chọn vẫn được giữ lại khi khởi động lại máy chủ hoặc nâng cấp ColTex. Sau khi chuyển đổi thành công, máy chủ xóa gói cũ. Bạn luôn có thể quay lại Pi 1.2.0 khi ngoại tuyến. Để quay lại phiên bản khác, bạn cần tải lại gói đó.

Nếu lần nâng cấp ColTex sau thay thế phiên bản tích hợp mà bạn đã chọn thủ công, trình cập nhật có thể cần tải đúng gói đã ký của phiên bản đó. Nếu không có gói này, ColTex sẽ dùng phiên bản mặc định của ảnh máy chủ mới và tạm dừng cập nhật Pi tự động.

Các cuộc trò chuyện đã lưu với Agent vẫn còn khi bạn đổi phiên bản Pi. Nếu mô hình cũ không còn khả dụng, hãy chọn mô hình khác để tiếp tục cuộc trò chuyện.

## Thời điểm có bản cập nhật

Phiên bản hiển thị trên npm có thể mới hơn bản cập nhật có sẵn cho máy chủ của bạn. ColTex kiểm tra bản phát hành mới hằng tuần. Cả hai gói Pi phải có trên npm ít nhất 24 giờ và vượt qua kiểm thử tương thích trước khi được phát hành dưới dạng bản cập nhật. Mỗi bản cài đặt tự kiểm tra kênh có chữ ký một cách độc lập. Để cập nhật từ bên ngoài, máy chủ cần truy cập được GHCR và các máy chủ tải xuống của GHCR. Ảnh máy chủ chính thức đã có khóa xác minh. Không cần trình quản lý gói hay socket Docker. Xem quy trình phát hành trong [Phân phối môi trường chạy Pi](../../../develop/pi-distribution.md).

## Cập nhật tự động và khôi phục

Khi bạn bật cập nhật tự động, lần kiểm tra đầu tiên sẽ diễn ra sau năm giây. Nếu tính năng đã bật trước khi khởi động lại, hệ thống sẽ kiểm tra sau một phút. Các lần tiếp theo diễn ra sau mỗi 12 giờ kể từ lúc lần trước hoàn tất. Hệ thống chỉ cài các phiên bản tương thích mới hơn phiên bản hiện tại. Dù cài thủ công hay tự động từ bên ngoài, hệ thống đều xác minh chữ ký, độ dài và giá trị băm của tệp lưu trữ, sau đó khởi động một tiến trình xử lý biệt lập và kiểm tra hoạt động ngoại tuyến bằng phản hồi mô phỏng trước khi chuyển. Tiến trình hiện tại xử lý nốt các yêu cầu đang thực hiện. Nếu ứng viên không đạt yêu cầu, bộ máy hiện tại vẫn được giữ nguyên. Chọn phiên bản cũ hơn hoặc phiên bản tích hợp sẽ tắt tự động cập nhật.

Trạng thái triển khai, danh sách đã ký và gói lưu trữ của phiên bản bên ngoài đang dùng nằm trong `DATA_DIR/cache/pi`, bên ngoài bản sao lưu dự án. Máy chủ bắt đầu lắng nghe kết nối trước khi khôi phục môi trường chạy đã lưu. Khi khởi động lại, máy chủ loại bỏ các tệp tạm và xác minh lại tệp lưu trữ. Nếu khôi phục thất bại hoặc tiến trình xử lý đang hoạt động đột ngột thoát, ColTex dùng phiên bản đi kèm và tạm dừng cập nhật tự động. Để buộc hệ thống trở về mặc định, hãy dừng máy chủ, chuyển `DATA_DIR/cache/pi/state.json` sang chỗ khác rồi khởi động lại. Không xóa dữ liệu dự án.

<!-- source-sha256: 174079f9500ac4d11da55763e0248a4da530a2afea2020aafa575512a2bc02e0 -->
