import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type RevocationBatchStatus =
  'prepared' | 'broadcast' | 'confirmed' | 'reconciliation_required';

@Entity('revocation_batches')
export class RevocationBatch {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  merkleRoot: string;

  @Column({ type: 'jsonb' })
  certUids: string[];

  @Column({ type: 'varchar', length: 40, default: 'prepared' })
  status: RevocationBatchStatus;

  @Column({ type: 'text', nullable: true })
  rawTransaction?: string | null;

  @Column({ type: 'varchar', length: 64, unique: true, nullable: true })
  txid?: string | null;

  @Column({ type: 'integer', default: 0 })
  attemptCount: number;

  @Column({ type: 'text', nullable: true })
  error?: string | null;

  @Column({ type: 'varchar', length: 255 })
  approvedBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt?: Date | null;
}
