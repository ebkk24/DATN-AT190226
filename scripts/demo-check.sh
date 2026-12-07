#!/bin/sh
# Kiểm tra nhanh trước buổi demo. Mặc định chỉ đọc.
#   sh scripts/demo-check.sh         -> báo cáo trạng thái
#   sh scripts/demo-check.sh --fix   -> nếu mempool còn giao dịch chưa xác nhận thì tạo 1 block regtest
set -u
cd "$(dirname "$0")/.."
FIX=0; [ "${1:-}" = "--fix" ] && FIX=1
FAIL=0
ok()  { printf '  [OK]   %s\n' "$1"; }
bad() { printf '  [LỖI]  %s\n' "$1"; FAIL=1; }

echo "Dịch vụ systemd"
for u in datn-blockcerts-backend datn-blockcerts-nginx; do
  if systemctl --user is-active --quiet "$u.service"; then ok "$u"; else bad "$u không chạy"; fi
done

echo "Container"
for c in datn-postgres datn-redis datn-bitcoin-core; do
  h=$(docker inspect -f '{{.State.Health.Status}}' "$c" 2>/dev/null || echo missing)
  if [ "$h" = healthy ]; then ok "$c"; else bad "$c: $h"; fi
done

echo "HTTP qua Nginx (cổng 8088)"
for p in /health /admin/ /student/ /verify/; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:8088$p")
  if [ "$code" = 200 ]; then ok "$p"; else bad "$p trả $code"; fi
done

echo "Bitcoin regtest"
CLI='/opt/bitcoin-31.1/bin/bitcoin-cli -regtest -rpcuser="$BITCOIN_RPC_USER" -rpcpassword="$BITCOIN_RPC_PASSWORD"'
height=$(docker compose exec -T bitcoin-core sh -c "$CLI getblockcount" 2>/dev/null | tr -d '\r')
pending=$(docker compose exec -T bitcoin-core sh -c "$CLI getrawmempool" 2>/dev/null | grep -c '"')
if [ -n "$height" ]; then ok "chiều cao khối: $height"; else bad "không gọi được RPC"; fi
if [ "${pending:-0}" -eq 0 ]; then
  ok "mempool trống, mọi giao dịch neo đã được xác nhận"
elif [ "$FIX" -eq 1 ]; then
  sh scripts/mine-regtest-block.sh >/dev/null && ok "đã tạo 1 block để xác nhận $pending giao dịch đang chờ"
else
  bad "$pending giao dịch chưa xác nhận, chứng thư liên quan sẽ xác minh ra INVALID; chạy lại với --fix"
fi

echo "Dung lượng đĩa đã dùng: $(df -h / | awk 'NR==2{print $5}')"
if [ "$FAIL" -eq 0 ]; then echo "SẴN SÀNG DEMO"; else echo "CÓ LỖI CẦN XỬ LÝ"; fi
exit "$FAIL"
