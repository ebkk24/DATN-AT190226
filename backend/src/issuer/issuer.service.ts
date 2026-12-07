import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IssuedCertificate } from '../issuance/issuance.entity';
import { ChainRevocation, RevocationChainIndex } from '../revocation/revocation-chain-index';

const REVOCATION_REASON = 'Chứng thư đã bị thu hồi';

@Injectable()
export class IssuerService {
  private readonly logger = new Logger(IssuerService.name);

  constructor(
    @InjectRepository(IssuedCertificate)
    private readonly certificates: Repository<IssuedCertificate>,
    private readonly revocationChain: RevocationChainIndex,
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
      this.logger.error(`Không đọc được dấu thu hồi trên sổ cái: ${error?.message || error}`);
      throw new ServiceUnavailableException(
        'Không đối chiếu được dấu thu hồi trên sổ cái; thử lại sau',
      );
    }
    const chainByUid = new Map(onChain.map((mark) => [mark.certUid, mark]));
    const revokedAssertions = rows.map((row) => {
      const uid = row.certUid?.toLowerCase();
      const mark = uid ? chainByUid.get(uid) : undefined;
      if (uid) chainByUid.delete(uid);
      return {
        id: row.certUid ? `urn:uuid:${row.certUid}` : row.id,
        revocationReason: REVOCATION_REASON,
        revokedAt: row.revokedAt?.toISOString() || null,
        revocationTxid: row.revocationTxid || mark?.txid || null,
      };
    });
    // Dấu trên chuỗi mà CSDL không còn ghi nhận (bị xóa, khôi phục từ bản sao cũ...).
    for (const mark of [...chainByUid.values()].sort((a, b) => b.height - a.height)) {
      revokedAssertions.push({
        id: `urn:uuid:${mark.certUid}`,
        revocationReason: REVOCATION_REASON,
        revokedAt: mark.time ? new Date(mark.time * 1000).toISOString() : null,
        revocationTxid: mark.txid,
      });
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
