import * as crypto from 'crypto';
import {
  checkChallenge,
  createChallenge,
  parseCompressedPublicKey,
  regtestP2pkhAddress,
  verifyChallengeSignature,
} from './recipient-key';

// Vector chuẩn: khóa riêng = 1, khóa công khai nén là điểm sinh G.
const G_COMPRESSED =
  '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';

function newKeyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'secp256k1',
  });
  const jwk = publicKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x!, 'base64url');
  const yOdd = Buffer.from(jwk.y!, 'base64url')[31] & 1;
  const compressed = Buffer.concat([Buffer.from([yOdd ? 3 : 2]), x]).toString(
    'hex',
  );
  return { privateKey, compressed };
}

function signCompact(privateKey: crypto.KeyObject, message: string) {
  return crypto
    .sign('sha256', Buffer.from(message), {
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    })
    .toString('hex');
}

describe('recipient-key', () => {
  it('tính đúng địa chỉ P2PKH regtest của khóa công khai G', () => {
    // hash160(G nén) = 751e76e8199196d454941c45d1b3a323f1433bd6
    expect(regtestP2pkhAddress(G_COMPRESSED)).toBe(
      'mrCDrCybB6J1vRfbwM5hemdJz73FwDBC8r',
    );
  });

  it('từ chối khóa không nén, sai độ dài hoặc không nằm trên đường cong', () => {
    expect(parseCompressedPublicKey('04' + 'a'.repeat(128))).toBeNull();
    expect(parseCompressedPublicKey('02abcd')).toBeNull();
    expect(parseCompressedPublicKey('02' + '0'.repeat(63) + '5')).toBeNull();
  });

  it('chấp nhận chữ ký đúng và từ chối chữ ký trên chuỗi khác hoặc bằng khóa khác', () => {
    const a = newKeyPair();
    const b = newKeyPair();
    const sig = signCompact(a.privateKey, 'thu thach');
    expect(verifyChallengeSignature(a.compressed, 'thu thach', sig)).toBe(true);
    expect(verifyChallengeSignature(a.compressed, 'thu thach khac', sig)).toBe(
      false,
    );
    expect(verifyChallengeSignature(b.compressed, 'thu thach', sig)).toBe(
      false,
    );
  });

  it('chuỗi thử thách gắn với tài khoản, có hạn dùng và không sửa được', () => {
    const now = 1_000_000;
    const { challenge, mac } = createChallenge('user-1', 'bi-mat', now);
    expect(
      checkChallenge(challenge, mac, 'user-1', 'bi-mat', now + 1000),
    ).toBeNull();
    expect(checkChallenge(challenge, mac, 'user-2', 'bi-mat', now)).toMatch(
      'không thuộc',
    );
    expect(
      checkChallenge(challenge, mac, 'user-1', 'bi-mat', now + 6 * 60 * 1000),
    ).toMatch('hết hạn');
    expect(
      checkChallenge(challenge + 'x', mac, 'user-1', 'bi-mat', now),
    ).toMatch('không do hệ thống');
    expect(checkChallenge(challenge, mac, 'user-1', 'khac', now)).toMatch(
      'không do hệ thống',
    );
  });
});
