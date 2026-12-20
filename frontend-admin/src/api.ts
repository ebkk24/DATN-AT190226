const API = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD
    ? window.location.origin
    : `${window.location.protocol}//${window.location.hostname}:4000`)
).replace(/\/$/, "");

export type Role = "maker" | "checker" | "student" | "admin";
export type IssuanceStatus =
  | "pending_approval"
  | "queued"
  | "processing"
  | "issued"
  | "revocation_requested"
  | "revocation_pending"
  | "revocation_reconciliation_required"
  | "revoked"
  | "rejected"
  | "failed";

export type CertificateRecord = {
  id: string;
  studentId?: string | null;
  recipientName: string;
  pubkey?: string | null;
  identity?: string | null;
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
  status: IssuanceStatus;
  requestedBy?: string | null;
  approvedBy?: string | null;
  certUid?: string | null;
  batchId?: string | null;
  txid?: string | null;
  merkleRoot?: string | null;
  revocationTxid?: string | null;
  revokedBy?: string | null;
  revokeReason?: string | null;
  revocationRequestedBy?: string | null;
  revocationRequestedAt?: string | null;
  createdAt: string;
  errorMessage?: string | null;
};

export type UserRecord = {
  id: string;
  username: string;
  role: Role;
  recipientName?: string | null;
  studentCode?: string | null;
  dateOfBirth?: string | null;
  email?: string | null;
  cohort?: string | null;
  createdAt: string;
};

export type AuditRecord = {
  id: string;
  action: string;
  actor?: string | null;
  actorRole?: string | null;
  targetId?: string | null;
  detail?: string | null;
  txid?: string | null;
  createdAt: string;
};

export type StudentProfile = {
  studentCode: string;
  recipientName: string;
  dateOfBirth: string | null;
  email: string | null;
  cohort: string | null;
  recipientAddress: string | null;
};

export type StudentListItem = {
  studentCode: string;
  recipientName: string;
  cohort: string | null;
  hasRecipientKey: boolean;
  /** Số hiệu các văn bằng chưa thu hồi (kể cả phiếu đang chờ); mỗi người chỉ giữ một văn bằng cùng loại. */
  activeDiplomas?: string[];
};

export type ImportResult = {
  dryRun: boolean;
  total: number;
  valid: number;
  skipped: { row: number; studentCode: string; reason: string }[];
  errors: { row: number; message: string }[];
  created: { username: string; studentCode: string; recipientName: string; initialPassword: string }[];
};

export type DemoStatus = {
  enabled: boolean;
  phrase: string;
  certificates: number;
  batches: number;
  verificationLogs: number;
};

// Phiên lưu theo từng tab: mở Maker và Checker ở hai tab không ghi đè token của nhau.
export const session = window.sessionStorage;

export type RecipientInput = {
  studentCode: string;
  pubkey?: string;
  degreeName: string;
  major: "An Toàn Thông Tin";
  educationLevel: "Đại học" | "Thạc sĩ" | "Tiến sĩ";
  graduationRank: "Xuất sắc" | "Giỏi" | "Khá" | "Trung bình";
  graduationYear: number;
  issueDate: string;
  diplomaNumber: string;
  trainingMode: "Chính quy" | "Vừa làm vừa học" | "Đào tạo từ xa";
};

function token() {
  return session.getItem("token");
}

export async function login(
  username: string,
  password: string,
): Promise<{
  token: string;
  role: Role;
  username: string;
}> {
  const response = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) throw new Error("Sai tài khoản hoặc mật khẩu");
  return response.json();
}

async function authFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  const accessToken = token();
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  const response = await fetch(`${API}${path}`, { ...options, headers });
  if (response.status === 401) {
    logout();
    throw new Error("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại");
  }
  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!response.ok) {
    const message = Array.isArray(payload?.message)
      ? payload.message.join("; ")
      : payload?.message;
    if (response.status === 403) {
      throw new Error(`${message || "Không có quyền"} — tài khoản đang đăng nhập không có quyền với chức năng này; hãy đăng xuất rồi đăng nhập đúng vai trò.`);
    }
    throw new Error(message || `Máy chủ trả lỗi ${response.status}`);
  }
  return payload as T;
}

const jsonOptions = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  requestIssue: (recipient: RecipientInput) =>
    authFetch<{ id: string; status: string }>(
      "/api/issue/request",
      jsonOptions("POST", recipient),
    ),

  requestBatch: (recipients: RecipientInput[]) =>
    authFetch<{
      count: number;
      status: string;
      ids: string[];
      batchId: string;
    }>("/api/issue/batch/request", jsonOptions("POST", { recipients })),

  nextDiplomaNumber: (year: number) =>
    authFetch<{ diplomaNumber: string }>(`/api/issue/next-diploma-number?year=${year}`),

  studentProfile: (studentCode: string) =>
    authFetch<StudentProfile>(`/api/issue/students/${encodeURIComponent(studentCode.trim().toUpperCase())}`),

  listPending: () =>
    authFetch<CertificateRecord[]>("/api/issue?status=pending_approval"),

  listAll: () => authFetch<CertificateRecord[]>("/api/issue"),

  approve: (id: string) =>
    authFetch<{ id: string; status: string }>(
      `/api/issue/${id}/approve`,
      jsonOptions("POST", {}),
    ),

  approveBatch: (ids: string[]) =>
    authFetch<{
      jobId: string;
      count: number;
      status: string;
      batchId: string;
    }>("/api/issue/batch/approve", jsonOptions("POST", { ids })),

  reject: (id: string, reason: string) =>
    authFetch<{ id: string; status: string }>(
      `/api/issue/${id}/reject`,
      jsonOptions("POST", { reason }),
    ),

  revoke: (id: string, reason: string) =>
    authFetch<{
      id: string;
      certUid: string;
      status: string;
      revocationTxid: string;
    }>(`/api/revoke/${id}`, jsonOptions("POST", { reason })),

  revokeBatch: (ids: string[], reason?: string) =>
    authFetch<{
      batchId?: string;
      merkleRoot?: string;
      txid?: string;
      revocationTxid?: string;
      count?: number;
      status: string;
    }>("/api/revoke/batch", jsonOptions("POST", reason ? { ids, reason } : { ids })),

  requestRevocation: (id: string, reason: string) =>
    authFetch<{ id: string; status: string }>(`/api/revoke/${id}/request`, jsonOptions("POST", { reason })),

  rejectRevocation: (id: string, reason: string) =>
    authFetch<{ id: string; status: string }>(`/api/revoke/${id}/reject`, jsonOptions("POST", { reason })),

  listUsers: () => authFetch<UserRecord[]>("/api/admin/users"),

  createUser: (user: {
    username: string;
    password: string;
    role: Role;
    recipientName?: string;
    studentCode?: string;
    dateOfBirth?: string;
    email?: string;
    cohort?: string;
  }) =>
    authFetch<{ id: string; username: string; role: Role }>(
      "/api/admin/users",
      jsonOptions("POST", user),
    ),

  updateStudentProfile: (id: string, profile: {
    recipientName: string;
    dateOfBirth: string;
    email: string;
    cohort: string;
  }) => authFetch<UserRecord>(`/api/admin/users/${id}/student-profile`, jsonOptions("PATCH", profile)),

  resetStudentPassword: (id: string, password?: string) =>
    authFetch<{ username: string; studentCode: string; password: string }>(
      `/api/admin/users/${id}/student-password`,
      jsonOptions("POST", password ? { password } : {}),
    ),

  deleteStudent: (id: string) =>
    authFetch<{ id: string; username: string; studentCode: string }>(`/api/admin/users/${id}`, { method: "DELETE" }),

  listAudit: () => authFetch<AuditRecord[]>("/api/audit"),

  listStudents: () => authFetch<StudentListItem[]>("/api/issue/students"),

  importStudents: (students: Record<string, unknown>[], dryRun: boolean) =>
    authFetch<ImportResult>("/api/admin/users/import", jsonOptions("POST", { students, dryRun })),

  demoStatus: () => authFetch<DemoStatus>("/api/admin/demo/status"),

  demoReset: (confirm: string) =>
    authFetch<{ ok: boolean; removed: Record<string, number> }>(
      "/api/admin/demo/reset",
      jsonOptions("POST", { confirm }),
    ),
};

export function logout() {
  session.removeItem("token");
  session.removeItem("role");
  session.removeItem("username");
}

export function getRole() {
  return session.getItem("role") as Role | null;
}

export function getUsername() {
  return session.getItem("username");
}
