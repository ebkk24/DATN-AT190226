/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
jest.mock('@nestjs/bullmq', () => ({
  Processor: () => () => undefined,
  WorkerHost: class {},
}));
jest.mock('jsonld-signatures-merkleproof2019', () => ({
  LDMerkleProof2019: { decodeMerkleProof2019: jest.fn() },
}));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { IssuanceProcessor } from './issuance.processor';

const checkpoint = {
  version: 1,
  anchorTxid: 'a'.repeat(64),
  merkleRoot: 'b'.repeat(64),
  rawTransaction: '00',
};
const anchoredTransaction = {
  txid: checkpoint.anchorTxid,
  confirmations: 1,
  vout: [{ scriptPubKey: { hex: `6a20${checkpoint.merkleRoot}` } }],
};

function setup(lockResult = true) {
  const query = jest
    .fn()
    .mockResolvedValueOnce([{ locked: lockResult }])
    .mockResolvedValueOnce([]);
  const runner = { connect: jest.fn(), query, release: jest.fn() };
  const dataSource = { createQueryRunner: jest.fn(() => runner) };
  const processor = new IssuanceProcessor(
    {} as never,
    {} as never,
    dataSource as never,
    {} as never,
  );
  return { processor: processor as any, runner };
}

describe('IssuanceProcessor idempotency', () => {
  it('duplicate Worker không vào processBatch khi advisory lock đang bị giữ', async () => {
    const { processor, runner } = setup(false);
    const processBatch = jest.spyOn(processor, 'processBatch');
    await expect(
      processor.process({ data: { ids: ['id-1'], batchId: 'batch-1' } }),
    ).resolves.toEqual({
      batchId: 'batch-1',
      status: 'locked_by_another_worker',
    });
    expect(processBatch).not.toHaveBeenCalled();
    expect(runner.release).toHaveBeenCalled();
  });

  it('khi txid đã thấy trên chain thì không gọi sendrawtransaction', async () => {
    const { processor } = setup();
    const transactionInfo = jest
      .spyOn(processor, 'transactionInfo')
      .mockResolvedValue(anchoredTransaction);
    const rpc = jest.spyOn(processor, 'bitcoinRpc');
    await expect(processor.ensureExactTransaction(checkpoint)).resolves.toEqual(
      expect.objectContaining({ txid: checkpoint.anchorTxid }),
    );
    expect(transactionInfo).toHaveBeenCalledTimes(1);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('RPC mơ hồ chỉ rebroadcast raw transaction cũ rồi reconcile đúng txid', async () => {
    const { processor } = setup();
    jest
      .spyOn(processor, 'transactionInfo')
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ ...anchoredTransaction, confirmations: 0 });
    const rpc = jest
      .spyOn(processor, 'bitcoinRpc')
      .mockRejectedValueOnce(new Error('timeout'));
    await expect(processor.ensureExactTransaction(checkpoint)).resolves.toEqual(
      expect.objectContaining({ txid: checkpoint.anchorTxid }),
    );
    expect(rpc).toHaveBeenCalledWith('sendrawtransaction', [
      checkpoint.rawTransaction,
    ]);
  });

  it('từ chối checkpoint khác anchorTxid đã lưu', async () => {
    const { processor } = setup();
    processor.batches = {
      findOneByOrFail: jest
        .fn()
        .mockResolvedValue({ anchorTxid: 'c'.repeat(64) }),
      update: jest.fn(),
    };
    await expect(
      processor.persistCheckpoint('batch-1', checkpoint, 'anchor_prepared'),
    ).rejects.toThrow('xung đột');
    expect(processor.batches.update).not.toHaveBeenCalled();
  });
  it('từ chối transaction tồn tại nhưng OP_RETURN không khớp checkpoint', async () => {
    const { processor } = setup();
    jest.spyOn(processor, 'transactionInfo').mockResolvedValue({
      ...anchoredTransaction,
      vout: [{ scriptPubKey: { hex: `6a20${'c'.repeat(64)}` } }],
    });
    await expect(processor.ensureExactTransaction(checkpoint)).rejects.toThrow(
      'OP_RETURN không khớp',
    );
  });

  it('hồ sơ thiếu pubkey đưa lô về failed và ghi lastError thay vì để treo ở queued', async () => {
    const { processor } = setup();
    processor.batches = {
      findOneByOrFail: jest
        .fn()
        .mockResolvedValue({ certificateIds: ['id-1'], status: 'queued' }),
      update: jest.fn(),
    };
    processor.repo = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'id-1',
          issuanceBatchId: 'batch-1',
          status: 'queued',
          pubkey: null,
        },
      ]),
      save: jest.fn(),
    };
    await expect(processor.processBatch(['id-1'], 'batch-1')).rejects.toThrow(
      'thiếu địa chỉ nhận',
    );
    expect(processor.batches.update).toHaveBeenCalledWith('batch-1', {
      status: 'failed',
      lastError: 'Có hồ sơ thiếu địa chỉ nhận (pubkey)',
    });
    expect(processor.repo.save).not.toHaveBeenCalled();
  });

  it('lỗi khi chuẩn bị thư mục làm việc đưa lô và hồ sơ về failed', async () => {
    const { processor } = setup();
    const rows = [
      {
        id: 'id-1',
        issuanceBatchId: 'batch-1',
        status: 'queued',
        pubkey: 'mxyz',
      },
    ];
    processor.batches = {
      findOneByOrFail: jest
        .fn()
        .mockResolvedValue({ certificateIds: ['id-1'], status: 'queued' }),
      update: jest.fn(),
    };
    processor.repo = {
      find: jest.fn().mockResolvedValue(rows),
      save: jest.fn(),
    };
    // Gốc dự án là một tệp thường nên mkdirSync báo ENOTDIR ngay ở bước chuẩn bị.
    const notADirectory = path.join(os.tmpdir(), `datn-not-dir-${process.pid}`);
    fs.writeFileSync(notADirectory, '');
    jest.spyOn(processor, 'projectRoot').mockReturnValue(notADirectory);
    await expect(processor.processBatch(['id-1'], 'batch-1')).rejects.toThrow();
    expect(processor.batches.update).toHaveBeenLastCalledWith(
      'batch-1',
      expect.objectContaining({ status: 'failed' }),
    );
    expect(rows[0].status).toBe('failed');
    fs.rmSync(notADirectory, { force: true });
  });
});
