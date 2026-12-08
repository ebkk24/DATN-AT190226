import { useMemo, useState } from "react";
import type { StudentListItem } from "../api";
import { fold } from "./sheet";

const LIMIT = 100;

type Props = {
  students: StudentListItem[];
  selected: string[];
  mode: "single" | "multi";
  onPick?: (code: string) => void;
  onChange?: (codes: string[]) => void;
  keyOnlyDefault?: boolean;
  noDiplomaDefault?: boolean;
};

// Tìm sinh viên theo mã hoặc họ tên (gõ không dấu cũng được), lọc theo niên khóa, trạng thái khóa nhận và văn bằng đang có.
export default function StudentPicker({ students, selected, mode, onPick, onChange, keyOnlyDefault = false, noDiplomaDefault = false }: Props) {
  const [query, setQuery] = useState("");
  const [cohort, setCohort] = useState("");
  const [keyOnly, setKeyOnly] = useState(keyOnlyDefault);
  const [noDiploma, setNoDiploma] = useState(noDiplomaDefault);
  const cohorts = useMemo(() => [...new Set(students.map((s) => s.cohort).filter((c): c is string => Boolean(c)))].sort(), [students]);
  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return students.filter((s) => (!cohort || s.cohort === cohort) && (!keyOnly || s.hasRecipientKey)
      && (!noDiploma || !s.activeDiplomas?.length)
      && (!q || fold(`${s.studentCode} ${s.recipientName}`).includes(q)));
  }, [students, query, cohort, keyOnly, noDiploma]);
  const shown = filtered.slice(0, LIMIT);
  const toggle = (code: string) => onChange?.(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);
  const selectAll = () => onChange?.([...new Set([...selected, ...filtered.map((s) => s.studentCode)])].slice(0, 500));

  return <div className="student-search">
    <div className="student-search-bar">
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm theo mã sinh viên hoặc họ tên…" aria-label="Tìm sinh viên" />
      <select value={cohort} onChange={(e) => setCohort(e.target.value)} aria-label="Lọc theo niên khóa">
        <option value="">Tất cả niên khóa</option>
        {cohorts.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <label className="check-row"><input type="checkbox" checked={keyOnly} onChange={(e) => setKeyOnly(e.target.checked)} /> Chỉ SV đã có khóa nhận</label>
      <label className="check-row"><input type="checkbox" checked={noDiploma} onChange={(e) => setNoDiploma(e.target.checked)} /> Ẩn SV đang có văn bằng</label>
    </div>
    <div className="student-search-meta">
      <span>{filtered.length}/{students.length} sinh viên phù hợp{filtered.length > LIMIT ? ` — đang hiện ${LIMIT} dòng đầu, gõ thêm để thu hẹp` : ""}</span>
      {mode === "multi" && <span className="student-search-actions">
        Đã chọn <strong>{selected.length}</strong>
        <button type="button" className="button secondary small-button" onClick={selectAll} disabled={!filtered.length}>Chọn tất cả {filtered.length} kết quả lọc</button>
        <button type="button" className="button secondary small-button" onClick={() => onChange?.([])} disabled={!selected.length}>Bỏ chọn</button>
      </span>}
    </div>
    <div className="student-results" role="list">
      {!shown.length && <div className="muted student-empty">Không có sinh viên phù hợp.</div>}
      {shown.map((s) => {
        const on = selected.includes(s.studentCode);
        const body = <>
          <strong className="mono">{s.studentCode}</strong>
          <span className="student-name">{s.recipientName}</span>
          <span className="muted">{s.cohort || ""}</span>
          <span className="student-chips">
            {s.hasRecipientKey ? <span className="key-chip ok">đã có khóa nhận</span> : <span className="key-chip warn">chưa có khóa nhận</span>}
            {s.activeDiplomas?.length ? <span className="key-chip warn diploma" title={`Văn bằng chưa thu hồi; muốn cấp lại phải thu hồi văn bằng cũ trước:\n${s.activeDiplomas.join("\n")}`}>{s.activeDiplomas.length > 2 ? `đang có ${s.activeDiplomas.length} văn bằng` : `đang có ${s.activeDiplomas.join(", ")}`}</span> : null}
          </span>
        </>;
        return mode === "multi"
          ? <label key={s.studentCode} className={`student-row${on ? " selected" : ""}`} role="listitem"><input type="checkbox" checked={on} onChange={() => toggle(s.studentCode)} />{body}</label>
          : <button key={s.studentCode} type="button" className={`student-row${on ? " selected" : ""}`} onClick={() => onPick?.(s.studentCode)} role="listitem">{body}</button>;
      })}
    </div>
  </div>;
}
