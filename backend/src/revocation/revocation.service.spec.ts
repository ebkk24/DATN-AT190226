import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { RevocationService } from './revocation.service';
import { buildRevocationTree } from './revocation-merkle';

const TXID = 'a'.repeat(64);
const CERT_UID = 'cert-1';
const revokePayload = Buffer.from(`REVOKE:${CERT_UID}`, 'utf8');
const revokeScript = `6a${revokePayload.length.toString(16).padStart(2, '0')}${revokePayload.toString('hex')}`;

function rpcResponse(result: unknown = null, error: unknown = null) {
  return Promise.resolve({
    ok: true,
    json: async () => ({ result, error }),
  } as Response);
}

function makeHarness(rowOverrides: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'revocation-test-'));
  mkdirSync(join(root, 'storage/credentials'), { recursive: true });
  writeFileSync(
    join(root, 'storage/credentials/pk_issuer.txt'),
    'fake-test-wif\n',
  );
  process.env.DATN_ROOT = root;
  process.env.BITCOIN_RPC_USER = 'test';
  process.env.BITCOIN_RPC_PASSWORD = 'test';
  process.env.ISSUING_ADDRESS = 'mnTestAddress';
  process.env.BITCOIN_WALLET = 'cert_issuer_watch';

  const row: any = {
    id: '10000000-0000-4000-8000-000000000001',
    certUid: CERT_UID,
    status: 'revocation_requested',
    revocationRequestedBy: 'maker1',
    revocationAttemptCount: 0,
    ...rowOverrides,
  };
  const events: string[] = [];
  const manager = {
    findOne: jest.fn(async () => row),
    save: jest.fn(async (value: any) => {
      events.push(
        `save:${value.status}:${value.revocationIntentTxid || 'none'}`,
      );
      return value;
    }),
  };
  const queryRunner = {
    manager,
    connect: jest.fn(),
    query: jest.fn(),
    release: jest.fn(),
  };
  const repo = { find: jest.fn(), findOne: jest.fn() };
  const dataSource = { createQueryRunner: jest.fn(() => queryRunner) };
  const audit = { log: jest.fn() };
  const service = new RevocationService(
    repo as any,
    dataSource as any,
    audit as any,
  );
  return { root, row, events, manager, queryRunner, repo, audit, service };
}

describe('RevocationService checkpoint/idempotency', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete (global as any).fetch;
  });

  it('lưu raw transaction và txid dự kiến trước khi broadcast', async () => {
    const h = makeHarness();
    const methods: string[] = [];
    (global as any).fetch = jest.fn(async (_url: string, options: any) => {
      const { method } = JSON.parse(options.body);
      methods.push(method);
      if (method === 'listunspent')
        return rpcResponse([
          {
            txid: 'b'.repeat(64),
            vout: 0,
            address: 'mnTestAddress',
            amount: 1,
          },
        ]);
      if (method === 'createrawtransaction') return rpcResponse('unsigned');
      if (method === 'signrawtransactionwithkey')
        return rpcResponse({ hex: 'signed', complete: true });
      if (method === 'decoderawtransaction')
        return rpcResponse({
          txid: TXID,
          vout: [
            { scriptPubKey: { hex: '76a91400', address: 'mnTestAddress' } },
          ],
        });
      if (
        method === 'getrawtransaction' &&
        methods.filter((x) => x === method).length === 1
      )
        return rpcResponse(null, { code: -5, message: 'not found' });
      if (method === 'sendrawtransaction') {
        h.events.push('broadcast');
        return rpcResponse(TXID);
      }
      if (method === 'getrawtransaction') {
        const count = methods.filter((x) => x === method).length;
        return rpcResponse({
          txid: TXID,
          confirmations: count >= 3 ? 1 : 0,
          vout: [{ scriptPubKey: { hex: revokeScript } }],
        });
      }
      if (method === 'generatetoaddress') return rpcResponse(['block']);
      throw new Error(`RPC không được mock: ${method}`);
    });

    const result = await h.service.revoke(
      h.row.id,
      'Sai thông tin',
      'checker1',
    );
    expect(result.status).toBe('revoked');
    expect(h.row.revocationRawTransaction).toBe('signed');
    expect(h.row.revocationIntentTxid).toBe(TXID);
    const checkpointIndex = h.events.findIndex((x) =>
      x.includes(`revocation_pending:${TXID}`),
    );
    expect(checkpointIndex).toBeGreaterThanOrEqual(0);
    expect(checkpointIndex).toBeLessThan(h.events.indexOf('broadcast'));
    expect(h.audit.log).toHaveBeenCalledTimes(1);
    rmSync(h.root, { recursive: true, force: true });
  });

  it('sau crash dùng lại checkpoint và không ký/broadcast giao dịch mới nếu txid đã trên chain', async () => {
    const h = makeHarness({
      status: 'revocation_reconciliation_required',
      revocationRawTransaction: 'same-signed-raw',
      revocationIntentTxid: TXID,
      revokeReason: 'Lý do cũ',
      revokedBy: 'checker1',
    });
    const methods: string[] = [];
    (global as any).fetch = jest.fn(async (_url: string, options: any) => {
      const { method } = JSON.parse(options.body);
      methods.push(method);
      if (method === 'getrawtransaction')
        return rpcResponse({
          txid: TXID,
          confirmations: 1,
          vout: [{ scriptPubKey: { hex: revokeScript } }],
        });
      throw new Error(`Không được tạo RPC mới khi reconcile: ${method}`);
    });

    const result = await h.service.revoke(h.row.id, 'Lý do retry', 'checker2');
    expect(result.status).toBe('revoked');
    expect(methods).toEqual(['getrawtransaction']);
    expect(h.row.revocationRawTransaction).toBe('same-signed-raw');
    expect(h.row.revokeReason).toBe('Lý do cũ');
    rmSync(h.root, { recursive: true, force: true });
  });

  it.each(['pending_approval', 'rejected', 'queued', 'failed'])(
    'không thay đổi trạng thái %s khi yêu cầu thu hồi bị từ chối',
    async (status) => {
      const h = makeHarness({ status });
      (global as any).fetch = jest.fn();

      await expect(
        h.service.revoke(h.row.id, 'Không hợp lệ', 'checker1'),
      ).rejects.toThrow('Chi thu hoi duoc chung thu da phat hanh');

      expect(h.row.status).toBe(status);
      expect(h.row.revocationError).toBeUndefined();
      expect(h.manager.save).not.toHaveBeenCalled();
      expect((global as any).fetch).not.toHaveBeenCalled();
      rmSync(h.root, { recursive: true, force: true });
    },
  );

  it('từ chối duyệt khi chưa có đề nghị thu hồi của Maker', async () => {
    const h = makeHarness({ status: 'issued', revocationRequestedBy: null });
    (global as any).fetch = jest.fn();
    await expect(h.service.revoke(h.row.id, 'x', 'checker1')).rejects.toThrow(
      'Cần có đề nghị thu hồi',
    );
    expect(h.manager.save).not.toHaveBeenCalled();
    expect((global as any).fetch).not.toHaveBeenCalled();
    rmSync(h.root, { recursive: true, force: true });
  });

  it('người đề nghị không được tự duyệt thu hồi', async () => {
    const h = makeHarness({ revocationRequestedBy: 'checker1' });
    (global as any).fetch = jest.fn();
    await expect(h.service.revoke(h.row.id, 'x', 'checker1')).rejects.toThrow(
      'không được tự duyệt',
    );
    expect(h.row.status).toBe('revocation_requested');
    expect((global as any).fetch).not.toHaveBeenCalled();
    rmSync(h.root, { recursive: true, force: true });
  });

  it('trả kết quả cũ khi chứng thư đã thu hồi, không gọi Bitcoin RPC', async () => {
    const h = makeHarness({ status: 'revoked', revocationTxid: TXID });
    (global as any).fetch = jest.fn();
    const result = await h.service.revoke(h.row.id, 'retry', 'checker2');
    expect(result.revocationTxid).toBe(TXID);
    expect((global as any).fetch).not.toHaveBeenCalled();
    rmSync(h.root, { recursive: true, force: true });
  });
});

function makeBatchHarness(rowsInput: Array<Record<string, unknown>>) {
  const root = mkdtempSync(join(tmpdir(), 'revocation-batch-test-'));
  mkdirSync(join(root, 'storage/credentials'), { recursive: true });
  writeFileSync(
    join(root, 'storage/credentials/pk_issuer.txt'),
    'fake-test-wif\n',
  );
  process.env.DATN_ROOT = root;
  process.env.BITCOIN_RPC_USER = 'test';
  process.env.BITCOIN_RPC_PASSWORD = 'test';
  process.env.ISSUING_ADDRESS = 'mnTestAddress';
  process.env.BITCOIN_WALLET = 'cert_issuer_watch';

  const rows = rowsInput.map((r, i) => ({
    id: `20000000-0000-4000-8000-00000000000${i + 1}`,
    certUid: `30000000-0000-4000-8000-00000000000${i + 1}`,
    diplomaNumber: `KMA-2026-000${i + 1}`,
    status: 'revocation_requested',
    revocationRequestedBy: 'maker1',
    revocationAttemptCount: 0,
    ...r,
  })) as any[];

  const batches: any[] = [];
  const events: string[] = [];

  const manager = {
    create: jest.fn((_entity: any, data: any) => ({ id: 'batch-1', ...data })),
    findOne: jest.fn(async (_entity: any, opts: any) => {
      if (opts?.where?.id === 'batch-1') return batches[0] || null;
      return rows.find((r) => r.id === opts?.where?.id) || null;
    }),
    find: jest.fn(async () => rows),
    save: jest.fn(async (value: any) => {
      if (Array.isArray(value)) {
        events.push(`save-certs:${value[0]?.status}`);
      } else if (value?.merkleRoot) {
        if (!batches.includes(value)) batches.push(value);
        events.push(`save-batch:${value.status}:${value.txid}`);
      } else {
        events.push(`save:${value?.status}`);
      }
      return value;
    }),
    createQueryBuilder: jest.fn(() => ({
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getMany: jest.fn(async () => rows),
    })),
  };

  let txActive = false;
  const queryRunner = {
    manager,
    get isTransactionActive() {
      return txActive;
    },
    connect: jest.fn(),
    startTransaction: jest.fn(async () => {
      txActive = true;
    }),
    commitTransaction: jest.fn(async () => {
      txActive = false;
      events.push('commit');
    }),
    rollbackTransaction: jest.fn(async () => {
      txActive = false;
    }),
    query: jest.fn(),
    release: jest.fn(),
  };

  const repo = {
    find: jest.fn(async () => []),
    findOne: jest.fn(),
  };
  const batchRepo = {
    find: jest.fn(async () => batches),
    findOne: jest.fn(async () => batches[0] || null),
  };
  const dataSource = { createQueryRunner: jest.fn(() => queryRunner) };
  const audit = { log: jest.fn() };
  const service = new RevocationService(
    repo as any,
    dataSource as any,
    audit as any,
    batchRepo as any,
  );
  return {
    root,
    rows,
    batches,
    events,
    manager,
    queryRunner,
    repo,
    batchRepo,
    audit,
    service,
  };
}

describe('RevocationService batch (RVKB)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete (global as any).fetch;
  });

  it('lô hợp lệ 3 văn bằng -> 1 giao dịch RVKB, lưu raw tx/txid và commit trước sendrawtransaction', async () => {
    const h = makeBatchHarness([{}, {}, {}]);
    const tree = buildRevocationTree(h.rows.map((r) => r.certUid));
    const batchPayload = Buffer.from(`RVKB:${tree.root}`, 'utf8');
    const batchScript = `6a${batchPayload.length.toString(16).padStart(2, '0')}${batchPayload.toString('hex')}`;

    (global as any).fetch = jest.fn(async (_url: string, options: any) => {
      const { method } = JSON.parse(options.body);
      if (method === 'listunspent') {
        return rpcResponse([
          {
            txid: 'b'.repeat(64),
            vout: 0,
            address: 'mnTestAddress',
            amount: 1,
          },
        ]);
      }
      if (method === 'createrawtransaction')
        return rpcResponse('unsigned-batch');
      if (method === 'signrawtransactionwithkey')
        return rpcResponse({ hex: 'signed-batch', complete: true });
      if (method === 'decoderawtransaction') {
        return rpcResponse({
          txid: TXID,
          vout: [
            { scriptPubKey: { hex: '76a91400', address: 'mnTestAddress' } },
            { scriptPubKey: { hex: batchScript } },
          ],
        });
      }
      if (method === 'getrawtransaction')
        return rpcResponse(null, { code: -5, message: 'not found' });
      if (method === 'sendrawtransaction') {
        h.events.push('sendrawtransaction');
        return rpcResponse(TXID);
      }
      throw new Error(`Unexpected RPC: ${method}`);
    });

    const result: any = await h.service.revokeBatch(
      h.rows.map((r) => r.id),
      'Thu hồi theo lô',
      'checker1',
    );
    expect(result).toEqual({
      batchId: 'batch-1',
      merkleRoot: tree.root,
      txid: TXID,
      count: 3,
      status: 'broadcast',
    });

    const commitIdx = h.events.indexOf('commit');
    const sendIdx = h.events.indexOf('sendrawtransaction');
    const savePreparedIdx = h.events.indexOf(`save-batch:prepared:${TXID}`);
    expect(savePreparedIdx).toBeGreaterThanOrEqual(0);
    expect(commitIdx).toBeGreaterThan(savePreparedIdx);
    expect(sendIdx).toBeGreaterThan(commitIdx);

    const manifestPath = join(
      h.root,
      'blockcerts',
      'issuer',
      'revocation-batches',
      `${tree.root}.json`,
    );
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    expect(manifest.certUids).toEqual(tree.certUids);

    rmSync(h.root, { recursive: true, force: true });
  });

  it('lô có 1 văn bằng sai trạng thái -> từ chối cả lô, không gọi sendrawtransaction', async () => {
    const h = makeBatchHarness([{}, { status: 'issued' }, {}]);
    (global as any).fetch = jest.fn();

    await expect(
      h.service.revokeBatch(
        h.rows.map((r) => r.id),
        'Lý do',
        'checker1',
      ),
    ).rejects.toThrow('KMA-2026-0002');
    expect((global as any).fetch).not.toHaveBeenCalled();
    expect(h.batches).toHaveLength(0);
    rmSync(h.root, { recursive: true, force: true });
  });

  it('người duyệt trùng người đề nghị ở 1 văn bằng -> từ chối cả lô', async () => {
    const h = makeBatchHarness([{}, { revocationRequestedBy: 'checker1' }, {}]);
    (global as any).fetch = jest.fn();

    await expect(
      h.service.revokeBatch(
        h.rows.map((r) => r.id),
        'Lý do',
        'checker1',
      ),
    ).rejects.toThrow('không được tự duyệt thu hồi');
    expect((global as any).fetch).not.toHaveBeenCalled();
    rmSync(h.root, { recursive: true, force: true });
  });

  it('lỗi gửi -> reconciliation_required, lần reconcile gửi lại đúng raw cũ và xác nhận cả lô', async () => {
    const h = makeBatchHarness([{}, {}, {}]);
    const tree = buildRevocationTree(h.rows.map((r) => r.certUid));
    const batchPayload = Buffer.from(`RVKB:${tree.root}`, 'utf8');
    const batchScript = `6a${batchPayload.length.toString(16).padStart(2, '0')}${batchPayload.toString('hex')}`;

    let sendAttempts = 0;
    const sentRaws: string[] = [];
    let confirmed = false;

    (global as any).fetch = jest.fn(async (_url: string, options: any) => {
      const { method, params } = JSON.parse(options.body);
      if (method === 'listunspent') {
        return rpcResponse([
          {
            txid: 'b'.repeat(64),
            vout: 0,
            address: 'mnTestAddress',
            amount: 1,
          },
        ]);
      }
      if (method === 'createrawtransaction')
        return rpcResponse('unsigned-batch');
      if (method === 'signrawtransactionwithkey')
        return rpcResponse({ hex: 'exact-signed-raw', complete: true });
      if (method === 'decoderawtransaction') {
        return rpcResponse({
          txid: TXID,
          vout: [
            { scriptPubKey: { hex: '76a91400', address: 'mnTestAddress' } },
            { scriptPubKey: { hex: batchScript } },
          ],
        });
      }
      if (method === 'getrawtransaction') {
        if (!confirmed)
          return rpcResponse(null, { code: -5, message: 'not found' });
        return rpcResponse({
          txid: TXID,
          confirmations: 1,
          vout: [{ scriptPubKey: { hex: batchScript } }],
        });
      }
      if (method === 'sendrawtransaction') {
        sendAttempts++;
        sentRaws.push(params[0]);
        if (sendAttempts === 1) throw new Error('Network timeout');
        confirmed = true;
        return rpcResponse(TXID);
      }
      throw new Error(`Unexpected RPC: ${method}`);
    });

    const res: any = await h.service.revokeBatch(
      h.rows.map((r) => r.id),
      'Thu hồi lô',
      'checker1',
    );
    // Gửi lần đầu lỗi; bước đối soát ngay sau đó gửi lại đúng raw cũ và xác nhận.
    expect(res.status).toBe('confirmed');

    await h.service.reconcilePending();
    expect(sentRaws).toEqual(['exact-signed-raw', 'exact-signed-raw']);
    expect(h.batches[0].status).toBe('confirmed');
    for (const row of h.rows) {
      expect(row.status).toBe('revoked');
      expect(row.revocationTxid).toBe(TXID);
    }
    expect(h.audit.log).toHaveBeenCalledTimes(3);
    rmSync(h.root, { recursive: true, force: true });
  });

  it('lô 1 phần tử -> dùng luồng cũ REVOKE:<certUid>', async () => {
    const h = makeBatchHarness([{}]);
    const singlePayload = Buffer.from(`REVOKE:${h.rows[0].certUid}`, 'utf8');
    const singleScript = `6a${singlePayload.length.toString(16).padStart(2, '0')}${singlePayload.toString('hex')}`;
    let getRawCalls = 0;

    (global as any).fetch = jest.fn(async (_url: string, options: any) => {
      const { method } = JSON.parse(options.body);
      if (method === 'listunspent') {
        return rpcResponse([
          {
            txid: 'b'.repeat(64),
            vout: 0,
            address: 'mnTestAddress',
            amount: 1,
          },
        ]);
      }
      if (method === 'createrawtransaction')
        return rpcResponse('unsigned-single');
      if (method === 'signrawtransactionwithkey')
        return rpcResponse({ hex: 'signed-single', complete: true });
      if (method === 'decoderawtransaction') {
        return rpcResponse({
          txid: TXID,
          vout: [
            { scriptPubKey: { hex: '76a91400', address: 'mnTestAddress' } },
          ],
        });
      }
      if (method === 'getrawtransaction') {
        getRawCalls++;
        if (getRawCalls === 1)
          return rpcResponse(null, { code: -5, message: 'not found' });
        return rpcResponse({
          txid: TXID,
          confirmations: 1,
          vout: [{ scriptPubKey: { hex: singleScript } }],
        });
      }
      if (method === 'sendrawtransaction') return rpcResponse(TXID);
      throw new Error(`Unexpected RPC: ${method}`);
    });

    const res: any = await h.service.revokeBatch(
      [h.rows[0].id],
      'Lý do',
      'checker1',
    );
    expect(res).toEqual({
      id: h.rows[0].id,
      certUid: h.rows[0].certUid,
      status: 'revoked',
      revocationTxid: TXID,
    });
    expect(h.batches).toHaveLength(0);
    rmSync(h.root, { recursive: true, force: true });
  });
});
