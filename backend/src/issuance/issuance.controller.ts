import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { IssuanceService } from './issuance.service';
import {
  ApproveDto,
  BatchApproveDto,
  BatchIssueRequestDto,
  IssueRequestDto,
  RegisterRecipientKeyDto,
  RejectDto,
} from './issue.dto';

class AuthUser {
  userId: string;
  username: string;
  role: string;
  recipientName?: string | null;
  studentCode?: string | null;
}

@Controller('api/issue')
export class IssuanceController {
  constructor(private readonly svc: IssuanceService) {}

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Post('request')
  request(@Body() dto: IssueRequestDto, @Req() req: Request) {
    const u = req.user as AuthUser;
    return this.svc.request(dto, u.username);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Post('batch/request')
  requestBatch(@Body() dto: BatchIssueRequestDto, @Req() req: Request) {
    const u = req.user as AuthUser;
    return this.svc.requestBatch(dto.recipients, u.username);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Post('batch/approve')
  approveBatch(@Body() dto: BatchApproveDto, @Req() req: Request) {
    const u = req.user as AuthUser;
    return this.svc.approveBatch(dto, u.username);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Post('batch/:batchId/retry')
  retryBatch(@Param('batchId') batchId: string) {
    return this.svc.retryBatch(batchId);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Post(':id/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveDto,
    @Req() req: Request,
  ) {
    const u = req.user as AuthUser;
    return this.svc.approve(id, dto, u.username);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Post(':id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDto,
    @Req() req: Request,
  ) {
    const u = req.user as AuthUser;
    return this.svc.reject(id, dto, u.username);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('student')
  @Get('holder/certificates')
  holderCerts(@Req() req: Request) {
    const u = req.user as AuthUser;
    return this.svc.holderCertificates(u.userId);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('student')
  @Get('holder/profile')
  holderProfile(@Req() req: Request) {
    const u = req.user as AuthUser;
    return this.svc.holderProfile(u.userId);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('student')
  @Get('holder/recipient-key')
  recipientKey(@Req() req: Request) {
    const u = req.user as AuthUser;
    return this.svc.recipientKey(u.userId);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('student')
  @Post('holder/recipient-key/challenge')
  recipientKeyChallenge(@Req() req: Request) {
    const u = req.user as AuthUser;
    return this.svc.recipientKeyChallenge(u.userId);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('student')
  @Post('holder/recipient-key')
  registerRecipientKey(
    @Body() dto: RegisterRecipientKeyDto,
    @Req() req: Request,
  ) {
    const u = req.user as AuthUser;
    return this.svc.registerRecipientKey(u.userId, u.username, dto);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Get('next-diploma-number')
  nextDiplomaNumber(@Query('year', ParseIntPipe) year: number) {
    if (year < 2000 || year > 2100)
      throw new BadRequestException('year không hợp lệ');
    return this.svc.nextDiplomaNumber(year);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Get('students')
  listStudents() {
    return this.svc.listStudents();
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Get('students/:studentCode')
  studentProfile(@Param('studentCode') studentCode: string) {
    return this.svc.studentProfile(studentCode);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker', 'checker')
  @Get(':id')
  status(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const user = req.user as AuthUser;
    return this.svc.getStatus(id, user.username, user.role);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker', 'checker')
  @Get()
  list(
    @Req() req: Request,
    @Query('status') status?: string,
    @Query('batchId') batchId?: string,
  ) {
    const user = req.user as AuthUser;
    return this.svc.list(status, batchId, user.username, user.role);
  }
}
