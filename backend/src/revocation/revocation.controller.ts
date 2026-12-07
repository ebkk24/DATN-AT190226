import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { Roles, RolesGuard } from '../auth/roles.guard';
import {
  CheckRevocationDto,
  RevocationRequestDto,
  RevokeBatchDto,
  RevokeDto,
} from './revocation.dto';
import { RevocationService } from './revocation.service';

type AuthUser = { userId: string; username: string; role: string };

@Controller('api/revoke')
export class RevocationController {
  constructor(private readonly svc: RevocationService) {}

  // Tra cứu công khai theo certUid; route tĩnh phải đứng trước :id.
  @Post('check')
  check(@Body() dto: CheckRevocationDto) {
    return this.svc.isRevoked(dto.certUid);
  }

  // Bước 2 (lô): Checker duyệt thu hồi nhiều văn bằng trong một giao dịch RVKB.
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Post('batch')
  async revokeBatch(@Body() dto: RevokeBatchDto, @Req() req: Request) {
    const user = req.user as AuthUser;
    return this.svc.revokeBatch(dto.ids, dto.reason || '', user.username);
  }

  // Bước 1: Maker đề nghị thu hồi.
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Post(':id/request')
  request(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: RevocationRequestDto,
    @Req() req: Request,
  ) {
    const user = req.user as AuthUser;
    return this.svc.requestRevocation(id, dto.reason, user.username);
  }

  // Checker từ chối đề nghị thu hồi.
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Post(':id/reject')
  reject(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: RevokeDto,
    @Req() req: Request,
  ) {
    const user = req.user as AuthUser;
    return this.svc.rejectRevocation(id, dto.reason || '', user.username);
  }

  // Bước 2: Checker duyệt đề nghị và ghi giao dịch REVOKE lên chuỗi.
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Post(':id')
  async revoke(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: RevokeDto,
    @Req() req: Request,
  ) {
    const user = req.user as AuthUser;
    return this.svc.revoke(id, dto.reason || '', user.username);
  }
}
