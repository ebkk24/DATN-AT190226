# Hệ thống quản lý văn bằng số dựa trên Blockchain

**Đồ án tốt nghiệp ngành An toàn thông tin – Học viện Kỹ thuật Mật mã, 2026**

| | |
|---|---|
| Đề tài | Nghiên cứu phát triển hệ thống thông tin hỗ trợ quản lý văn bằng và giấy chứng nhận dựa trên nền tảng Blockchain |
| Sinh viên | Phạm Đức Khải – AT190226 |
| Người hướng dẫn | TS. Trần Trung – Khoa Công nghệ thông tin, Trường Đại học Điện lực |
| Trạng thái | Đã bảo vệ tháng 12/2026. Repository lưu toàn bộ mã nguồn nguyên mẫu, quyển đồ án, slide, video demo và tài liệu bảo vệ. |

Hệ thống cấp, quản lý, xác minh và thu hồi văn bằng số theo chuẩn **Blockcerts V3** (dựa trên W3C Verifiable Credentials). Văn bằng được gom theo lô và dựng thành **cây Merkle**; chỉ **gốc Merkle** được neo vào trường `OP_RETURN` của một giao dịch **Bitcoin**. Dữ liệu cá nhân nằm ngoài chuỗi. Ai giữ tệp văn bằng cũng tự kiểm chứng được mà không phải tin vào cơ sở dữ liệu của nhà trường.

> **Phạm vi:** nguyên mẫu nghiên cứu chạy trên Bitcoin **regtest** và một máy chủ. Hệ thống không dùng smart contract và chưa sẵn sàng cho production hay mainnet.

---

## Tài liệu đồ án

| Tài liệu | Tệp |
|---|---|
| Quyển đồ án (111 trang) | [`do-an/Pham_Duc_Khai_DATN.pdf`](do-an/Pham_Duc_Khai_DATN.pdf), bản Word [`.docx`](do-an/Pham_Duc_Khai_DATN.docx) |
| Slide bảo vệ (32 slide) | [`do-an/Slide_bao_ve_DATN.pdf`](do-an/Slide_bao_ve_DATN.pdf) |
| Video demo hệ thống | [`do-an/Video_demo_he_thong.mp4`](do-an/Video_demo_he_thong.mp4) |
| Tài liệu chuẩn bị bảo vệ | [`do-an/tai-lieu-bao-ve/`](do-an/tai-lieu-bao-ve/): sổ tay kỹ thuật, hỏi đáp Chương 3, giải thích hình, luồng thực nghiệm |

Tài liệu kỹ thuật đi kèm mã nguồn:

| Tài liệu | Nội dung |
|---|---|
| [`docs/KIEN_TRUC.md`](docs/KIEN_TRUC.md) | Thành phần, vùng tin cậy, luồng phát hành, xác minh và thu hồi, máy trạng thái, dữ liệu, triển khai |
| [`docs/BAO_MAT.md`](docs/BAO_MAT.md) | Mô hình đe dọa STRIDE, các cơ chế an toàn, quản lý bí mật, giới hạn còn lại |
| [`docs/API.md`](docs/API.md) | Toàn bộ điểm cuối REST và vai trò được phép gọi |
| [`docs/CAI_DAT_VA_VAN_HANH.md`](docs/CAI_DAT_VA_VAN_HANH.md) | Cài đặt, phát hành trên regtest, kiểm thử, triển khai cổng 8088, xử lý lỗi |

---

## Hệ thống làm được gì

- **Cấp văn bằng theo lô, cả lô dùng một giao dịch.** Mỗi văn bằng có giá trị băm (`targetHash`) và bằng chứng Merkle riêng. Cả lô dùng chung một gốc Merkle và một `txid`.
- **Kiểm soát hai người (Maker–Checker)** cho cả cấp và thu hồi. Maker lập phiếu hoặc đề nghị thu hồi, Checker duyệt. Không ai tự duyệt được việc mình đề nghị.
- **Ba cổng Web:** cổng nghiệp vụ cho Maker, Checker và Quản trị hệ thống; cổng Student để người học xem và tải văn bằng của mình; cổng Verify công khai, ai cũng xác minh được mà không cần tài khoản.
- **Xác minh độc lập** bằng thư viện `cert-verifier-js` của Blockcerts, kết hợp bộ kiểm tra giao dịch neo trực tiếp trên Bitcoin Core. Kết quả là một trong bốn giá trị `VALID`, `INVALID`, `REVOKED`, `INDETERMINATE`.
- **Thu hồi có dấu trên sổ cái**, từng văn bằng (`REVOKE:<certUid>`) hoặc theo lô (`RVKB:<gốc cây Merkle thu hồi>`). Văn bằng đã thu hồi vẫn ra `REVOKED` kể cả khi CSDL mất bản ghi thu hồi.
- **Người học tự sinh khóa nhận văn bằng** (secp256k1) ngay trong trình duyệt. Máy chủ chỉ nhận khóa công khai kèm chữ ký trả lời thử thách để chứng minh người học sở hữu khóa.
- **Chịu được sự cố khi phát hành và thu hồi** nhờ Transactional Outbox, job ID ổn định, lưu giao dịch thô (checkpoint) trước khi phát sóng và đối soát lại sau sự cố. Gián đoạn giữa chừng không làm phát hành hay thu hồi trùng.
- **Nhật ký chống sửa (Audit Hash Chain):** mỗi dòng nhật ký nối băm SHA-256 với dòng trước, có API kiểm tra toàn vẹn cả chuỗi.
- **Quy tắc nghiệp vụ:** mỗi người học chỉ giữ một văn bằng cùng loại còn hiệu lực, số hiệu văn bằng không trùng.

## Giao diện

| Checker kiểm tra ba phiếu và duyệt một lần | Ba văn bằng dùng chung một giao dịch neo |
|---|---|
| ![Checker duyệt](docs/hinh/hinh-3-04.png) | ![Một giao dịch neo cho ba văn bằng](docs/hinh/hinh-3-05.png) |
| **Cổng Verify xác nhận chứng thư hợp lệ** | **Cổng Verify trả `REVOKED` cho chứng thư đã thu hồi** |
| ![Verify VALID](docs/hinh/hinh-3-07.png) | ![Verify REVOKED](docs/hinh/hinh-3-10.png) |

## Kiến trúc

![Kiến trúc thành phần và ranh giới tin cậy](docs/hinh/hinh-2-04.png)

Hệ thống chia thành ba vùng tin cậy:

- **Vùng không tin cậy (trình duyệt):** ba cổng React/Vite, chỉ gọi REST qua Nginx. Ẩn nút trên giao diện không phải là phân quyền; backend kiểm tra lại mọi quyền.
- **Vùng xử lý đặc quyền:** NestJS REST API (JWT, RBAC, kiểm tra đầu vào), Outbox dispatcher, Issuance Worker (BullMQ) gọi `cert-tools` rồi `cert-issuer`; Verifier Service và Regtest Anchor Adapter phục vụ xác minh.
- **Vùng quản trị máy chủ:** PostgreSQL (nguồn sự thật của trạng thái và nhật ký), Redis/BullMQ (chỉ làm hàng đợi), kho runtime (JSON chứng thư, checkpoint), khóa ký WIF và Bitcoin Core regtest. Các dịch vụ này chỉ mở trên loopback.

Chi tiết từng thành phần và từng luồng ở [`docs/KIEN_TRUC.md`](docs/KIEN_TRUC.md).

## Vai trò

| Vai trò | Cổng | Được làm | Không được làm |
|---|---|---|---|
| Maker | `/admin/` | Quản lý hồ sơ sinh viên (thêm, nhập từ Excel/CSV, sửa, đặt lại mật khẩu, xóa hồ sơ chưa có phiếu); lập phiếu đơn hoặc theo lô; đề nghị thu hồi văn bằng do mình lập | Duyệt phiếu, duyệt thu hồi, tạo tài khoản Maker/Checker |
| Checker | `/admin/` | Duyệt hoặc từ chối phiếu, chạy lại lô lỗi; duyệt hoặc từ chối đề nghị thu hồi (từng văn bằng hoặc theo lô, người duyệt phải khác người đề nghị) | Lập phiếu, tạo tài khoản |
| Quản trị hệ thống (`admin`) | `/admin/` | Tạo và xem tài khoản Maker/Checker, xem nhật ký sự kiện tài khoản, dọn dữ liệu demo | Lập, duyệt, thu hồi, đọc dữ liệu văn bằng |
| Student | `/student/` | Đăng ký khóa nhận, xem và tải văn bằng của chính mình | Xem văn bằng của người khác |
| Người xác minh | `/verify/` | Nộp tệp văn bằng và nhận kết luận | Không cần tài khoản |

## Vòng đời văn bằng

```mermaid
flowchart LR
    A["pending_approval<br/>Maker lập phiếu"] -->|Checker duyệt| B[queued]
    A -->|Checker từ chối| R[rejected]
    B -->|Worker nhận job| C["processing<br/>cert-tools → cert-issuer"]
    C -->|"gốc Merkle vào OP_RETURN"| D[issued]
    C -->|lỗi trước checkpoint| F[failed]
    F -->|Checker chạy lại lô| B
    D -->|Maker đề nghị thu hồi| E[revocation_requested]
    E -->|Checker từ chối| D
    E -->|Checker duyệt| P[revocation_pending]
    P -->|"giao dịch REVOKE/RVKB được xác nhận"| V[revoked]
```

Máy trạng thái đầy đủ của phiếu và của lô (kể cả các trạng thái cần đối soát) ở mục 5 của [`docs/KIEN_TRUC.md`](docs/KIEN_TRUC.md).

## Công nghệ

| Lớp | Công nghệ |
|---|---|
| Giao diện | React, Vite, TypeScript (3 ứng dụng riêng) |
| Backend | NestJS, TypeORM, BullMQ, Passport JWT, bcrypt, Helmet, class-validator |
| Dữ liệu | PostgreSQL 17, Redis 7.4 |
| Blockchain | Bitcoin Core 31.1 ở chế độ regtest, giao dịch `OP_RETURN` |
| Blockcerts | `cert-tools` 3.0.2, `cert-issuer` 3.13.1 (đóng image, vá cho regtest), `cert-verifier-js` trong Verifier Service |
| Triển khai | Docker Compose, Nginx (cổng 8088), systemd `--user` |

## Cấu trúc thư mục

```text
.
├── backend/                      NestJS API và Issuance Worker
│   └── src/                      auth, admin, issuance, revocation, verification, audit, issuer, demo, privacy, migrations
├── frontend-admin/               Cổng nghiệp vụ: Maker, Checker, Quản trị hệ thống
├── frontend-client/              Cổng Student (Holder)
├── frontend-verify/              Cổng Verify công khai
├── apps/verifier-service/        Bộ xác minh Blockcerts (cert-verifier-js) chạy trong container, có bộ lọc chống SSRF
├── adapters/regtest-anchor-adapter/  Kiểm tra giao dịch neo trực tiếp trên Bitcoin Core regtest
├── services/                     Dockerfile dựng cert-tools và cert-issuer
├── blockcerts/                   Cấu hình, thư mục vào/ra của cert-tools, cert-issuer; hồ sơ đơn vị phát hành
├── deploy/                       Nginx cổng 8088 và unit systemd --user
├── scripts/                      Tạo khóa regtest, ví watch-only, preflight, đào khối, kiểm tra trước demo
├── experiments/                  Script đo, kết quả thực nghiệm, bộ tái lập
├── docs/                         Tài liệu kỹ thuật và hình
├── do-an/                        Quyển đồ án, slide, video demo, tài liệu bảo vệ
└── compose.yaml                  PostgreSQL, Redis, Bitcoin Core và các image công cụ Blockcerts
```

## Chạy thử

Các bước chính, chi tiết ở [`docs/CAI_DAT_VA_VAN_HANH.md`](docs/CAI_DAT_VA_VAN_HANH.md):

1. Sao chép `.env.example` thành `.env` (quyền `600`), điền mật khẩu PostgreSQL/Redis/RPC, `JWT_SECRET` (ít nhất 32 ký tự), `DATN_ROOT`, `PUBLIC_BASE_URL`, `CORS_ORIGINS`.
2. `docker compose up -d postgres redis bitcoin-core`, rồi dựng các image `cert-tools`, `cert-issuer`, `verifier-service`.
3. Sinh khóa phát hành regtest và ví watch-only (`scripts/generate-regtest-issuer-key.py`, `scripts/setup-regtest-watch-wallet.sh`), chạy `scripts/preflight-cert-issuer.sh`.
4. Trong `backend/`: `npm ci`, `npm run migration:run`, `npm run build`. Tạo tài khoản Quản trị đầu tiên bằng `node dist/src/cli/seed-demo-accounts.js <tệp.json>`, rồi chạy `npm run start:prod`.
5. Chạy ba giao diện bằng `npm run dev` (Student 5173, nghiệp vụ 5174, Verify 5175), hoặc triển khai tất cả sau Nginx cổng 8088 với các đường dẫn `/admin/`, `/student/`, `/verify/`.

## Kết quả kiểm thử và thực nghiệm

| Hạng mục | Kết quả |
|---|---|
| Kiểm thử backend (lượt ghi trong đồ án, 12/12/2026) | 17/17 bộ, 106/106 ca đạt |
| Kiểm thử backend (bản cuối trong repo, 20/12/2026) | 18/18 bộ, 112/112 ca đạt |
| Verifier Service | 16/16 ca đạt |
| Functional E2E, Recovery E2E | Đạt |
| Đo phát hành theo lô (04/12/2026) | 9 lượt (lô 10, 100, 500 chứng thư, mỗi cỡ 3 lần), phát hành đủ 1.830/1.830 chứng thư qua 9 giao dịch neo; thông lượng tăng từ 1,63 lên 12,35 chứng thư/giây khi lô lớn dần |
| Xác minh lại độc lập | `cert-verifier-js` xác minh lại cả 1.830 chứng thư, đều `VALID` |
| Đối chiếu sổ cái | Gốc Merkle, địa chỉ ký và dấu thu hồi trên regtest khớp với CSDL |

Các số đo trên chỉ có giá trị trong phạm vi regtest, một máy, đo từng lô; chúng không thể hiện tải đồng thời hay điều kiện mainnet. Phân tích đầy đủ ở Chương 3 của quyển đồ án.

## Hạn chế và hướng phát triển

Hạn chế của nguyên mẫu:

- Mới chạy trên regtest và một máy chủ.
- Mới có mẫu dữ liệu cho văn bằng, chưa có cho giấy chứng nhận.
- Cấp tài khoản chưa cần hai người duyệt.
- Khóa phát hành lưu trong tệp; Worker có quyền ký chưa tách khỏi API.
- Chưa có MFA và HTTPS.
- Chỉ mục dấu thu hồi giữ trong bộ nhớ; chuỗi băm nhật ký chưa neo ra ngoài hệ thống.
- Chưa có bước người xuất trình văn bằng chứng minh mình là chủ văn bằng.
- Bản demo cuối nới quy định độ dài mật khẩu (trước đây tối thiểu 12 ký tự) cho thuận tiện trình diễn. Triển khai thật cần đặt lại quy định này (`backend/src/auth/auth.dto.ts`).

Hướng phát triển:

- Bổ sung mẫu dữ liệu cho giấy chứng nhận.
- Mở rộng thực nghiệm, đối chứng với phương án mỗi chứng thư một giao dịch trước khi chuyển sang mạng công cộng.
- Phê duyệt hai người khi cấp tài khoản.
- Tách tiến trình ký sang máy riêng dùng HSM hoặc KMS.
- Bổ sung HTTPS, MFA và bước người xuất trình ký thử thách bằng khóa nhận.
- Lưu bền vững chỉ mục thu hồi, neo định kỳ giá trị băm của nhật ký.
- Tuân thủ quy định bảo vệ dữ liệu cá nhân khi triển khai thực tế.

## Nhánh và phiên bản

| Nhánh / tag | Nội dung |
|---|---|
| `main` | Bản cuối cùng, đã gộp thu hồi theo lô, vai trò Quản trị hệ thống và các sửa đổi trước khi bảo vệ |
| tag `bao-ve-2026-12` | Mốc lưu trữ sau khi bảo vệ |
| `du-phong-20261207` | Bản mã nguồn đã nộp cho giảng viên hướng dẫn ngày 08/12/2026 (commit `333334f`) |
| `thu-hoi-theo-lo` | Nhánh phát triển thu hồi theo lô, đã gộp vào `main` |

## Ghi nhận và giấy phép

Hệ thống dùng lại các công cụ mã nguồn mở của dự án [Blockcerts](https://www.blockcerts.org/): [`cert-tools`](https://github.com/blockchain-certificates/cert-tools), [`cert-issuer`](https://github.com/blockchain-certificates/cert-issuer) và [`cert-verifier-js`](https://github.com/blockchain-certificates/cert-verifier-js). Giấy phép của từng công cụ xem tại kho gốc.

Repository được xây dựng cho đồ án tốt nghiệp và phục vụ nghiên cứu, học tập. Muốn dùng trong môi trường thật, cần đánh giá lại giấy phép của các thư viện phụ thuộc, chính sách bảo vệ dữ liệu cá nhân, quy trình quản lý khóa, mô hình đe dọa và các yêu cầu pháp lý của đơn vị cấp văn bằng.
