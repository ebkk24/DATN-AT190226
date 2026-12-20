# Kiến trúc hệ thống

Tài liệu mô tả kiến trúc của bản cuối (nhánh `main`, tháng 12/2026). Phần phân tích và thiết kế đầy đủ ở Chương 2 của [quyển đồ án](../do-an/Pham_Duc_Khai_DATN.pdf).

## Mục lục

1. [Nguyên tắc thiết kế](#1-nguyên-tắc-thiết-kế)
2. [Thành phần và vùng tin cậy](#2-thành-phần-và-vùng-tin-cậy)
3. [Ba cổng giao diện](#3-ba-cổng-giao-diện)
4. [Các mô-đun backend](#4-các-mô-đun-backend)
5. [Máy trạng thái](#5-máy-trạng-thái)
6. [Luồng phát hành theo lô](#6-luồng-phát-hành-theo-lô)
7. [Cây Merkle và dữ liệu trên chuỗi](#7-cây-merkle-và-dữ-liệu-trên-chuỗi)
8. [Khóa nhận văn bằng của người học](#8-khóa-nhận-văn-bằng-của-người-học)
9. [Luồng xác minh](#9-luồng-xác-minh)
10. [Luồng thu hồi](#10-luồng-thu-hồi)
11. [Nhật ký kiểm toán chuỗi băm](#11-nhật-ký-kiểm-toán-chuỗi-băm)
12. [Dữ liệu](#12-dữ-liệu)
13. [Triển khai](#13-triển-khai)
14. [Lý do lựa chọn kiến trúc](#14-lý-do-lựa-chọn-kiến-trúc)
15. [Giới hạn của kiến trúc](#15-giới-hạn-của-kiến-trúc)

---

## 1. Nguyên tắc thiết kế

Hệ thống ghép xử lý đồng bộ qua REST API với xử lý bất đồng bộ qua hàng đợi, và tách bốn nhóm trách nhiệm:

1. **Giao diện**: tiếp nhận thao tác của Maker, Checker, Quản trị hệ thống, Student và người xác minh.
2. **Nghiệp vụ**: xác thực, phân quyền, quy trình Maker–Checker, phát hành, thu hồi, lưu vết.
3. **Xử lý Blockcerts**: tạo chứng thư, dựng cây Merkle, ký, kiểm tra bằng chứng.
4. **Hạ tầng**: lưu trạng thái trong PostgreSQL, điều phối job qua Redis, neo và đọc bằng chứng trên Bitcoin regtest.

Hệ thống không đưa văn bằng hay dữ liệu cá nhân lên Blockchain. Sổ cái chỉ giữ phần bằng chứng tối thiểu để kiểm tra toàn vẹn (gốc Merkle, dấu thu hồi). Mọi dữ liệu nghiệp vụ được quản lý ngoài chuỗi.

## 2. Thành phần và vùng tin cậy

![Kiến trúc thành phần và ranh giới tin cậy](hinh/hinh-2-04.png)

*Hình 2.4 trong đồ án. Nét liền là luồng phát hành, nét đứt là luồng xác minh và tra cứu.*

| Vùng | Thành phần | Vai trò |
|---|---|---|
| Không tin cậy | Cổng Verify, cổng Student, cổng nghiệp vụ | Chạy trong trình duyệt; mọi dữ liệu gửi lên đều được backend kiểm tra lại |
| Biên | Nginx | Điểm vào duy nhất: phục vụ ba ứng dụng tĩnh và chuyển `/api`, `/health` vào backend |
| Xử lý đặc quyền | NestJS REST API | JWT, RBAC, kiểm tra DTO, nghiệp vụ phát hành, thu hồi, xác minh, nhật ký |
| | Outbox dispatcher | Đọc bảng `issuance_outbox`, đẩy job vào hàng đợi với job ID ổn định |
| | Issuance Worker (BullMQ processor) | Gọi `cert-tools` tạo chứng thư chưa ký, rồi `cert-issuer` ký, dựng cây Merkle, neo giao dịch |
| | Verifier Service | Chạy `cert-verifier-js` trong container với tệp tạm |
| | Regtest Anchor Adapter | Đọc giao dịch neo trên Bitcoin Core để kiểm tra gốc Merkle, địa chỉ ký, số xác nhận |
| Quản trị máy chủ | PostgreSQL | Nguồn sự thật của trạng thái, nhật ký kiểm toán, nhật ký xác minh |
| | Redis / BullMQ | Chỉ là hàng đợi giữa bước duyệt và Worker, không phải nguồn sự thật |
| | Kho runtime | Roster, JSON chứng thư, checkpoint, manifest lô; không commit lên Git |
| | Khóa WIF và cấu hình nhạy cảm | `storage/credentials/pk_issuer.txt`, `.env`; quyền `600`, ngoài kho mã nguồn |
| | Bitcoin Core regtest | Neo gốc Merkle, ghi dấu thu hồi, phục vụ đối chiếu |

`cert-tools`, `cert-issuer` và `verifier-service` không phải dịch vụ thường trực: backend chạy chúng dưới dạng container theo từng việc, và chúng không mở cổng HTTP ra ngoài.

```mermaid
flowchart LR
    subgraph UI["Trình duyệt"]
        AP["Cổng nghiệp vụ<br/>/admin/"]
        SP["Cổng Student<br/>/student/"]
        VP["Cổng Verify<br/>/verify/"]
    end
    NG["Nginx :8088"]
    subgraph APP["Máy chủ ứng dụng"]
        API["NestJS API :4000"]
        OB["Outbox dispatcher"]
        IW["Issuance Worker"]
        VS["Verifier Service"]
        RA["Regtest Anchor Adapter"]
    end
    subgraph DATA["Dữ liệu (loopback)"]
        PG[("PostgreSQL")]
        R[("Redis")]
        FS[("Kho runtime + WIF")]
    end
    CT["cert-tools"]
    CI["cert-issuer"]
    BTC["Bitcoin Core regtest<br/>RPC :18443"]

    AP & SP & VP --> NG --> API
    API --> PG
    API --> OB --> R --> IW
    IW --> CT --> FS
    IW --> CI --> FS
    CI -->|"OP_RETURN gốc Merkle"| BTC
    API -->|"tệp tạm"| VS --> RA -->|"getrawtransaction"| BTC
    API -->|"REVOKE / RVKB"| BTC
```

## 3. Ba cổng giao diện

![Sơ đồ điều hướng ba cổng giao diện](hinh/hinh-2-08.png)

| Cổng | Thư mục | Người dùng | Chức năng chính |
|---|---|---|---|
| Nghiệp vụ `/admin/` (dev: 5174) | `frontend-admin/` | Maker, Checker, Quản trị hệ thống | Menu hiển thị theo vai trò. Maker: hồ sơ sinh viên, lập phiếu (đơn và theo lô), đề nghị thu hồi. Checker: duyệt phiếu, chạy lại lô lỗi, duyệt thu hồi (từng văn bằng hoặc theo lô). Quản trị: tài khoản Maker/Checker, nhật ký tài khoản, dữ liệu demo. Cả ba vai trò xem nhật ký trong phạm vi của mình. |
| Student `/student/` (dev: 5173) | `frontend-client/` | Người học | Sinh và đăng ký khóa nhận, xem hồ sơ, xem và tải văn bằng của chính mình (kể cả văn bằng đang xem xét hoặc đã thu hồi) |
| Verify `/verify/` (dev: 5175) | `frontend-verify/` | Bất kỳ ai | Nộp tệp JSON chứng thư, nhận kết luận và chi tiết từng bước kiểm tra |

Tên thư mục `frontend-admin` là tên kỹ thuật của cổng nghiệp vụ. Hệ thống không có cổng Admin riêng: Quản trị hệ thống dùng chung cổng này. Ba ứng dụng không truy cập trực tiếp PostgreSQL, Redis, Bitcoin RPC hay khóa phát hành; mọi thao tác đều đi qua backend. Phiên đăng nhập lưu theo từng tab (`sessionStorage`), nên hai tab có thể đăng nhập hai vai trò khác nhau.

## 4. Các mô-đun backend

| Mô-đun (`backend/src/`) | Chức năng |
|---|---|
| `auth/` | Đăng nhập (bcrypt), phát JWT, `JwtStrategy` đọc lại vai trò từ CSDL ở mỗi yêu cầu, `RolesGuard`. Đăng ký tài khoản chỉ cho Quản trị hệ thống. |
| `admin/` | Quản trị tạo, xem tài khoản Maker/Checker. Maker quản lý hồ sơ sinh viên: thêm, nhập từ Excel/CSV, sửa, đặt lại mật khẩu, xóa hồ sơ chưa có phiếu hay văn bằng. |
| `issuance/` | Lập phiếu đơn và theo lô, duyệt, từ chối, chạy lại lô; Transactional Outbox, dispatcher, Worker; khóa nhận văn bằng của người học; gợi ý số hiệu văn bằng; quy tắc một văn bằng cùng loại. |
| `revocation/` | Đề nghị, duyệt, từ chối thu hồi; thu hồi từng văn bằng (`REVOKE:<certUid>`) và theo lô (`RVKB:<gốc>`); checkpoint giao dịch thô, đối soát định kỳ; chỉ mục dấu thu hồi trên sổ cái. |
| `verification/` | Điều phối Verifier Service, chuẩn hóa kết quả, đối chiếu thu hồi ở CSDL và trên sổ cái, ghi nhật ký xác minh đã lọc dữ liệu cá nhân. |
| `issuer/` | Công bố hồ sơ đơn vị phát hành (`profile.json`) và danh sách thu hồi (`revocation-list.json`) theo URL Blockcerts. |
| `audit/` | Nhật ký kiểm toán nối chuỗi băm SHA-256 và API kiểm tra toàn vẹn. |
| `demo/` | Quản trị xem trạng thái và dọn dữ liệu demo. |
| `privacy/` | Lọc dữ liệu cá nhân trong nhật ký xác minh, xóa bản ghi quá hạn lưu (`VERIFICATION_LOG_RETENTION_DAYS`). |
| `cli/` | `seed-demo-accounts`: tạo tài khoản Quản trị đầu tiên và tài khoản demo từ tệp JSON. |
| `migrations/` | 14 migration TypeORM của lược đồ PostgreSQL (mục 12). |

Lớp bảo vệ dùng chung (`main.ts`, `app.module.ts`): Helmet, `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`), giới hạn kích thước thân yêu cầu (`JSON_BODY_LIMIT`), CORS theo danh sách `CORS_ORIGINS`, giới hạn tần suất toàn cục (`THROTTLE_TTL_MS`, `THROTTLE_LIMIT`, mặc định 120 yêu cầu/60 giây) cộng giới hạn riêng cho đăng nhập (`LOGIN_THROTTLE_LIMIT`, mặc định 20/phút) và xác minh (`VERIFY_THROTTLE_LIMIT`, mặc định 30/phút), mã `X-Request-Id` cho từng yêu cầu. Swagger chỉ bật khi đặt `SWAGGER_ENABLED=true`.

## 5. Máy trạng thái

![Máy trạng thái của phiếu và của lô phát hành](hinh/hinh-2-06.png)

**Phiếu yêu cầu / chứng thư** (`issued_certificates.status`):

| Trạng thái | Ý nghĩa | Chuyển tiếp |
|---|---|---|
| `pending_approval` | Maker đã lập phiếu, chờ Checker | Duyệt → `queued`; từ chối → `rejected` |
| `rejected` | Checker từ chối, không phát hành | Kết thúc |
| `queued` | Đã duyệt, chờ Worker | Worker nhận job → `processing` |
| `processing` | Worker đang tạo, ký, neo | Bằng chứng và giao dịch neo hợp lệ → `issued`; lỗi trước checkpoint → `failed` |
| `failed` | Lỗi trước khi có checkpoint giao dịch | Checker chạy lại lô → `queued` |
| `issued` | Đã phát hành, có `certUid`, `txid`, gốc Merkle | Maker đề nghị thu hồi → `revocation_requested` |
| `revocation_requested` | Chờ Checker xét đề nghị thu hồi | Từ chối → `issued`; duyệt → `revocation_pending` |
| `revocation_pending` | Đã lưu giao dịch thu hồi đã ký, đang chờ xác nhận | Giao dịch được xác nhận → `revoked`; phản hồi RPC mơ hồ → `revocation_reconciliation_required` |
| `revocation_reconciliation_required` | Cần đối soát giao dịch thu hồi đã lưu | Đối soát xong, tiếp tục đúng giao dịch cũ → `revoked` |
| `revoked` | Đã thu hồi, có dấu trên sổ cái | Kết thúc |

**Lô phát hành** (`issuance_batches.status`): `pending_enqueue` → `queued` → `processing` → `anchor_prepared` → `completed`. Lô sang `failed` khi dữ liệu đầu vào sai hoặc lỗi xảy ra trước checkpoint, và sang `reconciliation_required` khi phản hồi RPC mơ hồ sau khi đã có checkpoint; đối soát xong lô về `completed`.

**Lô thu hồi** (`revocation_batches.status`): `prepared` → `broadcast` → `confirmed`, hoặc `reconciliation_required` khi cần đối soát.

**Outbox** (`issuance_outbox.status`): `pending` → `dispatched`.

RBAC bảo vệ quyền gọi API, còn trạng thái trong PostgreSQL bảo vệ thứ tự nghiệp vụ. Vì vậy ngay cả Checker cũng không duyệt lại được một phiếu đã rời `pending_approval`.

## 6. Luồng phát hành theo lô

![Trình tự phát hành chứng thư theo lô](hinh/hinh-2-05.png)

1. **Maker lập phiếu** đơn lẻ hoặc theo lô cho các sinh viên đã có hồ sơ và đã đăng ký khóa nhận. Backend kiểm tra hồ sơ đủ thông tin, số hiệu văn bằng không trùng, địa chỉ nhận không thuộc tài khoản khác, và **quy tắc một văn bằng cùng loại**: người học còn văn bằng hoặc phiếu cùng loại (cùng tên văn bằng, ngành, trình độ) chưa thu hồi, chưa bị từ chối thì không lập thêm được; một lô cũng không được chứa hai phiếu cùng loại cho cùng người học. Phiếu nhận trạng thái `pending_approval` và mang `requestBatchId` (lô do Maker lập).
2. **Checker duyệt** một phiếu hoặc cả lô. Trong **cùng một giao dịch CSDL**, backend chuyển phiếu sang `queued`, tạo lô phát hành (`issuanceBatchId`, trạng thái `pending_enqueue`) và ghi một dòng vào `issuance_outbox`. Đây là mẫu **Transactional Outbox**: trạng thái nghiệp vụ và ý định gửi job cùng thành công hoặc cùng thất bại, không có trường hợp đã duyệt mà job bị mất.
3. **Dispatcher** đọc outbox và đẩy job vào BullMQ với **job ID ổn định** gắn với lô. Gửi lặp cũng không tạo hai job. Lô chuyển sang `queued`.
4. **Worker** nhận job (tối đa 5 lần thử), chuyển lô và phiếu sang `processing`, ghi roster tạm, gọi **`cert-tools`** sinh các chứng thư Blockcerts V3 chưa ký.
5. **`cert-issuer`** băm từng chứng thư, dựng cây Merkle cho cả lô, gắn bằng chứng Merkle riêng vào từng chứng thư và tạo giao dịch có `OP_RETURN` chứa gốc Merkle.
6. **Checkpoint:** giao dịch thô, `txid` và gốc Merkle được lưu (lô sang `anchor_prepared`) **trước khi phát sóng**. Nếu RPC hết thời gian chờ hoặc phản hồi mơ hồ, hệ thống chỉ tra lại đúng `txid` đó, không tạo giao dịch mới (lô sang `reconciliation_required` cho tới khi đối soát xong).
7. Worker tra giao dịch neo bằng `getrawtransaction` và yêu cầu ít nhất một xác nhận. Trên regtest không có thợ đào nào chạy thường trực, nên nếu giao dịch chưa được xác nhận, Worker tự gọi `scripts/mine-regtest-block.sh` để đào một khối. Sau đó Worker kiểm tra bằng chứng và gốc Merkle khớp nhau, ghi `issued` cùng `certUid`, `txid`, gốc Merkle cho từng phiếu và lưu manifest của lô. Lô sang `completed`.
8. Hết số lần thử mà vẫn lỗi trước checkpoint thì lô và phiếu sang `failed`, kèm lý do để Checker xem. Checker có thể **chạy lại lô** (`POST /api/issue/batch/:batchId/retry`); job được tạo lại với cùng job ID và có lại 5 lần thử.

Tách `requestBatchId` khỏi `issuanceBatchId` giúp Checker duyệt một phần lô của Maker, và một lô phát hành có thể gom phiếu từ nhiều lượt duyệt mà không làm lẫn lịch sử lập phiếu.

## 7. Cây Merkle và dữ liệu trên chuỗi

![Cây Merkle và đường dẫn kiểm chứng](hinh/hinh-1-02.png)

Mỗi chứng thư được chuẩn hóa và băm thành một lá. Các lá ghép thành cây Merkle, và chỉ gốc của cây được neo vào `OP_RETURN`. Mỗi chứng thư mang đường dẫn kiểm chứng (bằng chứng Merkle) để chứng minh giá trị băm của nó thuộc gốc đã neo. Cả lô chỉ tốn một giao dịch mà từng chứng thư vẫn xác minh độc lập được.

| Lưu ngoài chuỗi | Ghi hoặc tham chiếu trên Bitcoin regtest |
|---|---|
| Họ tên, thông tin văn bằng, khóa nhận của người học | Gốc Merkle của lô trong `OP_RETURN` |
| Tệp chứng thư Blockcerts JSON | `txid` được tham chiếu trong bằng chứng của chứng thư |
| Bằng chứng Merkle của từng chứng thư | Dấu thu hồi `REVOKE:<certUid>` hoặc `RVKB:<gốc cây Merkle thu hồi>` |
| Trạng thái nghiệp vụ, tài khoản, nhật ký, lịch sử xác minh | Khối chứa giao dịch và số xác nhận |

Hệ thống dùng Blockcerts V3 cùng `OP_RETURN` của Bitcoin và **không dùng smart contract**.

## 8. Khóa nhận văn bằng của người học

Mỗi chứng thư gắn với một địa chỉ nhận (`credentialSubject.id`) của người học. Địa chỉ này được tạo như sau:

1. Người học **tự sinh cặp khóa secp256k1 ngay trong trình duyệt** (cổng Student) và tải về tệp khóa. Khóa bí mật không bao giờ gửi lên máy chủ.
2. Cổng Student xin **chuỗi thử thách** (`POST /api/issue/holder/recipient-key/challenge`). Máy chủ không lưu trạng thái của thử thách: chuỗi gắn với tài khoản, có hạn dùng và được ký HMAC bằng một khóa dẫn xuất riêng từ `JWT_SECRET`.
3. Trình duyệt ký SHA-256 của chuỗi thử thách bằng ECDSA (chữ ký dạng compact `r||s`, 64 byte) và gửi kèm khóa công khai nén.
4. Máy chủ kiểm tra HMAC và hạn của thử thách, kiểm tra chữ ký, rồi tính địa chỉ P2PKH regtest = Base58Check(`0x6f` ‖ RIPEMD160(SHA256(khóa công khai))). Địa chỉ đã thuộc tài khoản khác thì bị từ chối.
5. Maker lập phiếu dùng địa chỉ đã đăng ký này; Maker không tự gõ địa chỉ thay người học.

Thử thách có hạn và gắn với tài khoản, nên chữ ký cũ hoặc chữ ký lấy từ tài khoản khác không dùng lại được.

## 9. Luồng xác minh

![Trình tự xác minh công khai và các nhánh kết quả](hinh/hinh-2-07.png)

1. Người xác minh nộp tệp chứng thư ở cổng Verify (`POST /api/verify`, công khai, có giới hạn tần suất và kích thước).
2. Backend ghi tệp tạm và chạy **Verifier Service** (container) với `cert-verifier-js`. Hồ sơ đơn vị phát hành và danh sách thu hồi được đọc từ bản cục bộ trong `blockcerts/issuer/`, không tải theo URL nhúng trong chứng thư. Danh sách thu hồi đưa vào bộ xác minh gồm cả các dấu thu hồi đọc từ sổ cái.
3. Bộ xác minh kiểm tra cấu trúc chứng thư, `credentialSubject.id` phải là URI khóa P2PKH hợp lệ, tính lại `targetHash`, kiểm tra bằng chứng Merkle và đơn vị phát hành. Mọi lần tải tài nguyên ngoài đều đi qua bộ lọc chống SSRF (`apps/verifier-service/src/safe-fetch.cjs`).
4. **Regtest Anchor Adapter** giải mã bằng chứng để lấy gốc Merkle và `txid`, gọi `getrawtransaction` trên Bitcoin Core, tìm gốc Merkle trong `OP_RETURN`, đối chiếu địa chỉ ký ở đầu vào giao dịch với địa chỉ phát hành và yêu cầu ít nhất một xác nhận.
5. Nếu kết quả là `VALID`, hoặc `REVOKED` do danh sách thu hồi, backend tra tiếp nguồn thu hồi: trước hết ở CSDL, sau đó **dấu thu hồi trên sổ cái** (để trường hợp CSDL mất hay bị xóa bản ghi thu hồi vẫn ra `REVOKED`). Kết quả trả về kèm nguồn và `txid` thu hồi.
6. Kết quả được ghi vào `verification_logs` sau khi lọc bỏ trường cá nhân.

| Kết quả | Ý nghĩa |
|---|---|
| `VALID` | Nội dung, bằng chứng Merkle, giao dịch neo, đơn vị phát hành đều đạt và văn bằng chưa bị thu hồi |
| `INVALID` | Nội dung, bằng chứng hoặc giao dịch neo không khớp: văn bằng bị sửa hoặc bị giả |
| `REVOKED` | Văn bằng từng hợp lệ nhưng đã bị đơn vị phát hành thu hồi |
| `INDETERMINATE` | Chưa đủ căn cứ kết luận vì lỗi hạ tầng (RPC, Verifier Service, chỉ mục thu hồi chưa sẵn sàng). Đây **không** phải `INVALID` |

## 10. Luồng thu hồi

Thu hồi cũng theo Maker–Checker:

1. **Maker đề nghị thu hồi** một văn bằng `issued` do chính mình lập, kèm lý do (`POST /api/revoke/:id/request`). Văn bằng sang `revocation_requested`.
2. **Checker xét đề nghị**, và người duyệt phải khác người đề nghị. Từ chối (`POST /api/revoke/:id/reject`) đưa văn bằng về `issued`.
3. **Duyệt từng văn bằng** (`POST /api/revoke/:id`): backend tuần tự hóa thao tác trên cùng chứng thư, tạo và ký giao dịch có `OP_RETURN` chứa `REVOKE:<certUid>`, **lưu giao dịch thô và `txid` vào PostgreSQL trước khi phát sóng** (`revocation_pending`), rồi phát sóng đúng giao dịch đó.
4. **Duyệt theo lô** (`POST /api/revoke/batch`): backend dựng **cây Merkle thu hồi** từ các `certUid` sắp tăng dần. Mỗi lá là băm của chuỗi `REVOKE:<certUid>`; tầng nào có số nút lẻ thì nút cuối được đưa thẳng lên tầng trên, không nhân đôi. Gốc cây được neo bằng một giao dịch `OP_RETURN` chứa `RVKB:<gốc>`. Manifest của lô (danh sách `certUid`) lưu ở `blockcerts/issuer/revocation-batches/`, trạng thái lô ở bảng `revocation_batches`.
5. Chỉ khi giao dịch có ít nhất một xác nhận và `OP_RETURN` đúng như mong đợi thì văn bằng mới sang `revoked`, kèm lý do, người đề nghị, người duyệt và thời điểm. Phản hồi RPC mơ hồ đưa văn bằng sang `revocation_reconciliation_required`. Bộ đối soát chạy định kỳ (`REVOCATION_RECONCILE_INTERVAL_MS`): nó tra `txid` đã lưu trên chuỗi hoặc phát lại đúng giao dịch thô cũ, không tạo giao dịch mới. Trên regtest, nếu giao dịch lô chưa được xác nhận, bộ đối soát tự đào một khối để hoàn tất; hành vi này chỉ dành cho môi trường thử nghiệm.

**Chỉ mục dấu thu hồi trên sổ cái** (`revocation-chain-index.ts`) quét các khối bằng lệnh RPC chỉ đọc. Chỉ mục chỉ nhận giao dịch tiêu tiền từ địa chỉ phát hành (`ISSUING_ADDRESS`), để người khác không tự ghi được dấu thu hồi giả. Với `RVKB`, chỉ mục đọc manifest `revocation-batches/<gốc>.json`, dựng lại cây từ danh sách `certUid` trong đó và chỉ chấp nhận khi gốc tính lại khớp gốc đã neo; thiếu manifest hoặc gốc không khớp thì bỏ qua dấu đó. Chỉ mục quét tăng dần và quét lại từ đầu khi chuỗi bị tổ chức lại. Danh sách thu hồi công bố (`/api/blockcerts/issuers/kma/revocation-list.json`) và bộ xác minh đều dùng chỉ mục này.

Thu hồi không xóa giao dịch neo cũ trên Bitcoin. Nó thêm một dấu mới, và bên xác minh dựa vào dấu đó để trả `REVOKED`.

## 11. Nhật ký kiểm toán chuỗi băm

Các thao tác quan trọng được ghi vào `audit_logs` với 15 loại sự kiện: `login`, `register` (tạo tài khoản), `update_profile`, `reset_password`, `delete_student`, `register_key` (đăng ký khóa nhận), `request`, `approve`, `reject`, `issue`, `revoke_request`, `revoke`, `revoke_reject`, `verify`, `demo_reset`. Mỗi dòng lưu giá trị băm của dòng liền trước và giá trị băm SHA-256 của chính nó, tính trên nội dung dòng cộng với băm trước. Việc ghi đầu chuỗi được tuần tự hóa cho mọi tiến trình backend, nên chuỗi không bị rẽ nhánh. `GET /api/audit/integrity` tính lại toàn bộ chuỗi: chỉ cần sửa hay xóa một dòng ở giữa là chuỗi đứt và bị phát hiện.

Phạm vi xem nhật ký: Maker xem thao tác của mình, Checker xem toàn bộ, Quản trị hệ thống chỉ xem sự kiện quản trị tài khoản. Chuỗi băm phát hiện được việc sửa ở tầng ứng dụng. Tuy vậy, chuỗi chưa được neo ra ngoài hệ thống, nên người có toàn quyền CSDL vẫn có thể ghi lại cả chuỗi (xem mục 15).

## 12. Dữ liệu

| Bảng | Nội dung |
|---|---|
| `users` | Tài khoản, băm bcrypt của mật khẩu, vai trò (`maker`, `checker`, `student`, `admin`, ràng buộc `CHK_users_role`), hồ sơ sinh viên (mã SV, họ tên, ngày sinh, email, khóa học), địa chỉ nhận đã đăng ký |
| `issued_certificates` | Phiếu yêu cầu và chứng thư: dữ liệu văn bằng, số hiệu, trạng thái, người lập, người duyệt, `requestBatchId`, `issuanceBatchId`, `certUid`, `txid`, gốc Merkle, thông tin thu hồi và checkpoint giao dịch thu hồi |
| `issuance_batches` | Lô phát hành: trạng thái, giao dịch thô, `txid`, gốc Merkle (checkpoint neo) |
| `issuance_outbox` | Sự kiện chờ đẩy vào hàng đợi (Transactional Outbox) |
| `revocation_batches` | Lô thu hồi: gốc cây Merkle thu hồi, danh sách `certUid`, giao dịch thô, `txid`, trạng thái |
| `audit_logs` | Nhật ký kiểm toán nối chuỗi băm |
| `verification_logs` | Lịch sử xác minh đã lọc dữ liệu cá nhân, tự xóa khi quá hạn |

Các migration theo thứ tự (`backend/src/migrations/`):

| Migration | Nội dung |
|---|---|
| `B12BaselineAndBatch` | Lược đồ nền, lô phát hành |
| `StudentCertificateIdentity` | Gắn chứng thư với danh tính người học |
| `IssuanceIdempotency` | Outbox, checkpoint, job ID ổn định |
| `ReconcileLegacyIssuanceBatches` | Đối soát các lô cũ |
| `DiplomaBusinessData` | Dữ liệu nghiệp vụ của văn bằng |
| `RevocationIdempotency` | Checkpoint giao dịch thu hồi |
| `AuditHashChain` | Chuỗi băm nhật ký |
| `RevocationStatusConstraint`, `CompleteIssuanceStatusConstraint` | Ràng buộc tập trạng thái hợp lệ |
| `SeparateRequestAndIssuanceBatch` | Tách `requestBatchId` và `issuanceBatchId` |
| `StudentRecipientAddress` | Địa chỉ nhận của người học |
| `RevocationRequest` | Đề nghị thu hồi (Maker–Checker cho thu hồi) |
| `RevocationBatch` | Bảng lô thu hồi |
| `AdminRole` | Vai trò Quản trị hệ thống |

## 13. Triển khai

![Kiến trúc triển khai trong môi trường thực nghiệm](hinh/hinh-3-01.png)

| Thành phần | Địa chỉ | Ghi chú |
|---|---|---|
| Nginx | `0.0.0.0:8088` | `/admin/`, `/student/`, `/verify/` là ứng dụng tĩnh trong `deploy/www/`; `/api`, `/health` chuyển vào backend; `/` chuyển hướng sang `/verify/` |
| Backend NestJS | `127.0.0.1:4000` | Dịch vụ systemd `--user` `datn-blockcerts-backend` |
| PostgreSQL 17 | `127.0.0.1:5432` | Container `datn-postgres` |
| Redis 7.4 | `127.0.0.1:6379` | Container `datn-redis` |
| Bitcoin Core 31.1 regtest | `127.0.0.1:18443` | Container `datn-bitcoin-core`, RPC chỉ mở trên loopback |
| `cert-tools`, `cert-issuer`, `verifier-service` | không mở cổng | Chạy container theo từng việc |
| Vite dev server | 5173, 5174, 5175 | Chỉ khi phát triển |

Mẫu cấu hình Nginx và systemd nằm trong `deploy/`. Hướng dẫn cài đặt và vận hành ở [`CAI_DAT_VA_VAN_HANH.md`](CAI_DAT_VA_VAN_HANH.md).

## 14. Lý do lựa chọn kiến trúc

- **Ba cổng tách biệt** giúp không lẫn tác nghiệp nội bộ, quyền của người học và xác minh công khai.
- **Một backend trung tâm** thống nhất JWT, RBAC, trạng thái và nhật ký, không để giao diện tự xử lý luật nghiệp vụ.
- **Maker–Checker** áp dụng kiểm soát hai người cho cả phát hành và thu hồi.
- **Hàng đợi và Worker** tách tác vụ blockchain có độ trễ khỏi vòng đời ngắn của yêu cầu HTTP.
- **Transactional Outbox và checkpoint** giữ nguyên tắc "đã duyệt thì không mất, đã ký thì không ký lại" khi có sự cố.
- **Gom lô bằng cây Merkle** giảm số giao dịch mà từng chứng thư vẫn có bằng chứng riêng.
- **`OP_RETURN` của Bitcoin** đủ cho mô hình Blockcerts; thêm smart contract chỉ làm hệ thống phức tạp hơn.
- **Adapter regtest riêng** kiểm tra giao dịch neo trên nút Bitcoin nội bộ, không phụ thuộc trình duyệt khối công khai.
- **Dữ liệu ngoài chuỗi** tránh đưa thông tin cá nhân lên một sổ cái không sửa, không xóa được.

## 15. Giới hạn của kiến trúc

Đây là kiến trúc nguyên mẫu cho đồ án và thực nghiệm có kiểm soát:

- Bitcoin chạy `regtest`, không phải testnet hay mainnet. Phí, độ trễ và rủi ro tổ chức lại chuỗi của mạng thật chưa được đánh giá.
- API và Worker chạy chung một tiến trình NestJS, và tiến trình này cần quyền Docker để gọi công cụ Blockcerts; thành viên nhóm `docker` về thực chất gần tương đương `root`. Bản thật phải tách Worker có quyền ký sang máy hoặc người dùng riêng, dùng HSM/KMS cho khóa.
- PostgreSQL, Redis và Bitcoin Core chạy trên một máy, chưa có cụm sẵn sàng cao.
- Khóa tuần tự khi thu hồi chỉ có hiệu lực trong một tiến trình, chưa phải khóa phân tán cho nhiều bản sao.
- Chỉ mục dấu thu hồi giữ trong bộ nhớ và dựng lại khi khởi động; chuỗi băm nhật ký chưa neo ra ngoài.
- Nhật ký kiểm toán được ghi ngay sau nghiệp vụ nhưng không nằm trong cùng giao dịch CSDL với nghiệp vụ đó.
- Dấu `REVOKE`/`RVKB` trên sổ cái là phần mở rộng của nguyên mẫu. Một bộ xác minh Blockcerts bên ngoài không tự hiểu phần mở rộng này mà dựa vào danh sách thu hồi công bố.
- Chưa có bước người xuất trình văn bằng ký thử thách để chứng minh mình là chủ văn bằng.
- Chưa có HTTPS và MFA. Cấp tài khoản chưa cần hai người duyệt.

Kiến trúc này đủ để chứng minh quy trình Blockcerts V3, Maker–Checker, gom lô bằng cây Merkle, xác minh và thu hồi trên regtest. Không nên suy rộng thành hệ thống sẵn sàng production khi chưa gia cố và kiểm thử thêm.
