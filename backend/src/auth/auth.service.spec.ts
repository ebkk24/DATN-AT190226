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

  it('Checker không được tạo tài khoản Student', async () => {
    await expect(make().register({ ...base, role: 'student' }, 'checker01', 'checker')).rejects.toThrow('Hồ sơ sinh viên do Maker quản lý');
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
