import { createHash } from 'crypto';
import {
  buildRevocationTree,
  revocationLeafHash,
  verifyRevocationProof,
} from './revocation-merkle';

function sha256(buf: Buffer): Buffer {
  return createHash('sha256').update(buf).digest();
}

describe('revocation-merkle', () => {
  const uid1 = '11111111-1111-4111-8111-111111111111';
  const uid2 = '22222222-2222-4222-8222-222222222222';
  const uid3 = '33333333-3333-4333-8333-333333333333';
  const uid4 = '44444444-4444-4444-8444-444444444444';
  const uid5 = '55555555-5555-4555-8555-555555555555';

  it('1 lá: gốc bằng chính lá', () => {
    const tree = buildRevocationTree([uid1]);
    expect(tree.root).toBe(revocationLeafHash(uid1).toString('hex'));
    expect(verifyRevocationProof(uid1, tree.proofs.get(uid1)!, tree.root)).toBe(
      true,
    );
  });

  it('2 lá: root = sha256(lá_nhỏ || lá_lớn)', () => {
    const tree = buildRevocationTree([uid2, uid1]);
    const expected = sha256(
      Buffer.concat([revocationLeafHash(uid1), revocationLeafHash(uid2)]),
    ).toString('hex');
    expect(tree.root).toBe(expected);
    expect(verifyRevocationProof(uid1, tree.proofs.get(uid1)!, tree.root)).toBe(
      true,
    );
    expect(verifyRevocationProof(uid2, tree.proofs.get(uid2)!, tree.root)).toBe(
      true,
    );
  });

  it('3 lá: nút lẻ đưa thẳng lên tầng trên, không nhân đôi', () => {
    const tree = buildRevocationTree([uid3, uid1, uid2]);
    const h12 = sha256(
      Buffer.concat([revocationLeafHash(uid1), revocationLeafHash(uid2)]),
    );
    const expected = sha256(
      Buffer.concat([h12, revocationLeafHash(uid3)]),
    ).toString('hex');
    expect(tree.root).toBe(expected);
    for (const uid of [uid1, uid2, uid3]) {
      expect(verifyRevocationProof(uid, tree.proofs.get(uid)!, tree.root)).toBe(
        true,
      );
    }
  });

  it('5 lá: mọi proof đều verify đúng và đổi thứ tự đầu vào cho cùng gốc', () => {
    const treeA = buildRevocationTree([uid1, uid2, uid3, uid4, uid5]);
    const treeB = buildRevocationTree([uid5, uid2, uid4, uid1, uid3]);
    expect(treeA.root).toBe(treeB.root);
    expect(treeA.leaves).toEqual(treeB.leaves);

    for (const uid of [uid1, uid2, uid3, uid4, uid5]) {
      expect(
        verifyRevocationProof(uid, treeA.proofs.get(uid)!, treeA.root),
      ).toBe(true);
    }

    const tampered = '11111111-1111-4111-8111-111111111112';
    expect(
      verifyRevocationProof(tampered, treeA.proofs.get(uid1)!, treeA.root),
    ).toBe(false);
  });
});
