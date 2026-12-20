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

describe('AdminService.deleteStudent', () => {
  function setup(certCount: number, exists = true) {
    const deleted: unknown[] = [];
    const userRepo = {
      findOne: jest.fn(() =>
        Promise.resolve(
          exists
            ? {
                id: 's1',
                username: 'sv99',
                studentCode: 'AT199999',
                role: 'student',
              }
            : null,
        ),
      ),
      delete: jest.fn((w: unknown) => {
        deleted.push(w);
        return Promise.resolve();
      }),
    };
    const certRepo = { count: jest.fn(() => Promise.resolve(certCount)) };
    const manager = {
      getRepository: (e: { name: string }) =>
        e.name === 'User' ? userRepo : certRepo,
    };
    const users = {
      manager: { transaction: (fn: (m: unknown) => unknown) => fn(manager) },
    };
    const audit = { log: jest.fn(() => Promise.resolve()) };
    return {
      svc: new AdminService(users as never, audit as never),
      deleted,
      audit,
    };
  }

  it('xoa Student chua co phieu va ghi nhat ky', async () => {
    const { svc, deleted, audit } = setup(0);
    const r = await svc.deleteStudent('s1', 'maker_demo');
    expect(r.studentCode).toBe('AT199999');
    expect(deleted).toEqual([{ id: 's1', role: 'student' }]);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'delete_student',
        actor: 'maker_demo',
      }),
    );
  });

  it('khong xoa Student da co phieu/van bang', async () => {
    const { svc, deleted } = setup(2);
    await expect(svc.deleteStudent('s1', 'maker_demo')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(deleted).toHaveLength(0);
  });

  it('khong xoa tai khoan khong phai Student', async () => {
    const { svc, deleted } = setup(0, false);
    await expect(
      svc.deleteStudent('maker-id', 'maker_demo'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(deleted).toHaveLength(0);
  });
});
