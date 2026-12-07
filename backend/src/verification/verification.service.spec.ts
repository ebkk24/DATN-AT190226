import { execFile } from 'child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import { VerificationService } from './verification.service';

jest.mock('child_process', () => ({ execFile: jest.fn() }));

const REVOCATION_LIST = {
  type: 'RevocationList',
  revokedAssertions: [{ id: 'urn:uuid:00000000-0000-4000-8000-000000000001' }],
};

function makeService(
  revocationResult: Record<string, any> = { revoked: false },
  chainLookup: () => Promise<any> = async () => null,
  revocationList: () => Promise<any> = async () => REVOCATION_LIST,
) {
  const logRepo = {
    save: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const revocation = {
    isRevoked: jest.fn().mockResolvedValue(revocationResult),
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const chain = { lookup: jest.fn(chainLookup) };
  const issuer = { revocationList: jest.fn(revocationList) };
  return {
    service: new VerificationService(
      logRepo as any,
      revocation as any,
      audit as any,
      chain as any,
      issuer as any,
    ),
    logRepo,
    revocation,
    chain,
    issuer,
  };
}

const certificate = {
  id: 'urn:uuid:00000000-0000-4000-8000-000000000001',
  credentialSubject: {
    id: 'ecdsa-koblitz-pubkey:mmtMJVNrauBfzn8sr8E6DXEeLVp6WVg1kT',
    name: 'Nguyễn Văn Riêng',
    email: 'private@example.test',
    dateOfBirth: '2000-01-01',
  },
};

describe('VerificationService semantic validation', () => {
  it('từ chối credentialSubject.id là địa chỉ Bitcoin trần', async () => {
    const { service, logRepo } = makeService();
    const result = await service.verify({
      certificate: {
        ...certificate,
        credentialSubject: { id: 'mmtMJVNrauBfzn8sr8E6DXEeLVp6WVg1kT' },
      },
    } as any);
    expect(result.status).toBe('INVALID');
    expect(result.certificateVerification.error).toContain('URI khóa P2PKH');
    expect(logRepo.save).toHaveBeenCalled();
  });

  it('không kết luận VALID khi trạng thái thu hồi đang chờ đối soát', async () => {
    const { service } = makeService({ revoked: false, pending: true });
    const result = await (service as any).applyRevocationState(certificate, {
      status: 'VALID',
    });
    expect(result).toMatchObject({
      status: 'INDETERMINATE',
      revocationPending: true,
    });
  });

  it('ưu tiên REVOKED khi có bằng chứng thu hồi trong PostgreSQL', async () => {
    const { service } = makeService({ revoked: true, txid: 'tx-revoke-1' });
    const result = await (service as any).applyRevocationState(certificate, {
      status: 'VALID',
    });
    expect(result).toMatchObject({
      status: 'REVOKED',
      revoked: true,
      revocationTxid: 'tx-revoke-1',
    });
  });

  it('trả REVOKED từ dấu trên chuỗi khi CSDL không còn bản ghi thu hồi', async () => {
    const { service, chain } = makeService({ revoked: false }, async () => ({
      txid: 'tx-chain-1',
      height: 249,
      blockhash: 'h249',
    }));
    const result = await (service as any).applyRevocationState(certificate, {
      status: 'VALID',
    });
    expect(chain.lookup).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001');
    expect(result).toMatchObject({
      status: 'REVOKED',
      revocationTxid: 'tx-chain-1',
      revocationSource: 'chain',
    });
  });

  it('không kết luận VALID khi không đọc được dấu thu hồi trên chuỗi', async () => {
    const { service } = makeService({ revoked: false }, async () => {
      throw new Error('RPC timeout');
    });
    const result = await (service as any).applyRevocationState(certificate, {
      status: 'VALID',
    });
    expect(result.status).toBe('INDETERMINATE');
  });

  it('giữ VALID khi cả CSDL và sổ cái đều không có dấu thu hồi', async () => {
    const { service } = makeService();
    const result = await (service as any).applyRevocationState(certificate, {
      status: 'VALID',
    });
    expect(result.status).toBe('VALID');
  });

  it('không ghi PII của credentialSubject vào verification_logs', async () => {
    const { service, logRepo } = makeService();
    await (service as any).finish(
      { certificate },
      {
        status: 'VALID',
        certificateVerification: { status: 'VALID', subject: certificate.credentialSubject },
        anchorVerification: { status: 'VALID', txid: 'tx-1' },
      },
      (service as any).businessData(certificate),
    );
    const saved = logRepo.save.mock.calls[0][0];
    expect(JSON.stringify(saved)).not.toContain('Nguyễn Văn Riêng');
    expect(JSON.stringify(saved)).not.toContain('private@example.test');
    expect(JSON.stringify(saved)).not.toContain('2000-01-01');
    expect(saved.raw).toMatchObject({ status: 'VALID' });
  });

  it('ghi nhận nguồn khi bộ xác minh đã thấy chứng thư trong danh sách thu hồi', async () => {
    const { service } = makeService({ revoked: true, txid: 'tx-revoke-1' });
    const result = await (service as any).applyRevocationState(certificate, {
      status: 'REVOKED',
      certificateVerification: { status: 'REVOKED' },
    });
    expect(result).toMatchObject({
      status: 'REVOKED',
      revocationSource: 'database',
      revocationTxid: 'tx-revoke-1',
      certificateVerification: { status: 'REVOKED' },
    });
  });

  it('giữ REVOKED theo danh sách thu hồi kể cả khi không đọc được sổ cái', async () => {
    const { service } = makeService({ revoked: false }, async () => {
      throw new Error('RPC timeout');
    });
    const result = await (service as any).applyRevocationState(certificate, { status: 'REVOKED' });
    expect(result).toMatchObject({ status: 'REVOKED', revocationSource: 'revocation-list' });
  });
});

describe('VerificationService revocation list snapshot', () => {
  const originalRoot = process.env.DATN_ROOT;
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'verify-spec-'));
    mkdirSync(path.join(root, 'blockcerts', 'issuer'), { recursive: true });
    writeFileSync(path.join(root, 'blockcerts', 'issuer', 'revocation-list.json'), '{}');
    process.env.DATN_ROOT = root;
    (execFile as unknown as jest.Mock).mockReset();
  });

  afterEach(() => {
    process.env.DATN_ROOT = originalRoot;
    rmSync(root, { recursive: true, force: true });
  });

  it('đưa danh sách thu hồi đang công bố vào verifier container', async () => {
    let mounted = '';
    (execFile as unknown as jest.Mock).mockImplementation((_cmd, args: string[], _opts, callback) => {
      const mount = args.find((arg) => arg.endsWith(':/workspace/blockcerts/issuer/revocation-list.json:ro'));
      mounted = mount ? readFileSync(mount.split(':')[0], 'utf8') : '';
      callback(null, { stdout: JSON.stringify({ status: 'VALID' }), stderr: '' });
    });
    const { service, issuer } = makeService();
    await service.verify({ certificate } as any);
    expect(issuer.revocationList).toHaveBeenCalled();
    expect(JSON.parse(mounted)).toEqual(REVOCATION_LIST);
    const local = readFileSync(path.join(root, 'blockcerts', 'issuer', 'revocation-list.json'), 'utf8');
    expect(JSON.parse(local)).toEqual(REVOCATION_LIST);
  });

  it('không chạy bộ xác minh khi không dựng được danh sách thu hồi', async () => {
    const { service } = makeService({ revoked: false }, async () => null, async () => {
      throw new Error('RPC timeout');
    });
    const result = await service.verify({ certificate } as any);
    expect(result.status).toBe('INDETERMINATE');
    expect(execFile).not.toHaveBeenCalled();
  });
});
