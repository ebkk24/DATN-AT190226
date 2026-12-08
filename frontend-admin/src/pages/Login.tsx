import { useState } from "react";

export default function Login({
  onLogin,
}: {
  onLogin: (username: string, password: string) => Promise<void>;
}) {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-brand">
        <div className="brand-mark" aria-hidden="true">KMA</div>
        <div className="login-brand-copy">
          <p className="eyebrow light-eyebrow">HỌC VIỆN KỸ THUẬT MẬT MÃ</p>
          <h1>CỔNG NGHIỆP VỤ<br />CẤP VĂN BẰNG</h1>
          <p>Dành cho cán bộ lập phiếu (Maker) và cán bộ kiểm duyệt (Checker).</p>
        </div>
        <div className="login-flow" aria-label="Quy trình phát hành">
          <span><b>01</b> Maker lập phiếu</span>
          <i aria-hidden="true" />
          <span><b>02</b> Checker phê duyệt</span>
          <i aria-hidden="true" />
          <span><b>03</b> Ghi lên blockchain</span>
        </div>
        <p className="login-network"><span /> Blockcerts V3 · Bitcoin regtest</p>
      </section>
      <section className="login-panel">
        <div className="login-card card">
          <p className="eyebrow">CỔNG MAKER · CHECKER</p>
          <h2>Đăng nhập</h2>
          <form onSubmit={submit} className="form-stack login-form">
            <label>
              Tên đăng nhập
              <input
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Nhập tên đăng nhập"
                required
              />
            </label>
            <label>
              Mật khẩu
              <input
                autoComplete="current-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Nhập mật khẩu"
                required
              />
            </label>
            {error && <div className="alert error" role="alert">{error}</div>}
            <button className="button primary login-button" disabled={busy}>
              {busy ? <><span className="spinner" /> Đang kiểm tra…</> : "Đăng nhập"}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
