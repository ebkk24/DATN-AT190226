// Tạo tài khoản trình diễn và tài khoản quản trị hệ thống đầu tiên (admin chỉ tạo bằng lệnh này); có ghi nhật ký kiểm toán.
//   node dist/src/cli/seed-demo-accounts.js <tệp.json>
// Tệp JSON: [{ username, password, role, studentCode?, recipientName?, dateOfBirth?, email?, cohort? }]
import * as fs from 'fs';
import * as bcrypt from 'bcryptjs';
import dataSource from '../data-source';
import { User } from '../auth/user.entity';
import { AuditLog } from '../audit/audit.entity';
import { AuditService } from '../audit/audit.service';

type Seed = {
  username: string;
  password: string;
  role: 'maker' | 'checker' | 'student' | 'admin';
  studentCode?: string;
  recipientName?: string;
  dateOfBirth?: string;
  email?: string;
  cohort?: string;
};

async function main() {
  const seeds = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as Seed[];
  await dataSource.initialize();
  const users = dataSource.getRepository(User);
  const audit = new AuditService(dataSource.getRepository(AuditLog), dataSource);
  for (const s of seeds) {
    if (s.password.length < 12) throw new Error(`${s.username}: mật khẩu phải từ 12 ký tự`);
    const code = s.studentCode ? s.studentCode.trim().toUpperCase() : null;
    const exist = await users.findOne({
      where: [{ username: s.username }, ...(code ? [{ studentCode: code }] : [])],
    });
    if (exist) {
      console.log(`bỏ qua ${s.username}: đã có tài khoản hoặc mã sinh viên`);
      continue;
    }
    const user = users.create({
      username: s.username,
      passwordHash: await bcrypt.hash(s.password, 10),
      role: s.role,
      studentCode: code,
      recipientName: s.role === 'student' ? s.recipientName ?? null : null,
      dateOfBirth: s.role === 'student' ? s.dateOfBirth ?? null : null,
      email: s.role === 'student' ? s.email ?? null : null,
      cohort: s.role === 'student' ? s.cohort ?? null : null,
    });
    await users.save(user);
    await audit.log({
      action: 'register',
      actor: 'seed-demo',
      actorRole: 'system',
      targetId: user.id,
      detail: `${user.username}:${user.role}`,
    });
    console.log(`đã tạo ${user.username} (${user.role}${code ? ', ' + code : ''})`);
  }
  await dataSource.destroy();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
