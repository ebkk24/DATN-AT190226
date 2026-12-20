# An toàn và bảo mật

Tóm tắt mô hình đe dọa và các cơ chế an toàn của hệ thống. Phân tích đầy đủ ở mục 2.5 và 3.6 của [quyển đồ án](../do-an/Pham_Duc_Khai_DATN.pdf).

Giá trị của một văn bằng số nằm ở niềm tin của bên xác minh. Kẻ tấn công lấy được khóa phát hành hoặc vượt qua được khâu duyệt thì chứng thư giả vẫn mang bằng chứng mật mã hợp lệ. Blockchain chỉ phát hiện được những sửa đổi xảy ra **sau khi** đã neo. Vì vậy hệ thống cần thêm các lớp kiểm soát ở tầng ứng dụng.

## 1. Tài sản, tác nhân và bề mặt tấn công

**Tài sản**, xếp theo mức thiệt hại giảm dần khi bị xâm phạm:

1. **Khóa bí mật phát hành (WIF):** ai nắm khóa này đều neo được lô chứng thư giả mà bên xác minh vẫn kết luận `VALID`.
2. **Chứng thư và bằng chứng neo** (JSON-LD, bằng chứng Merkle, giao dịch neo, giao dịch thu hồi).
3. **Hồ sơ đơn vị phát hành và danh sách thu hồi.**
4. **Thông tin xác thực:** mật khẩu, JWT, khóa ký JWT, thông tin kết nối CSDL và RPC của nút Bitcoin.
5. **Dữ liệu cá nhân và nhật ký:** hồ sơ người học, lịch sử trạng thái, chuỗi băm nhật ký.

**Tác nhân đe dọa:** kẻ tấn công bên ngoài làm giả hoặc sửa tệp chứng thư; người dùng nội bộ (Maker, Checker, Student) lạm quyền; kẻ chiếm được khóa, mật khẩu hoặc JWT để mạo danh; người quản trị máy chủ hay CSDL can thiệp trực tiếp, bỏ qua tầng ứng dụng.

**Bề mặt tấn công:** ba cổng Web và các API (cổng Verify nhận tệp JSON từ Internet); RPC của nút Bitcoin, CSDL, hàng đợi (chỉ mở trên loopback); tệp khóa WIF trên máy chủ.

## 2. Ma trận đe dọa STRIDE

STRIDE gồm sáu nhóm: Giả mạo (S), Sửa đổi (T), Chối bỏ (R), Lộ thông tin (I), Từ chối dịch vụ (D), Nâng quyền (E).

| # | Mối đe dọa | Kiểm soát trong hệ thống |
|---|---|---|
| 1 | Lộ khóa WIF hoặc thông tin RPC (S, T, E) | Khóa và mật khẩu nằm ngoài kho mã nguồn, tệp khóa quyền `600`. Khóa được gắn chỉ đọc vào container `cert-issuer` khi ký lô (`/run/secrets/pk_issuer.txt`). RPC chỉ mở trên loopback. *Còn lại:* chưa có HSM/KMS, Worker có quyền ký chưa tách khỏi API. |
| 2 | Sửa nội dung chứng thư, bằng chứng Merkle hoặc `txid` (T) | Tính lại giá trị băm và gốc Merkle, đối chiếu với `OP_RETURN` của giao dịch neo. Sai một ký tự cũng cho `INVALID`. |
| 3 | Giả mạo đơn vị phát hành: neo lô giả bằng khóa khác, tráo hồ sơ (S, T) | Đối chiếu địa chỉ ký ở đầu vào giao dịch neo với khóa công khai và thời hạn trong hồ sơ đơn vị phát hành. Bộ xác minh của hệ thống đọc hồ sơ từ bản cục bộ, không tải theo URL nhúng trong chứng thư. |
| 4 | Chi tiêu kép, tổ chức lại chuỗi với giao dịch neo hoặc thu hồi (T, D) | Mỗi lần xác minh đều tra lại giao dịch trên nút Bitcoin và ghi số xác nhận. Thu hồi chỉ hoàn tất khi có ít nhất một xác nhận và `OP_RETURN` đúng. Chỉ mục thu hồi quét lại khi chuỗi tổ chức lại. *Còn lại:* mạng thật cần nhiều xác nhận hơn. |
| 5 | Dò mật khẩu, đánh cắp hoặc giả mạo JWT (S) | Mật khẩu băm bcrypt có muối, hệ số công việc 10. JWT ký bằng khóa bí mật (ứng dụng không khởi động nếu khóa ngắn hơn 32 ký tự), hạn mặc định 8 giờ. Giới hạn tần suất đăng nhập. Vai trò được đọc lại từ CSDL ở mỗi yêu cầu. *Còn lại:* chưa có MFA, HTTPS. |
| 6 | Vượt quyền: Maker tự duyệt, một người tự thu hồi, Student gọi API nghiệp vụ, đọc dữ liệu người khác qua IDOR (E, I) | Máy chủ kiểm tra vai trò ở mỗi yêu cầu (mặc định từ chối). Chỉ Checker duyệt phiếu và duyệt thu hồi. Thu hồi cần đề nghị của Maker và người duyệt phải khác người đề nghị. Lọc theo đối tượng: Maker chỉ thấy phiếu của mình, Student được tra theo tài khoản đăng nhập chứ không theo tham số gửi lên. |
| 7 | Sửa hoặc xóa nhật ký để chối bỏ thao tác (R, T) | Lưu người lập, người duyệt, người đề nghị và người duyệt thu hồi. Nhật ký nối chuỗi băm SHA-256, có API kiểm tra toàn vẹn. *Còn lại:* chuỗi chưa neo ra ngoài. |
| 8 | Xóa bản ghi thu hồi trong CSDL để văn bằng đã thu hồi lại được chấp nhận (T) | Danh sách thu hồi công bố và danh sách đưa vào bộ xác minh gồm cả dấu `REVOKE`/`RVKB` trên sổ cái. Chỉ nhận dấu do địa chỉ phát hành ký. |
| 9 | SSRF qua địa chỉ nhúng trong chứng thư (I, E) | Bộ tải an toàn (`safe-fetch.cjs`): chỉ nhận HTTPS, kiểm tra mọi IP phân giải được, chặn dải nội bộ, kiểm tra lại sau mỗi lần chuyển hướng, giới hạn dung lượng và thời gian. |
| 10 | Lộ dữ liệu cá nhân của người học (I) | Trên chuỗi chỉ có gốc Merkle và dấu thu hồi chứa `certUid`. Nhật ký xác minh lọc bỏ trường cá nhân và tự xóa khi quá hạn (`VERIFICATION_LOG_RETENTION_DAYS`). Tệp tạm bị giới hạn quyền truy cập. |
| 11 | Từ chối dịch vụ qua cổng Verify công khai (D) | Giới hạn tần suất chung cộng giới hạn riêng cho xác minh theo IP (`VERIFY_THROTTLE_LIMIT`), giới hạn kích thước thân yêu cầu, thời gian chờ tối đa (`VERIFY_TIMEOUT_MS`). Lỗi hạ tầng trả `INDETERMINATE`, không trả `INVALID`. |

## 3. Nguyên tắc thiết kế an toàn

- **Đặc quyền tối thiểu, phân tách nhiệm vụ.** Mỗi tài khoản chỉ giữ một vai trò. Maker quản lý hồ sơ, lập phiếu, đề nghị thu hồi. Checker chỉ duyệt. Quản trị hệ thống chỉ tạo tài khoản Maker/Checker và không thấy dữ liệu văn bằng.
- **Mặc định từ chối.** Mỗi yêu cầu qua ba lớp kiểm tra tại máy chủ: JWT hợp lệ và vai trò đọc lại từ CSDL; vai trò được phép gọi điểm cuối; bản ghi thuộc phạm vi người gửi. Không đạt thì trả `401` hoặc `403`.
- **Phòng thủ theo chiều sâu.** Một chứng thư giả phải vượt qua bốn tầng: nghiệp vụ (Maker–Checker), truy cập (JWT, RBAC), mật mã (giá trị băm, bằng chứng Merkle, giao dịch neo, khóa trong hồ sơ đơn vị phát hành) và hậu kiểm (chuỗi băm nhật ký).
- **Truy vết trách nhiệm.** Mọi thao tác liên quan đến an toàn đều quy được về người thực hiện.
- **Tối thiểu hóa dữ liệu.** Chỉ thu thập dữ liệu cá nhân cần cho nghiệp vụ, chỉ giữ trong thời gian cần thiết.

## 4. Ma trận phân quyền

| Chức năng | Maker | Checker | Quản trị hệ thống | Student |
|---|---|---|---|---|
| Đăng nhập | Có | Có | Có | Có |
| Quản lý hồ sơ Student (thêm, nhập Excel/CSV, sửa, đặt lại mật khẩu, xóa hồ sơ chưa có phiếu) | Có | Không | Không | Không |
| Tạo tài khoản Maker, Checker | Không | Không | Có | Không |
| Tạo phiếu đơn hoặc theo lô | Có | Không | Không | Không |
| Xem phiếu, chứng thư | Chỉ phiếu do mình lập | Toàn bộ | Không | Chỉ chứng thư của mình |
| Đăng ký khóa nhận, xem hồ sơ của mình | Không | Không | Không | Có |
| Duyệt, từ chối phiếu, chạy lại lô | Không | Có | Không | Không |
| Đề nghị thu hồi | Chỉ văn bằng do mình lập | Không | Không | Không |
| Duyệt, từ chối đề nghị thu hồi | Không | Có, khác người đề nghị | Không | Không |
| Xem nhật ký kiểm toán | Thao tác của mình | Toàn bộ | Chỉ sự kiện tài khoản | Không |
| Dọn dữ liệu demo | Không | Không | Có | Không |

Xác minh văn bằng và tra trạng thái thu hồi là chức năng công khai, không cần đăng nhập.

## 5. Quản lý bí mật

Tuyệt đối không commit:

- `.env` và mọi giá trị trong đó (`JWT_SECRET`, mật khẩu PostgreSQL, Redis, Bitcoin RPC);
- khóa riêng hoặc WIF (`storage/credentials/pk_issuer.txt`);
- `experiments/private/` và mọi tệp thông tin tài khoản;
- dữ liệu sinh viên thật;
- tệp runtime trong `backend/.batch-work/`, `blockcerts/cert-tools/unsigned_certificates/`, `blockcerts/cert-issuer/*_certificates/`.

`.gitignore` đã loại các đường dẫn trên. Trước khi commit, rà lại:

```bash
git status --short
git diff --cached
git grep -nE '(BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|JWT_.*SECRET=.*|WIF|rpcpassword)'
```

Nếu bí mật đã từng bị commit, xóa tệp ở commit sau là chưa đủ: phải đổi hoặc thu hồi bí mật đó, rồi mới xử lý lịch sử Git.

## 6. Khuyến nghị khi triển khai thật

- Chạy API bằng một người dùng riêng, không phải `root` và không thuộc nhóm `docker`. Worker cần Docker và khóa ký thì tách sang dịch vụ, người dùng hoặc máy riêng, khóa đặt trong HSM/KMS.
- Bật HTTPS và MFA; cấp tài khoản theo quy trình hai người duyệt.
- Không mở PostgreSQL, Redis, Bitcoin RPC ra ngoài loopback hay mạng quản trị tin cậy.
- Đặt lại quy định độ dài mật khẩu tối thiểu (bản demo cuối đã nới để thuận tiện trình diễn).
- Lưu bền vững chỉ mục thu hồi, neo định kỳ giá trị băm của nhật ký ra hệ thống ngoài.
- Sao lưu PostgreSQL, tệp chứng thư, manifest và cấu hình; định kỳ thử khôi phục.
- Không dùng khóa regtest cho testnet hay mainnet; trên mạng thật, tăng số xác nhận yêu cầu.
- Tuân thủ Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và Nghị định 356/2025/NĐ-CP khi xử lý hồ sơ người học.

## 7. Phạm vi của các kết luận an toàn

Bằng chứng an toàn của đồ án gồm kiểm thử đơn vị, E2E, kiểm thử phân quyền và các kịch bản tấn công tự dựng trên regtest, một máy. Những bằng chứng đó không chứng minh hệ thống an toàn trước mọi mối đe dọa, cũng không chứng minh hệ thống sẵn sàng cho production hay mainnet.
