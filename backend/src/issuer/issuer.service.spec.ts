import { Repository } from 'typeorm';
import { IssuedCertificate } from '../issuance/issuance.entity';
import { IssuerService } from './issuer.service';

function chainIndex(entries: () => Promise<any[]> = async () => []) {
  return { entries: jest.fn(entries) } as any;
}

describe('IssuerService', () => {
  const originalBase = process.env.PUBLIC_BASE_URL;
  const originalAddress = process.env.ISSUING_ADDRESS;

  beforeEach(() => {
    process.env.PUBLIC_BASE_URL = 'https://issuer.example';
    process.env.ISSUING_ADDRESS = 'mTestPublicAddress';
  });

  afterAll(() => {
    process.env.PUBLIC_BASE_URL = originalBase;
    process.env.ISSUING_ADDRESS = originalAddress;
  });

  it('trả hồ sơ issuer bằng URL ổn định', () => {
    const repo = {
      find: jest.fn(),
    } as unknown as Repository<IssuedCertificate>;
    const profile = new IssuerService(repo, chainIndex()).profile();
    expect(profile.id).toBe(
      'https://issuer.example/api/blockcerts/issuers/kma/profile.json',
    );
    expect(profile.publicKey[0].id).toContain('mTestPublicAddress');
    expect(profile.revocationList).toContain('revocation-list.json');
  });

  it('trả danh sách thu hồi từ DB', async () => {
    const repo = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'row-1',
          certUid: 'cert-1',
          revokeReason: 'Sai thông tin',
          revokedAt: new Date('2026-09-12T00:00:00Z'),
          revocationTxid: 'tx-1',
        },
      ]),
    } as unknown as Repository<IssuedCertificate>;
    const list = await new IssuerService(repo, chainIndex()).revocationList();
    expect(list.revokedAssertions).toHaveLength(1);
    expect(list.revokedAssertions[0]).toMatchObject({
      id: 'urn:uuid:cert-1',
      revocationReason: 'Chứng thư đã bị thu hồi',
      revocationTxid: 'tx-1',
    });
  });

  it('bổ sung văn bằng có dấu REVOKE trên chuỗi nhưng CSDL không còn ghi nhận', async () => {
    const repo = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'row-1',
          certUid: 'AAAAAAAA-0000-4000-8000-000000000001',
          revokedAt: new Date('2026-09-12T00:00:00Z'),
          revocationTxid: null,
        },
      ]),
    } as unknown as Repository<IssuedCertificate>;
    const chain = chainIndex(async () => [
      { certUid: 'aaaaaaaa-0000-4000-8000-000000000001', txid: 'tx-db', height: 10, blockhash: 'h10' },
      { certUid: 'bbbbbbbb-0000-4000-8000-000000000002', txid: 'tx-chain', height: 12, blockhash: 'h12', time: 1795000000 },
    ]);
    const list = await new IssuerService(repo, chain).revocationList();
    expect(list.revokedAssertions).toEqual([
      {
        id: 'urn:uuid:AAAAAAAA-0000-4000-8000-000000000001',
        revocationReason: 'Chứng thư đã bị thu hồi',
        revokedAt: '2026-09-12T00:00:00.000Z',
        revocationTxid: 'tx-db',
      },
      {
        id: 'urn:uuid:bbbbbbbb-0000-4000-8000-000000000002',
        revocationReason: 'Chứng thư đã bị thu hồi',
        revokedAt: new Date(1795000000 * 1000).toISOString(),
        revocationTxid: 'tx-chain',
      },
    ]);
  });

  it('không công bố danh sách thiếu khi không đọc được sổ cái', async () => {
    const repo = { find: jest.fn().mockResolvedValue([]) } as unknown as Repository<IssuedCertificate>;
    const chain = chainIndex(async () => {
      throw new Error('RPC timeout');
    });
    await expect(new IssuerService(repo, chain).revocationList()).rejects.toThrow('sổ cái');
  });
});
