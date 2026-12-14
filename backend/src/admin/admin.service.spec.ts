import { ConflictException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AdminService } from './admin.service';

type Row = {
  id: string;
  username: string;
  studentCode: string;
  role: string;
  passwordHash: string;
};
type Where = { where: { id: string; role: string } };

describe('AdminService.resetStudentPassword', () => {
  const student: Row = {
    id: 's1',
    username: 'at190502',
    studentCode: 'AT190502',
    role: 'student',
    passwordHash: 'cu',
  };
  let saved: Row[];
  let users: {
    findOne: jest.Mock<Promise<Row | null>, [Where]>;
    save: jest.Mock<Promise<Row>, [Row]>;
  };
  let audit: { log: jest.Mock<Promise<void>, [Record<string, unknown>]> };
  let svc: AdminService;

  beforeEach(() => {
    saved = [];
    users = {
      findOne: jest.fn(({ where }: Where) =>
        Promise.resolve(
          where.id === 's1' && where.role === 'student' ? { ...student } : null,
        ),
      ),
      save: jest.fn((u: Row) => {
        saved.push(u);
        return Promise.resolve(u);
      }),
    };
    audit = { log: jest.fn(() => Promise.resolve()) };
    svc = new AdminService(users as never, audit as never);
  });

  it('dat mat khau do Maker nhap, bam bcrypt, nhat ky khong chua mat khau', async () => {
    const r = await svc.resetStudentPassword(
      's1',
      'Mat-khau-moi-2026',
      'maker_demo',
    );
    expect(r).toEqual({
      username: 'at190502',
      studentCode: 'AT190502',
      password: 'Mat-khau-moi-2026',
    });
    expect(
      await bcrypt.compare('Mat-khau-moi-2026', saved[0].passwordHash),
    ).toBe(true);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reset_password',
        actor: 'maker_demo',
        targetId: 's1',
      }),
    );
    expect(JSON.stringify(audit.log.mock.calls)).not.toContain(
      'Mat-khau-moi-2026',
    );
  });

  it('bo trong thi sinh mat khau ngau nhien dang Kma-...', async () => {
    const r = await svc.resetStudentPassword('s1', undefined, 'maker_demo');
    expect(r.password).toMatch(/^Kma-[A-Za-z0-9_-]{12}$/);
  });

  it('khong dat lai duoc tai khoan khong phai Student', async () => {
    await expect(
      svc.resetStudentPassword('maker-id', 'Mat-khau-moi-2026', 'maker_demo'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(users.save).not.toHaveBeenCalled();
  });
});
