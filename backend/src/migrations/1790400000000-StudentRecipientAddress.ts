import { MigrationInterface, QueryRunner } from 'typeorm';

/** Địa chỉ nhận văn bằng do chính người học đăng ký (khóa riêng giữ ở phía người học). */
export class StudentRecipientAddress1790400000000 implements MigrationInterface {
  name = 'StudentRecipientAddress1790400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN "recipientAddress" character varying(64)`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN "recipientAddressRegisteredAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_users_recipient_address" ON "users" ("recipientAddress") WHERE "recipientAddress" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_users_recipient_address"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "recipientAddressRegisteredAt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "recipientAddress"`,
    );
  }
}
