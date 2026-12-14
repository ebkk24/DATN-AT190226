import { useEffect, useState } from "react";
import { api, type Role, type UserRecord } from "../api";
import ImportStudents from "./ImportStudents";
import { fold } from "../components/sheet";
const roleLabel: Record<Role, string> = { maker: "Maker — lập phiếu", checker: "Checker — kiểm duyệt", student: "Sinh viên — người nhận", admin: "Quản trị hệ thống" };
type Profile = { recipientName: string; dateOfBirth: string; email: string; cohort: string };
const blank: Profile = { recipientName: "", dateOfBirth: "", email: "", cohort: "" };

export default function Users({ role: viewer }: { role: Role }) {
  const [users,setUsers]=useState<UserRecord[]>([]); const [username,setUsername]=useState(""); const [password,setPassword]=useState(""); const [role,setRole]=useState<Role>(viewer==="maker"?"student":"maker"); const [studentCode,setStudentCode]=useState(""); const [profile,setProfile]=useState<Profile>(blank); const [editing,setEditing]=useState<UserRecord|null>(null); const [editProfile,setEditProfile]=useState<Profile>(blank); const [message,setMessage]=useState(""); const [error,setError]=useState(""); const [busy,setBusy]=useState(false); const [newPassword,setNewPassword]=useState(""); const [issued,setIssued]=useState<{username:string;password:string}|null>(null);
  async function load(){try{setUsers(await api.listUsers());setError("");}catch(err){setError(err instanceof Error?err.message:"Không tải được tài khoản");}}
  useEffect(()=>{void load();},[]);
  const [q,setQ]=useState(""); const [roleFilter,setRoleFilter]=useState("");
  const shown=users.filter((u)=>(!roleFilter||u.role===roleFilter)&&(!q.trim()||fold(`${u.username} ${u.studentCode||""} ${u.recipientName||""} ${u.cohort||""}`).includes(fold(q.trim()))));
  function profileFields(value: Profile, change: (next: Profile)=>void) { return <>
    <label>Họ và tên<input value={value.recipientName} onChange={(e)=>change({...value,recipientName:e.target.value})} required /></label>
    <label>Ngày sinh<input type="date" value={value.dateOfBirth} onChange={(e)=>change({...value,dateOfBirth:e.target.value})} required /></label>
    <label>Email<input type="email" value={value.email} onChange={(e)=>change({...value,email:e.target.value})} required /></label>
    <label>Niên khóa<input value={value.cohort} onChange={(e)=>change({...value,cohort:e.target.value})} pattern="[0-9]{4} - [0-9]{4}" placeholder="2022 - 2027" required /></label>
  </>; }
  async function submit(event:React.FormEvent){event.preventDefault();setBusy(true);setError("");setMessage("");try{const result=await api.createUser({username:username.trim(),password,role,studentCode:role==="student"?studentCode.trim().toUpperCase():undefined,...(role==="student"?profile:{})});setMessage(`Đã tạo tài khoản ${result.username} (${roleLabel[result.role]}).`);setUsername("");setPassword("");setStudentCode("");setProfile(blank);await load();}catch(err){setError(err instanceof Error?err.message:"Không thể tạo tài khoản");}finally{setBusy(false);}}
  function startEdit(user:UserRecord){setEditing(user);setEditProfile({recipientName:user.recipientName||"",dateOfBirth:user.dateOfBirth||"",email:user.email||"",cohort:user.cohort||""});setNewPassword("");setIssued(null);setMessage("");setError("");window.setTimeout(()=>document.getElementById("edit-profile")?.scrollIntoView({behavior:"smooth",block:"center"}),0);}
  async function saveEdit(event:React.FormEvent){event.preventDefault();if(!editing)return;setBusy(true);try{await api.updateStudentProfile(editing.id,editProfile);setMessage(`Đã cập nhật hồ sơ ${editing.studentCode}. Văn bằng đã cấp không thay đổi.`);setEditing(null);await load();}catch(err){setError(err instanceof Error?err.message:"Không thể cập nhật hồ sơ");}finally{setBusy(false);}}
  async function resetPassword(){if(!editing)return;setBusy(true);setError("");try{const r=await api.resetStudentPassword(editing.id,newPassword.trim()||undefined);setIssued({username:r.username,password:r.password});setNewPassword("");}catch(err){setError(err instanceof Error?err.message:"Không đặt lại được mật khẩu");}finally{setBusy(false);}}
  return <section className="page-section">
    <div className="section-heading"><h2>{viewer==="maker"?"Hồ sơ sinh viên":"Tài khoản nghiệp vụ"}</h2><span className="count-badge">{users.length} tài khoản</span></div>
    {message&&<div className="alert success">{message}</div>}{error&&<div className="alert error">{error}</div>}
    {viewer==="maker"&&<ImportStudents onDone={() => void load()} />}
    <div className="two-column-layout">
      <form onSubmit={submit} className="card form-stack sticky-card"><h3>{viewer==="maker"?"Thêm một sinh viên":"Tạo tài khoản Maker/Checker"}</h3>
        <label>Tên đăng nhập<input value={username} onChange={(e)=>setUsername(e.target.value)} required /></label><label>Mật khẩu ban đầu<input type="password" minLength={12} placeholder="Tối thiểu 12 ký tự" value={password} onChange={(e)=>setPassword(e.target.value)} required /></label>
        {viewer!=="maker"&&<label>Vai trò<select value={role} onChange={(e)=>setRole(e.target.value as Role)}>{Object.entries(roleLabel).filter(([v])=>v==="maker"||v==="checker").map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>}
        {role==="student"&&<><label>Mã sinh viên duy nhất<input value={studentCode} onChange={(e)=>setStudentCode(e.target.value)} placeholder="AT190226" required /></label>{profileFields(profile,setProfile)}</>}
        <button className="button primary" disabled={busy}>{busy?"Đang tạo…":"Tạo tài khoản"}</button>
      </form>
      <div className="card table-card"><div className="table-search"><input type="search" value={q} onChange={(e)=>setQ(e.target.value)} placeholder="Tìm theo tài khoản, mã SV, họ tên, niên khóa…" aria-label="Tìm tài khoản" /><select value={roleFilter} onChange={(e)=>setRoleFilter(e.target.value)} aria-label="Lọc vai trò"><option value="">Mọi vai trò</option><option value="student">Sinh viên</option><option value="maker">Maker</option><option value="checker">Checker</option></select><span className="muted">Hiện {Math.min(shown.length,200)}/{shown.length} kết quả</span></div><div className="table-scroll"><table><thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Hồ sơ sinh viên</th><th>Ngày tạo</th><th>Thao tác</th></tr></thead><tbody>
        {!users.length&&<tr><td colSpan={5}><div className="empty-state compact">Chưa có tài khoản.</div></td></tr>}
        {shown.slice(0,200).map((user)=><tr key={user.id}><td><strong>{user.username}</strong><span className="table-sub mono">{user.id.slice(0,8)}</span></td><td><span className={`role-chip ${user.role}`}>{roleLabel[user.role].split(" — ")[0]}</span></td><td>{user.role==="student"?<><strong>{user.recipientName}</strong><span className="table-sub mono">{user.studentCode}</span><span className="table-sub">{user.dateOfBirth||"Thiếu ngày sinh"} · {user.email||"Thiếu email"} · {user.cohort||"Thiếu niên khóa"}</span></>:"—"}</td><td>{new Date(user.createdAt).toLocaleDateString("vi-VN")}</td><td>{viewer==="maker"&&user.role==="student"?<button type="button" className="button secondary small-button" onClick={()=>startEdit(user)}>Sửa hồ sơ</button>:"—"}</td></tr>)}
      </tbody></table></div></div>
    </div>
    {editing&&<form id="edit-profile" onSubmit={saveEdit} className="card form-grid"><div className="full-width"><h3>Cập nhật {editing.studentCode} — {editing.username}</h3><p className="muted">Thay đổi chỉ áp dụng cho phiếu lập sau khi cập nhật.</p></div>{profileFields(editProfile,setEditProfile)}<div className="form-actions full-width"><button className="button primary" disabled={busy}>Lưu hồ sơ</button><button type="button" className="button secondary" onClick={()=>setEditing(null)}>Hủy</button></div><div className="full-width form-stack"><h3>Mật khẩu đăng nhập</h3><label>Mật khẩu mới<input type="text" minLength={12} maxLength={128} value={newPassword} onChange={(e)=>setNewPassword(e.target.value)} placeholder="Bỏ trống để hệ thống tự sinh" autoComplete="off" /></label><div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>void resetPassword()}>Đặt lại mật khẩu</button></div>{issued&&<div className="alert success">Mật khẩu mới của {issued.username}: <strong className="mono">{issued.password}</strong> — chỉ hiện một lần.</div>}</div></form>}
  </section>;
}
