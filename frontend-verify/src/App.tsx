import { useRef, useState } from "react";
import { verify, type VerifyResult } from "./api";
import Icon from "./components/Icon";

const resultCopy: Record<string, { title: string; description: string }> = {
  VALID: {
    title: "Văn bằng hợp lệ",
    description: "Nội dung văn bằng, Merkle proof và giao dịch neo trên blockchain đều khớp.",
  },
  REVOKED: {
    title: "Văn bằng đã bị thu hồi",
    description: "Văn bằng đã được cấp nhưng đã bị thu hồi, không còn hiệu lực.",
  },
  INVALID: {
    title: "Văn bằng không hợp lệ",
    description: "Nội dung văn bằng đã bị thay đổi hoặc không khớp với bằng chứng trên blockchain.",
  },
  INDETERMINATE: {
    title: "Chưa thể kết luận",
    description: "Chưa xác minh xong do lỗi kết nối hoặc trạng thái đang được đối soát. Kết quả này không có nghĩa là văn bằng không hợp lệ.",
  },
};

function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("vi-VN");
}

export default function App() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  async function check(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    let certificate: unknown;
    try {
      certificate = JSON.parse(text);
    } catch {
      setError("Nội dung JSON chưa đúng định dạng. Vui lòng kiểm tra lại tệp chứng thư.");
      setBusy(false);
      return;
    }
    try {
      setResult(await verify(certificate));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể xác minh chứng thư");
    } finally {
      setBusy(false);
    }
  }

  async function loadFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    setResult(null);
    if (file.size > 2 * 1024 * 1024) {
      setError("Tệp quá lớn. Vui lòng chọn tệp JSON không quá 2 MB.");
      event.target.value = "";
      return;
    }
    try {
      const content = await file.text();
      const parsed = JSON.parse(content) as unknown;
      setText(JSON.stringify(parsed, null, 2));
      setFileName(file.name);
    } catch {
      setError("Tệp đã chọn không phải chứng thư JSON hợp lệ.");
      event.target.value = "";
    }
  }

  function reset() {
    setText("");
    setFileName("");
    setError("");
    setResult(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  const resultState = result?.status === "VALID"
    ? "valid"
    : result?.status === "REVOKED"
      ? "revoked"
      : result?.status === "INVALID"
        ? "invalid"
        : "indeterminate";
  const copy = result ? (resultCopy[result.status] || resultCopy.INDETERMINATE) : null;

  return (
    <div className="public-shell">
      <header className="portal-header">
        <div className="container header-content">
          <div className="brand-lockup">
            <div className="brand-mark">KMA</div>
            <div><strong>HỌC VIỆN KỸ THUẬT MẬT MÃ</strong><span>Hệ thống văn bằng số</span></div>
          </div>
        </div>
      </header>

      <main>
        <section className="verify-hero">
          <div className="container">
            <h1>CỔNG XÁC MINH VĂN BẰNG</h1>
            <p>Kiểm tra tính toàn vẹn, Merkle proof, giao dịch neo trên blockchain và trạng thái thu hồi của văn bằng số (Blockcerts V3).</p>
          </div>
        </section>

        <section className="container verify-layout">
          <section className="verify-card card">
            <div className="card-heading">
              <h2>Tệp văn bằng cần xác minh</h2>
              {text && <button className="reset-button" onClick={reset} type="button"><Icon name="reset" size={17} /> Làm lại</button>}
            </div>
            <form className="verify-form" onSubmit={check}>
              <input accept=".json,application/json" className="visually-hidden" onChange={(event) => void loadFile(event)} ref={fileInput} type="file" />
              <button className="upload-zone" onClick={() => fileInput.current?.click()} type="button">
                <span className="upload-icon"><Icon name="upload" /></span>
                <span><strong>{fileName || "Chọn tệp văn bằng (.json)"}</strong><small>Tối đa 2 MB</small></span>
                <span className="choose-label">Chọn tệp</span>
              </button>
              <div className="separator"><span>hoặc dán nội dung</span></div>
              <label className="textarea-label" htmlFor="certificate-json">Nội dung JSON</label>
              <textarea
                id="certificate-json"
                onChange={(event) => { setText(event.target.value); setFileName(""); setResult(null); setError(""); }}
                placeholder={'{\n  "@context": [...],\n  "type": "BlockcertsCredential",\n  ...\n}'}
                required
                rows={11}
                spellCheck={false}
                value={text}
              />
              {error && <div className="alert error" role="alert">{error}</div>}
              <button className="button primary verify-button" disabled={busy || !text.trim()} type="submit">
                {busy ? <><span className="spinner" /> Đang đối chiếu…</> : <><Icon name="search" /> Xác minh văn bằng</>}
              </button>
            </form>

            {result && copy && (
              <section aria-live="polite" className={`result-panel ${resultState}`}>
                <div className="result-heading">
                  <span className="result-icon">{resultState === "valid" ? <Icon name="check" size={26} /> : resultState === "indeterminate" ? <Icon name="clock" size={26} /> : <Icon name="shield" size={26} />}</span>
                  <div><p>KẾT QUẢ XÁC MINH</p><h3>{copy.title}</h3><span>{copy.description}</span></div>
                </div>
                <dl className="result-details">
                  {result.recipientName && <div><dt>Người nhận</dt><dd>{result.recipientName}</dd></div>}
                  {result.studentCode && <div><dt>Mã sinh viên</dt><dd className="mono">{result.studentCode}</dd></div>}
                  {result.dateOfBirth && <div><dt>Ngày sinh</dt><dd>{result.dateOfBirth}</dd></div>}
                  {result.email && <div><dt>Email</dt><dd>{result.email}</dd></div>}
                  {result.cohort && <div><dt>Niên khóa</dt><dd>{result.cohort}</dd></div>}
                  {result.degreeName && <div><dt>Tên văn bằng</dt><dd>{result.degreeName}</dd></div>}
                  {result.major && <div><dt>Ngành</dt><dd>{result.major}</dd></div>}
                  {result.educationLevel && <div><dt>Trình độ / xếp loại</dt><dd>{result.educationLevel} · {result.graduationRank || "—"}</dd></div>}
                  {result.graduationYear && <div><dt>Năm tốt nghiệp</dt><dd>{result.graduationYear}</dd></div>}
                  {result.diplomaNumber && <div><dt>Số hiệu văn bằng</dt><dd className="mono">{result.diplomaNumber}</dd></div>}
                  {result.trainingMode && <div><dt>Hình thức đào tạo</dt><dd>{result.trainingMode}</dd></div>}
                  {(result.issueDate || result.issuedOn) && <div><dt>Ngày cấp</dt><dd>{result.issueDate || formatDate(result.issuedOn)}</dd></div>}
                  {result.certUid && <div><dt>Mã chứng thư</dt><dd className="mono">{result.certUid}</dd></div>}
                  {result.txid && <div className="full-row"><dt>Giao dịch blockchain</dt><dd className="mono">{result.txid}</dd></div>}
                </dl>
                {result.message && <p className="result-message">{result.message}</p>}
                <details className="result-technical">
                  <summary>Chi tiết kỹ thuật</summary>
                  <pre>{JSON.stringify(result, null, 2)}</pre>
                </details>
              </section>
            )}
          </section>
        </section>

      </main>

      <footer className="portal-footer"><div className="container"><span>© 2026 Học viện Kỹ thuật Mật mã</span></div></footer>
    </div>
  );
}
