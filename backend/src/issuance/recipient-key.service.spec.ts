jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/require-await, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
import * as crypto from 'crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { IssuanceService } from './issuance.service';
import { regtestP2pkhAddress } from './recipient-key';

const STUDENT_ID = '3d0dc773-1d70-4ca4-91e4-a7ab1fed85f8';
const baseStudent = {
  id: STUDENT_ID,
  role: 'student',
  studentCode: 'AT180001',
  recipientName: 'Nguyễn Văn An',
  dateOfBirth: '2004-03-27',
  email: 'an@example.edu.vn',
  cohort: '2022 - 2027',
};
const request = {
  studentCode: 'AT180001',
  degreeName: 'Bằng tốt nghiệp đại học',
  major: 'An Toàn Thông Tin',
  educationLevel: 'Đại học',
  graduationRank: 'Giỏi',
  graduationYear: 2027,
  issueDate: '2027-06-30',
  diplomaNumber: 'KMA-2027-0001',
  trainingMode: 'Chính quy',
};

function setup(student: Record<string, unknown> = baseStudent) {
  const repo = {
    create: jest.fn((value) => ({ id: 'certificate-id', ...value })),
    save: jest.fn(async (value) => value),
    findOne: jest.fn(),
    find: jest.fn(async () => []),
    query: jest.fn(async () => []),
  };
  const users = {
    findOne: jest.fn(async () => student),
    findOneByOrFail: jest.fn(async () => student),
    update: jest.fn(),
  };
  const audit = { log: jest.fn(), logMany: jest.fn() };
  const service = new IssuanceService(
    repo as never,
    users as never,
    audit as never,
    { transaction: jest.fn() } as never,
    { dispatchBatch: jest.fn() } as never,
  );
  return { service, repo, users, audit };
}

function studentKey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'secp256k1',
  });
  const jwk = publicKey.export({ format: 'jwk' });
  const yOdd = Buffer.from(jwk.y!, 'base64url')[31] & 1;
  const compressed = Buffer.concat([
    Buffer.from([yOdd ? 3 : 2]),
    Buffer.from(jwk.x!, 'base64url'),
  ]).toString('hex');
  const sign = (message: string) =>
    crypto
      .sign('sha256', Buffer.from(message), {
        key: privateKey,
        dsaEncoding: 'ieee-p1363',
      })
      .toString('hex');
  return { compressed, sign };
}

describe('IssuanceService khóa nhận văn bằng', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'khoa-bi-mat-chi-dung-trong-unit-test-32b';
  });

  it('dùng địa chỉ người học đã đăng ký khi Maker bỏ trống ô địa chỉ', async () => {
    const { service, repo } = setup({
      ...baseStudent,
      recipientAddress: 'mrCDrCybB6J1vRfbwM5hemdJz73FwDBC8r',
    });
    await service.request(request as never, 'maker');
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ pubkey: 'mrCDrCybB6J1vRfbwM5hemdJz73FwDBC8r' }),
    );
  });

  it('từ chối địa chỉ nhập tay khác địa chỉ người học đã đăng ký', async () => {
    const { service } = setup({
      ...baseStudent,
      recipientAddress: 'mrCDrCybB6J1vRfbwM5hemdJz73FwDBC8r',
    });
    await expect(
      service.request(
        { ...request, pubkey: 'mmtMJVNrauBfzn8sr8E6DXEeLVp6WVg1kT' } as never,
        'maker',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('yêu cầu nhập địa chỉ khi người học chưa đăng ký khóa', async () => {
    const { service } = setup();
    await expect(service.request(request as never, 'maker')).rejects.toThrow(
      'chưa đăng ký',
    );
  });

  it('đăng ký địa chỉ suy ra từ khóa công khai khi chữ ký đúng và ghi nhật ký', async () => {
    const { service, users, audit } = setup();
    users.findOne.mockResolvedValueOnce(null as never);
    const key = studentKey();
    const { challenge, mac } = service.recipientKeyChallenge(STUDENT_ID);
    const result = await service.registerRecipientKey(STUDENT_ID, 'student', {
      publicKey: key.compressed,
      signature: key.sign(challenge),
      challenge,
      mac,
    });
    expect(result.address).toBe(regtestP2pkhAddress(key.compressed));
    expect(users.update).toHaveBeenCalledWith(
      STUDENT_ID,
      expect.objectContaining({ recipientAddress: result.address }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'register_key' }),
    );
  });

  it('từ chối chữ ký bằng khóa khác với khóa công khai gửi lên', async () => {
    const { service, users } = setup();
    const owner = studentKey();
    const attacker = studentKey();
    const { challenge, mac } = service.recipientKeyChallenge(STUDENT_ID);
    await expect(
      service.registerRecipientKey(STUDENT_ID, 'student', {
        publicKey: owner.compressed,
        signature: attacker.sign(challenge),
        challenge,
        mac,
      }),
    ).rejects.toThrow('Chữ ký không khớp');
    expect(users.update).not.toHaveBeenCalled();
  });

  it('từ chối chuỗi thử thách cấp cho tài khoản khác', async () => {
    const { service } = setup();
    const key = studentKey();
    const { challenge, mac } = service.recipientKeyChallenge('tai-khoan-khac');
    await expect(
      service.registerRecipientKey(STUDENT_ID, 'student', {
        publicKey: key.compressed,
        signature: key.sign(challenge),
        challenge,
        mac,
      }),
    ).rejects.toThrow('không thuộc tài khoản');
  });

  it('từ chối địa chỉ đã được tài khoản khác đăng ký', async () => {
    const { service, users } = setup();
    users.findOne.mockResolvedValueOnce({ id: 'nguoi-khac' } as never);
    const key = studentKey();
    const { challenge, mac } = service.recipientKeyChallenge(STUDENT_ID);
    await expect(
      service.registerRecipientKey(STUDENT_ID, 'student', {
        publicKey: key.compressed,
        signature: key.sign(challenge),
        challenge,
        mac,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('đề xuất số hiệu kế tiếp theo năm', async () => {
    const { service, repo } = setup();
    repo.query.mockResolvedValueOnce([
      { diplomaNumber: 'KMA-2026-0004' },
    ] as never);
    await expect(service.nextDiplomaNumber(2026)).resolves.toEqual({
      diplomaNumber: 'KMA-2026-0005',
    });
    await expect(service.nextDiplomaNumber(2027)).resolves.toEqual({
      diplomaNumber: 'KMA-2027-0001',
    });
  });
});
