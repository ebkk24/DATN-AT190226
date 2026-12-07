import { useState } from "react";
import { login, logout, session, token as storedToken, TOKEN_KEY, USERNAME_KEY } from "./api";
import Holder from "./pages/Holder";
import Login from "./pages/Login";

export default function App() {
  const [token, setToken] = useState(() => storedToken());

  async function doLogin(username: string, password: string) {
    const result = await login(username, password);
    session.setItem(TOKEN_KEY, result.token);
    session.setItem(USERNAME_KEY, result.username);
    setToken(result.token);
  }

  function doLogout() {
    logout();
    setToken(null);
  }

  if (!token) return <Login onLogin={doLogin} />;
  return <Holder username={session.getItem(USERNAME_KEY) || "Sinh viên"} onLogout={doLogout} />;
}
