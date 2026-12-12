import * as fs from 'fs';
import * as path from 'path';

// Ma trận phân quyền (Bảng 2.11): đọc khai báo @Roles(...) ngay trong mã nguồn controller
// để bảo đảm tách nhiệm vụ (không nạp controller nên không kéo theo hàng đợi, CSDL).
function roleMap(file: string) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const map: Record<string, string[]> = {};
  const re = /@Roles\(([^)]*)\)\s*(?:@\w+\([^)]*\)\s*)*(?:async\s+)?(\w+)\s*\(/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    map[m[2]] = m[1].split(',').map((x) => x.trim().replace(/['"]/g, '')).filter(Boolean);
  }
  const cls = /@Roles\(([^)]*)\)\s*export class/.exec(src);
  if (cls) map['*'] = cls[1].split(',').map((x) => x.trim().replace(/['"]/g, ''));
  return map;
}

const auth = roleMap('auth/auth.controller.ts');
const admin = roleMap('admin/admin.controller.ts');
const issue = roleMap('issuance/issuance.controller.ts');
const revoke = roleMap('revocation/revocation.controller.ts');
const demo = roleMap('demo/demo.controller.ts');
const audit = roleMap('audit/audit.controller.ts');

describe('Ma trận phân quyền', () => {
  it('chỉ Admin tạo tài khoản nghiệp vụ; Checker không còn quyền tạo tài khoản', () => {
    expect(auth.register).toEqual(['admin']);
    expect(admin.create).toEqual(['maker', 'admin']);
    expect(admin.list).toEqual(['maker', 'admin']);
    for (const m of [auth.register, admin.create, admin.list]) expect(m).not.toContain('checker');
  });

  it('chỉ Maker quản lý hồ sơ sinh viên', () => {
    expect(admin.updateStudent).toEqual(['maker']);
    expect(admin.importStudents).toEqual(['maker']);
  });

  it('chỉ Checker duyệt, từ chối cấp và thu hồi; Admin không tham gia nghiệp vụ văn bằng', () => {
    for (const m of ['approve', 'reject', 'approveBatch', 'retryBatch']) expect(issue[m]).toEqual(['checker']);
    for (const m of ['revoke', 'reject', 'revokeBatch']) expect(revoke[m]).toEqual(['checker']);
    for (const m of ['request', 'requestBatch']) expect(issue[m]).toEqual(['maker']);
    expect(revoke.request).toEqual(['maker']);
    for (const roles of [...Object.values(issue), ...Object.values(revoke)]) expect(roles).not.toContain('admin');
  });

  it('xóa dữ liệu demo là việc quản trị hệ thống', () => {
    expect(demo.reset).toEqual(['admin']);
    expect(demo.status).toEqual(['admin']);
  });

  it('nhật ký kiểm toán đọc được bởi Maker, Checker, Admin (mỗi vai trò thấy phạm vi riêng)', () => {
    expect(audit['*']).toEqual(['maker', 'checker', 'admin']);
  });
});
