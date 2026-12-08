import { useState } from "react";
import Icon from "../components/Icon";

export default function Login({ onLogin }: { onLogin: (username: string, password: string) => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onLogin(username.trim(), password);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể đăng nhập");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-shell">
      <aside className="login-brand" aria-label="Giới thiệu hệ thống">
        <div className="brand-lockup">
          <div className="brand-mark">KMA</div>
          <div>
            <strong>HỌC VIỆN KỸ THUẬT MẬT MÃ</strong>
            <span>Hệ thống văn bằng số</span>
          </div>
        </div>
        <div className="login-brand-copy">
          <h1>CỔNG TRA CỨU<br />VĂN BẰNG SINH VIÊN</h1>
          <p>Xem thông tin và tải văn bằng số do Học viện Kỹ thuật Mật mã cấp.</p>
        </div>
        <p className="brand-footnote">Blockcerts V3 · Bitcoin regtest</p>
      </aside>

      <main className="login-panel">
        <section className="login-card card">
          <div className="mobile-brand"><span className="mini-brand">KMA</span><span>Cổng tra cứu văn bằng sinh viên</span></div>
          <div className="portal-label"><Icon name="user" /> CỔNG SINH VIÊN</div>
          <h2>Đăng nhập</h2>
          <form onSubmit={submit} className="form-stack">
            <label>
              Tên đăng nhập
              <input
                autoComplete="username"
                autoFocus
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Nhập tên đăng nhập"
                required
                value={username}
              />
            </label>
            <label>
              Mật khẩu
              <input
                autoComplete="current-password"
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Nhập mật khẩu"
                required
                type="password"
                value={password}
              />
            </label>
            {error && <div className="alert error" role="alert">{error}</div>}
            <button className="button primary full-button" disabled={busy} type="submit">
              {busy ? <><span className="spinner" /> Đang đăng nhập…</> : "Đăng nhập"}
            </button>
          </form>
        </section>
        <p className="login-copyright">© 2026 Học viện Kỹ thuật Mật mã</p>
      </main>
    </div>
  );
}
