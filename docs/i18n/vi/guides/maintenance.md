# Cài đặt và bảo trì

[Tất cả tài liệu](../README.md) · [Vận hành máy chủ](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

Chỉ cần chạy một lệnh trong [phần Bắt đầu nhanh của README](../../../../readmes/vi.md#quick-start) để cài đặt. Trình cài đặt yêu cầu chọn ngôn ngữ và ấn bản TeX Live, cài bản ổn định mới nhất vào `~/coltex` rồi hiển thị các địa chỉ để bạn mở. Mã nguồn hiện tại có thể có những tính năng mới hơn [bản phát hành mới nhất](https://github.com/coltexeditor/coltex/releases/latest). Hướng dẫn này giải thích các lựa chọn khi cài đặt và cách vận hành, cập nhật, khôi phục hệ thống sau đó. Xem [Vận hành máy chủ](../operations/operations.md) để biết về lưu trữ, giới hạn của trình biên dịch, sao lưu và khôi phục.

## Tùy chọn cài đặt

Chạy trên Linux hoặc macOS có Docker, ít nhất hai lõi CPU và 4 GB bộ nhớ. Các ảnh dựng sẵn hỗ trợ x86-64 và ARM64. Trên Linux, trình cài đặt có thể thiết lập cả Docker. Bạn sẽ được yêu cầu chọn ngôn ngữ và ấn bản TeX Live.

| Ấn bản | Dung lượng tải xuống | Tổng dung lượng sau khi cài | Dung lượng trống khuyến nghị |
| --- | --- | --- | --- |
| Standard (mặc định) | Khoảng 3 GB | Khoảng 12 GB | 20 GB |
| Full | Khoảng 8 GB | Khoảng 23 GB | 35 GB |

Hai ấn bản có cùng các gói TeX. Standard đi kèm các phông chữ thông dụng. Full bổ sung nhiều độ đậm nhạt của phông Noto CJK cùng mã nguồn và tài liệu hướng dẫn của các gói để tác tử AI tra cứu. Sau này bạn có thể chuyển đổi bằng `coltex edition full` hoặc `coltex edition standard`.

Thêm tùy chọn sau `bash -s --`. Ví dụ, để chọn ấn bản Standard và tiếng Anh trong một tập lệnh, hãy chạy lệnh sau.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Tùy chọn | Mục đích |
| --- | --- |
| `--edition standard` hoặc `--edition full` | Chọn ấn bản TeX Live |
| `--lang LANG` | Chọn ngôn ngữ cho trình cài đặt, CLI và thiết lập ban đầu. Các mã được hỗ trợ gồm `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` và `id`. |
| `--dir PATH` | Chọn thư mục cài đặt |
| `--port 3690` | Đặt cổng trên máy chủ Docker |
| `--domain tex.example.org` | Bật HTTPS qua Caddy. Trỏ DNS đến máy chủ và cho phép truy cập cổng 80 và 443. |
| `--tailscale` | Tham gia tailnet của bạn bằng liên kết đăng nhập hoặc mã QR |
| `--cloudflare-token TOKEN` | Dùng Cloudflare Tunnel hiện có. Để thiết lập tương tác sau khi cài, hãy chạy `coltex cloudflare token` và nhập mã truy cập khi được yêu cầu. |
| `--cloudflare-quick` | Tạo URL công khai tạm thời để thử nghiệm |
| `--version TAG` | Cố định một thẻ phát hành hoặc dùng `main` để theo nhánh công khai hiện tại |
| `--images REGISTRY` | Chọn `ghcr`, `aliyun` hoặc một kho phản chiếu của ghcr.io. Khi cài mới, trình cài đặt thường thử kết nối đến cả hai kho đăng ký. |
| `--build` | Dựng ảnh trên máy cục bộ |
| `--no-start` | Chuẩn bị mã nguồn và cấu hình mà không tải ảnh hoặc khởi động dịch vụ |
| `--repo URL` | Dùng kho mã nguồn khác, chẳng hạn một bản fork |

## Lệnh thường dùng

Khi cài đặt, một liên kết đến `coltex` được tạo trong `~/.local/bin` để bạn chạy lệnh từ bất kỳ thư mục nào. Lệnh `coltex help` liệt kê mọi lệnh bằng ngôn ngữ đã chọn qua `--lang` khi cài đặt.

| Lệnh | Tác dụng |
| --- | --- |
| `coltex check` | Kiểm tra cấu hình có hiệu lực, đăng nhập cơ sở dữ liệu, Valkey, máy chủ và trình biên dịch mà không thay đổi cài đặt hay khởi động bộ dịch vụ |
| `coltex recover` | Tiếp tục khôi phục sau khi nâng cấp bị gián đoạn |
| `coltex repair --dry-run` | Xem trước các thao tác sửa chữa mà chưa áp dụng |
| `coltex status` | Hiển thị các container, địa chỉ truy cập và cho biết ColTex có phản hồi hay không |
| `coltex version` | Hiển thị bản phát hành đã cài hoặc nhánh và commit đang dùng |
| `coltex logs [service]` | Theo dõi nhật ký của máy chủ hoặc của `postgres`, `valkey`, `compiler` |
| `coltex stop` / `coltex start` | Dừng hệ thống / khởi động lại và áp dụng các thay đổi trong `.env` |
| `coltex restart` | Chỉ khởi động lại container máy chủ, không áp dụng thay đổi trong `.env` |
| `coltex set-port <PORT>` | Đổi cổng máy chủ Docker trong `.env`, tạo lại container máy chủ và hiển thị địa chỉ mới |
| `coltex edition [standard \| full]` | Xem hoặc chuyển ấn bản TeX Live |
| `coltex help` | Hiển thị tất cả các lệnh |

## Cập nhật

`coltex update` chuyển mã nguồn sang bản phát hành mới nhất, chỉ tải những ảnh đã thay đổi và giữ nguyên cấu hình cùng dữ liệu. Dùng `coltex update <VERSION>` để chọn một bản phát hành cụ thể hoặc `coltex update main` để theo nhánh phát triển.

Giữ hệ thống chạy trong quá trình kiểm tra sơ bộ. Chuẩn bị [một bản sao lưu đã kiểm chứng](../operations/backups.md) trước khi nâng cấp. Mã nguồn phiên bản mới sẽ kiểm tra cơ sở dữ liệu hiện có trước khi thay thế các container. Nếu kiểm tra thất bại, hãy sửa cài đặt được báo lỗi rồi chạy lại cùng lệnh cập nhật. Lúc này thư mục mã nguồn có thể đã hiển thị phiên bản mới. Bạn cũng có thể thử lại nếu quá trình tải xuống bị gián đoạn.

Cập nhật hoàn tất khi máy chủ phản hồi, truy vấn được PostgreSQL, kết nối được Valkey và nhận diện được một tiến trình xử lý trên hàng đợi biên dịch. Nếu khởi động thất bại sau khi các container đã thay đổi, hãy xem `coltex logs [service]` rồi chạy `coltex check`. Khi có bước di chuyển cơ sở dữ liệu chưa áp dụng, CLI thực hiện trên bản sao cơ sở dữ liệu. Trước khi có quyết định mở dịch vụ mới, quá trình khôi phục cố gắng chạy lại bản cài đặt ban đầu. Từ khi có quyết định đó, hệ thống tiếp tục hoàn tất bản cập nhật để bảo toàn dữ liệu mới ghi. Nếu bị gián đoạn, hãy giữ nguyên thư mục mã nguồn, dữ liệu, các ảnh rồi chạy `coltex recover`. Đọc phần [khôi phục khi nâng cấp và các bản cài đặt thủ công trước đây](../operations/operations.md#nâng-cấp-bản-cài-đặt-hiện-có) trước khi nâng cấp thủ công.

## Truy cập từ xa

Bạn cũng có thể dùng các chức năng này trong **Cài đặt → Mạng** của ColTex.

| Lệnh | Tác dụng |
| --- | --- |
| `coltex tailscale up` | Tham gia tailnet của bạn (hiển thị liên kết đăng nhập và mã QR) |
| `coltex tailscale status` / `down` / `off` | Xem trạng thái, rời tailnet hoặc tắt Tailscale |
| `coltex cloudflare quick` | Tạo địa chỉ trycloudflare.com công khai tạm thời |
| `coltex cloudflare token [TOKEN]` | Dùng Cloudflare Tunnel với tên miền riêng (yêu cầu nhập mã truy cập) |
| `coltex cloudflare status` / `off` | Xem trạng thái hoặc dừng đường hầm |

## Tài khoản và khôi phục

| Lệnh | Tác dụng |
| --- | --- |
| `coltex reset-password <email>` | Đặt mật khẩu mới cho một tài khoản |
| `coltex reset-2fa <email>` | Tắt xác minh 2 bước cho một tài khoản |
| `coltex unlock <email \| address>` | Mở khóa tài khoản hoặc địa chỉ bị khóa sau những lần đăng nhập thất bại |
| `coltex system-admin <email>` | Chỉ định tài khoản khác làm quản trị viên hệ thống |
| `coltex cli <command…>` | Chạy lệnh CLI khác của máy chủ, ví dụ `coltex cli restore <file>` |

## Cấu hình, dữ liệu và đặt lại

Cài đặt nằm trong `~/coltex/.env`, gồm cổng, `COLTEX_URL`, `TRUST_PROXY`, giới hạn trình biên dịch và các tùy chọn khác nêu trong [Vận hành máy chủ](../operations/operations.md). Dữ liệu và dự án nằm trong `~/coltex/data`. Sau khi sửa `.env`, chạy `coltex start` để tạo lại các container với cài đặt mới. Chỉ chạy `coltex restart` thì thay đổi sẽ không có hiệu lực. Riêng với cổng, `coltex set-port <PORT>` thực hiện luôn việc này.

Trước khi thực hiện thao tác xóa dữ liệu, hãy kiểm tra [quy trình sao lưu và khôi phục](../operations/backups.md). Lệnh `coltex reset` xóa dữ liệu của bản cài đặt (tài khoản, dự án, cơ sở dữ liệu) rồi quay về bước thiết lập ban đầu. Lệnh `coltex uninstall` gỡ ColTex và xóa dữ liệu, ảnh cùng thư mục cài đặt, nhưng giữ lại Docker. Thao tác đặt lại giữ nguyên `.env`. Cả hai đều không xóa đối tượng S3 bên ngoài hay bản sao lưu WebDAV. Cả hai lệnh đều yêu cầu bạn nhập tên lệnh để xác nhận trước khi thực hiện.

## Khắc phục sự cố

- Nếu tải trình cài đặt thất bại, hãy chạy lại lệnh cài đặt. Nếu tải bản nâng cấp hoặc kiểm tra sơ bộ thất bại trước khi các container thay đổi, hãy khắc phục sự cố được báo rồi chạy lại cùng lệnh `coltex update`.
- Nếu triển khai bị gián đoạn sau khi đã bắt đầu thay đổi, hãy giữ nguyên bản cài đặt ban đầu. Đợi quá trình khôi phục đang chạy hoàn tất hoặc chạy `coltex recover`, sau đó chạy `coltex check`.
- Nếu khởi động thất bại, hãy chạy `coltex check` và xem trước các thao tác sửa chữa bằng `coltex repair --dry-run`. Nếu kết quả kiểm tra xác nhận có lỗi AOF của Valkey, hãy đọc [quy trình khôi phục](../operations/operations.md#khôi-phục-valkey-sau-khi-tắt-máy-đột-ngột) trước khi chạy `coltex repair valkey`.

Nếu cài đặt thất bại, kiểm tra `~/coltex/install.log` hoặc nhật ký trong thư mục cài đặt mà bạn đã chọn. Nếu gặp lỗi khi tải ảnh, thử kho đăng ký còn lại bằng `--images ghcr` hoặc `--images aliyun`. Xem [ảnh dựng sẵn](../../../develop/distribution.md#prebuilt-images) để biết chi tiết về kho phản chiếu. Với hệ thống đang chạy, hãy bắt đầu bằng `coltex status` và `coltex logs [service]`, sau đó tham khảo [Vận hành máy chủ](../operations/operations.md).

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
