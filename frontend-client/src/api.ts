const API = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD
    ? window.location.origin
    : `${window.location.protocol}//${window.location.hostname}:4000`)
).replace(/\/$/, "");

export interface LoginResponse {
  token: string;
  username: string;
  role: string;
}

export interface HolderCertificate {
  id: string;
  certUid: string;
  recipientName: string;
  studentCode?: string | null;
  studentDateOfBirth?: string | null;
  studentEmail?: string | null;
  cohort?: string | null;
  degreeName?: string | null;
  major?: string | null;
  educationLevel?: string | null;
  graduationRank?: string | null;
  graduationYear?: number | null;
  issueDate?: string | null;
  diplomaNumber?: string | null;
  trainingMode?: string | null;
  txid?: string;
  status?: string;
  certificate?: {
    name?: string;
    issuanceDate?: string;
    [key: string]: unknown;
  };
}

// Cổng sinh viên dùng khóa riêng: cùng origin với cổng nghiệp vụ nên không được dùng chung "token".
export const TOKEN_KEY = "student.token";
export const USERNAME_KEY = "student.username";

// Phiên lưu theo từng tab: hai sinh viên đăng nhập ở hai tab không ghi đè nhau.
export const session = window.sessionStorage;

export function token() {
  return session.getItem(TOKEN_KEY);
}

export async function login(username: string, password: string): Promise<LoginResponse> {
  const response = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) throw new Error("Tài khoản hoặc mật khẩu chưa đúng");
  const result = (await response.json()) as LoginResponse;
  if (result.role !== "student") {
    throw new Error("Tài khoản Maker/Checker vui lòng đăng nhập tại Cổng nghiệp vụ");
  }
  return result;
}

export async function myCerts(): Promise<HolderCertificate[]> {
  const response = await fetch(`${API}/api/issue/holder/certificates`, {
    headers: { Authorization: `Bearer ${token()}` },
  });
  if (response.status === 401) throw new Error("Phiên đăng nhập đã hết hạn");
  if (!response.ok) throw new Error("Không tải được danh sách văn bằng");
  return response.json() as Promise<HolderCertificate[]>;
}

export function logout() {
  session.removeItem(TOKEN_KEY);
  session.removeItem(USERNAME_KEY);
}

export type RecipientKeyInfo = { address: string | null; registeredAt: string | null };

async function studentFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}`, ...(init?.headers || {}) },
  });
  if (response.status === 401) throw new Error("Phiên đăng nhập đã hết hạn");
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string | string[] };
    throw new Error(Array.isArray(body.message) ? body.message.join("; ") : body.message || "Yêu cầu không thành công");
  }
  return response.json() as Promise<T>;
}

export type HolderProfile = {
  username: string;
  studentCode: string | null;
  recipientName: string | null;
  dateOfBirth: string | null;
  email: string | null;
  cohort: string | null;
  recipientAddress: string | null;
};

export const getProfile = () => studentFetch<HolderProfile>("/api/issue/holder/profile");
export const getRecipientKey = () => studentFetch<RecipientKeyInfo>("/api/issue/holder/recipient-key");
export const recipientKeyChallenge = () =>
  studentFetch<{ challenge: string; mac: string }>("/api/issue/holder/recipient-key/challenge", { method: "POST" });
export const registerRecipientKey = (body: { publicKey: string; signature: string; challenge: string; mac: string }) =>
  studentFetch<RecipientKeyInfo>("/api/issue/holder/recipient-key", { method: "POST", body: JSON.stringify(body) });
