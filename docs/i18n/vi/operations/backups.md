# Sao lưu và khôi phục

[Tất cả tài liệu](../README.md) · [Vận hành máy chủ](./operations.md)

## Bản sao lưu

Quản trị viên đặt thư mục WebDAV trong **Cài đặt → Lưu trữ & sao lưu**. Có thể dùng Nextcloud, ownCloud, NAS (Synology, QNAP), WebDAV trên Apache hoặc nginx, hay `rclone serve webdav`. Với Nextcloud, URL có dạng `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/`. Hãy dùng mật khẩu ứng dụng. Chọn **Kiểm tra kết nối** để kiểm tra xem ColTex có thể tạo và xóa tệp tại đó hay không.

Mỗi bản sao lưu là một tệp `coltex-backup-<date>-<time>.zip` (theo giờ UTC), chứa bản kết xuất cơ sở dữ liệu, các tệp, lịch sử và kho của cầu nối Git của từng dự án. Nhờ đó, các bản sao Git hiện có vẫn kéo được thay đổi sau khi khôi phục. Bạn có thể sao lưu ngay hoặc vào giờ cố định hằng ngày hay hằng tuần. Sau khi sao lưu thành công, các bản cũ vượt quá số lượng cần giữ sẽ bị xóa khỏi thư mục. Các tệp khác trong thư mục được giữ nguyên.

### Mã hóa

Tệp lưu trữ được bảo vệ bằng mật khẩu dùng AES-256 và có đuôi `.zip.enc`. Hãy giữ mật khẩu ở nơi riêng. Không có mật khẩu thì bạn không thể mở tệp.

| Khóa bí mật của bản cài đặt | Nội dung cần giữ |
| --- | --- |
| ColTex tạo khóa, bản sao lưu được mã hóa | Tệp lưu trữ chứa khóa đã tạo. Hãy giữ tệp và mật khẩu. |
| ColTex tạo khóa, bản sao lưu không mã hóa | Tệp lưu trữ không chứa khóa. Nếu cần giữ khóa, hãy bảo quản tệp `DATA_DIR/.secret` ban đầu ở nơi an toàn. |
| Khóa được cung cấp qua `COLTEX_SECRET` | Cả hai loại tệp lưu trữ đều không chứa giá trị này. Cung cấp khóa ban đầu cho cả tiến trình khôi phục và máy chủ đang chạy. Tệp Compose mặc định không chuyển tiếp giá trị này từ `.env`. |

Nếu máy chủ sau khi khôi phục dùng khóa khác, người dùng phải đăng nhập lại và các dịch vụ AI cần được kết nối lại. Với người dùng không đăng nhập được do xác minh 2 bước, hãy xác minh danh tính rồi chạy `coltex reset-2fa <email>` cho từng tài khoản bị ảnh hưởng. Lệnh này xóa thông tin ứng dụng xác thực cũ và các mã khôi phục. Đề nghị người dùng thiết lập lại xác minh 2 bước trong **Cài đặt → Tài khoản** và lưu các mã khôi phục mới.

Bạn có thể mở bản sao lưu đã mã hóa bằng các công cụ tiêu chuẩn như sau.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### Dung lượng tạm thời

Dành đủ chỗ trống trên máy cho bản kết xuất cơ sở dữ liệu, bản chụp các tệp dự án (kể cả tệp nguồn trên S3), lịch sử Git, các gói Git và tệp lưu trữ. Git có thể dùng chung các đối tượng bất biến trên cùng một hệ thống tệp. Các thao tác lưu có thể phải chờ khi máy chủ tạo bản chụp. Quá trình đóng gói Git, nén ZIP, mã hóa và tải lên diễn ra sau khi các khóa ghi được giải phóng.

### Khôi phục

Hãy khôi phục vào một bản cài đặt mới có cơ sở dữ liệu và thư mục dữ liệu trống. Máy chủ có thể đã khởi động một lần, miễn là chưa có ai đăng ký. Nơi nhận dữ liệu trong kho lưu trữ đối tượng cũng phải trống. Dành đủ chỗ cho bản đã giải mã của tệp lưu trữ được mã hóa, các tệp đã giải nén, lịch sử và cơ sở dữ liệu PostgreSQL. Sau khi giải mã, CLI kiểm tra hệ thống tệp chứa dữ liệu, có tính đến bản kết xuất SQL, các mục sau giải nén, các gói Git và dung lượng cấp phát cho tệp. Ước tính cho PostgreSQL chỉ mang tính tham khảo. Hãy kiểm tra riêng volume của PostgreSQL để bảo đảm đủ chỗ cho bảng, chỉ mục và WAL. Khi tải dự án xuống, hệ thống cũng dùng một bản chụp tạm riêng tư cho đến lúc luồng dữ liệu đóng.

Nếu quá trình khôi phục dừng sau khi bắt đầu thay đổi dữ liệu đích, tệp đánh dấu `.restore-in-progress` sẽ chặn khởi động và nâng cấp. Giữ lại bản sao lưu và nơi khôi phục gặp lỗi để kiểm tra. Thử lại với cơ sở dữ liệu, thư mục dữ liệu và nơi lưu trữ đích mới. Tự xóa tệp đánh dấu có thể khiến dữ liệu chưa hoàn chỉnh bị đưa vào sử dụng.

1. Cài ColTex trên máy mới, dùng cùng phiên bản hoặc phiên bản mới hơn và cấu hình lưu trữ bạn muốn sử dụng tại đó. Không tạo tài khoản.
2. Dừng máy chủ bằng `docker compose stop server`.
3. Đặt tệp sao lưu vào `./data/`.
4. Với tệp lưu trữ đã mã hóa, hãy đọc mật khẩu trong Bash mà không hiển thị trên màn hình hoặc đưa vào lịch sử shell. Khi shell con thoát, biến sẽ bị loại bỏ.

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   Với tệp lưu trữ không mã hóa, bỏ `-e COLTEX_BACKUP_PASSWORD` và dùng tên tệp có đuôi `.zip`. CLI khôi phục cơ sở dữ liệu, các tệp dự án, lịch sử và khóa bí mật của bản cài đặt nếu có trong tệp. CLI từ chối ghi đè dữ liệu dự án hiện có.
5. Trước khi khởi động máy chủ, hãy kiểm tra khóa bí mật theo bảng trên. Khởi động máy chủ bằng `docker compose up -d server`. Phiên bản ColTex mới hơn sẽ áp dụng các bước di chuyển cơ sở dữ liệu khi khởi động. Chạy `coltex check`, kiểm tra khả năng đăng nhập, truy cập các dự án đã khôi phục và biên dịch thử một tài liệu.

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
