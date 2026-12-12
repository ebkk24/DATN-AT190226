import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';

// admin: quản trị hệ thống, chỉ quản lý tài khoản Maker/Checker, không tham gia cấp, duyệt, thu hồi.
export type UserRole = 'maker' | 'checker' | 'student' | 'admin';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  username: string;

  @Column({ type: 'varchar', length: 255 })
  passwordHash: string;

  @Column({ type: 'varchar', length: 20 })
  role: UserRole;

  // Họ tên chỉ dùng để hiển thị trên chứng thư, không dùng để phân quyền.
  @Column({ type: 'varchar', length: 255, nullable: true })
  recipientName?: string | null;

  // Định danh nghiệp vụ ổn định và duy nhất của Student.
  @Column({ type: 'varchar', length: 50, nullable: true, unique: true })
  studentCode?: string | null;

  @Column({ type: 'date', nullable: true })
  dateOfBirth?: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  cohort?: string | null;

  // Địa chỉ P2PKH do người học tự sinh khóa và đăng ký (có chữ ký chứng minh sở hữu).
  @Column({ type: 'varchar', length: 64, nullable: true })
  recipientAddress?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  recipientAddressRegisteredAt?: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
