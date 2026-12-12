jest.mock('@nestjs/jwt', () => ({ JwtService: class JwtService {} }));
jest.mock('bcryptjs', () => ({
  hash: jest.fn().mockResolvedValue('hashed-password'),
  compare: jest.fn(),
}));
import { AuthService } from './auth.service';

describe('AuthService register', () => {
  const make = () => {
    const users = { findOne: jest.fn().mockResolvedValue(null), create: jest.fn((v) => v), save: jest.fn(async (v) => v) };
    return new AuthService(users as never, {} as never, { log: jest.fn() } as never);
  };
  const base = { username: 'u01', password: 'x'.repeat(12), recipientName: 'A', studentCode: 'AT1', dateOfBirth: '2004-01-01', email: 'a@b.vn', cohort: '2022 - 2027' };

  it('Checker không được tạo bất kỳ tài khoản nào', async () => {
    for (const role of ['maker', 'checker', 'student'] as const) {
      await expect(make().register({ ...base, role }, 'checker01', 'checker')).rejects.toThrow('Vai trò này không được tạo tài khoản');
    }
  });

  it('Admin không được tạo tài khoản Student', async () => {
    await expect(make().register({ ...base, role: 'student' }, 'admin01', 'admin')).rejects.toThrow('Hồ sơ sinh viên do Maker quản lý');
  });

  it('Admin tạo được tài khoản Maker và Checker, có ghi nhật ký', async () => {
    const audit = { log: jest.fn() };
    const users = { findOne: jest.fn().mockResolvedValue(null), create: jest.fn((v) => v), save: jest.fn(async (v) => v) };
    const service = new AuthService(users as never, {} as never, audit as never);
    for (const role of ['maker', 'checker'] as const) {
      const result = await service.register({ ...base, username: `${role}02`, role }, 'admin01', 'admin');
      expect(result.role).toBe(role);
    }
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'register', actor: 'admin01', actorRole: 'admin' }));
  });

  it('Maker không được tạo tài khoản Checker', async () => {
    await expect(make().register({ ...base, role: 'checker' }, 'maker01', 'maker')).rejects.toThrow('Maker chỉ được tạo tài khoản sinh viên');
  });

  it('lưu thống nhất toàn bộ hồ sơ Student cho mọi endpoint gọi register', async () => {
    const users = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => ({ id: 'student-id', ...value })),
      save: jest.fn(async (value) => value),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new AuthService(
      users as never,
      {} as never,
      audit as never,
    );

    const result = await service.register(
      {
        username: 'student01',
        password: 'password-strong',
        role: 'student',
        recipientName: ' Nguyễn Văn A ',
        studentCode: ' at190001 ',
        dateOfBirth: '2004-03-27',
        email: ' STUDENT@EXAMPLE.COM ',
        cohort: '2022 - 2027',
      },
      'maker01',
      'maker',
    );

    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientName: 'Nguyễn Văn A',
        studentCode: 'AT190001',
        dateOfBirth: '2004-03-27',
        email: 'student@example.com',
        cohort: '2022 - 2027',
      }),
    );
    expect(result).toEqual(
      expect.objectContaining({
        studentCode: 'AT190001',
        dateOfBirth: '2004-03-27',
        email: 'student@example.com',
        cohort: '2022 - 2027',
      }),
    );
  });
});
