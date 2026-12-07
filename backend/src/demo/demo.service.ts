import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { AuditService } from '../audit/audit.service';

export const RESET_PHRASE = 'XOA DU LIEU DEMO';

// Lô đang chạy có thể đã ký giao dịch neo; xóa lúc này sẽ mất điểm kiểm soát nên phải từ chối.
const BUSY_BATCH = ['pending_enqueue', 'queued', 'processing', 'anchor_prepared'];
const BUSY_CERT = ['queued', 'processing', 'revocation_pending'];

@Injectable()
export class DemoService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    @InjectQueue('issuance') private readonly queue: Queue,
  ) {}

  private enabled() {
    return process.env.DEMO_RESET_ENABLED === 'true';
  }

  async status() {
    const count = async (table: string) =>
      Number((await this.dataSource.query(`SELECT count(*)::int AS n FROM ${table}`))[0].n);
    return {
      enabled: this.enabled(),
      phrase: RESET_PHRASE,
      certificates: await count('issued_certificates'),
      batches: await count('issuance_batches'),
      verificationLogs: await count('verification_logs'),
    };
  }

  async reset(confirm: string, actor: string) {
    if (!this.enabled()) {
      throw new ForbiddenException('Chức năng dọn dữ liệu demo đang tắt (DEMO_RESET_ENABLED)');
    }
    if ((confirm || '').trim() !== RESET_PHRASE) {
      throw new BadRequestException(`Hãy gõ đúng cụm xác nhận: ${RESET_PHRASE}`);
    }
    const removed = await this.dataSource.transaction(async (m) => {
      const busyBatch = await m.query(
        'SELECT count(*)::int AS n FROM issuance_batches WHERE status = ANY($1)',
        [BUSY_BATCH],
      );
      const busyCert = await m.query(
        'SELECT count(*)::int AS n FROM issued_certificates WHERE status = ANY($1)',
        [BUSY_CERT],
      );
      if (busyBatch[0].n > 0 || busyCert[0].n > 0) {
        throw new ConflictException(
          'Còn lô hoặc chứng thư đang xử lý/thu hồi; đợi hoàn tất rồi dọn dữ liệu',
        );
      }
      const out: Record<string, number> = {};
      for (const table of [
        'verification_logs',
        'issuance_outbox',
        'issued_certificates',
        'issuance_batches',
      ]) {
        const r = await m.query(`DELETE FROM ${table}`);
        out[table] = Array.isArray(r) ? Number(r[1] ?? 0) : 0;
      }
      return out;
    });
    await this.queue.obliterate({ force: true });
    const work = path.resolve(process.cwd(), '.batch-work');
    if (fs.existsSync(work)) {
      for (const name of fs.readdirSync(work)) {
        fs.rmSync(path.join(work, name), { recursive: true, force: true });
      }
    }
    // Nhật ký kiểm toán không bị xóa: chỉ ghi thêm một bản ghi cho thao tác dọn dữ liệu.
    await this.audit.log({
      action: 'demo_reset',
      actor,
      actorRole: 'checker',
      detail: JSON.stringify(removed),
    });
    return { ok: true, removed };
  }
}
