import { useEffect, useMemo, useState } from "react";
import { api, type CertificateRecord, type IssuanceStatus, type Role } from "../api";

const labels: Record<IssuanceStatus, string> = {
  pending_approval: "Chờ duyệt",
  queued: "Trong hàng đợi",
  processing: "Đang phát hành",
  issued: "Đã cấp",
  revocation_requested: "Chờ duyệt thu hồi",
  revocation_pending: "Đang chuẩn bị thu hồi",
  revocation_reconciliation_required: "Đang đối soát thu hồi",
  revoked: "Đã thu hồi",
  rejected: "Đã từ chối",
  failed: "Thất bại",
};

// Thu hồi hai bước: Maker đề nghị (kèm lý do) → Checker khác duyệt (ghi REVOKE lên chuỗi) hoặc từ chối.
export default function Records({ role, preset }: { role: Role; preset?: IssuanceStatus }) {
  const [records, setRecords] = useState<CertificateRecord[]>([]);
  const [status, setStatus] = useState<string>(preset || "all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);

  const showBatchSelect = role === "checker" && preset === "revocation_requested";

  async function load() {
    try {
      setRecords(await api.listAll());
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được văn bằng");
    }
  }

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Tải trạng thái máy chủ một lần khi màn hình được mở.
    void load();
  }, []);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return records.filter((record) => {
      const matchesStatus = status === "all" || record.status === status;
      const matchesText = !keyword || [
        record.recipientName, record.identity, record.id, record.certUid, record.txid,
        record.studentCode, record.diplomaNumber, record.degreeName,
      ].some((value) => String(value || "").toLowerCase().includes(keyword));
      return matchesStatus && matchesText;
    });
  }, [records, query, status]);

  async function run(record: CertificateRecord, action: () => Promise<string>) {
    setBusyId(record.id); setError(""); setMessage("");
    try { setMessage(await action()); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Thao tác thất bại"); }
    finally { setBusyId(null); }
  }

  function requestRevocation(record: CertificateRecord) {
    const reason = window.prompt(`Lý do đề nghị thu hồi văn bằng ${record.diplomaNumber || ""} của ${record.recipientName}:`, "");
    if (!reason || reason.trim().length < 3) return;
    void run(record, async () => {
      await api.requestRevocation(record.id, reason.trim());
      return "Đã gửi đề nghị thu hồi — chờ Checker duyệt. Văn bằng vẫn hợp lệ cho tới khi được duyệt.";
    });
  }

  function approveRevocation(record: CertificateRecord) {
    if (!window.confirm(`Duyệt thu hồi văn bằng ${record.diplomaNumber || ""} của ${record.recipientName}?\nHệ thống sẽ ghi giao dịch REVOKE (OP_RETURN) lên blockchain.`)) return;
    void run(record, async () => {
      const result = await api.revoke(record.id, record.revokeReason || "");
      return `Đã thu hồi. Txid: ${result.revocationTxid}`;
    });
  }

  function rejectRevocation(record: CertificateRecord) {
    const note = window.prompt("Lý do từ chối đề nghị thu hồi (không bắt buộc):", "");
    if (note === null) return;
    void run(record, async () => {
      await api.rejectRevocation(record.id, note.trim());
      return "Đã từ chối đề nghị; văn bằng trở lại trạng thái Đã cấp.";
    });
  }

  const selectableIds = useMemo(
    () =>
      showBatchSelect
        ? filtered.filter((r) => r.status === "revocation_requested").map((r) => r.id)
        : [],
    [filtered, showBatchSelect],
  );

  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedIds.includes(id));

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableIds);
    }
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function approveRevocationBatch() {
    if (!selectedIds.length) return;
    if (
      !window.confirm(
        `Duyệt thu hồi ${selectedIds.length} văn bằng đã chọn trong một giao dịch lên blockchain?`,
      )
    ) {
      return;
    }
    setBatchBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api.revokeBatch(selectedIds);
      const txid = result.txid || result.revocationTxid || "";
      setMessage(
        `Đã gửi thu hồi ${selectedIds.length} văn bằng trong một giao dịch.${txid ? ` Txid: ${txid}` : ""}`,
      );
      setSelectedIds([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Thao tác thất bại");
    } finally {
      setBatchBusy(false);
    }
  }

  function actions(record: CertificateRecord) {
    const busy = busyId === record.id;
    if (record.status === "revoked") return <span className="muted small">Đã ghi OP_RETURN</span>;
    if (role === "maker" && record.status === "issued") {
      return <button className="button danger ghost small-button" onClick={() => requestRevocation(record)} disabled={busy}>{busy ? "Đang gửi…" : "Đề nghị thu hồi"}</button>;
    }
    if (record.status === "revocation_requested") {
      if (role === "maker") return <span className="muted small">Chờ Checker duyệt</span>;
      return <span className="action-pair">
        <button className="button danger small-button" onClick={() => approveRevocation(record)} disabled={busy}>{busy ? "Đang thu hồi…" : "Duyệt thu hồi"}</button>
        <button className="button secondary small-button" onClick={() => rejectRevocation(record)} disabled={busy}>Từ chối</button>
      </span>;
    }
    return "—";
  }

  const heading = preset === "revocation_requested"
    ? { eyebrow: "CHECKER · THU HỒI", title: "Đề nghị thu hồi chờ duyệt", note: "Maker đề nghị kèm lý do; Checker duyệt để ghi giao dịch REVOKE lên blockchain, hoặc từ chối." }
    : role === "maker"
      ? { eyebrow: "VĂN BẰNG", title: "Văn bằng do tôi lập phiếu", note: "Theo dõi trạng thái phát hành; đề nghị thu hồi khi có sai sót (Checker sẽ duyệt)." }
      : { eyebrow: "VĂN BẰNG", title: "Danh sách phát hành", note: "Theo dõi trạng thái, giao dịch neo và lịch sử thu hồi." };

  return (
    <section className="page-section">
      <div className="section-heading">
        <div><p className="eyebrow">{heading.eyebrow}</p><h2>{heading.title}</h2><p className="muted">{heading.note}</p></div>
        <span className="count-badge">{filtered.length}/{records.length}</span>
      </div>
      <div className="toolbar card wrap-toolbar">
        <input className="search-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm theo tên, mã, certUid hoặc txid…" />
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">Tất cả trạng thái</option>
          {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button className="button secondary" onClick={() => void load()}>Làm mới</button>
        {showBatchSelect && (
          <button
            className="button danger"
            disabled={!selectedIds.length || batchBusy}
            onClick={() => void approveRevocationBatch()}
          >
            {batchBusy ? "Đang gửi lô…" : `Duyệt thu hồi theo lô (${selectedIds.length})`}
          </button>
        )}
      </div>
      {message && <div className="alert success">{message}</div>}
      {error && <div className="alert error">{error}</div>}
      <div className="table-card card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {showBatchSelect && (
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả"
                      checked={allSelected}
                      disabled={!selectableIds.length || batchBusy}
                      onChange={toggleSelectAll}
                    />
                  </th>
                )}
                <th>Người nhận</th><th>Văn bằng</th><th>Trạng thái</th><th>Người duyệt</th><th>Txid phát hành</th><th>Thời gian</th><th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {!filtered.length && <tr><td colSpan={showBatchSelect ? 8 : 7}><div className="empty-state compact">{preset === "revocation_requested" ? "Không có đề nghị thu hồi nào đang chờ." : "Không tìm thấy văn bằng phù hợp."}</div></td></tr>}
              {filtered.map((record) => (
                <tr key={record.id}>
                  {showBatchSelect && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Chọn ${record.diplomaNumber || record.recipientName}`}
                        checked={selectedIds.includes(record.id)}
                        disabled={record.status !== "revocation_requested" || batchBusy}
                        onChange={() => toggleOne(record.id)}
                      />
                    </td>
                  )}
                  <td><strong>{record.recipientName}</strong><span className="table-sub mono">{record.studentCode || record.identity || record.id.slice(0, 8)}</span><span className="table-sub">{record.cohort || "—"}</span></td>
                  <td><strong>{record.degreeName || "Văn bằng cũ"}</strong><span className="table-sub">{record.major || "—"} · {record.graduationRank || "—"}</span><span className="table-sub mono">{record.diplomaNumber || "—"}</span></td>
                  <td>
                    <span className={`status-chip ${record.status}`}>{labels[record.status] || record.status}</span>
                    {record.status === "revocation_requested" && <span className="table-sub">Đề nghị: {record.revocationRequestedBy} — {record.revokeReason}</span>}
                    {record.status === "revoked" && record.revokeReason && <span className="table-sub">Lý do: {record.revokeReason}</span>}
                  </td>
                  <td>{record.approvedBy || "—"}{record.revokedBy && <span className="table-sub">Thu hồi: {record.revokedBy}</span>}</td>
                  <td className="mono" title={record.txid || ""}>{record.txid ? `${record.txid.slice(0, 12)}…` : "—"}</td>
                  <td>{new Date(record.createdAt).toLocaleString("vi-VN")}</td>
                  <td>{actions(record)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
