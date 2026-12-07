import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { IssuedCertificate, IssuanceStatus } from './issuance.entity';
import {
  ApproveDto,
  BatchApproveDto,
  IssueRequestDto,
  RegisterRecipientKeyDto,
  RejectDto,
} from './issue.dto';
import {
  checkChallenge,
  createChallenge,
  isRegtestAddress,
  regtestP2pkhAddress,
  verifyChallengeSignature,
} from './recipient-key';
import { AuditService } from '../audit/audit.service';
import { User } from '../auth/user.entity';
import { IssuanceBatch } from './issuance-batch.entity';
import { IssuanceOutbox } from './issuance-outbox.entity';
import { IssuanceDispatcher } from './issuance.dispatcher';

// Một người học chỉ giữ một văn bằng cùng loại (tên văn bằng, ngành, trình độ) còn hiệu lực. Phiếu bị từ chối
// và văn bằng đã thu hồi không tính; phiếu lỗi (failed) vẫn tính vì Checker có thể cho chạy lại.
const ACTIVE_STATUSES: IssuanceStatus[] = [
  'pending_approval',
  'approved',
  'queued',
  'processing',
  'issued',
  'revocation_requested',
  'revocation_pending',
  'revocation_reconciliation_required',
  'failed',
];
const STATUS_LABEL: Partial<Record<IssuanceStatus, string>> = {
  pending_approval: 'đang chờ duyệt',
  queued: 'trong hàng đợi',
  processing: 'đang phát hành',
  issued: 'đã cấp',
  revocation_requested: 'chờ duyệt thu hồi',
  revocation_pending: 'chờ duyệt thu hồi',
  failed: 'phát hành lỗi, chờ chạy lại',
};
type DiplomaKind = {
  id?: string;
  studentId?: string | null;
  studentCode?: string | null;
  diplomaNumber?: string | null;
  status?: IssuanceStatus;
  degreeName?: string | null;
  major?: string | null;
  educationLevel?: string | null;
};
const kindKey = (row: DiplomaKind) =>
  [row.studentId, row.degreeName, row.major, row.educationLevel]
    .map((v) =>
      String(v ?? '')
        .trim()
        .normalize('NFC')
        .toLowerCase(),
    )
    .join('|');

@Injectable()
export class IssuanceService {
  constructor(
    @InjectRepository(IssuedCertificate)
    private readonly repo: Repository<IssuedCertificate>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly audit: AuditService,
    private readonly dataSource: DataSource,
    private readonly dispatcher: IssuanceDispatcher,
  ) {}

  private normalizeStudentCode(value: string) {
    return value.trim().toUpperCase();
  }

  private async studentByCode(studentCode: string) {
    const normalized = this.normalizeStudentCode(studentCode);
    const student = await this.users.findOne({
      where: { studentCode: normalized, role: 'student' },
    });
    if (!student || !student.recipientName) {
      throw new NotFoundException(`Không tìm thấy Student có mã ${normalized}`);
    }
    return student;
  }

  // Danh sách tối thiểu để Maker chọn người học, không phải gõ tay mã sinh viên.
  async listStudents() {
    const students = await this.users.find({
      where: { role: 'student' },
      order: { studentCode: 'ASC' },
    });
    // Số hiệu các văn bằng chưa thu hồi của từng người học, để Maker thấy trước khi lập phiếu.
    const active = await this.repo.find({
      select: { studentId: true, diplomaNumber: true },
      where: { status: In(ACTIVE_STATUSES) },
    });
    const activeBy = new Map<string, string[]>();
    for (const row of active) {
      if (!row.studentId || !row.diplomaNumber) continue;
      activeBy.set(row.studentId, [
        ...(activeBy.get(row.studentId) ?? []),
        row.diplomaNumber,
      ]);
    }
    return students
      .filter((s) => s.studentCode && s.recipientName)
      .map((s) => ({
        studentCode: s.studentCode,
        recipientName: s.recipientName,
        cohort: s.cohort ?? null,
        hasRecipientKey: Boolean(s.recipientAddress),
        activeDiplomas: (activeBy.get(s.id) ?? []).sort(),
      }));
  }

  // Hồ sơ của chính người học, xác định bằng sub trong JWT.
  async holderProfile(studentId: string) {
    const user = await this.users.findOneByOrFail({ id: studentId });
    return {
      username: user.username,
      studentCode: user.studentCode ?? null,
      recipientName: user.recipientName ?? null,
      dateOfBirth: user.dateOfBirth ?? null,
      email: user.email ?? null,
      cohort: user.cohort ?? null,
      recipientAddress: user.recipientAddress ?? null,
    };
  }

  async studentProfile(studentCode: string) {
    const student = await this.studentByCode(studentCode);
    return {
      studentCode: student.studentCode,
      recipientName: student.recipientName,
      dateOfBirth: student.dateOfBirth ?? null,
      email: student.email ?? null,
      cohort: student.cohort ?? null,
      recipientAddress: student.recipientAddress ?? null,
    };
  }

  // Ưu tiên địa chỉ người học đã tự đăng ký; chỉ nhận địa chỉ nhập tay khi người học chưa đăng ký.
  private recipientAddressFor(dto: IssueRequestDto, student: User) {
    const registered = student.recipientAddress;
    if (registered) {
      if (dto.pubkey && dto.pubkey !== registered) {
        throw new BadRequestException(
          `Địa chỉ nhận khác địa chỉ Student ${student.studentCode} đã đăng ký`,
        );
      }
      return registered;
    }
    if (!dto.pubkey) {
      throw new BadRequestException(
        `Student ${student.studentCode} chưa đăng ký khóa nhận văn bằng; cần nhập địa chỉ nhận`,
      );
    }
    // Biểu thức chính quy ở DTO chỉ xét hình dạng; gõ sai một ký tự vẫn lọt nếu không kiểm mã kiểm lỗi.
    if (!isRegtestAddress(dto.pubkey)) {
      throw new BadRequestException(
        `Địa chỉ nhận ${dto.pubkey} sai mã kiểm lỗi hoặc không phải địa chỉ regtest`,
      );
    }
    return dto.pubkey;
  }

  // Địa chỉ nhập tay không được là địa chỉ người học khác đã đăng ký bằng chữ ký chứng minh sở hữu.
  private async assertAddressNotOwnedByOthers(rows: DiplomaKind[]) {
    const withAddress = rows as (DiplomaKind & { pubkey?: string | null })[];
    const addresses = [
      ...new Set(withAddress.map((row) => row.pubkey).filter(Boolean)),
    ] as string[];
    if (!addresses.length) return;
    const owners = await this.users.find({
      where: { recipientAddress: In(addresses) },
    });
    for (const row of withAddress) {
      const owner = owners.find((u) => u.recipientAddress === row.pubkey);
      if (owner && owner.id !== row.studentId) {
        throw new BadRequestException(
          `Địa chỉ nhận ${row.pubkey} đã được ${owner.studentCode ?? owner.username} đăng ký, không dùng cho ${row.studentCode}`,
        );
      }
    }
  }

  // Chặn cấp thêm văn bằng cùng loại khi người học còn văn bằng hoặc phiếu chưa thu hồi, chưa bị từ chối.
  private async assertNoActiveSameKind(
    rows: DiplomaKind[],
    repo: Repository<IssuedCertificate> = this.repo,
    statuses: IssuanceStatus[] = ACTIVE_STATUSES,
  ) {
    const checked = rows.filter((row) => row.studentId);
    const seen = new Set<string>();
    for (const row of checked) {
      const key = kindKey(row);
      if (seen.has(key)) {
        throw new ConflictException(
          `Có hai phiếu cùng loại văn bằng cho ${row.studentCode}; mỗi người học chỉ được một phiếu`,
        );
      }
      seen.add(key);
    }
    const studentIds = [...new Set(checked.map((row) => row.studentId!))];
    if (!studentIds.length) return;
    const ownIds = new Set(rows.map((row) => row.id).filter(Boolean));
    const existing = await repo.find({
      where: { studentId: In(studentIds), status: In(statuses) },
    });
    const clash = existing.filter(
      (row) => !ownIds.has(row.id) && seen.has(kindKey(row)),
    );
    if (clash.length) {
      const list = clash
        .slice(0, 10)
        .map(
          (row) =>
            `${row.studentCode} – ${row.diplomaNumber} (${STATUS_LABEL[row.status] ?? row.status})`,
        )
        .join(', ');
      throw new ConflictException(
        `Người học đã có văn bằng cùng loại chưa thu hồi: ${list}. Muốn cấp lại, hãy thu hồi văn bằng cũ hoặc từ chối phiếu đang chờ trước`,
      );
    }
  }

  private challengeSecret() {
    // Khóa HMAC riêng cho chuỗi thử thách, dẫn xuất từ JWT_SECRET để không dùng lẫn mục đích.
    return crypto
      .createHmac('sha256', process.env.JWT_SECRET || '')
      .update('recipient-key-challenge')
      .digest('hex');
  }

  async recipientKey(studentId: string) {
    const user = await this.users.findOneByOrFail({ id: studentId });
    return {
      address: user.recipientAddress ?? null,
      registeredAt: user.recipientAddressRegisteredAt ?? null,
    };
  }

  recipientKeyChallenge(studentId: string) {
    return createChallenge(studentId, this.challengeSecret());
  }

  async registerRecipientKey(
    studentId: string,
    username: string,
    dto: RegisterRecipientKeyDto,
  ) {
    const problem = checkChallenge(
      dto.challenge,
      dto.mac,
      studentId,
      this.challengeSecret(),
    );
    if (problem) throw new BadRequestException(problem);
    if (
      !verifyChallengeSignature(dto.publicKey, dto.challenge, dto.signature)
    ) {
      throw new BadRequestException('Chữ ký không khớp khóa công khai');
    }
    const address = regtestP2pkhAddress(dto.publicKey);
    const owner = await this.users.findOne({
      where: { recipientAddress: address },
    });
    if (owner && owner.id !== studentId) {
      throw new ConflictException('Địa chỉ này đã được tài khoản khác đăng ký');
    }
    const registeredAt = new Date();
    await this.users.update(studentId, {
      recipientAddress: address,
      recipientAddressRegisteredAt: registeredAt,
    });
    await this.audit.log({
      action: 'register_key',
      actor: username,
      actorRole: 'student',
      targetId: studentId,
      detail: `address:${address}`,
    });
    return { address, registeredAt };
  }

  // Đề xuất số hiệu kế tiếp dạng KMA-<năm>-NNNN; tính duy nhất vẫn do bước lập phiếu kiểm tra.
  async nextDiplomaNumber(year: number) {
    const prefix = `KMA-${year}-`;
    const rows: { diplomaNumber: string }[] = await this.repo.query(
      `SELECT "diplomaNumber" FROM "issued_certificates" WHERE "diplomaNumber" ~ $1 ORDER BY "diplomaNumber" DESC LIMIT 1`,
      [`^KMA-${year}-[0-9]{4}$`],
    );
    const last = rows[0]
      ? Number(rows[0].diplomaNumber.slice(prefix.length))
      : 0;
    return { diplomaNumber: `${prefix}${String(last + 1).padStart(4, '0')}` };
  }

  private assertCompleteStudent(student: User) {
    if (!student.dateOfBirth || !student.email || !student.cohort) {
      throw new BadRequestException(
        `Hồ sơ Student ${student.studentCode} thiếu ngày sinh, email hoặc niên khóa`,
      );
    }
  }

  private certificateValues(dto: IssueRequestDto, student: User) {
    this.assertCompleteStudent(student);
    const issueDate = new Date(`${dto.issueDate}T00:00:00Z`);
    if (
      Number.isNaN(issueDate.getTime()) ||
      issueDate.toISOString().slice(0, 10) !== dto.issueDate
    ) {
      throw new BadRequestException('Ngày cấp không hợp lệ');
    }
    if (dto.graduationYear > issueDate.getUTCFullYear()) {
      throw new BadRequestException('Năm tốt nghiệp không được sau năm cấp');
    }
    return {
      studentId: student.id,
      studentCode: student.studentCode!,
      recipientName: student.recipientName!,
      studentDateOfBirth: student.dateOfBirth!,
      studentEmail: student.email!,
      cohort: student.cohort!,
      pubkey: this.recipientAddressFor(dto, student),
      identity: dto.identity?.trim() || student.studentCode!,
      degreeName: dto.degreeName,
      major: dto.major,
      educationLevel: dto.educationLevel,
      graduationRank: dto.graduationRank,
      graduationYear: dto.graduationYear,
      issueDate: dto.issueDate,
      diplomaNumber: dto.diplomaNumber,
      trainingMode: dto.trainingMode,
    };
  }

  // Maker chỉ cung cấp mã sinh viên và dữ liệu văn bằng; backend chụp hồ sơ từ DB.
  async request(dto: IssueRequestDto, requestedBy: string) {
    const student = await this.studentByCode(dto.studentCode);
    const duplicate = await this.repo.findOne({
      where: { diplomaNumber: dto.diplomaNumber },
    });
    if (duplicate) throw new ConflictException('Số hiệu văn bằng đã tồn tại');
    const values = this.certificateValues(dto, student);
    if (!student.recipientAddress)
      await this.assertAddressNotOwnedByOthers([values]);
    await this.assertNoActiveSameKind([values]);
    const row = this.repo.create({
      ...values,
      requestedBy,
      status: 'pending_approval',
    });
    const saved = await this.repo.save(row);
    await this.audit.log({
      action: 'request',
      actor: requestedBy,
      actorRole: 'maker',
      targetId: saved.id,
      detail: `student:${student.id}`,
    });
    return {
      id: saved.id,
      status: saved.status,
      studentCode: student.studentCode,
      recipientName: saved.recipientName,
    };
  }

  // Maker lập lô tối đa 500 phiếu trong một lần gọi API.
  async requestBatch(items: IssueRequestDto[], requestedBy: string) {
    const codes = [
      ...new Set(
        items.map((item) => this.normalizeStudentCode(item.studentCode)),
      ),
    ];
    const students = await this.users.find({
      where: { studentCode: In(codes), role: 'student' },
    });
    const byCode = new Map(
      students
        .filter((student) => student.studentCode && student.recipientName)
        .map((student) => [student.studentCode!, student]),
    );
    const missing = codes.filter((code) => !byCode.has(code));
    if (missing.length) {
      throw new NotFoundException(
        `Không tìm thấy Student: ${missing.slice(0, 10).join(', ')}`,
      );
    }

    const diplomaNumbers = items.map((item) => item.diplomaNumber);
    if (new Set(diplomaNumbers).size !== diplomaNumbers.length) {
      throw new ConflictException('Lô có số hiệu văn bằng bị trùng');
    }
    const existing = await this.repo.find({
      where: { diplomaNumber: In(diplomaNumbers) },
    });
    if (existing.length) {
      throw new ConflictException(
        `Số hiệu văn bằng đã tồn tại: ${existing
          .slice(0, 10)
          .map((row) => row.diplomaNumber)
          .join(', ')}`,
      );
    }
    const values = items.map((dto) =>
      this.certificateValues(
        dto,
        byCode.get(this.normalizeStudentCode(dto.studentCode))!,
      ),
    );
    // Chỉ địa chỉ nhập tay cần tra chủ sở hữu; địa chỉ đã đăng ký là của chính người học.
    await this.assertAddressNotOwnedByOthers(
      values.filter(
        (_, i) =>
          !byCode.get(this.normalizeStudentCode(items[i].studentCode))!
            .recipientAddress,
      ),
    );
    await this.assertNoActiveSameKind(values);
    const requestBatchId = crypto.randomUUID();
    const rows = values.map((value) =>
      this.repo.create({
        ...value,
        requestedBy,
        requestBatchId,
        status: 'pending_approval' as IssuanceStatus,
      }),
    );
    const saved = await this.repo.save(rows, { chunk: 100 });
    await this.audit.logMany(
      saved.map((row) => ({
        action: 'request' as const,
        actor: requestedBy,
        actorRole: 'maker',
        targetId: row.id,
        detail: `batch:student:${row.studentId}`,
      })),
    );
    return {
      requestBatchId,
      // Tương thích API cũ; batchId ở kết quả lập lô là ID nhóm yêu cầu.
      batchId: requestBatchId,
      count: saved.length,
      status: 'pending_approval',
      ids: saved.map((row) => row.id),
    };
  }

  private async approveIds(
    ids: string[],
    approvedBy: string,
    preferredBatchId?: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const rows = await manager
        .getRepository(IssuedCertificate)
        .createQueryBuilder('certificate')
        .setLock('pessimistic_write')
        .where('certificate.id IN (:...ids)', { ids })
        .orderBy('certificate.id', 'ASC')
        .getMany();
      if (rows.length !== ids.length) {
        throw new NotFoundException('Có phiếu trong lô không tồn tại');
      }
      const invalid = rows.filter((row) => row.status !== 'pending_approval');
      if (invalid.length) {
        throw new BadRequestException(
          `Có ${invalid.length} phiếu không ở trạng thái chờ duyệt`,
        );
      }
      // Phiếu lập trước khi có quy tắc, hoặc hai phiếu lập song song, vẫn có thể cùng chờ duyệt:
      // khóa hồ sơ người học rồi kiểm tra lại, để hai lần duyệt đồng thời không cùng lọt.
      const studentIds = [
        ...new Set(rows.map((row) => row.studentId).filter(Boolean)),
      ].sort();
      if (studentIds.length) {
        await manager
          .getRepository(User)
          .createQueryBuilder('student')
          .setLock('pessimistic_write')
          .where('student.id IN (:...studentIds)', { studentIds })
          .orderBy('student.id', 'ASC')
          .getMany();
        await this.assertNoActiveSameKind(
          rows,
          manager.getRepository(IssuedCertificate),
          ACTIVE_STATUSES.filter((status) => status !== 'pending_approval'),
        );
      }
      // Không tái sử dụng requestBatchId: một nhóm yêu cầu có thể được duyệt
      // thành nhiều lần phát hành độc lập. issuanceBatchId vẫn là khóa
      // idempotency ổn định của đúng lần duyệt này.
      const batchId = preferredBatchId || crypto.randomUUID();
      const jobId = `issuance-${batchId}`;
      for (const row of rows) {
        row.status = 'queued';
        row.approvedBy = approvedBy;
        row.issuanceBatchId = batchId;
      }
      await manager.save(IssuedCertificate, rows, { chunk: 100 });
      await manager.save(
        IssuanceBatch,
        manager.create(IssuanceBatch, {
          batchId,
          jobId,
          status: 'pending_enqueue',
          certificateIds: rows.map((row) => row.id),
          attemptCount: 0,
        }),
      );
      await manager.save(
        IssuanceOutbox,
        manager.create(IssuanceOutbox, {
          batchId,
          payload: { ids: rows.map((row) => row.id), batchId },
          status: 'pending',
          attemptCount: 0,
        }),
      );
      const requestBatchIds = [
        ...new Set(rows.map((row) => row.requestBatchId).filter(Boolean)),
      ];
      return { rows, batchId, jobId, requestBatchIds };
    });
  }

  // Checker duyệt một phiếu; trạng thái và outbox được commit nguyên tử.
  async approve(id: string, _dto: ApproveDto, approvedBy: string) {
    const result = await this.approveIds([id], approvedBy, `single-${id}`);
    await this.audit.log({
      action: 'approve',
      actor: approvedBy,
      actorRole: 'checker',
      targetId: id,
    });
    try {
      await this.dispatcher.dispatchBatch(result.batchId);
    } catch {
      // Outbox vẫn ở pending; dispatcher nền sẽ thử lại.
    }
    return {
      id,
      jobId: result.jobId,
      batchId: result.batchId,
      issuanceBatchId: result.batchId,
      requestBatchIds: result.requestBatchIds,
      status: 'queued',
    };
  }

  // Checker duyệt cả lô; worker nhận đúng một job có jobId ổn định.
  async approveBatch(dto: BatchApproveDto, approvedBy: string) {
    const ids = [...new Set(dto.ids)];
    const result = await this.approveIds(ids, approvedBy);
    await this.audit.logMany(
      result.rows.map((row) => ({
        action: 'approve' as const,
        actor: approvedBy,
        actorRole: 'checker',
        targetId: row.id,
        detail: 'batch',
      })),
    );
    try {
      await this.dispatcher.dispatchBatch(result.batchId);
    } catch {
      // Outbox vẫn ở pending; dispatcher nền sẽ thử lại.
    }
    return {
      jobId: result.jobId,
      // batchId được giữ làm bí danh tương thích API cũ; trường chuẩn là issuanceBatchId.
      batchId: result.batchId,
      issuanceBatchId: result.batchId,
      requestBatchIds: result.requestBatchIds,
      count: result.rows.length,
      status: 'queued',
    };
  }

  async reject(id: string, dto: RejectDto, rejectedBy: string) {
    // Cập nhật có điều kiện giúp reject không thể ghi đè approve vừa commit.
    const result = await this.repo.update(
      { id, status: 'pending_approval' },
      {
        status: 'rejected',
        rejectedBy,
        rejectReason: dto.reason ?? null,
      },
    );
    if (result.affected !== 1) {
      const current = await this.repo.findOne({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy phiếu');
      throw new BadRequestException(
        `Chỉ từ chối được phiếu đang chờ (hiện tại: ${current.status})`,
      );
    }
    await this.audit.log({
      action: 'reject',
      actor: rejectedBy,
      actorRole: 'checker',
      targetId: id,
      detail: dto.reason ?? null,
    });
    return { id, status: 'rejected' };
  }

  async getStatus(id: string, username: string, role: string) {
    const where: Record<string, unknown> = { id };
    if (role === 'maker') where.requestedBy = username;
    const row = await this.repo.findOne({ where });
    if (!row) throw new NotFoundException('Không tìm thấy phiếu');
    return row;
  }

  async retryBatch(batchId: string) {
    const batch = await this.dataSource.transaction(async (manager) => {
      const locked = await manager
        .getRepository(IssuanceBatch)
        .createQueryBuilder('batch')
        .setLock('pessimistic_write')
        .where('batch.batchId = :batchId', { batchId })
        .getOne();
      if (!locked) throw new NotFoundException('Không tìm thấy batch');
      if (locked.status === 'completed') return locked;
      if (
        ![
          'failed',
          'reconciliation_required',
          'processing',
          'anchor_prepared',
          'queued',
        ].includes(locked.status)
      ) {
        throw new BadRequestException(
          `Không thể retry batch ở trạng thái ${locked.status}`,
        );
      }
      locked.status = locked.anchorTxid ? 'reconciliation_required' : 'queued';
      locked.lastError = null;
      await manager.save(IssuanceBatch, locked);
      await manager
        .createQueryBuilder()
        .update(IssuedCertificate)
        .set({ status: 'queued', errorMessage: null })
        .where('id IN (:...ids)', { ids: locked.certificateIds })
        .andWhere('status IN (:...statuses)', {
          statuses: ['failed', 'processing', 'queued'],
        })
        .execute();
      return locked;
    });
    if (batch.status !== 'completed') await this.dispatcher.retryBatch(batchId);
    return { batchId, jobId: batch.jobId, status: batch.status };
  }

  async holderCertificates(studentId: string) {
    if (!studentId) return [];
    const rows = await this.repo.find({
      where: {
        studentId,
        status: In([
          'issued',
          'revocation_requested',
          'revocation_pending',
          'revocation_reconciliation_required',
          'revoked',
        ] as IssuanceStatus[]),
      },
      order: { createdAt: 'DESC' },
    });
    const datnRoot = process.env.DATN_ROOT || path.resolve(process.cwd(), '..');
    const certDir = path.join(
      datnRoot,
      'blockcerts/cert-issuer/blockchain_certificates',
    );
    return rows.map((row) => {
      let certificate: unknown = null;
      if (row.certUid) {
        const fp = path.join(certDir, `${row.certUid}.json`);
        if (fs.existsSync(fp)) {
          try {
            certificate = JSON.parse(fs.readFileSync(fp, 'utf8')) as unknown;
          } catch {
            certificate = null;
          }
        }
      }
      return {
        id: row.id,
        recipientName: row.recipientName,
        studentCode: row.studentCode,
        studentDateOfBirth: row.studentDateOfBirth,
        studentEmail: row.studentEmail,
        degreeName: row.degreeName,
        major: row.major,
        educationLevel: row.educationLevel,
        graduationRank: row.graduationRank,
        graduationYear: row.graduationYear,
        issueDate: row.issueDate,
        diplomaNumber: row.diplomaNumber,
        trainingMode: row.trainingMode,
        cohort: row.cohort,
        certUid: row.certUid,
        status: row.status,
        txid: row.txid,
        merkleRoot: row.merkleRoot,
        createdAt: row.createdAt,
        revokedAt: row.revokedAt ?? null,
        revocationTxid: row.revocationTxid ?? null,
        certificate,
      };
    });
  }

  async list(
    status: string | undefined,
    batchId: string | undefined,
    username: string,
    role: string,
  ) {
    const where: Record<string, unknown> = {};
    if (role === 'maker') where.requestedBy = username;
    if (status) where.status = status;
    if (batchId) where.requestBatchId = batchId;
    return this.repo.find({ where, order: { createdAt: 'DESC' } });
  }
}
