import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { isEmail, isISO8601 } from 'class-validator';
import { User } from '../auth/user.entity';
import { IssuedCertificate } from '../issuance/issuance.entity';
import { UpdateStudentProfileDto } from '../auth/auth.dto';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(User) private users: Repository<User>,
    private readonly audit: AuditService,
  ) {}

  // Maker chỉ thấy tài khoản Student (hồ sơ do Maker quản lý); Checker thấy toàn bộ.
  // Maker chỉ thấy hồ sơ sinh viên; Admin chỉ thấy tài khoản nghiệp vụ, không đọc dữ liệu cá nhân sinh viên.
  async list(viewerRole: string) {
    const rows = await this.users.find({
      where: viewerRole === 'maker' ? { role: 'student' } : { role: In(['maker', 'checker', 'admin']) },
      order: { createdAt: 'DESC' },
    });
    return rows.map((user) => ({
      id: user.id,
      username: user.username,
      role: user.role,
      recipientName: user.recipientName ?? null,
      studentCode: user.studentCode ?? null,
      dateOfBirth: user.dateOfBirth ?? null,
      email: user.email ?? null,
      cohort: user.cohort ?? null,
      createdAt: user.createdAt,
    }));
  }

  // Nhập hồ sơ sinh viên từ tệp Excel/CSV. Chỉ ghi khi toàn bộ tệp hợp lệ; mã/tài khoản đã có thì bỏ qua.
  async importStudents(rows: Record<string, unknown>[], dryRun: boolean, actor: string, actorRole = 'maker') {
    const CODE = /^[A-Z0-9][A-Z0-9._-]{1,49}$/;
    const USERNAME = /^[A-Za-z0-9._-]{3,64}$/;
    const COHORT = /^\d{4} - \d{4}$/;
    const text = (v: unknown) =>
      typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
    const errors: { row: number; message: string }[] = [];
    const valid: {
      row: number;
      studentCode: string;
      recipientName: string;
      dateOfBirth: string;
      email: string;
      cohort: string;
      username: string;
    }[] = [];
    const seenCode = new Set<string>();
    const seenUser = new Set<string>();
    rows.forEach((raw, i) => {
      const row = i + 2; // dòng 1 của tệp là tiêu đề
      const r = raw && typeof raw === 'object' ? raw : {};
      const studentCode = text(r.studentCode).toUpperCase();
      const recipientName = text(r.recipientName);
      const dateOfBirth = text(r.dateOfBirth);
      const email = text(r.email).toLowerCase();
      const cohort = text(r.cohort);
      const username = text(r.username) || studentCode.toLowerCase();
      const problems: string[] = [];
      if (!CODE.test(studentCode)) problems.push('mã sinh viên không hợp lệ');
      if (recipientName.length < 2 || recipientName.length > 255) problems.push('thiếu họ tên');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || !isISO8601(dateOfBirth, { strict: true }))
        problems.push('ngày sinh phải dạng YYYY-MM-DD');
      if (!isEmail(email)) problems.push('email không hợp lệ');
      if (!COHORT.test(cohort)) problems.push('niên khóa phải dạng 2022 - 2027');
      if (!USERNAME.test(username)) problems.push('tên đăng nhập không hợp lệ');
      if (seenCode.has(studentCode)) problems.push(`mã ${studentCode} bị lặp trong tệp`);
      if (seenUser.has(username)) problems.push(`tên đăng nhập ${username} bị lặp trong tệp`);
      seenCode.add(studentCode);
      seenUser.add(username);
      if (problems.length) errors.push({ row, message: problems.join('; ') });
      else valid.push({ row, studentCode, recipientName, dateOfBirth, email, cohort, username });
    });

    const existing = valid.length
      ? await this.users.find({
          where: [
            { studentCode: In(valid.map((v) => v.studentCode)) },
            { username: In(valid.map((v) => v.username)) },
          ],
        })
      : [];
    const takenCode = new Set(existing.map((u) => u.studentCode));
    const takenUser = new Set(existing.map((u) => u.username));
    const skipped = valid
      .filter((v) => takenCode.has(v.studentCode) || takenUser.has(v.username))
      .map((v) => ({ row: v.row, studentCode: v.studentCode, reason: 'đã có trong hệ thống' }));
    const toCreate = valid.filter((v) => !takenCode.has(v.studentCode) && !takenUser.has(v.username));

    const summary = { total: rows.length, valid: toCreate.length, skipped, errors };
    if (dryRun || errors.length) return { dryRun: true, ...summary, created: [] };

    const created: { username: string; studentCode: string; recipientName: string; initialPassword: string }[] = [];
    const saved = await this.users.manager.transaction(async (m) => {
      const out: User[] = [];
      for (const v of toCreate) {
        // Mật khẩu ban đầu ngẫu nhiên, chỉ trả về một lần để nhà trường giao cho sinh viên.
        const initialPassword = `Kma-${randomBytes(9).toString('base64url')}`;
        const user = m.create(User, {
          username: v.username,
          passwordHash: await bcrypt.hash(initialPassword, 10),
          role: 'student',
          studentCode: v.studentCode,
          recipientName: v.recipientName,
          dateOfBirth: v.dateOfBirth,
          email: v.email,
          cohort: v.cohort,
        });
        out.push(await m.save(user));
        created.push({ username: v.username, studentCode: v.studentCode, recipientName: v.recipientName, initialPassword });
      }
      return out;
    });
    await this.audit.logMany(
      saved.map((u) => ({
        action: 'register' as const,
        actor,
        actorRole,
        targetId: u.id,
        detail: `${u.username}:student:import`,
      })),
    );
    return { dryRun: false, ...summary, created };
  }

  // Chỉ áp dụng cho tài khoản Student; mật khẩu mới trả về đúng một lần, không ghi vào nhật ký.
  async resetStudentPassword(id: string, password: string | undefined, actor: string, actorRole = 'maker') {
    const student = await this.users.findOne({ where: { id, role: 'student' } });
    if (!student) throw new ConflictException('Không tìm thấy tài khoản Student');
    const newPassword = password || `Kma-${randomBytes(9).toString('base64url')}`;
    student.passwordHash = await bcrypt.hash(newPassword, 10);
    await this.users.save(student);
    await this.audit.log({
      action: 'reset_password',
      actor,
      actorRole,
      targetId: student.id,
      detail: `${student.username}:student`,
    });
    return { username: student.username, studentCode: student.studentCode, password: newPassword };
  }

  // Xóa hồ sơ Student tạo nhầm: chỉ khi chưa có phiếu/văn bằng nào gắn với sinh viên.
  // Văn bằng đã lập phải giữ lại để truy vết; muốn hủy thì từ chối phiếu hoặc thu hồi.
  async deleteStudent(id: string, actor: string, actorRole = 'maker') {
    return this.users.manager.transaction(async (m) => {
      const student = await m.getRepository(User).findOne({
        where: { id, role: 'student' },
        lock: { mode: 'pessimistic_write' },
      });
      if (!student) throw new ConflictException('Không tìm thấy tài khoản Student');
      const used = await m.getRepository(IssuedCertificate).count({ where: { studentId: id } });
      if (used)
        throw new ConflictException(
          `Sinh viên ${student.studentCode} đã có ${used} phiếu/văn bằng, không xóa được`,
        );
      await m.getRepository(User).delete({ id, role: 'student' });
      await this.audit.log({
        action: 'delete_student',
        actor,
        actorRole,
        targetId: id,
        detail: `${student.username}:${student.studentCode}`,
      });
      return { id, username: student.username, studentCode: student.studentCode };
    });
  }

  async updateStudentProfile(
    id: string,
    dto: UpdateStudentProfileDto,
    updatedBy: string,
    actorRole = 'maker',
  ) {
    const student = await this.users.findOne({
      where: { id, role: 'student' },
    });
    if (!student)
      throw new ConflictException('Không tìm thấy tài khoản Student');
    if (dto.recipientName !== undefined)
      student.recipientName = dto.recipientName.trim();
    if (dto.dateOfBirth !== undefined) student.dateOfBirth = dto.dateOfBirth;
    if (dto.email !== undefined) student.email = dto.email.trim().toLowerCase();
    if (dto.cohort !== undefined) student.cohort = dto.cohort.trim();
    const saved = await this.users.save(student);
    await this.audit.log({
      action: 'update_profile',
      actor: updatedBy,
      actorRole,
      targetId: saved.id,
      detail: 'student-profile-updated',
    });
    return {
      id: saved.id,
      recipientName: saved.recipientName,
      studentCode: saved.studentCode,
      dateOfBirth: saved.dateOfBirth,
      email: saved.email,
      cohort: saved.cohort,
    };
  }
}
