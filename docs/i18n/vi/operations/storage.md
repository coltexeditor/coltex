# Lưu trữ dự án

[Tất cả tài liệu](../README.md) · [Vận hành máy chủ](./operations.md)

## Lưu tệp dự án trên S3

Bạn có thể dùng bất kỳ dịch vụ nào tương thích với S3, chẳng hạn AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage hoặc SeaweedFS. Đặt các giá trị sau cho dịch vụ `server` trong tệp `.env` cùng thư mục với `docker-compose.yml`.

```sh
STORAGE=s3
S3_BUCKET=coltex
S3_ACCESS_KEY_ID=…
S3_SECRET_ACCESS_KEY=…
S3_REGION=us-east-1          # R2: auto
S3_ENDPOINT=https://…        # leave unset for AWS
S3_PREFIX=                   # optional folder inside the bucket
S3_PATH_STYLE=               # defaults to true when S3_ENDPOINT is set
```

Máy chủ kiểm tra bucket khi khởi động và từ chối khởi động nếu không truy cập được. Bucket phải được tạo từ trước.

Trình biên dịch không có kết nối Internet nên trước mỗi lần biên dịch, máy chủ sao chép các tệp hiện tại của dự án từ bucket vào `DATA_DIR/projects`, chỉ lấy những tệp đã thay đổi. Trong chế độ S3, thư mục này là bộ nhớ đệm. Lịch sử và kết quả biên dịch vẫn nằm trên đĩa cục bộ. Nếu danh sách tệp của bản sao đồng bộ bị hỏng, máy chủ chuyển các tệp cũ sang `DATA_DIR/projects/.invalid-<project>-*` trước khi tạo lại bản sao từ bucket. Xem đường dẫn chính xác trong nhật ký máy chủ. Giữ thư mục này ở chế độ riêng tư và kiểm tra dự án đã tạo lại trước khi giải phóng phần dung lượng dùng thêm.

### Di chuyển máy chủ hiện có sang S3

1. Dừng máy chủ bằng `docker compose stop server`.
2. Thêm các cài đặt S3 ở trên.
3. Sao chép các dự án bằng `docker compose run --rm server node src/cli.ts copy-storage`. Dự án đã có trong bucket sẽ được bỏ qua. Tệp cục bộ không bị xóa.
4. Khởi động máy chủ bằng `docker compose up -d server`.

## Khi việc lưu bị gián đoạn

Khi khởi động, máy chủ thực hiện lại các thao tác lưu còn dang dở từ `DATA_DIR/pending-saves`. Nếu tài liệu đã bị xóa, máy chủ giữ lại bản ghi trong thư mục con `orphan-*` và ghi vị trí vào nhật ký. Các bản ghi có thể chứa văn bản nguồn riêng tư. Hãy kiểm tra việc xóa tài liệu và bản sao lưu trước khi xóa bất kỳ bản sao nào được giữ lại. Nếu một bản ghi trỏ đến dự án khác, quá trình khôi phục sẽ dừng để bạn kiểm tra.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
