import { useEffect, useState } from "react";
import { getRecipientKey, recipientKeyChallenge, registerRecipientKey, type RecipientKeyInfo } from "../api";
import { backupFile, generateRecipientKey, signChallenge } from "../recipientKey";
import Icon from "../components/Icon";

function saveBackup(content: string, username: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `khoa-nhan-van-bang-${username}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function RecipientKeyCard({ username }: { username: string }) {
  const [info, setInfo] = useState<RecipientKeyInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    getRecipientKey().then(setInfo).catch(() => setInfo({ address: null, registeredAt: null }));
  }, []);

  async function create() {
    if (info?.address && !window.confirm("Đăng ký khóa mới sẽ thay địa chỉ nhận cho các văn bằng cấp sau. Văn bằng đã cấp vẫn gắn với địa chỉ cũ. Tiếp tục?")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const key = generateRecipientKey();
      // Lưu tệp sao lưu trước khi đăng ký để không có địa chỉ nào được đăng ký mà người học không giữ khóa riêng.
      saveBackup(backupFile(key, username), username);
      const { challenge, mac } = await recipientKeyChallenge();
      const result = await registerRecipientKey({ publicKey: key.publicKey, signature: signChallenge(challenge, key.secretKey), challenge, mac });
      key.secretKey.fill(0);
      setInfo(result);
      setMessage("Đã đăng ký khóa nhận. Hãy cất giữ tệp sao lưu vừa tải về ở nơi an toàn.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không đăng ký được khóa nhận");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="recipient-key card" aria-label="Khóa nhận văn bằng">
      <div className="recipient-key-icon"><Icon name="chain" /></div>
      <div className="recipient-key-body">
        <strong>Khóa nhận văn bằng</strong>
        {info?.address ? (
          <>
            <span className="muted">Địa chỉ nhận đã đăng ký; Maker sẽ dùng địa chỉ này khi lập phiếu cho bạn.</span>
            <code className="mono">{info.address}</code>
          </>
        ) : (
          <>
            <span className="muted">Chưa có khóa nhận. Cần làm một lần trước khi Maker lập phiếu cho bạn:</span>
            <ol className="key-steps">
              <li>Bấm <strong>Tạo khóa nhận văn bằng</strong>: trình duyệt sinh cặp khóa và tự tải về tệp sao lưu khóa riêng (.json).</li>
              <li>Hệ thống ký một chuỗi thử thách bằng khóa riêng để chứng minh sở hữu; máy chủ chỉ nhận khóa công khai và địa chỉ.</li>
              <li>Khi thấy địa chỉ nhận hiện ở đây là xong; Maker sẽ thấy bạn “đã có khóa nhận” khi lập phiếu.</li>
            </ol>
          </>
        )}
        {message && <div className="alert success" role="status">{message}</div>}
        {error && <div className="alert error" role="alert">{error}</div>}
      </div>
      <button className="button primary" disabled={busy || info === null} onClick={() => void create()} type="button">
        {busy ? "Đang xử lý…" : info?.address ? "Đổi khóa nhận" : "Tạo khóa nhận văn bằng"}
      </button>
    </section>
  );
}
