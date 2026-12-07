import { MigrationInterface, QueryRunner } from 'typeorm';

/** Thu hồi theo lô bằng cây Merkle (RVKB:<merkleRoot>). */
export class RevocationBatch1790600000000 implements MigrationInterface {
  name = 'RevocationBatch1790600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "revocation_batches" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "merkleRoot" varchar(64) NOT NULL,
        "certUids" jsonb NOT NULL,
        "status" varchar(40) NOT NULL DEFAULT 'prepared',
        "rawTransaction" text,
        "txid" varchar(64),
        "attemptCount" integer NOT NULL DEFAULT 0,
        "error" text,
        "approvedBy" varchar(255) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "confirmedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_revocation_batches_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_revocation_batches_merkleRoot" UNIQUE ("merkleRoot"),
        CONSTRAINT "UQ_revocation_batches_txid" UNIQUE ("txid")
      )
    `);
    await queryRunner.query(
      `ALTER TABLE "issued_certificates" ADD COLUMN IF NOT EXISTS "revocationBatchId" uuid`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_issued_certificates_revocationBatchId" ON "issued_certificates" ("revocationBatchId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_issued_certificates_revocationBatchId"`,
    );
    await queryRunner.query(
      `ALTER TABLE "issued_certificates" DROP COLUMN IF EXISTS "revocationBatchId"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "revocation_batches"`);
  }
}
