import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuditModule } from '../audit/audit.module';
import { DemoController } from './demo.controller';
import { DemoService } from './demo.service';

// Dọn dữ liệu nghiệp vụ giữa các lượt trình diễn; chỉ bật khi DEMO_RESET_ENABLED=true.
@Module({
  imports: [BullModule.registerQueue({ name: 'issuance' }), AuditModule],
  controllers: [DemoController],
  providers: [DemoService],
})
export class DemoModule {}
