import * as crypto from 'crypto';

// Khóa nhận văn bằng của người học: secp256k1, địa chỉ P2PKH trên regtest (tiền tố phiên bản 0x6f).
// Người học tự sinh khóa ở trình duyệt; backend chỉ nhận khóa công khai và chữ ký chứng minh sở hữu.

const P = BigInt(
  '0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f',
);
const REGTEST_P2PKH_VERSION = 0x6f;
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const CHALLENGE_PREFIX = 'KMA Blockcerts - dang ky khoa nhan van bang';

function sha256(data: Buffer) {
  return crypto.createHash('sha256').update(data).digest();
}

function base58check(payload: Buffer) {
  const data = Buffer.concat([payload, sha256(sha256(payload)).subarray(0, 4)]);
  let n = BigInt('0x' + data.toString('hex'));
  let out = '';
  while (n > 0n) {
    out = BASE58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const byte of data) {
    if (byte !== 0) break;
    out = '1' + out;
  }
  return out;
}

const REGTEST_P2SH_VERSION = 0xc4;

/** Địa chỉ regtest hợp lệ: giải mã base58, đủ 25 byte, tiền tố P2PKH/P2SH regtest và mã kiểm lỗi 4 byte khớp. */
export function isRegtestAddress(address: string) {
  let n = 0n;
  for (const ch of address) {
    const digit = BASE58.indexOf(ch);
    if (digit < 0) return false;
    n = n * 58n + BigInt(digit);
  }
  const hex = n.toString(16);
  const body = Buffer.from(hex.length % 2 ? '0' + hex : hex, 'hex');
  const zeros = address.length - address.replace(/^1+/, '').length;
  const data = Buffer.concat([Buffer.alloc(zeros), body]);
  if (data.length !== 25) return false;
  const payload = data.subarray(0, 21);
  return (
    (payload[0] === REGTEST_P2PKH_VERSION ||
      payload[0] === REGTEST_P2SH_VERSION) &&
    sha256(sha256(payload)).subarray(0, 4).equals(data.subarray(21))
  );
}

function modPow(base: bigint, exp: bigint, mod: bigint) {
  let result = 1n;
  base %= mod;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % mod;
    base = (base * base) % mod;
    exp >>= 1n;
  }
  return result;
}

/** Khóa công khai nén (33 byte, tiền tố 02/03). Trả null nếu không phải điểm trên đường cong. */
export function parseCompressedPublicKey(hex: string) {
  if (!/^0[23][0-9a-f]{64}$/.test(hex)) return null;
  const x = BigInt('0x' + hex.slice(2));
  if (x >= P) return null;
  const rhs = (modPow(x, 3n, P) + 7n) % P;
  let y = modPow(rhs, (P + 1n) / 4n, P);
  if ((y * y) % P !== rhs) return null;
  if ((y & 1n) !== BigInt(hex.slice(0, 2) === '03' ? 1 : 0)) y = P - y;
  const toB64 = (v: bigint) =>
    Buffer.from(v.toString(16).padStart(64, '0'), 'hex').toString('base64url');
  return crypto.createPublicKey({
    key: { kty: 'EC', crv: 'secp256k1', x: toB64(x), y: toB64(y) },
    format: 'jwk',
  });
}

/** Địa chỉ P2PKH regtest = Base58Check(0x6f || RIPEMD160(SHA256(khóa công khai nén))). */
export function regtestP2pkhAddress(compressedPublicKeyHex: string) {
  const hash160 = crypto
    .createHash('ripemd160')
    .update(sha256(Buffer.from(compressedPublicKeyHex, 'hex')))
    .digest();
  return base58check(
    Buffer.concat([Buffer.from([REGTEST_P2PKH_VERSION]), hash160]),
  );
}

/** Chữ ký ECDSA dạng compact (r||s, 64 byte) trên SHA-256 của chuỗi thử thách. */
export function verifyChallengeSignature(
  compressedPublicKeyHex: string,
  challenge: string,
  signatureHex: string,
) {
  const key = parseCompressedPublicKey(compressedPublicKeyHex);
  if (!key || !/^[0-9a-f]{128}$/.test(signatureHex)) return false;
  return crypto.verify(
    'sha256',
    Buffer.from(challenge, 'utf8'),
    { key, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signatureHex, 'hex'),
  );
}

function challengeMac(challenge: string, secret: string) {
  return crypto.createHmac('sha256', secret).update(challenge).digest('hex');
}

/** Chuỗi thử thách không lưu trạng thái: gắn với tài khoản, có hạn dùng và được backend ký HMAC. */
export function createChallenge(
  userId: string,
  secret: string,
  now = Date.now(),
) {
  const challenge = [
    CHALLENGE_PREFIX,
    userId,
    String(now + CHALLENGE_TTL_MS),
    crypto.randomBytes(16).toString('hex'),
  ].join('|');
  return { challenge, mac: challengeMac(challenge, secret) };
}

export function checkChallenge(
  challenge: string,
  mac: string,
  userId: string,
  secret: string,
  now = Date.now(),
) {
  const expected = Buffer.from(challengeMac(challenge, secret), 'hex');
  const given = Buffer.from(/^[0-9a-f]{64}$/.test(mac) ? mac : '', 'hex');
  if (
    given.length !== expected.length ||
    !crypto.timingSafeEqual(given, expected)
  ) {
    return 'Chuỗi thử thách không do hệ thống cấp';
  }
  const [prefix, owner, expiresAt] = challenge.split('|');
  if (prefix !== CHALLENGE_PREFIX || owner !== userId) {
    return 'Chuỗi thử thách không thuộc tài khoản này';
  }
  if (!(Number(expiresAt) > now)) return 'Chuỗi thử thách đã hết hạn';
  return null;
}
