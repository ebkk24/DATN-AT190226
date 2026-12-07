import { RevocationChainIndex } from './revocation-chain-index';

const ISSUER = 'myFN5aF1NpvPeyediipicfsvD2QGVU3D5M';
const UID = '9e1a435c-5729-413c-afe7-2d4ee32983ff';

function opReturn(text: string) {
  const data = Buffer.from(text, 'utf8');
  return `6a${data.length.toString(16).padStart(2, '0')}${data.toString('hex')}`;
}

function revokeTx(txid: string, from: string, text = `REVOKE:${UID}`) {
  return {
    txid,
    vin: [{ prevout: { scriptPubKey: { address: from } } }],
    vout: [
      { scriptPubKey: { type: 'pubkeyhash', hex: '76a914' } },
      { scriptPubKey: { type: 'nulldata', hex: opReturn(text) } },
    ],
  };
}

const coinbase = { txid: 'cb', vin: [{ coinbase: '01' }], vout: [] };

/** Giả lập nút Bitcoin: chain[h] = { hash, tx }. */
function mockNode(chain: Array<{ hash: string; tx: any[] }>) {
  const calls: string[] = [];
  (global as any).fetch = jest.fn(async (_url: string, options: any) => {
    const { method, params } = JSON.parse(options.body);
    calls.push(method);
    let result: unknown;
    if (method === 'getblockcount') result = chain.length - 1;
    if (method === 'getblockhash') result = chain[params[0]].hash;
    if (method === 'getblock') result = chain.find((b) => b.hash === params[0]);
    return { ok: true, json: async () => ({ result }) };
  });
  return calls;
}

describe('RevocationChainIndex', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.ISSUING_ADDRESS = ISSUER;
  });
  afterEach(() => {
    process.env = { ...env };
    delete (global as any).fetch;
  });

  it('tìm thấy dấu REVOKE do địa chỉ phát hành ký', async () => {
    mockNode([
      { hash: 'h0', tx: [coinbase] },
      { hash: 'h1', tx: [coinbase, revokeTx('tx-revoke', ISSUER)] },
    ]);
    const index = new RevocationChainIndex();
    await expect(index.lookup(UID.toUpperCase())).resolves.toEqual({
      txid: 'tx-revoke',
      height: 1,
      blockhash: 'h1',
    });
  });

  it('bỏ qua dấu REVOKE giả do địa chỉ khác ghi', async () => {
    mockNode([
      { hash: 'h0', tx: [coinbase] },
      { hash: 'h1', tx: [coinbase, revokeTx('tx-fake', 'mqA7G1fWyrTGGBuwEVicAkwmYNbcTKJuKd')] },
    ]);
    await expect(new RevocationChainIndex().lookup(UID)).resolves.toBeNull();
  });

  it('chỉ quét các khối mới ở lần tra cứu sau', async () => {
    const chain: Array<{ hash: string; tx: any[] }> = [
      { hash: 'h0', tx: [coinbase] },
      { hash: 'h1', tx: [coinbase] },
    ];
    const calls = mockNode(chain);
    const index = new RevocationChainIndex();
    await index.lookup(UID);
    chain.push({ hash: 'h2', tx: [coinbase, revokeTx('tx-new', ISSUER)] });
    calls.length = 0;
    await expect(index.lookup(UID)).resolves.toMatchObject({ txid: 'tx-new', height: 2 });
    expect(calls.filter((m) => m === 'getblock')).toHaveLength(1);
  });

  it('quét lại khi chuỗi tổ chức lại và bỏ dấu ở khối bị thay', async () => {
    const chain: Array<{ hash: string; tx: any[] }> = [
      { hash: 'h0', tx: [coinbase] },
      { hash: 'h1', tx: [coinbase, revokeTx('tx-orphan', ISSUER)] },
    ];
    mockNode(chain);
    const index = new RevocationChainIndex();
    await expect(index.lookup(UID)).resolves.toMatchObject({ txid: 'tx-orphan' });
    chain[1] = { hash: 'h1b', tx: [coinbase] };
    await expect(index.lookup(UID)).resolves.toBeNull();
  });

  it('liệt kê mọi dấu thu hồi kèm thời điểm khối', async () => {
    mockNode([
      { hash: 'h0', tx: [coinbase] },
      { hash: 'h1', time: 1795000000, tx: [coinbase, revokeTx('tx-revoke', ISSUER)] } as any,
    ]);
    await expect(new RevocationChainIndex().entries()).resolves.toEqual([
      { certUid: UID, txid: 'tx-revoke', height: 1, blockhash: 'h1', time: 1795000000 },
    ]);
  });

  it('báo lỗi khi thiếu địa chỉ phát hành để xác thực', async () => {
    delete process.env.ISSUING_ADDRESS;
    mockNode([{ hash: 'h0', tx: [coinbase] }]);
    await expect(new RevocationChainIndex().lookup(UID)).rejects.toThrow('ISSUING_ADDRESS');
  });
});
