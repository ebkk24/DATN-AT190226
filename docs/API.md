# API

Backend NestJS lắng nghe `127.0.0.1:4000`. Khi triển khai sau Nginx, mọi điểm cuối đi qua `http://<máy-chủ>:8088/api/...`.

- **Xác thực:** gọi `POST /api/auth/login` để lấy JWT, sau đó gửi kèm tiêu đề `Authorization: Bearer <token>`. Hạn mặc định của token là 8 giờ (`JWT_EXPIRES_IN`). Ở mỗi yêu cầu, vai trò được đọc lại từ CSDL.
- **Phân quyền:** cột *Vai trò* liệt kê các vai trò được gọi điểm cuối. Ngoài kiểm tra vai trò, backend còn kiểm tra phạm vi đối tượng: Maker chỉ thấy phiếu do mình lập, Student chỉ thấy dữ liệu của chính mình.
- **Đầu vào:** DTO được kiểm tra bằng `class-validator`; trường thừa bị từ chối (`forbidNonWhitelisted`).
- **Tài liệu tương tác:** đặt `SWAGGER_ENABLED=true` rồi mở `http://127.0.0.1:4000/docs`. Swagger tắt theo mặc định.

## Mã lỗi thường gặp

| Mã | Ý nghĩa |
|---|---|
| `400` | Dữ liệu đầu vào sai định dạng hoặc thừa trường |
| `401` | Thiếu JWT, JWT sai hoặc hết hạn |
| `403` | Vai trò không được gọi điểm cuối, hoặc đối tượng ngoài phạm vi |
| `404` | Không tìm thấy đối tượng |
| `409` | Vi phạm quy tắc nghiệp vụ: trùng số hiệu, đã có văn bằng cùng loại còn hiệu lực, địa chỉ nhận thuộc tài khoản khác, trạng thái không cho phép thao tác |
| `429` | Vượt giới hạn tần suất |

## Hệ thống

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| GET | `/health` | Công khai | Kiểm tra backend còn sống |

## Xác thực – `/api/auth`

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| POST | `/api/auth/login` | Công khai | Đăng nhập, trả JWT. Giới hạn riêng `LOGIN_THROTTLE_LIMIT` (mặc định 20 lần/phút) |
| POST | `/api/auth/register` | `admin` | Tạo tài khoản nghiệp vụ |

## Tài khoản và hồ sơ sinh viên – `/api/admin`

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| GET | `/api/admin/users` | `maker`, `admin` | Danh sách tài khoản: Maker thấy hồ sơ sinh viên, Quản trị thấy tài khoản Maker/Checker |
| POST | `/api/admin/users` | `maker`, `admin` | Tạo tài khoản: Maker tạo sinh viên, Quản trị tạo Maker/Checker |
| POST | `/api/admin/users/import` | `maker` | Nhập danh sách sinh viên từ Excel/CSV, có bước kiểm tra trước khi nhập |
| PATCH | `/api/admin/users/:id/student-profile` | `maker` | Sửa hồ sơ sinh viên; văn bằng đã cấp không bị thay đổi |
| POST | `/api/admin/users/:id/student-password` | `maker` | Đặt lại mật khẩu sinh viên (nhập mới hoặc để hệ thống sinh ngẫu nhiên, chỉ hiện một lần) |
| DELETE | `/api/admin/users/:id` | `maker` | Xóa hồ sơ sinh viên chưa có phiếu hay văn bằng nào |

## Dữ liệu demo – `/api/admin/demo`

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| GET | `/api/admin/demo/status` | `admin` | Thống kê dữ liệu demo hiện có |
| POST | `/api/admin/demo/reset` | `admin` | Dọn dữ liệu demo |

## Phát hành – `/api/issue`

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| GET | `/api/issue/students` | `maker` | Tìm sinh viên để lập phiếu |
| GET | `/api/issue/students/:studentCode` | `maker` | Hồ sơ một sinh viên |
| GET | `/api/issue/next-diploma-number` | `maker` | Gợi ý số hiệu kế tiếp dạng `KMA-<năm>-NNNN`; tính duy nhất vẫn được kiểm tra khi lập phiếu |
| POST | `/api/issue/request` | `maker` | Lập một phiếu (`pending_approval`) |
| POST | `/api/issue/batch/request` | `maker` | Lập nhiều phiếu trong một lô yêu cầu (`requestBatchId`) |
| GET | `/api/issue` | `maker`, `checker` | Danh sách phiếu: Maker thấy phiếu của mình, Checker thấy toàn bộ |
| GET | `/api/issue/:id` | `maker`, `checker` | Chi tiết và trạng thái một phiếu |
| POST | `/api/issue/:id/approve` | `checker` | Duyệt một phiếu: trạng thái và outbox được commit nguyên tử |
| POST | `/api/issue/:id/reject` | `checker` | Từ chối một phiếu, kèm lý do |
| POST | `/api/issue/batch/approve` | `checker` | Duyệt nhiều phiếu một lần |
| POST | `/api/issue/batch/:batchId/retry` | `checker` | Chạy lại lô phát hành đang `failed` |
| GET | `/api/issue/holder/profile` | `student` | Hồ sơ của chính mình |
| GET | `/api/issue/holder/certificates` | `student` | Văn bằng của chính mình, kể cả đang xem xét hoặc đã thu hồi |
| GET | `/api/issue/holder/recipient-key` | `student` | Khóa nhận đã đăng ký |
| POST | `/api/issue/holder/recipient-key/challenge` | `student` | Xin chuỗi thử thách (gắn tài khoản, có hạn, ký HMAC) |
| POST | `/api/issue/holder/recipient-key` | `student` | Đăng ký khóa nhận: khóa công khai nén và chữ ký ECDSA trên SHA-256 của thử thách |

## Thu hồi – `/api/revoke`

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| POST | `/api/revoke/:id/request` | `maker` | Đề nghị thu hồi văn bằng `issued` do mình lập (`revocation_requested`) |
| POST | `/api/revoke/:id/reject` | `checker` | Từ chối đề nghị, văn bằng trở lại `issued` |
| POST | `/api/revoke/:id` | `checker` | Duyệt thu hồi một văn bằng: giao dịch `OP_RETURN` chứa `REVOKE:<certUid>`. Người duyệt phải khác người đề nghị |
| POST | `/api/revoke/batch` | `checker` | Duyệt thu hồi nhiều văn bằng trong một giao dịch `RVKB:<gốc cây Merkle thu hồi>` |
| POST | `/api/revoke/check` | Công khai | Tra trạng thái thu hồi của một chứng thư |

## Xác minh – `/api/verify`

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| POST | `/api/verify` | Công khai | Xác minh tệp chứng thư JSON, trả `VALID`, `INVALID`, `REVOKED` hoặc `INDETERMINATE` kèm chi tiết. Giới hạn riêng `VERIFY_THROTTLE_LIMIT` (mặc định 30 lần/phút), thời gian chờ `VERIFY_TIMEOUT_MS` |

## Đơn vị phát hành – `/api/blockcerts/issuers/kma`

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| GET | `/api/blockcerts/issuers/kma/profile.json` | Công khai | Hồ sơ đơn vị phát hành (Issuer Profile) theo Blockcerts |
| GET | `/api/blockcerts/issuers/kma/revocation-list.json` | Công khai | Danh sách thu hồi công bố, gồm cả dấu thu hồi đọc từ sổ cái |

## Nhật ký kiểm toán – `/api/audit`

| Phương thức | Đường dẫn | Vai trò | Mô tả |
|---|---|---|---|
| GET | `/api/audit` | `maker`, `checker`, `admin` | Nhật ký theo phạm vi: Maker xem thao tác của mình, Checker xem toàn bộ, Quản trị chỉ xem sự kiện tài khoản |
| GET | `/api/audit/integrity` | `maker`, `checker`, `admin` | Tính lại chuỗi băm SHA-256 và báo chuỗi còn nguyên vẹn hay không |

Ma trận phân quyền đầy đủ và các ca kiểm thử vượt quyền nằm trong `backend/src/auth/rbac-matrix.spec.ts`.
