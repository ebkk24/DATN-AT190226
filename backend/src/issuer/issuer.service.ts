import {
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { IssuedCertificate } from '../issuance/issuance.entity';
import { RevocationBatch } from '../revocation/revocation-batch.entity';
import {
  ChainRevocation,
  RevocationChainIndex,
} from '../revocation/revocation-chain-index';
import {
  buildRevocationTree,
  MerkleProofStep,
} from '../revocation/revocation-merkle';

const REVOCATION_REASON = 'Chứng thư đã bị thu hồi';

@Injectable()
export class IssuerService {
  private readonly logger = new Logger(IssuerService.name);

  constructor(
    @InjectRepository(IssuedCertificate)
    private readonly certificates: Repository<IssuedCertificate>,
    private readonly revocationChain: RevocationChainIndex,
    @Optional()
    @InjectRepository(RevocationBatch)
    private readonly batches?: Repository<RevocationBatch>,
  ) {}

  private baseUrl(): string {
    return (process.env.PUBLIC_BASE_URL || 'http://127.0.0.1:4000').replace(
      /\/$/,
      '',
    );
  }

  profile() {
    const base = this.baseUrl();
    const address = process.env.ISSUING_ADDRESS;
    if (!address) throw new Error('Thiếu ISSUING_ADDRESS');
    return {
      '@context': [
        'https://w3id.org/openbadges/v2',
        'https://w3id.org/blockcerts/v2',
      ],
      type: 'Profile',
      id: `${base}/api/blockcerts/issuers/kma/profile.json`,
      name: 'Học viện Kỹ thuật Mật mã',
      url: 'https://actvn.edu.vn/',
      email: 'contact@actvn.edu.vn',
      revocationList: `${base}/api/blockcerts/issuers/kma/revocation-list.json`,
      publicKey: [
        {
          id: `ecdsa-koblitz-pubkey:${address}`,
          created: '2026-08-24T10:04:22.245683Z',
        },
      ],
    };
  }

  /**
   * Danh sách thu hồi công bố = bản ghi revoked trong CSDL hợp với dấu REVOKE:<certUid>
   * do địa chỉ phát hành ký trên sổ cái. Nhờ vậy mất bản ghi trong CSDL không làm văn bằng
   * đã hủy biến khỏi danh sách; không đọc được sổ cái thì báo lỗi thay vì công bố danh sách thiếu.
   */
  async revocationList() {
    const base = this.baseUrl();
    const rows = await this.certificates.find({
      where: { status: 'revoked' },
      order: { revokedAt: 'DESC' },
    });
    let onChain: Array<ChainRevocation & { certUid: string }>;
    try {
      onChain = await this.revocationChain.entries();
    } catch (error: any) {
      this.logger.error(
        `Không đọc được dấu thu hồi trên sổ cái: ${error?.message || error}`,
      );
      throw new ServiceUnavailableException(
        'Không đối chiếu được dấu thu hồi trên sổ cái; thử lại sau',
      );
    }
    const chainByUid = new Map(onChain.map((mark) => [mark.certUid, mark]));
    const batchIds = Array.from(
      new Set(
        rows
          .map((r) => r.revocationBatchId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const batchTrees = new Map<
      string,
      { merkleRoot: string; proofs: Map<string, MerkleProofStep[]> }
    >();
    if (batchIds.length > 0 && this.batches) {
      const loadedBatches = await this.batches.find({
        where: { id: In(batchIds) },
      });
      for (const batch of loadedBatches) {
        if (Array.isArray(batch.certUids) && batch.certUids.length > 0) {
          const tree = buildRevocationTree(batch.certUids);
          batchTrees.set(batch.id, {
            merkleRoot: batch.merkleRoot,
            proofs: tree.proofs,
          });
        }
      }
    }

    const revokedAssertions: Array<{
      id: string;
      revocationReason: string;
      revokedAt: string | null;
      revocationTxid: string | null;
      revocationMerkleRoot?: string;
      revocationProof?: MerkleProofStep[];
    }> = rows.map((row) => {
      const uid = row.certUid?.toLowerCase();
      const mark = uid ? chainByUid.get(uid) : undefined;
      if (uid) chainByUid.delete(uid);
      const batchTree = row.revocationBatchId
        ? batchTrees.get(row.revocationBatchId)
        : undefined;
      const merkleRoot = batchTree?.merkleRoot || mark?.merkleRoot;
      const proof = (uid && batchTree?.proofs.get(uid)) || mark?.proof;
      const entry: {
        id: string;
        revocationReason: string;
        revokedAt: string | null;
        revocationTxid: string | null;
        revocationMerkleRoot?: string;
        revocationProof?: MerkleProofStep[];
      } = {
        id: row.certUid ? `urn:uuid:${row.certUid}` : row.id,
        revocationReason: REVOCATION_REASON,
        revokedAt: row.revokedAt?.toISOString() || null,
        revocationTxid: row.revocationTxid || mark?.txid || null,
      };
      if (merkleRoot && proof) {
        entry.revocationMerkleRoot = merkleRoot;
        entry.revocationProof = proof;
      }
      return entry;
    });
    // Dấu trên chuỗi mà CSDL không còn ghi nhận (bị xóa, khôi phục từ bản sao cũ...).
    for (const mark of [...chainByUid.values()].sort(
      (a, b) => b.height - a.height,
    )) {
      const entry: {
        id: string;
        revocationReason: string;
        revokedAt: string | null;
        revocationTxid: string | null;
        revocationMerkleRoot?: string;
        revocationProof?: MerkleProofStep[];
      } = {
        id: `urn:uuid:${mark.certUid}`,
        revocationReason: REVOCATION_REASON,
        revokedAt: mark.time ? new Date(mark.time * 1000).toISOString() : null,
        revocationTxid: mark.txid,
      };
      if (mark.merkleRoot && mark.proof) {
        entry.revocationMerkleRoot = mark.merkleRoot;
        entry.revocationProof = mark.proof;
      }
      revokedAssertions.push(entry);
    }
    return {
      '@context': 'https://w3id.org/openbadges/v2',
      id: `${base}/api/blockcerts/issuers/kma/revocation-list.json`,
      type: 'RevocationList',
      issuer: `${base}/api/blockcerts/issuers/kma/profile.json`,
      revokedAssertions,
    };
  }
}
