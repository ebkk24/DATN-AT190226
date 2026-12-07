import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

type RpcEnvelope<T> = { result?: T; error?: { code: number; message: string } };
type ChainTx = {
  txid: string;
  vin?: Array<{ coinbase?: string; prevout?: { scriptPubKey?: { address?: string } } }>;
  vout?: Array<{ scriptPubKey?: { type?: string; hex?: string } }>;
};
type ChainBlock = { hash: string; time?: number; tx: ChainTx[] };

export type ChainRevocation = { txid: string; height: number; blockhash: string; time?: number };

/**
 * Chỉ mục dấu REVOKE:<certUid> trên sổ cái, dựng bằng các lệnh RPC chỉ đọc.
 * Chỉ nhận giao dịch tiêu tiền từ địa chỉ phát hành (ISSUING_ADDRESS) để kẻ khác
 * không tự ghi dấu thu hồi giả; quét tăng dần và quét lại từ đầu khi chuỗi tổ chức lại.
 */
@Injectable()
export class RevocationChainIndex implements OnModuleInit {
  private readonly logger = new Logger(RevocationChainIndex.name);
  private found = new Map<string, ChainRevocation>();
  private scannedHeight = -1;
  private scannedHash: string | null = null;
  private syncing: Promise<void> | null = null;

  onModuleInit() {
    if (process.env.REVOCATION_CHAIN_INDEX_WARMUP === 'false') return;
    void this.sync().catch((error) =>
      this.logger.warn(`Chưa dựng được chỉ mục thu hồi trên chuỗi: ${error?.message || error}`),
    );
  }

  async lookup(certUid: string): Promise<ChainRevocation | null> {
    await this.sync();
    return this.found.get(certUid.toLowerCase()) ?? null;
  }

  /** Toàn bộ dấu thu hồi hợp lệ đã thấy trên chuỗi, dùng để dựng danh sách thu hồi công bố. */
  async entries(): Promise<Array<ChainRevocation & { certUid: string }>> {
    await this.sync();
    return [...this.found].map(([certUid, mark]) => ({ certUid, ...mark }));
  }

  private sync(): Promise<void> {
    if (!this.syncing) {
      this.syncing = this.doSync().finally(() => {
        this.syncing = null;
      });
    }
    return this.syncing;
  }

  private startHeight(): number {
    const value = Number(process.env.REVOCATION_SCAN_START_HEIGHT || 0);
    return Number.isInteger(value) && value >= 0 ? value : 0;
  }

  private reset() {
    this.found = new Map();
    this.scannedHeight = -1;
    this.scannedHash = null;
  }

  private async doSync() {
    const issuer = process.env.ISSUING_ADDRESS;
    if (!issuer) throw new Error('Thiếu ISSUING_ADDRESS để xác thực dấu thu hồi trên chuỗi');
    const tip = await this.rpc<number>('getblockcount');
    if (this.scannedHeight > tip) {
      this.reset();
    } else if (this.scannedHash) {
      const current = await this.rpc<string>('getblockhash', [this.scannedHeight]);
      if (current !== this.scannedHash) {
        this.logger.warn(`Chuỗi tổ chức lại tại khối ${this.scannedHeight}; quét lại chỉ mục thu hồi`);
        this.reset();
      }
    }
    for (let height = Math.max(this.scannedHeight + 1, this.startHeight()); height <= tip; height++) {
      const hash = await this.rpc<string>('getblockhash', [height]);
      // Mức chi tiết 3 kèm prevout, nên biết được địa chỉ của khoản tiền bị tiêu.
      const block = await this.rpc<ChainBlock>('getblock', [hash, 3]);
      for (const tx of block.tx.slice(1)) this.inspect(tx, height, hash, block.time, issuer);
      this.scannedHeight = height;
      this.scannedHash = hash;
    }
  }

  private inspect(tx: ChainTx, height: number, blockhash: string, time: number | undefined, issuer: string) {
    const fromIssuer = (tx.vin || []).some(
      (input) => !input.coinbase && input.prevout?.scriptPubKey?.address === issuer,
    );
    if (!fromIssuer) return;
    for (const output of tx.vout || []) {
      if (output.scriptPubKey?.type !== 'nulldata') continue;
      const data = this.pushData(output.scriptPubKey.hex || '');
      const match = data && /^REVOKE:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(data.toString('utf8'));
      if (match && !this.found.has(match[1].toLowerCase())) {
        this.found.set(match[1].toLowerCase(), { txid: tx.txid, height, blockhash, time });
      }
    }
  }

  /** Lấy dữ liệu của lệnh đẩy duy nhất sau OP_RETURN (0x6a). */
  private pushData(scriptHex: string): Buffer | null {
    const script = Buffer.from(scriptHex, 'hex');
    if (script.length < 2 || script[0] !== 0x6a) return null;
    let length = script[1];
    let offset = 2;
    if (length === 0x4c) {
      length = script[2];
      offset = 3;
    } else if (length > 0x4b) {
      return null;
    }
    return script.length === offset + length ? script.subarray(offset) : null;
  }

  private async rpc<T>(method: string, params: unknown[] = []): Promise<T> {
    const base = (process.env.BITCOIN_RPC_URL || 'http://127.0.0.1:18443').replace(/\/$/, '');
    const user = process.env.BITCOIN_RPC_USER || 'datn_rpc';
    const password = process.env.BITCOIN_RPC_PASSWORD || '';
    const response = await fetch(base, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'datn-revocation-index', method, params }),
      signal: AbortSignal.timeout(30_000),
    });
    const payload = (await response.json()) as RpcEnvelope<T>;
    if (!response.ok || payload.error) {
      throw new Error(payload.error?.message || `Bitcoin RPC HTTP ${response.status}`);
    }
    return payload.result as T;
  }
}
