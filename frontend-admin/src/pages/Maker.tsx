import { useEffect, useState } from "react";
import { api, type RecipientInput, type StudentListItem, type StudentProfile } from "../api";
import StudentPicker from "../components/StudentPicker";

const initialDiploma: Omit<RecipientInput, "studentCode"> = {
  pubkey: "", degreeName: "Bằng tốt nghiệp đại học", major: "An Toàn Thông Tin",
  educationLevel: "Đại học", graduationRank: "Giỏi", graduationYear: new Date().getFullYear(),
  issueDate: new Date().toISOString().slice(0, 10), diplomaNumber: "", trainingMode: "Chính quy",
};

export default function Maker() {
  const [studentCode, setStudentCode] = useState("");
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [form, setForm] = useState(initialDiploma);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [students, setStudents] = useState<StudentListItem[]>([]);

  // Đề xuất số hiệu kế tiếp theo năm cấp; Maker vẫn sửa được, backend kiểm tra trùng khi lập phiếu.
  async function suggestNumber(issueDate: string) {
    const year = Number(issueDate.slice(0, 4));
    if (!Number.isInteger(year)) return;
    try {
      const { diplomaNumber } = await api.nextDiplomaNumber(year);
      setForm((current) => (current.diplomaNumber ? current : { ...current, diplomaNumber }));
    } catch { /* Không có đề xuất thì Maker nhập tay. */ }
  }

  useEffect(() => {
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- Đề xuất số hiệu một lần khi mở màn hình.
    void suggestNumber(initialDiploma.issueDate);
    api.listStudents().then(setStudents).catch(() => setStudents([]));
  }, []);

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function lookup(value = studentCode) {
    const code = value.trim().toUpperCase();
    if (!code) return;
    setBusy(true); setError(""); setMessage(""); setStudent(null);
    try {
      const profile = await api.studentProfile(code);
      setStudent(profile); setStudentCode(code);
      // Địa chỉ nhận lấy từ khóa người học đã tự đăng ký, Maker không phải gõ chuỗi dài.
      update("pubkey", profile.recipientAddress || "");
    }
    catch (err) { setError(err instanceof Error ? err.message : "Không tìm thấy hồ sơ sinh viên"); }
    finally { setBusy(false); }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!student || student.studentCode !== studentCode.trim().toUpperCase()) {
      setError("Hãy chọn sinh viên trước khi lập phiếu"); return;
    }
    setError(""); setMessage(""); setBusy(true);
    try {
      const result = await api.requestIssue({ ...form, studentCode: student.studentCode });
      setMessage(`Đã lập phiếu ${result.id.slice(0, 8)} — đang chờ Checker duyệt.`);
      setStudentCode(""); setStudent(null); setForm(initialDiploma);
      void suggestNumber(initialDiploma.issueDate);
      api.listStudents().then(setStudents).catch(() => undefined);
    } catch (err) { setError(err instanceof Error ? err.message : "Không thể lập phiếu"); }
    finally { setBusy(false); }
  }

  return <>
    <form onSubmit={submit} className="card form-grid">
      <div className="full-width"><span className="field-label">Chọn sinh viên</span>
        <StudentPicker mode="single" students={students} selected={student ? [student.studentCode] : []} onPick={(code) => { setStudentCode(code); void lookup(code); }} />
      </div>
      {student && <div className="full-width student-profile" aria-label="Hồ sơ sinh viên">
        <div><span>Mã sinh viên</span><strong>{student.studentCode}</strong></div>
        <div><span>Họ và tên</span><strong>{student.recipientName}</strong></div>
        <div><span>Ngày sinh</span><strong>{student.dateOfBirth || "Chưa cập nhật"}</strong></div>
        <div><span>Email</span><strong>{student.email || "Chưa cập nhật"}</strong></div>
        <div><span>Niên khóa</span><strong>{student.cohort || "Chưa cập nhật"}</strong></div>
      </div>}
      <label>Tên văn bằng<input value={form.degreeName} onChange={(e) => update("degreeName", e.target.value)} minLength={2} maxLength={255} required /></label>
      <label>Ngành/chuyên ngành<select value={form.major} onChange={(e) => update("major", e.target.value as RecipientInput["major"])}><option>An Toàn Thông Tin</option></select></label>
      <label>Trình độ đào tạo<select value={form.educationLevel} onChange={(e) => update("educationLevel", e.target.value as RecipientInput["educationLevel"])}><option>Đại học</option><option>Thạc sĩ</option><option>Tiến sĩ</option></select></label>
      <label>Xếp loại tốt nghiệp<select value={form.graduationRank} onChange={(e) => update("graduationRank", e.target.value as RecipientInput["graduationRank"])}><option>Xuất sắc</option><option>Giỏi</option><option>Khá</option><option>Trung bình</option></select></label>
      <label>Năm tốt nghiệp<input type="number" min="2000" max="2100" value={form.graduationYear} onChange={(e) => update("graduationYear", Number(e.target.value))} required /></label>
      <label>Ngày cấp<input type="date" value={form.issueDate} onChange={(e) => update("issueDate", e.target.value)} required /></label>
      <label>Số hiệu văn bằng<input value={form.diplomaNumber} onChange={(e) => update("diplomaNumber", e.target.value.toUpperCase())} minLength={2} maxLength={100} placeholder="KMA-2027-0001" required /></label>
      <label>Hình thức đào tạo<select value={form.trainingMode} onChange={(e) => update("trainingMode", e.target.value as RecipientInput["trainingMode"])}><option>Chính quy</option><option>Vừa làm vừa học</option><option>Đào tạo từ xa</option></select></label>
      <label className="full-width">Địa chỉ nhận văn bằng<input value={form.pubkey} onChange={(e) => update("pubkey", e.target.value)} readOnly={Boolean(student?.recipientAddress)} placeholder="Địa chỉ Bitcoin P2PKH regtest" required />
        {student && (student.recipientAddress
          ? <span className="field-hint">Lấy từ khóa nhận sinh viên đã đăng ký.</span>
          : <span className="field-hint warning">Sinh viên chưa đăng ký khóa nhận. Sinh viên cần vào Cổng sinh viên, bấm “Tạo khóa nhận văn bằng”, sau đó chọn lại sinh viên ở đây.</span>)}
      </label>
      <div className="form-actions full-width">{!student && <span className="field-hint">Chưa chọn sinh viên.</span>}<button className="button primary" disabled={busy || !student}>{busy ? "Đang xử lý…" : "Lập phiếu"}</button></div>
      {message && <div className="alert success full-width">{message}</div>}{error && <div className="alert error full-width">{error}</div>}
    </form>
  </>;
}
