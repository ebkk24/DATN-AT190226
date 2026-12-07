import { useEffect, useState } from "react";
import { api, type DemoStatus } from "../api";

// Dọn dữ liệu nghiệp vụ giữa các lượt trình diễn. Tài khoản và nhật ký kiểm toán được giữ nguyên.
export default function DemoData() {
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try { setStatus(await api.demoStatus()); } catch (err) { setError(err instanceof Error ? err.message : "Không tải được trạng thái"); }
  }
  useEffect(() => { void load(); }, []);

  async function reset(event: React.FormEvent) {
    event.preventDefault();
    if (!window.confirm("Xóa toàn bộ phiếu, lô, chứng thư và nhật ký xác minh? Thao tác không hoàn tác được.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await api.demoReset(confirm);
      const r = result.removed;
      setMessage(`Đã dọn: ${r.issued_certificates ?? 0} chứng thư/phiếu, ${r.issuance_batches ?? 0} lô, ${r.verification_logs ?? 0} lượt xác minh.`);
      setConfirm("");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Không dọn được dữ liệu"); }
    finally { setBusy(false); }
  }

  return <section className="page-section">
    <div className="section-heading"><div><p className="eyebrow">CHECKER · TRÌNH DIỄN</p><h2>Dọn dữ liệu demo</h2><p className="muted">Đưa hệ thống về trạng thái sạch trước một lượt trình diễn.</p></div></div>
    {message && <div className="alert success">{message}</div>}{error && <div className="alert error">{error}</div>}
    <div className="card form-stack">
      <h3>Dữ liệu hiện có</h3>
      {status ? <p>{status.certificates} phiếu/chứng thư · {status.batches} lô phát hành · {status.verificationLogs} lượt xác minh</p> : <p className="muted">Đang tải…</p>}
      <div className="hint">
        <strong>Sẽ xóa:</strong> phiếu yêu cầu, chứng thư, lô phát hành, hàng đợi và nhật ký xác minh.<br />
        <strong>Giữ nguyên:</strong> tài khoản, hồ sơ và khóa nhận của sinh viên, nhật ký kiểm toán (thao tác dọn được ghi thêm một dòng), các giao dịch đã neo trên regtest.<br />
        Tệp chứng thư đã tải về trước đó sẽ không còn trạng thái thu hồi đối chiếu trong cơ sở dữ liệu.
      </div>
      {status && !status.enabled && <div className="alert error">Chức năng đang tắt trên máy chủ (DEMO_RESET_ENABLED khác true).</div>}
      <form onSubmit={reset} className="form-stack">
        <label>Gõ <code>{status?.phrase ?? "XOA DU LIEU DEMO"}</code> để xác nhận<input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></label>
        <div className="form-actions"><button className="button danger" disabled={busy || !status?.enabled || confirm.trim() !== status?.phrase}>{busy ? "Đang dọn…" : "Xóa dữ liệu demo"}</button></div>
      </form>
    </div>
  </section>;
}
