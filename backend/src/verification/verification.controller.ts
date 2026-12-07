import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { VerificationService } from './verification.service';
import { VerifyCertificateDto } from './dto/verify-certificate.dto';

@Controller('api/verify')
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  // Trạng thái nghiệp vụ nằm trong body; endpoint xử lý thành công luôn trả HTTP 200.
  // Mỗi yêu cầu khởi chạy một container Verifier, nên giới hạn riêng để tránh cạn tài nguyên.
  @Throttle({
    default: {
      limit: Number(process.env.VERIFY_THROTTLE_LIMIT || 30),
      ttl: 60000,
    },
  })
  @Post()
  @HttpCode(HttpStatus.OK)
  verify(@Body() dto: VerifyCertificateDto) {
    return this.verification.verify(dto);
  }
}
