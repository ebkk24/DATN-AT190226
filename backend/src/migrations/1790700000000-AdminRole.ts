import { MigrationInterface, QueryRunner } from 'typeorm';

// Thêm vai trò admin (quản trị hệ thống) để tách việc quản lý tài khoản khỏi Checker.
export class AdminRole1790700000000 implements MigrationInterface {
  name = 'AdminRole1790700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "CHK_users_role"`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "CHK_users_role" CHECK ("role" IN ('maker','checker','student','admin'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "CHK_users_role"`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "CHK_users_role" CHECK ("role" IN ('maker','checker','student'))`,
    );
  }
}
