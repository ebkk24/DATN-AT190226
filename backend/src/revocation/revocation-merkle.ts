import { createHash } from 'crypto';

export type MerkleProofStep = { left?: string; right?: string };

export type RevocationMerkleTree = {
  root: string;
  leaves: string[];
  certUids: string[];
  proofs: Map<string, MerkleProofStep[]>;
};

function sha256(data: Buffer): Buffer {
  return createHash('sha256').update(data).digest();
}

export function revocationLeafHash(certUid: string): Buffer {
  const normalized = certUid.trim().toLowerCase();
  return sha256(Buffer.from(`REVOKE:${normalized}`, 'utf8'));
}

/**
 * Dựng cây Merkle thu hồi xác định theo thứ tự tăng dần của certUid.
 * Nếu một tầng có số nút lẻ, nút cuối được đưa thẳng lên tầng trên (không nhân đôi).
 */
export function buildRevocationTree(certUids: string[]): RevocationMerkleTree {
  const normalized = Array.from(
    new Set(certUids.map((id) => id.trim().toLowerCase()).filter(Boolean)),
  ).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  if (normalized.length === 0) {
    throw new Error('Cần ít nhất 1 certUid để dựng cây Merkle thu hồi');
  }

  const leafBuffers = normalized.map((uid) => revocationLeafHash(uid));
  const leaves = leafBuffers.map((buf) => buf.toString('hex'));
  const proofs = new Map<string, MerkleProofStep[]>(
    normalized.map((uid) => [uid, []]),
  );

  // Theo dõi danh sách các certUid thuộc từng nút ở tầng hiện tại để cộng dồn proof.
  let level: Array<{ hash: Buffer; members: string[] }> = normalized.map(
    (uid, idx) => ({
      hash: leafBuffers[idx],
      members: [uid],
    }),
  );

  while (level.length > 1) {
    const nextLevel: Array<{ hash: Buffer; members: string[] }> = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 >= level.length) {
        // Số nút lẻ: đưa thẳng nút cuối lên tầng trên, không nhân đôi.
        nextLevel.push(level[i]);
        continue;
      }
      const left = level[i];
      const right = level[i + 1];
      const leftHex = left.hash.toString('hex');
      const rightHex = right.hash.toString('hex');

      for (const uid of left.members) {
        proofs.get(uid)!.push({ right: rightHex });
      }
      for (const uid of right.members) {
        proofs.get(uid)!.push({ left: leftHex });
      }

      nextLevel.push({
        hash: sha256(Buffer.concat([left.hash, right.hash])),
        members: [...left.members, ...right.members],
      });
    }
    level = nextLevel;
  }

  return {
    root: level[0].hash.toString('hex'),
    leaves,
    certUids: normalized,
    proofs,
  };
}

export function verifyRevocationProof(
  certUid: string,
  proof: MerkleProofStep[],
  root: string,
): boolean {
  if (!certUid || !root || !/^[0-9a-f]{64}$/i.test(root)) {
    return false;
  }
  let current = revocationLeafHash(certUid);
  for (const step of proof) {
    if (step.left && !step.right) {
      if (!/^[0-9a-f]{64}$/i.test(step.left)) return false;
      current = sha256(Buffer.concat([Buffer.from(step.left, 'hex'), current]));
    } else if (step.right && !step.left) {
      if (!/^[0-9a-f]{64}$/i.test(step.right)) return false;
      current = sha256(
        Buffer.concat([current, Buffer.from(step.right, 'hex')]),
      );
    } else {
      return false;
    }
  }
  return current.toString('hex') === root.toLowerCase();
}
