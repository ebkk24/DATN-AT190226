import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { AuditService } from '../audit/audit.service';
import { IssuedCertificate } from '../issuance/issuance.entity';
import { RevocationBatch } from './revocation-batch.entity';
import { buildRevocationTree, MerkleProofStep } from './revocation-merkle';

const REVOCATION_FEE_BTC = 0.0002;

type RpcEnvelope<T> = { result?: T; error?: { code: number; message: string } };
type Utxo = { txid: string; vout: number; address: string; amount: number };
type DecodedTransaction = {
  txid: string;
  confirmations?: number;
  vout?: Array<{ scriptPubKey?: { hex?: string } }>;
};

class BitcoinRpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

@Injectable()
export class RevocationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RevocationService.name);
  private reconcileTimer?: NodeJS.Timeout;
  private reconcileRunning = false;

  constructor(
    @InjectRepository(IssuedCertificate)
    private readonly repo: Repository<IssuedCertificate>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    @Optional()
    @InjectRepository(RevocationBatch)
    private readonly batchRepo?: Repository<RevocationBatch>,
  ) {}

  onModuleInit() {
    const intervalMs = Number(
      process.env.REVOCATION_RECONCILE_INTERVAL_MS || 10_000,
    );
    if (!Number.isFinite(intervalMs) || intervalMs < 1_000) return;
    this.reconcileTimer = setInterval(
      () => void this.reconcilePending(),
      intervalMs,
    );
    this.reconcileTimer.unref();
  }

  onModuleDestroy() {
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
  }

  private rpcUrl(wallet = true): string {
    const base = (
      process.env.BITCOIN_RPC_URL || 'http://127.0.0.1:18443'
    ).replace(/\/$/, '');
    if (!wallet) return base;
    const name = process.env.BITCOIN_WALLET || 'cert_issuer_watch';
    return `${base}/wallet/${encodeURIComponent(name)}`;
  }

  private async rpc<T>(
    method: string,
    params: unknown[] = [],
    wallet = true,
  ): Promise<T> {
    const user = process.env.BITCOIN_RPC_USER || 'datn_rpc';
    const password = process.env.BITCOIN_RPC_PASSWORD || '';
    const response = await fetch(this.rpcUrl(wallet), {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'datn-revocation',
        method,
        params,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const payload = (await response.json()) as RpcEnvelope<T>;
    if (!response.ok || payload.error) {
      throw new BitcoinRpcError(
        payload.error?.code ?? response.status,
        payload.error?.message || `Bitcoin RPC HTTP ${response.status}`,
      );
    }
    return payload.result as T;
  }

  private wif(): string {
    const root = process.env.DATN_ROOT || path.resolve(process.cwd(), '..');
    const value = fs
      .readFileSync(`${root}/storage/credentials/pk_issuer.txt`, 'utf8')
      .trim();
    if (!value) throw new Error('Tep WIF cua issuer dang rong');
    return value;
  }

  private opReturnPayload(text: string): {
    text: string;
    hex: string;
    scriptHex: string;
  } {
    const data = Buffer.from(text, 'utf8');
    if (data.length > 75)
      throw new Error('Du lieu thu hoi vuot gioi han OP_RETURN dang dung');
    const hex = data.toString('hex');
    const scriptHex = `6a${data.length.toString(16).padStart(2, '0')}${hex}`;
    return { text, hex, scriptHex };
  }

  private revocationPayload(certUid: string): {
    text: string;
    hex: string;
    scriptHex: string;
  } {
    return this.opReturnPayload(`REVOKE:${certUid}`);
  }

  private revocationBatchPayload(merkleRoot: string): {
    text: string;
    hex: string;
    scriptHex: string;
  } {
    return this.opReturnPayload(`RVKB:${merkleRoot}`);
  }

  /** Tạo và ký đúng một giao dịch; chưa broadcast ở bước này. */
  private async prepareTransactionForPayload(
    payload: { hex: string; scriptHex: string },
    assertOpReturn = false,
  ) {
    const utxos = await this.rpc<Utxo[]>('listunspent');
    const utxo = utxos.find(
      (item) => item.amount > REVOCATION_FEE_BTC && item.address,
    );
    if (!utxo) throw new Error('Khong co UTXO phu hop de ghi thu hoi');
    const change =
      Math.round((utxo.amount - REVOCATION_FEE_BTC) * 100_000_000) /
      100_000_000;
    const raw = await this.rpc<string>('createrawtransaction', [
      [{ txid: utxo.txid, vout: utxo.vout }],
      { [utxo.address]: change, data: payload.hex },
    ]);
    const signed = await this.rpc<{ hex: string; complete: boolean }>(
      'signrawtransactionwithkey',
      [raw, [this.wif()]],
    );
    if (!signed.complete) throw new Error('Ky giao dich thu hoi that bai');
    const decoded = await this.rpc<DecodedTransaction>(
      'decoderawtransaction',
      [signed.hex],
      false,
    );
    if (!decoded.txid)
      throw new Error('Khong tinh duoc txid giao dich thu hoi');
    if (assertOpReturn) {
      const matchingOutputs = (decoded.vout || []).filter(
        (output) =>
          output.scriptPubKey?.hex?.toLowerCase() === payload.scriptHex,
      );
      if (matchingOutputs.length !== 1) {
        throw new Error(
          'Giao dich thu hoi khong chua dung mot output OP_RETURN mong doi',
        );
      }
    }
    return {
      rawTransaction: signed.hex,
      txid: decoded.txid,
      changeAddress: utxo.address,
    };
  }

  private async prepareTransaction(certUid: string) {
    return this.prepareTransactionForPayload(this.revocationPayload(certUid));
  }

  private writeBatchManifest(merkleRoot: string, certUids: string[]) {
    const root = process.env.DATN_ROOT || path.resolve(process.cwd(), '..');
    const dir = path.join(root, 'blockcerts', 'issuer', 'revocation-batches');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, `${merkleRoot}.json`);
    const tmp = `${target}.tmp.${process.pid}.${Date.now()}`;
    const body = JSON.stringify(
      {
        merkleRoot,
        certUids,
        createdAt: new Date().toISOString(),
      },
      null,
      2,
    );
    fs.writeFileSync(tmp, `${body}\n`, 'utf8');
    fs.renameSync(tmp, target);
  }

  private async findTransaction(
    txid: string,
  ): Promise<DecodedTransaction | null> {
    try {
      return await this.rpc<DecodedTransaction>(
        'getrawtransaction',
        [txid, true],
        false,
      );
    } catch (error) {
      if (error instanceof BitcoinRpcError && error.code === -5) return null;
      throw error;
    }
  }

  private assertTransaction(
    transaction: DecodedTransaction,
    txid: string,
    certUid: string,
  ) {
    if (transaction.txid !== txid)
      throw new Error('Txid tren node khong trung checkpoint');
    const expectedScript = this.revocationPayload(certUid).scriptHex;
    const valid = transaction.vout?.some(
      (output) => output.scriptPubKey?.hex?.toLowerCase() === expectedScript,
    );
    if (!valid)
      throw new Error('Giao dich thu hoi khong chua OP_RETURN mong doi');
  }

  /** Chỉ phát lại raw transaction đã checkpoint; tuyệt đối không tạo giao dịch thay thế. */
  // Regtest không tự đào khối: giao dịch thu hồi theo lô cũng phải tự đào 1 khối như thu hồi lẻ,
  // nếu không lô chỉ được xác nhận khi có thao tác khác tình cờ đào khối.
  private async mineIfUnconfirmed(rawTransaction: string, txid: string) {
    const tx = await this.findTransaction(txid);
    if (!tx || (tx.confirmations || 0) >= 1) return tx;
    let miningAddress = process.env.ISSUING_ADDRESS;
    if (!miningAddress) {
      const decoded = await this.rpc<DecodedTransaction>(
        'decoderawtransaction',
        [rawTransaction],
        false,
      );
      const output = decoded.vout?.find(
        (item: any) => item.scriptPubKey?.address,
      ) as any;
      miningAddress = output?.scriptPubKey?.address;
    }
    if (!miningAddress)
      throw new Error('Khong xac dinh duoc dia chi dao regtest');
    await this.rpc('generatetoaddress', [1, miningAddress], false);
    return this.findTransaction(txid);
  }

  private async ensureBroadcast(
    rawTransaction: string,
    txid: string,
    certUid: string,
    miningAddress: string,
  ) {
    let transaction = await this.findTransaction(txid);
    if (!transaction) {
      try {
        const returnedTxid = await this.rpc<string>(
          'sendrawtransaction',
          [rawTransaction],
          false,
        );
        if (returnedTxid !== txid)
          throw new Error('Bitcoin Core tra txid khac checkpoint');
      } catch (error) {
        // Timeout có thể xảy ra sau khi node đã nhận giao dịch: luôn tra lại txid cố định.
        transaction = await this.findTransaction(txid);
        if (!transaction) throw error;
      }
      transaction = transaction || (await this.findTransaction(txid));
    }
    if (!transaction) throw new Error('Khong tim thay giao dich sau broadcast');
    this.assertTransaction(transaction, txid, certUid);
    if ((transaction.confirmations || 0) < 1) {
      await this.rpc('generatetoaddress', [1, miningAddress], false);
      transaction = await this.findTransaction(txid);
      if (!transaction || (transaction.confirmations || 0) < 1) {
        throw new Error('Giao dich thu hoi chua duoc xac nhan');
      }
      this.assertTransaction(transaction, txid, certUid);
    }
  }

  private response(row: IssuedCertificate) {
    return {
      id: row.id,
      certUid: row.certUid,
      status: row.status,
      revocationTxid: row.revocationTxid,
    };
  }

  /**
   * Khóa advisory toàn cục tuần tự hóa việc tiêu UTXO. Checkpoint raw/txid được lưu
   * trước broadcast, nên retry/crash recovery chỉ có thể dùng lại giao dịch cũ.
   */
  async revoke(id: string, reason: string, revokedBy: string) {
    const queryRunner = this.dataSource.createQueryRunner();
    let row: IssuedCertificate | null = null;
    let revocationStarted = false;
    await queryRunner.connect();
    try {
      await queryRunner.query(
        `SELECT pg_advisory_lock(hashtext('datn-revocation'))`,
      );
      row = await queryRunner.manager.findOne(IssuedCertificate, {
        where: { id },
      });
      if (!row) throw new NotFoundException('Khong tim thay chung thu');
      if (row.status === 'revoked' && row.revocationTxid)
        return this.response(row);
      if (
        ![
          'revocation_requested',
          'revocation_pending',
          'revocation_reconciliation_required',
        ].includes(row.status)
      ) {
        if (row.status === 'issued') {
          throw new ForbiddenException(
            'Cần có đề nghị thu hồi của Maker trước khi Checker duyệt',
          );
        }
        throw new ForbiddenException('Chi thu hoi duoc chung thu da phat hanh');
      }

      if (row.status === 'revocation_requested') {
        // Hai người khác nhau: người đề nghị không tự duyệt thu hồi.
        if (
          row.revocationRequestedBy &&
          row.revocationRequestedBy === revokedBy
        ) {
          throw new ForbiddenException(
            'Người đề nghị không được tự duyệt thu hồi',
          );
        }
        row.status = 'revocation_pending';
        row.revokedBy = revokedBy;
        row.revokeReason = row.revokeReason || reason || null;
        row.revocationError = null;
        await queryRunner.manager.save(row);
        revocationStarted = true;
      } else {
        // Hai trạng thái này chứng minh tiến trình thu hồi đã được checkpoint trước đó.
        revocationStarted = true;
      }
      const certUid = row.certUid || row.id;
      row.revocationAttemptCount = (row.revocationAttemptCount || 0) + 1;

      if (!row.revocationRawTransaction || !row.revocationIntentTxid) {
        const prepared = await this.prepareTransaction(certUid);
        row.revocationRawTransaction = prepared.rawTransaction;
        row.revocationIntentTxid = prepared.txid;
        row.revocationPreparedAt = new Date();
        row.revocationError = null;
        // Checkpoint bền vững bắt buộc hoàn tất trước sendrawtransaction.
        await queryRunner.manager.save(row);
      }

      let miningAddress = process.env.ISSUING_ADDRESS;
      if (!miningAddress) {
        const decoded = await this.rpc<DecodedTransaction>(
          'decoderawtransaction',
          [row.revocationRawTransaction],
          false,
        );
        const miningOutput = decoded.vout?.find(
          (output: any) => output.scriptPubKey?.address,
        ) as any;
        miningAddress = miningOutput?.scriptPubKey?.address;
      }
      if (!miningAddress)
        throw new Error('Khong xac dinh duoc dia chi dao regtest');

      await this.ensureBroadcast(
        row.revocationRawTransaction,
        row.revocationIntentTxid,
        certUid,
        miningAddress,
      );
      row.status = 'revoked';
      row.revocationTxid = row.revocationIntentTxid;
      row.revokedAt = new Date();
      row.revocationError = null;
      await queryRunner.manager.save(row);
      await this.audit.log({
        action: 'revoke',
        actor: row.revokedBy,
        actorRole: 'checker',
        targetId: row.id,
        detail: row.certUid,
        txid: row.revocationTxid,
      });
      this.logger.log(`Revoked ${row.certUid} -> tx ${row.revocationTxid}`);
      return this.response(row);
    } catch (error: any) {
      if (row && revocationStarted && row.status !== 'revoked') {
        row.status = row.revocationIntentTxid
          ? 'revocation_reconciliation_required'
          : 'revocation_pending';
        row.revocationError = String(error?.message || error).slice(0, 4000);
        try {
          await queryRunner.manager.save(row);
        } catch (saveError: any) {
          this.logger.error(
            `Khong luu duoc trang thai reconciliation: ${saveError?.message || saveError}`,
          );
        }
      }
      this.logger.error(`Revoke failed for ${id}: ${error?.message || error}`);
      throw error;
    } finally {
      try {
        await queryRunner.query(
          `SELECT pg_advisory_unlock(hashtext('datn-revocation'))`,
        );
      } catch {
        // Kết nối đóng cũng tự giải phóng session lock.
      }
      await queryRunner.release();
    }
  }

  // Duyệt lô: chuẩn bị + gửi giao dịch (giữ khóa thu hồi), nhả khóa rồi đối soát ngay
  // (đào khối trên regtest, chuyển revoked) thay vì chờ tác vụ nền.
  async revokeBatch(ids: string[], reason: string, revokedBy: string) {
    const result: any = await this.prepareRevocationBatch(
      ids,
      reason,
      revokedBy,
    );
    if (!result?.batchId) return result;
    let status: string | undefined;
    try {
      status = await this.reconcileBatch(result.batchId);
    } catch (error: any) {
      this.logger.warn(
        `Doi soat ngay lo ${result.batchId} loi, tac vu nen se thu lai: ${error?.message || error}`,
      );
    }
    return { ...result, status: status ?? result.status };
  }

  private async prepareRevocationBatch(
    ids: string[],
    reason: string,
    revokedBy: string,
  ) {
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) {
      throw new BadRequestException('Cần ít nhất 1 văn bằng để thu hồi');
    }
    if (uniqueIds.length === 1) {
      return this.revoke(uniqueIds[0], reason, revokedBy);
    }

    const queryRunner = this.dataSource.createQueryRunner();
    let batch: RevocationBatch | null = null;
    let committed = false;
    await queryRunner.connect();
    try {
      await queryRunner.query(
        `SELECT pg_advisory_lock(hashtext('datn-revocation'))`,
      );
      await queryRunner.startTransaction();

      const rows = await queryRunner.manager
        .createQueryBuilder(IssuedCertificate, 'cert')
        .setLock('pessimistic_write')
        .where('cert.id IN (:...ids)', { ids: uniqueIds })
        .getMany();

      if (rows.length !== uniqueIds.length) {
        const found = new Set(rows.map((r) => r.id));
        const missing = uniqueIds.filter((id) => !found.has(id));
        throw new NotFoundException(
          `Không tìm thấy văn bằng: ${missing.join(', ')}`,
        );
      }

      for (const row of rows) {
        const label =
          row.diplomaNumber || row.studentCode || row.certUid || row.id;
        if (row.status !== 'revocation_requested') {
          throw new ConflictException(
            `Văn bằng ${label} không ở trạng thái chờ duyệt thu hồi (hiện tại: ${row.status})`,
          );
        }
        if (
          row.revocationRequestedBy &&
          row.revocationRequestedBy === revokedBy
        ) {
          throw new ForbiddenException(
            `Người đề nghị không được tự duyệt thu hồi (văn bằng ${label})`,
          );
        }
      }

      const certUids = rows.map((row) => (row.certUid || row.id).toLowerCase());
      const tree = buildRevocationTree(certUids);
      this.writeBatchManifest(tree.root, tree.certUids);
      const prepared = await this.prepareTransactionForPayload(
        this.revocationBatchPayload(tree.root),
        true,
      );

      const now = new Date();
      batch = queryRunner.manager.create(RevocationBatch, {
        merkleRoot: tree.root,
        certUids: tree.certUids,
        status: 'prepared',
        rawTransaction: prepared.rawTransaction,
        txid: prepared.txid,
        attemptCount: 1,
        error: null,
        approvedBy: revokedBy,
      });
      batch = await queryRunner.manager.save(batch);

      for (const row of rows) {
        row.status = 'revocation_pending';
        row.revokedBy = revokedBy;
        row.revokeReason = row.revokeReason || reason || null;
        row.revocationBatchId = batch.id;
        row.revocationPreparedAt = now;
        row.revocationAttemptCount = (row.revocationAttemptCount || 0) + 1;
        row.revocationError = null;
      }
      await queryRunner.manager.save(rows);
      await queryRunner.commitTransaction();
      committed = true;

      try {
        const existing = await this.findTransaction(prepared.txid);
        if (!existing) {
          const returnedTxid = await this.rpc<string>(
            'sendrawtransaction',
            [prepared.rawTransaction],
            false,
          );
          if (returnedTxid !== prepared.txid) {
            throw new Error('Bitcoin Core tra txid khac checkpoint');
          }
        }
        batch.status = 'broadcast';
        batch.error = null;
        await queryRunner.manager.save(batch);
      } catch (broadcastError: any) {
        batch.status = 'reconciliation_required';
        batch.error = String(broadcastError?.message || broadcastError).slice(
          0,
          4000,
        );
        await queryRunner.manager.save(batch);
        this.logger.warn(
          `Batch ${batch.id} (${tree.root}) broadcast loi, chuyen reconciliation_required: ${batch.error}`,
        );
      }

      return {
        batchId: batch.id,
        merkleRoot: batch.merkleRoot,
        txid: batch.txid,
        count: rows.length,
        status: batch.status,
      };
    } catch (error: any) {
      if (!committed && queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction().catch(() => undefined);
      }
      this.logger.error(`RevokeBatch failed: ${error?.message || error}`);
      throw error;
    } finally {
      try {
        await queryRunner.query(
          `SELECT pg_advisory_unlock(hashtext('datn-revocation'))`,
        );
      } catch {
        // Kết nối đóng cũng tự giải phóng session lock.
      }
      await queryRunner.release();
    }
  }

  private async reconcileBatch(batchId: string): Promise<string | undefined> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await queryRunner.query(
        `SELECT pg_advisory_lock(hashtext('datn-revocation'))`,
      );
      const batch = await queryRunner.manager.findOne(RevocationBatch, {
        where: { id: batchId },
      });
      if (
        !batch ||
        batch.status === 'confirmed' ||
        !batch.txid ||
        !batch.rawTransaction
      )
        return batch?.status;

      let tx = await this.findTransaction(batch.txid);
      if (!tx) {
        const returnedTxid = await this.rpc<string>(
          'sendrawtransaction',
          [batch.rawTransaction],
          false,
        );
        if (returnedTxid !== batch.txid) {
          throw new Error('Bitcoin Core tra txid khac checkpoint');
        }
        batch.status = 'broadcast';
        batch.attemptCount = (batch.attemptCount || 0) + 1;
        batch.error = null;
        await queryRunner.manager.save(batch);
        tx = await this.findTransaction(batch.txid);
      }
      if (tx && (tx.confirmations || 0) < 1)
        tx = await this.mineIfUnconfirmed(batch.rawTransaction, batch.txid);
      if (!tx || (tx.confirmations || 0) < 1) return batch.status;

      const expectedScript = this.revocationBatchPayload(
        batch.merkleRoot,
      ).scriptHex;
      const valid = tx.vout?.some(
        (output) => output.scriptPubKey?.hex?.toLowerCase() === expectedScript,
      );
      if (!valid) {
        throw new Error(
          'Giao dich lo thu hoi khong chua OP_RETURN RVKB mong doi',
        );
      }

      const now = new Date();
      await queryRunner.startTransaction();
      let committed = false;
      try {
        batch.status = 'confirmed';
        batch.confirmedAt = now;
        batch.error = null;
        await queryRunner.manager.save(batch);

        const certs = await queryRunner.manager.find(IssuedCertificate, {
          where: { revocationBatchId: batch.id },
        });
        for (const cert of certs) {
          if (cert.status !== 'revoked') {
            cert.status = 'revoked';
            cert.revocationTxid = batch.txid;
            cert.revokedAt = now;
            cert.revokedBy = cert.revokedBy || batch.approvedBy;
            cert.revocationError = null;
          }
        }
        if (certs.length > 0) {
          await queryRunner.manager.save(certs);
        }
        await queryRunner.commitTransaction();
        committed = true;

        for (const cert of certs) {
          await this.audit.log({
            action: 'revoke',
            actor: cert.revokedBy || batch.approvedBy,
            actorRole: 'checker',
            targetId: cert.id,
            detail: cert.certUid,
            txid: batch.txid,
          });
        }
        this.logger.log(
          `Confirmed batch ${batch.id} (${batch.merkleRoot}) -> tx ${batch.txid}`,
        );
        return 'confirmed';
      } catch (err) {
        if (!committed && queryRunner.isTransactionActive) {
          await queryRunner.rollbackTransaction().catch(() => undefined);
        }
        throw err;
      }
    } finally {
      try {
        await queryRunner.query(
          `SELECT pg_advisory_unlock(hashtext('datn-revocation'))`,
        );
      } catch {
        // Kết nối đóng cũng tự giải phóng session lock.
      }
      await queryRunner.release();
    }
  }

  async reconcilePending() {
    if (this.reconcileRunning) return;
    this.reconcileRunning = true;
    try {
      const rows = await this.repo.find({
        where: {
          status: In([
            'revocation_pending',
            'revocation_reconciliation_required',
          ]),
          revocationBatchId: IsNull(),
        },
        order: { revocationPreparedAt: 'ASC', createdAt: 'ASC' },
        take: 20,
      });
      for (const row of rows) {
        try {
          await this.revoke(
            row.id,
            row.revokeReason || '',
            row.revokedBy || 'reconciler',
          );
        } catch (error: any) {
          this.logger.warn(
            `Reconciliation ${row.id} chua thanh cong: ${error?.message || error}`,
          );
        }
      }
      if (this.batchRepo) {
        const batches = await this.batchRepo.find({
          where: {
            status: In(['prepared', 'broadcast', 'reconciliation_required']),
          },
          order: { createdAt: 'ASC' },
          take: 20,
        });
        for (const batch of batches) {
          try {
            await this.reconcileBatch(batch.id);
          } catch (error: any) {
            this.logger.warn(
              `Reconciliation batch ${batch.id} chua thanh cong: ${error?.message || error}`,
            );
          }
        }
      }
    } finally {
      this.reconcileRunning = false;
    }
  }

  // Bước 1: Maker đề nghị thu hồi văn bằng do chính mình lập; chưa tạo giao dịch nào.
  async requestRevocation(id: string, reason: string, requestedBy: string) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Khong tim thay chung thu');
    if (row.requestedBy !== requestedBy) {
      throw new ForbiddenException(
        'Maker chỉ đề nghị thu hồi văn bằng do mình lập',
      );
    }
    if (row.status === 'revocation_requested') return this.response(row);
    if (row.status !== 'issued') {
      throw new ForbiddenException(
        'Chỉ đề nghị thu hồi được văn bằng đang ở trạng thái đã cấp',
      );
    }
    const result = await this.repo.update(
      { id, status: 'issued' },
      {
        status: 'revocation_requested',
        revokeReason: reason.trim(),
        revocationRequestedBy: requestedBy,
        revocationRequestedAt: new Date(),
      },
    );
    if (!result.affected)
      throw new ConflictException(
        'Trạng thái văn bằng vừa thay đổi, hãy tải lại',
      );
    await this.audit.log({
      action: 'revoke_request',
      actor: requestedBy,
      actorRole: 'maker',
      targetId: row.id,
      detail: row.certUid,
    });
    return this.response({
      ...row,
      status: 'revocation_requested',
    });
  }

  // Checker từ chối đề nghị: văn bằng trở lại trạng thái đã cấp.
  async rejectRevocation(id: string, note: string, rejectedBy: string) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Khong tim thay chung thu');
    const result = await this.repo.update(
      { id, status: 'revocation_requested' },
      {
        status: 'issued',
        revokeReason: null,
        revocationRequestedBy: null,
        revocationRequestedAt: null,
      },
    );
    if (!result.affected)
      throw new ConflictException(
        'Văn bằng không có đề nghị thu hồi đang chờ duyệt',
      );
    await this.audit.log({
      action: 'revoke_reject',
      actor: rejectedBy,
      actorRole: 'checker',
      targetId: row.id,
      detail: note ? `${row.certUid}: ${note}` : row.certUid,
    });
    return this.response({ ...row, status: 'issued' });
  }

  async isRevoked(certUid: string): Promise<{
    revoked: boolean;
    pending?: boolean;
    txid?: string;
    merkleRoot?: string;
    proof?: MerkleProofStep[];
  }> {
    const row = await this.repo.findOne({ where: { certUid } });
    if (row?.revocationTxid) {
      if (row.revocationBatchId && this.batchRepo) {
        const batch = await this.batchRepo.findOne({
          where: { id: row.revocationBatchId },
        });
        if (
          batch &&
          Array.isArray(batch.certUids) &&
          batch.certUids.length > 0
        ) {
          const tree = buildRevocationTree(batch.certUids);
          return {
            revoked: true,
            txid: row.revocationTxid,
            merkleRoot: batch.merkleRoot,
            proof:
              tree.proofs.get((row.certUid || certUid).toLowerCase()) || [],
          };
        }
      }
      return { revoked: true, txid: row.revocationTxid };
    }
    if (
      row &&
      ['revocation_pending', 'revocation_reconciliation_required'].includes(
        row.status,
      )
    ) {
      return { revoked: false, pending: true };
    }
    return { revoked: false };
  }
}
