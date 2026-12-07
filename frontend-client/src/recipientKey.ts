// Sinh khóa nhận văn bằng ngay trên trình duyệt của người học: khóa riêng không gửi lên máy chủ.
// Dùng bản ký đồng bộ của noble vì cổng chạy HTTP nên trình duyệt không cấp crypto.subtle;
// khóa riêng vẫn lấy từ crypto.getRandomValues.
import * as secp from "@noble/secp256k1";
import { hmac } from "@noble/hashes/hmac.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";

secp.hashes.sha256 = sha256;
secp.hashes.hmacSha256 = (key, message) => hmac(sha256, key, message);

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const REGTEST_P2PKH_VERSION = 0x6f;
const REGTEST_WIF_VERSION = 0xef;

function concat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function base58check(payload: Uint8Array) {
  const data = concat(payload, sha256(sha256(payload)).slice(0, 4));
  let n = BigInt(`0x${toHex(data)}`);
  let out = "";
  while (n > 0n) { out = BASE58[Number(n % 58n)] + out; n /= 58n; }
  for (const byte of data) { if (byte !== 0) break; out = `1${out}`; }
  return out;
}

export type RecipientKeyPair = {
  address: string;
  publicKey: string;
  privateKeyWif: string;
  secretKey: Uint8Array;
};

export function generateRecipientKey(): RecipientKeyPair {
  const secretKey = secp.utils.randomSecretKey();
  const publicKey = secp.getPublicKey(secretKey, true);
  const address = base58check(concat(Uint8Array.of(REGTEST_P2PKH_VERSION), ripemd160(sha256(publicKey))));
  // WIF cho khóa nén: phiên bản 0xef (testnet/regtest) || khóa riêng || 0x01.
  const privateKeyWif = base58check(concat(Uint8Array.of(REGTEST_WIF_VERSION), secretKey, Uint8Array.of(0x01)));
  return { address, publicKey: toHex(publicKey), privateKeyWif, secretKey };
}

/** Chữ ký ECDSA compact (r||s) trên SHA-256 của chuỗi thử thách, khớp cách backend kiểm tra. */
export function signChallenge(challenge: string, secretKey: Uint8Array) {
  return toHex(secp.sign(new TextEncoder().encode(challenge), secretKey));
}

export function backupFile(key: RecipientKeyPair, username: string) {
  return JSON.stringify({
    note: "Tệp sao lưu khóa nhận văn bằng. Giữ bí mật, không gửi cho bất kỳ ai; mất tệp này thì không chứng minh được quyền sở hữu văn bằng.",
    username,
    network: "bitcoin-regtest",
    address: key.address,
    publicKey: key.publicKey,
    privateKeyWif: key.privateKeyWif,
    createdAt: new Date().toISOString(),
  }, null, 2);
}
