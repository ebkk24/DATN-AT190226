# Cài đặt và vận hành

Hướng dẫn dựng hệ thống từ mã nguồn, phát hành trên Bitcoin regtest, kiểm thử, triển khai sau Nginx cổng 8088 và xử lý lỗi thường gặp. Kiến trúc ở [KIEN_TRUC.md](KIEN_TRUC.md), API ở [API.md](API.md), quản lý bí mật ở [BAO_MAT.md](BAO_MAT.md#5-quản-lý-bí-mật).

> Phần lớn hướng dẫn viết trong quá trình làm đồ án (11–12/2026) và đã dùng để dựng hệ thống thực nghiệm. Khi dựng lại sau này, phiên bản Node, Docker và image có thể đã khác.

## 1. Yêu cầu môi trường

### Bắt buộc

- Linux 64-bit; Ubuntu 22.04 hoặc mới hơn được khuyến nghị.
- Git.
- Node.js **22 LTS** và npm.
- Docker Engine.
- Docker Compose V2, dùng được lệnh `docker compose`.
- `curl` và `openssl`.

### Khuyến nghị

- RAM tối thiểu 8 GB.
- Còn trống tối thiểu 15 GB.
- Người dùng hiện tại có quyền chạy Docker.
- Dùng Chrome/Chromium hoặc Firefox bản mới.

Kiểm tra nhanh:

```bash
git --version
node --version
npm --version
docker --version
docker compose version
```

> Không dùng Node.js quá cũ. Các script trong repository sử dụng cú pháp JavaScript hiện đại và đã được xây dựng với Node.js 22.

---

## 2. Các cổng mặc định

| Dịch vụ | Cổng | Địa chỉ mặc định |
|---|---:|---|
| Backend API | 4000 | `http://127.0.0.1:4000` |
| Swagger | 4000 | `http://127.0.0.1:4000/docs` |
| Student Portal | 5173 | `http://127.0.0.1:5173` |
| Cổng nghiệp vụ (Maker/Checker/Quản trị) | 5174 | `http://127.0.0.1:5174` |
| Verify công khai | 5175 | `http://127.0.0.1:5175` |
| PostgreSQL | 5432 | nội bộ/phục vụ phát triển |
| Redis | 6379 | nội bộ/phục vụ phát triển |
| Bitcoin JSON-RPC | 18443 | regtest |
| Nginx mẫu | 8088 | `http://<máy-chủ>:8088` |

Nếu cổng đã bị chiếm, hãy dừng tiến trình đang dùng cổng hoặc sửa đồng bộ `.env`, cấu hình Vite và reverse proxy.

---

## 3. Bắt đầu nhanh cho người mới

Phần này giúp chạy API và ba giao diện trên máy cá nhân. Luồng **phát hành lên regtest** cần thêm khóa phát hành và được hướng dẫn riêng ở mục 6.

### Bước 1 — Clone repository

```bash
git clone https://github.com/ebkk24/DATN-AT190226.git
cd DATN-AT190226
```

### Bước 2 — Tạo tệp cấu hình

```bash
cp .env.example .env
chmod 600 .env
```

Mở `.env` và thay toàn bộ giá trị `CHANGE_ME` hoặc placeholder. Có thể sinh secret ngẫu nhiên bằng:

```bash
openssl rand -base64 48
```

Các biến tối thiểu phải kiểm tra:

```dotenv
POSTGRES_USER=blockcerts
POSTGRES_PASSWORD=<mật-khẩu-mạnh>
POSTGRES_DB=blockcerts
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=5432

REDIS_HOST=127.0.0.1
REDIS_PORT=6379

JWT_SECRET=<secret-ngẫu-nhiên-tối-thiểu-32-byte>
JWT_EXPIRES_IN=8h
JSON_BODY_LIMIT=2mb

REDIS_PASSWORD=<mật-khẩu-Redis-mạnh>

BITCOIN_RPC_USER=<tài-khoản-rpc>
BITCOIN_RPC_PASSWORD=<mật-khẩu-rpc-mạnh>
BITCOIN_RPC_URL=http://127.0.0.1:18443
ISSUING_ADDRESS=<địa-chỉ-P2PKH-regtest>

HOST=127.0.0.1
PORT=4000
DATN_ROOT=/đường/dẫn/tuyệt/đối/tới/DATN-AT190226
PUBLIC_BASE_URL=http://127.0.0.1:4000
CORS_ORIGINS=http://127.0.0.1:5173,http://127.0.0.1:5174,http://127.0.0.1:5175
THROTTLE_TTL_MS=60000
THROTTLE_LIMIT=120

LOCAL_UID=<kết-quả-id-u>
LOCAL_GID=<kết-quả-id-g>
```

Lưu ý:

- `JWT_SECRET` phải là chuỗi ngẫu nhiên đủ mạnh, tối thiểu 32 byte.
- `DATN_ROOT` phải là đường dẫn tuyệt đối tới thư mục repository.
- Không commit `.env`.
- Không dùng credential mẫu trong môi trường thật.
- `PUBLIC_BASE_URL` phải là URL mà trình duyệt và Verifier Service đều truy cập được nếu muốn chạy đầy đủ luồng phát hành/xác minh. `127.0.0.1` chỉ phù hợp để bắt đầu API trên cùng máy.
- `CORS_ORIGINS` là danh sách origin được phép, phân tách bằng dấu phẩy; không thêm dấu `/` cuối URL.
- `THROTTLE_TTL_MS` và `THROTTLE_LIMIT` giới hạn số request trong một cửa sổ thời gian. Giá trị mẫu là 120 request/60 giây.
- Lấy `LOCAL_UID` và `LOCAL_GID` bằng `id -u` và `id -g`; chúng giúp container công cụ tạo tệp đúng chủ sở hữu trên Linux.

### Bước 3 — Khởi động hạ tầng

```bash
docker compose up -d postgres redis bitcoin-core
docker compose ps
```

Xem log nếu một container chưa ở trạng thái chạy:

```bash
docker compose logs --tail=100 postgres redis bitcoin-core
```

### Bước 4 — Cài dependency

```bash
cd backend && npm ci && cd ..
cd frontend-admin && npm ci && cd ..
cd frontend-client && npm ci && cd ..
cd frontend-verify && npm ci && cd ..
```

`npm ci` cài đúng phiên bản đã khóa trong `package-lock.json`. Không nên dùng `npm install` nếu chỉ muốn tái dựng môi trường hiện có.

### Bước 5 — Chạy migration cơ sở dữ liệu

```bash
cd backend
npm run migration:run
cd ..
```

Migration tạo schema và các bảng cần thiết, nhưng **không tạo sẵn tài khoản đăng nhập**.

### Bước 6 — Chạy backend

Mở terminal thứ nhất:

```bash
cd backend
npm run start:dev
```

Kiểm tra:

```bash
curl http://127.0.0.1:4000/health
```

Swagger nằm tại:

```text
http://127.0.0.1:4000/docs
```

### Bước 7 — Tạo tài khoản ban đầu

Migration không tạo sẵn tài khoản. Tài khoản Quản trị hệ thống đầu tiên chỉ tạo được bằng lệnh trên máy chủ, chạy trong `backend/` với cùng `.env` của backend, sau khi đã build (Bước 6):

```bash
cd backend
cat > /tmp/tai-khoan.json <<'JSON'
[
  { "username": "admin01", "password": "<mật-khẩu-mạnh>", "role": "admin" }
]
JSON
node dist/src/cli/seed-demo-accounts.js /tmp/tai-khoan.json
shred -u /tmp/tai-khoan.json
```

Tệp JSON là một mảng `{ username, password, role, studentCode?, recipientName?, dateOfBirth?, email?, cohort? }`, trong đó `role` thuộc `maker`, `checker`, `student`, `admin`. Có thể khai cả tài khoản demo trong cùng tệp. Tài khoản trùng tên đăng nhập hoặc trùng mã sinh viên với tài khoản đã có sẽ được bỏ qua.

Sau đó:

1. Quản trị hệ thống đăng nhập cổng nghiệp vụ và tạo tài khoản Maker, Checker.
2. Maker thêm sinh viên, từng người hoặc nhập từ Excel/CSV. Mật khẩu ban đầu sinh ngẫu nhiên và chỉ hiện một lần.
3. Sinh viên đăng nhập cổng Student, sinh và đăng ký khóa nhận. Phải có khóa nhận thì Maker mới lập phiếu được.

> Không commit, chụp màn hình hay gửi cho người khác tệp chứa mật khẩu. Script `experiments/scripts/prepare-accounts.mjs` viết cho mô hình vai trò trước 12/12/2026, khi Checker còn tạo được tài khoản. Từ khi có vai trò `admin`, script này chỉ chạy được nếu sửa để đăng nhập bằng tài khoản Quản trị.

### Bước 8 — Chạy ba giao diện

Mở ba terminal riêng.

Admin Portal dành cho Maker và Checker:

```bash
cd frontend-admin
npm run dev
```

Student Portal:

```bash
cd frontend-client
npm run dev
```

Verify công khai:

```bash
cd frontend-verify
npm run dev
```

Truy cập:

- Student: `http://127.0.0.1:5173`
- Cổng nghiệp vụ cho Maker/Checker/Quản trị: `http://127.0.0.1:5174`
- Verify công khai: `http://127.0.0.1:5175`

---

## 4. Thiết lập biến môi trường cho frontend

Mặc định các frontend phát triển gọi backend tại `http://127.0.0.1:4000/api`. Khi backend nằm trên máy khác, tạo `.env.local` trong từng frontend:

```dotenv
VITE_API_URL=http://<địa-chỉ-backend>:4000
```

Tạo cho cả ba thư mục:

```text
frontend-admin/.env.local
frontend-client/.env.local
frontend-verify/.env.local
```

Sau khi sửa biến Vite, phải dừng và chạy lại `npm run dev`.

Trong triển khai qua Nginx, có thể dùng đường dẫn tương đối:

```dotenv
VITE_API_URL=https://<tên-miền-hoặc-host>
```

---

## 5. Luồng sử dụng cơ bản

### 5.1. Maker tạo yêu cầu phát hành

1. Đăng nhập cổng nghiệp vụ bằng tài khoản Maker.
2. Tạo yêu cầu mới.
3. Nhập thông tin văn bằng và danh sách người nhận.
4. Kiểm tra dữ liệu.
5. Gửi yêu cầu sang Checker.

Yêu cầu sau khi gửi không nên được coi là đã phát hành. Nó chỉ đang chờ kiểm soát.

### 5.2. Checker kiểm tra và phê duyệt

1. Đăng nhập cổng nghiệp vụ bằng tài khoản Checker.
2. Mở yêu cầu đang chờ duyệt.
3. Đối chiếu thông tin văn bằng và người nhận.
4. Chọn phê duyệt hoặc từ chối.
5. Nếu phê duyệt, backend đưa job vào Redis để worker xử lý.

Các trạng thái thường gặp:

- `pending_approval`: phiếu đang chờ Checker.
- `queued`: Checker đã duyệt, job đang chờ Worker.
- `processing`: Worker đang tạo và neo chứng thư.
- `issued`: phát hành thành công.
- `failed`: phát hành lỗi trước checkpoint; Checker có thể chạy lại lô.
- `rejected`: Checker từ chối.
- `revocation_requested`: Maker đã đề nghị thu hồi, đang chờ Checker.
- `revocation_pending`, `revocation_reconciliation_required`: giao dịch thu hồi đang chờ xác nhận hoặc cần đối soát.
- `revoked`: chứng thư đã bị thu hồi.

Máy trạng thái đầy đủ ở [KIEN_TRUC.md](KIEN_TRUC.md#5-máy-trạng-thái).

Tên trạng thái hiển thị có thể được Việt hóa trên giao diện; giá trị API giữ nguyên theo contract.

### 5.3. Student xem chứng thư

1. Đăng nhập Student Portal bằng tài khoản Student đã được liên kết.
2. Xem danh sách chứng thư thuộc về mình.
3. Mở chi tiết hoặc tải JSON chứng thư.

Backend chỉ trả chứng thư khớp danh tính người nhận của Student; Student không được xem chứng thư của người khác.

### 5.4. Xác minh công khai

1. Mở Verify Portal tại `http://127.0.0.1:5175`; nếu dùng Nginx tích hợp, mở `http://<máy-chủ>:8088/verify/`.
2. Tải lên tệp chứng thư JSON hoặc cung cấp dữ liệu theo giao diện.
3. Hệ thống kiểm tra chữ ký/nội dung, Merkle proof, Bitcoin anchor và trạng thái thu hồi.
4. Đọc kết quả:
   - `VALID`: hợp lệ trong phạm vi bộ xác minh.
   - `INVALID`: dữ liệu/proof/anchor không hợp lệ.
   - `REVOKED`: chứng thư đã bị thu hồi.
   - `INDETERMINATE`: chưa đủ dữ liệu hoặc dịch vụ phụ trợ gặp lỗi; không được hiểu là hợp lệ.

### 5.5. Thu hồi chứng thư

1. Maker mở văn bằng `issued` do mình lập, chọn đề nghị thu hồi và nhập lý do.
2. Checker (phải khác người đề nghị) mở danh sách đề nghị thu hồi. Checker có thể duyệt từng văn bằng, chọn nhiều văn bằng để thu hồi theo lô trong một giao dịch `RVKB`, hoặc từ chối để văn bằng trở lại `issued`.
3. Khi giao dịch thu hồi được xác nhận, văn bằng sang `revoked` và cổng Verify trả `REVOKED`.

Thu hồi không xóa giao dịch neo cũ trên Bitcoin mà thêm dấu `REVOKE:<certUid>` hoặc `RVKB:<gốc>`. Chi tiết ở [KIEN_TRUC.md](KIEN_TRUC.md#10-luồng-thu-hồi).

---

## 6. Bật luồng phát hành Blockcerts trên Bitcoin regtest

### Cảnh báo quan trọng

Repository **không chứa private key/WIF**. Đây là chủ ý bảo mật. Chỉ sao chép `.env` và khởi động dịch vụ chưa đủ để phát hành chứng thư.

Các tệp mẫu trong `blockcerts/` chứa địa chỉ của môi trường thí nghiệm đã đóng băng. Khi dựng môi trường mới, phải tạo địa chỉ phát hành mới và cập nhật đồng bộ cấu hình.

### 6.1. Tạo khóa phát hành và ví watch-only mới

> **Tương thích Bitcoin Core 31.1:** Core 31.1 không còn hỗ trợ tạo ví legacy bằng `descriptors=false` và RPC `dumpprivkey` không còn tồn tại. Vì `cert-issuer` cần WIF để ký, khóa được sinh cục bộ bằng script độc lập; Bitcoin Core chỉ nhập địa chỉ vào descriptor wallet **watch-only**. Private key không đi vào ví Core.

Nạp biến môi trường và tạo hàm gọi Bitcoin CLI:

```bash
set -a
source .env
set +a

btc() {
  docker compose exec -T bitcoin-core \
    /opt/bitcoin-31.1/bin/bitcoin-cli \
    -regtest \
    -rpcuser="$BITCOIN_RPC_USER" \
    -rpcpassword="$BITCOIN_RPC_PASSWORD" \
    "$@"
}
```

Sinh WIF và địa chỉ P2PKH dành riêng cho **regtest**. Script từ chối ghi đè khóa cũ và không in WIF ra terminal:

```bash
python3 scripts/generate-regtest-issuer-key.py
chmod 600 storage/credentials/pk_issuer.txt
ISSUING_ADDRESS="$(cat storage/credentials/issuing-address.txt)"
export ISSUING_ADDRESS
```

Tạo descriptor wallet không chứa private key và nhập địa chỉ phát hành:

```bash
btc -named createwallet \
  wallet_name=cert_issuer_watch \
  disable_private_keys=true \
  blank=true \
  descriptors=true \
  load_on_startup=true

WATCH_DESCRIPTOR="$(
  btc getdescriptorinfo "addr(${ISSUING_ADDRESS})" \
    | python3 -c 'import json,sys; print(json.load(sys.stdin)["descriptor"])'
)"
export WATCH_DESCRIPTOR
IMPORT_REQUEST="$(python3 -c 'import json,os; print(json.dumps([{"desc": os.environ["WATCH_DESCRIPTOR"], "timestamp": "now", "active": False}]))')"
btc -rpcwallet=cert_issuer_watch importdescriptors "$IMPORT_REQUEST"
```

Đào block vào đúng địa chỉ để tạo UTXO đã trưởng thành:

```bash
btc generatetoaddress 101 "$ISSUING_ADDRESS"
btc -rpcwallet=cert_issuer_watch listunspent 1 9999999 \
  | python3 -c 'import json,sys; rows=json.load(sys.stdin); print({"utxo_count": len(rows), "total": sum(x["amount"] for x in rows)})'
```

Đặt `BITCOIN_WALLET=cert_issuer_watch` và `ISSUING_ADDRESS` trong `.env`. Không in WIF, không đưa WIF vào `.env`, README, báo cáo hoặc Git. Sao lưu khóa bằng kênh riêng; mất WIF đồng nghĩa không thể tiếp tục ký từ địa chỉ này.

### 6.2. Đồng bộ địa chỉ và URL đơn vị cấp

Dùng **cùng một** `ISSUING_ADDRESS` trong:

- `blockcerts/issuer/issuing-address.txt`
- `blockcerts/issuer/profile.json`
- `blockcerts/cert-issuer/config/conf.ini`
- `blockcerts/cert-issuer/config/mock-preflight.ini`
- `blockcerts/cert-issuer/config/real-preflight.ini`
- `blockcerts/cert-issuer/config/real-preflight.py`
- `scripts/preflight-cert-issuer.sh`

Dùng **cùng một** `PUBLIC_BASE_URL` trong:

- `.env`
- `blockcerts/cert-tools/config/conf.ini`
- `blockcerts/cert-tools/certificate_templates/diploma-v3.json`
- `blockcerts/cert-issuer/config/conf.ini`
- `blockcerts/issuer/profile.json`
- `blockcerts/issuer/revocation-list.json`

Tìm toàn bộ giá trị mẫu còn sót:

```bash
grep -RInE 'bcrt1|100\.81\.|\[REDACTED\]' \
  .env blockcerts scripts \
  --exclude='pk_issuer.txt'
```

Chỉ tiếp tục khi mọi địa chỉ/URL đã đúng với môi trường mới.

> `PUBLIC_BASE_URL` phải truy cập được từ trình duyệt và từ container Verifier Service. Khi chạy Docker trên Linux, `127.0.0.1` bên trong container không phải máy host. Hãy dùng tên miền, địa chỉ LAN hoặc Tailscale ổn định và cấu hình `HOST=0.0.0.0` nếu cần cho phép truy cập từ bên ngoài. Chỉ mở cổng qua firewall cho mạng tin cậy.

### 6.3. Tạo watch-only wallet dùng cho cert-issuer

Sau khi cập nhật `scripts/setup-regtest-watch-wallet.sh` bằng địa chỉ mới:

```bash
bash scripts/setup-regtest-watch-wallet.sh
```

Kiểm tra số dư:

```bash
btc -rpcwallet=certissuer_watch getbalances
```

### 6.4. Build công cụ Blockcerts

```bash
docker compose --profile tools build cert-tools cert-issuer
```

Chạy kiểm tra trước phát hành:

```bash
bash scripts/preflight-cert-issuer.sh
```

Preflight phải đạt trước khi Checker phê duyệt batch. Nếu preflight báo sai địa chỉ, sai URL, thiếu WIF hoặc không có UTXO thì không nên bỏ qua lỗi.

### 6.5. Build bộ xác minh

```bash
docker compose --profile tools build verifier-service
```

Verifier Service trong repository không mở một cổng HTTP thường trực. Khi nhận `POST /api/verify`, backend ghi chứng thư vào tệp tạm rồi chạy container `verifier-service` theo từng yêu cầu. Regtest Anchor Adapter được đóng gói trong image và truy vấn Bitcoin Core qua mạng Docker.

Có thể kiểm tra image đã sẵn sàng bằng:

```bash
docker image inspect datn/verifier-service:0.1.0 >/dev/null
```

Để xem lỗi xác minh, theo dõi log backend; container verifier sẽ tự bị xóa sau khi hoàn thành vì backend dùng `docker compose run --rm`.

### 6.6. Kiểm tra sau phát hành

Sau khi batch hoàn tất:

- Có `txid` trong dữ liệu batch/chứng thư.
- Transaction tồn tại trên regtest.
- Chứng thư có Merkle proof.
- Trang Verify trả kết quả phù hợp.
- Student tải được chứng thư của mình.
- Audit log ghi nhận người tạo, người duyệt và sự kiện phát hành.

Có thể kiểm tra transaction:

```bash
btc getrawtransaction <TXID> true
```

---

## 7. Chạy kiểm thử và kiểm tra chất lượng

### Backend

```bash
cd backend
npm test -- --runInBand
npm run build
```

### Frontend nghiệp vụ (Maker/Checker/Quản trị)

```bash
cd frontend-admin
npm run lint
npm run build
```

### Frontend Student

```bash
cd frontend-client
npm run lint
npm run build
```

### Frontend Verify

```bash
cd frontend-verify
npm run lint
npm run build
```

### Kiểm toán artifact thực nghiệm

```bash
node experiments/scripts/audit-performance-artifacts.mjs
```

Freeze chính thức dùng trong báo cáo:

```text
experiments/freeze/b12-freeze-r2.json
```

Checksum artifact:

```text
experiments/results/SHA256SUMS_PUBLIC
```

Kiểm tra checksum từ thư mục gốc:

```bash
cd experiments/results
sha256sum -c SHA256SUMS_PUBLIC
```

Một số artifact nhạy cảm của môi trường thực nghiệm không được phát hành trong snapshot sạch. Vì vậy, khi kiểm tra bản release, cần đối chiếu manifest và danh sách tệp hiện diện thay vì suy diễn rằng mọi artifact nội bộ đều được công bố.

> Test đạt chỉ chứng minh các tình huống đã được viết hoạt động trong lần chạy đó. Kết quả regtest và dữ liệu sinh phục vụ thí nghiệm không phải chứng nhận production-ready.

---

## 8. Triển khai cổng 8088 bằng Nginx và systemd user

Tài liệu đầy đủ nằm tại [deploy/README.md](../deploy/README.md). Sau khi tạo `.env`, chuẩn bị hạ tầng và khóa regtest, quy trình chuẩn là:

```bash
python3 scripts/configure-public-base.py --check "$PUBLIC_BASE_URL"
bash scripts/install-user-services.sh --dry-run
bash scripts/deploy-b12.sh
bash scripts/health-check-b12.sh
```

`deploy-b12.sh` tự phát hiện repository và binary thực tế, render các template `deploy/systemd/*.service.in`, build ba frontend/backend, chạy migration, redaction verification log cũ, kiểm tra Nginx rồi restart dịch vụ. Quy trình không phụ thuộc đường dẫn cài đặt hay tên người dùng cố định.

Đích mặc định: backend `127.0.0.1:4000`, Nginx cổng `8088`, ba cổng web ở `/admin/`, `/student/`, `/verify/`. PostgreSQL, Redis và Bitcoin RPC chỉ bind loopback. Cổng `8088` là HTTP; phải dùng VPN/reverse proxy TLS hoặc bổ sung HTTPS trước khi truyền dữ liệu thật qua mạng không tin cậy.

---

## 9. Xử lý lỗi thường gặp

### Backend không kết nối PostgreSQL

Kiểm tra:

```bash
docker compose ps postgres
docker compose logs --tail=100 postgres
grep -E '^POSTGRES_(HOST|PORT|USER|DB)=' .env
```

Đảm bảo mật khẩu trong `.env` giống mật khẩu container được tạo lần đầu. Nếu đã đổi mật khẩu sau khi volume tồn tại, Docker không tự cập nhật mật khẩu cũ trong database.

### Backend không kết nối Redis

```bash
docker compose ps redis
docker compose exec redis redis-cli --no-auth-warning -a "$REDIS_PASSWORD" ping
```

Kết quả mong đợi: `PONG`.

### Đăng nhập luôn thất bại

- Kiểm tra đã chạy migration.
- Kiểm tra đã chạy `prepare-accounts.mjs`.
- Dùng đúng portal tương ứng vai trò.
- Không suy đoán mật khẩu; đọc tệp credential cục bộ được script tạo.
- Kiểm tra thời gian hệ thống nếu JWT bị coi là hết hạn bất thường.

### Trình duyệt báo CORS

- Kiểm tra frontend đang chạy đúng cổng 5173, 5174 hoặc 5175.
- Kiểm tra `CORS_ORIGINS` trong `.env`.
- Không thêm `*` khi dùng credential/JWT.
- Khởi động lại backend sau khi đổi `.env`.

### Checker phê duyệt nhưng batch đứng ở `queued`

- Kiểm tra Redis.
- Kiểm tra backend worker còn chạy.
- Xem log backend.
- Kiểm tra Docker socket, image `cert-tools`/`cert-issuer`, WIF và UTXO.
- Không phê duyệt lại liên tục vì có thể tạo job trùng nếu chưa xác định nguyên nhân.

### Phát hành lỗi vì thiếu tiền

Kiểm tra watch wallet và UTXO đã trưởng thành. Trên regtest, coinbase cần đủ số block xác nhận trước khi chi tiêu.

```bash
btc -rpcwallet=certissuer_watch listunspent
```

### Verifier trả `INDETERMINATE`

- Kiểm tra Verifier Service và Regtest Anchor Adapter.
- Kiểm tra container có truy cập được `PUBLIC_BASE_URL`.
- Kiểm tra Bitcoin RPC.
- Kiểm tra issuer profile và revocation list trả HTTP 200.
- Không chuyển `INDETERMINATE` thành `VALID` ở giao diện.

### Không tải được issuer profile

```bash
curl "$PUBLIC_BASE_URL/api/blockcerts/issuers/kma/profile.json"
curl "$PUBLIC_BASE_URL/api/blockcerts/issuers/kma/revocation-list.json"
```

Nếu chạy trong container, thử cùng URL từ container để phát hiện lỗi DNS/routing.

### Cổng bị chiếm

```bash
ss -ltnp | grep -E ':4000|:5173|:5174|:5175|:5432|:6379|:18443'
```

Dừng dịch vụ cũ hoặc đổi cổng đồng bộ; không chỉ đổi một phía.

### Làm sạch môi trường phát triển

Dừng container nhưng giữ dữ liệu:

```bash
docker compose down
```

Xóa cả volume và toàn bộ dữ liệu thử nghiệm:

```bash
docker compose down -v
```

> Lệnh `down -v` xóa PostgreSQL và blockchain regtest hiện tại. Chỉ dùng khi chắc chắn không cần dữ liệu.

---

## 10. Checklist trước khi trình diễn

- [ ] PostgreSQL, Redis và Bitcoin Core đang chạy.
- [ ] Migration đã hoàn tất.
- [ ] Backend health trả thành công.
- [ ] Đã tạo tài khoản Maker, Checker và Student.
- [ ] Ba frontend mở được và gọi đúng API.
- [ ] Maker không thể tự duyệt yêu cầu.
- [ ] Checker xem được yêu cầu chờ duyệt.
- [ ] WIF tồn tại cục bộ, quyền `600`, không nằm trong Git.
- [ ] Watch wallet có UTXO đã trưởng thành.
- [ ] Preflight cert-issuer đạt.
- [ ] Image Verifier Service đã build và backend gọi được Docker.
- [ ] Issuer profile và revocation list truy cập được.
- [ ] Có sẵn một chứng thư hợp lệ, một chứng thư bị sửa và một chứng thư bị thu hồi để demo.
- [ ] Đã kiểm tra log không chứa credential.
- [ ] Đã dự phòng phương án demo bằng artifact đã đóng băng nếu mạng/dịch vụ gặp lỗi.
