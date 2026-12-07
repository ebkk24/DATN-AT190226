import { useState } from "react";
import { api, type ImportResult } from "../api";
import { readSheet, toStudentRows, type StudentRow } from "../components/sheet";

const TEMPLATE = "Mã sinh viên,Họ và tên,Ngày sinh,Email,Niên khóa,Tên đăng nhập\nAT190301,Nguyễn Văn Minh,2004-05-17,at190301@demo.kma.edu.vn,2022 - 2027,\n";

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

// Checker nhập hồ sơ sinh viên từ tệp Excel/CSV do phòng đào tạo xuất ra.
export default function ImportStudents({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState("");
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [check, setCheck] = useState<ImportResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function choose(f: File | undefined) {
    setError(""); setCheck(null); setResult(null); setRows([]); setFile(f?.name ?? "");
    if (!f) return;
    try {
      const parsed = toStudentRows(await readSheet(f));
      if (parsed.length > 500) throw new Error(`Tệp có ${parsed.length} sinh viên; mỗi lần nhập tối đa 500`);
      setRows(parsed);
      setBusy(true);
      setCheck(await api.importStudents(parsed, true));
    } catch (err) { setError(err instanceof Error ? err.message : "Không đọc được tệp"); }
    finally { setBusy(false); }
  }

  function savePasswords(r: ImportResult) {
    download(`mat-khau-ban-dau-${new Date().toISOString().slice(0, 10)}.csv`,
      "Tên đăng nhập,Mã sinh viên,Họ và tên,Mật khẩu ban đầu\n" +
      r.created.map((c) => [c.username, c.studentCode, c.recipientName, c.initialPassword].map(csvCell).join(",")).join("\n") + "\n");
  }

  async function submit() {
    setBusy(true); setError("");
    try {
      const r = await api.importStudents(rows, false);
      setResult(r); setCheck(null);
      if (r.created.length) savePasswords(r);
      onDone();
    } catch (err) { setError(err instanceof Error ? err.message : "Nhập dữ liệu thất bại"); }
    finally { setBusy(false); }
  }

  return <div className="card form-stack import-card">
    <div className="import-head">
      <div><h3>Nhập danh sách sinh viên từ Excel/CSV</h3>
        <p className="muted">Mỗi dòng tạo một tài khoản Student kèm hồ sơ gốc. Cột bắt buộc: Mã sinh viên, Họ và tên, Ngày sinh, Email, Niên khóa; cột Tên đăng nhập để trống thì dùng mã sinh viên viết thường. Mật khẩu ban đầu do máy chủ sinh ngẫu nhiên.</p></div>
      <button type="button" className="button secondary" onClick={() => download("mau-danh-sach-sinh-vien.csv", TEMPLATE)}>Tải tệp mẫu</button>
    </div>
    <label className="file-pick">Chọn tệp .xlsx hoặc .csv (tối đa 500 dòng)<input type="file" accept=".xlsx,.csv" onChange={(e) => void choose(e.target.files?.[0])} /></label>
    {busy && <div className="hint">Đang xử lý {file}…</div>}
    {error && <div className="alert error">{error}</div>}
    {rows.length > 0 && <div className="import-preview">
      <p><strong>{file}</strong>: đọc được {rows.length} dòng. Xem trước 5 dòng đầu:</p>
      <div className="table-scroll"><table><thead><tr><th>Mã SV</th><th>Họ và tên</th><th>Ngày sinh</th><th>Email</th><th>Niên khóa</th><th>Tên đăng nhập</th></tr></thead><tbody>
        {rows.slice(0, 5).map((r, i) => <tr key={i}><td className="mono">{r.studentCode}</td><td>{r.recipientName}</td><td>{r.dateOfBirth}</td><td>{r.email}</td><td>{r.cohort}</td><td>{r.username || r.studentCode?.toLowerCase()}</td></tr>)}
      </tbody></table></div>
    </div>}
    {check && <div className={`alert ${check.errors.length ? "error" : "success"}`}>
      Kiểm tra: {check.valid} sinh viên sẽ được tạo, {check.skipped.length} đã có trong hệ thống (bỏ qua), {check.errors.length} dòng lỗi.
      {check.errors.length > 0 && <ul className="import-errors">{check.errors.slice(0, 15).map((e) => <li key={e.row}>Dòng {e.row}: {e.message}</li>)}{check.errors.length > 15 && <li>… và {check.errors.length - 15} dòng lỗi khác</li>}</ul>}
      {check.errors.length > 0 && <div>Sửa các dòng lỗi trong tệp rồi chọn lại tệp; khi còn lỗi, hệ thống không nhập dòng nào.</div>}
    </div>}
    {check && !check.errors.length && <div className="form-actions"><button type="button" className="button primary" disabled={busy || !check.valid} onClick={() => void submit()}>{busy ? "Đang nhập…" : `Nhập ${check.valid} sinh viên`}</button></div>}
    {result && <div className="alert success">
      Đã tạo {result.created.length} tài khoản Student{result.skipped.length ? `, bỏ qua ${result.skipped.length} mã đã có` : ""}. Tệp mật khẩu ban đầu đã được tải về — giao cho từng sinh viên và không chia sẻ công khai.
      {result.created.length > 0 && <div className="form-actions"><button type="button" className="button secondary small-button" onClick={() => savePasswords(result)}>Tải lại tệp mật khẩu</button></div>}
    </div>}
  </div>;
}
