import { MigrationInterface, QueryRunner } from 'typeorm';

/** Thu hồi hai bước: Maker đề nghị (revocation_requested), Checker khác duyệt hoặc từ chối. */
export class RevocationRequest1790500000000 implements MigrationInterface {
  name = 'RevocationRequest1790500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "issued_certificates" ADD COLUMN IF NOT EXISTS "revocationRequestedBy" varchar(255)`);
    await queryRunner.query(`ALTER TABLE "issued_certificates" ADD COLUMN IF NOT EXISTS "revocationRequestedAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "issued_certificates" DROP CONSTRAINT IF EXISTS "CHK_issued_status"`);
    await queryRunner.query(`ALTER TABLE "issued_certificates" ADD CONSTRAINT "CHK_issued_status" CHECK ("status" IN ('pending_approval','approved','queued','processing','issued','revocation_requested','revocation_pending','revocation_reconciliation_required','revoked','rejected','failed'))`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "issued_certificates" SET "status" = 'issued' WHERE "status" = 'revocation_requested'`);
    await queryRunner.query(`ALTER TABLE "issued_certificates" DROP CONSTRAINT IF EXISTS "CHK_issued_status"`);
    await queryRunner.query(`ALTER TABLE "issued_certificates" ADD CONSTRAINT "CHK_issued_status" CHECK ("status" IN ('pending_approval','approved','queued','processing','issued','revocation_pending','revocation_reconciliation_required','revoked','rejected','failed'))`);
    await queryRunner.query(`ALTER TABLE "issued_certificates" DROP COLUMN IF EXISTS "revocationRequestedAt"`);
    await queryRunner.query(`ALTER TABLE "issued_certificates" DROP COLUMN IF EXISTS "revocationRequestedBy"`);
  }
}
