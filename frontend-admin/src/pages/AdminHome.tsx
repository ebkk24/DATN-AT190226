import { useState } from "react";
import type { Role } from "../api";
import Icon, { type IconName } from "../components/Icon";
import Audit from "./Audit";
import BatchMaker from "./BatchMaker";
import DemoData from "./DemoData";
import Checker from "./Checker";
import Maker from "./Maker";
import Overview from "./Overview";
import Records from "./Records";
import Users from "./Users";

type Tab = "overview" | "maker" | "checker" | "records" | "users" | "audit" | "demo";
type NavItem = { id: Tab; label: string; icon: IconName };

// Maker: chuẩn bị dữ liệu (hồ sơ sinh viên, phiếu cấp, đề nghị thu hồi). Checker: chỉ phê duyệt và xem nhật ký.
// Admin (quản trị hệ thống): chỉ quản lý tài khoản Maker/Checker, không thấy dữ liệu văn bằng.
const makerTabs: NavItem[] = [
  { id: "overview", label: "Tổng quan", icon: "overview" },
  { id: "users", label: "Hồ sơ sinh viên", icon: "users" },
  { id: "maker", label: "Lập phiếu", icon: "add" },
  { id: "records", label: "Văn bằng", icon: "certificate" },
  { id: "audit", label: "Nhật ký", icon: "audit" },
];

const checkerTabs: NavItem[] = [
  { id: "overview", label: "Tổng quan", icon: "overview" },
  { id: "checker", label: "Phê duyệt", icon: "approve" },
  { id: "records", label: "Văn bằng", icon: "certificate" },
  { id: "audit", label: "Nhật ký", icon: "audit" },
];

const adminTabs: NavItem[] = [
  { id: "users", label: "Tài khoản", icon: "users" },
  { id: "audit", label: "Nhật ký", icon: "audit" },
  { id: "demo", label: "Dữ liệu demo", icon: "batch" },
];

// Lập phiếu cho một sinh viên và lập theo lô dùng chung một mục menu, chuyển bằng nút chọn chế độ.
function IssueRequest() {
  const [mode, setMode] = useState<"single" | "batch">("single");
  return (
    <section className="page-section">
      <div className="section-heading">
        <h2>Lập phiếu cấp văn bằng</h2>
        <div className="segmented" role="tablist" aria-label="Cách lập phiếu">
          <button type="button" role="tab" aria-selected={mode === "single"} className={mode === "single" ? "active" : ""} onClick={() => setMode("single")}>Từng sinh viên</button>
          <button type="button" role="tab" aria-selected={mode === "batch"} className={mode === "batch" ? "active" : ""} onClick={() => setMode("batch")}>Lập theo lô</button>
        </div>
      </div>
      {mode === "single" ? <Maker /> : <BatchMaker />}
    </section>
  );
}

const roleLabels: Record<Role, string> = {
  maker: "Maker",
  checker: "Checker",
  student: "Sinh viên",
  admin: "Quản trị hệ thống",
};

export default function AdminHome({
  role,
  username,
  onLogout,
}: {
  role: Role;
  username: string;
  onLogout: () => void;
}) {
  const [tab, setTab] = useState<Tab>(role === "admin" ? "users" : "overview");
  const tabs = role === "admin" ? adminTabs : role === "checker" ? checkerTabs : makerTabs;

  return (
    <div className="admin-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark small-mark" aria-hidden="true">KMA</div>
          <div>
            <strong>Blockcerts</strong>
            <span>Cổng nghiệp vụ</span>
          </div>
        </div>
        <nav className="sidebar-nav" aria-label="Điều hướng chính">
          {tabs.map((item) => (
            <button
              key={item.id}
              aria-current={tab === item.id ? "page" : undefined}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
              type="button"
            >
              <span className="nav-icon"><Icon name={item.icon} /></span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="account-row">
            <span className="account-avatar" aria-hidden="true">{username.charAt(0).toUpperCase()}</span>
            <div>
              <strong>{username}</strong>
              <span>{roleLabels[role]}</span>
            </div>
          </div>
          <button className="button sidebar-logout" onClick={onLogout} type="button">
            Đăng xuất
          </button>
        </div>
      </aside>
      <div className="admin-content">
        <header className="mobile-header">
          <div className="mobile-brand">
            <div className="brand-mark mobile-mark" aria-hidden="true">KMA</div>
            <div><strong>KMA Blockcerts</strong><span>{username} · {roleLabels[role]}</span></div>
          </div>
          <button className="button ghost small-button" onClick={onLogout} type="button">Đăng xuất</button>
        </header>
        <main>
          {tab === "overview" && role !== "admin" && <Overview role={role} />}
          {tab === "maker" && role === "maker" && <IssueRequest />}
          {tab === "checker" && role === "checker" && <div className="stacked-sections"><Checker /><Records role="checker" preset="revocation_requested" /></div>}
          {tab === "records" && role !== "admin" && <Records role={role} />}
          {tab === "users" && (role === "maker" || role === "admin") && <Users role={role} />}
          {tab === "demo" && role === "admin" && <DemoData />}
          {tab === "audit" && <Audit />}
        </main>
      </div>
    </div>
  );
}
