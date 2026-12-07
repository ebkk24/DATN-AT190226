import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { IsString } from 'class-validator';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { DemoService, RESET_PHRASE } from './demo.service';

class ResetDto {
  @IsString()
  confirm: string;
}

@Controller('api/admin/demo')
export class DemoController {
  constructor(private readonly svc: DemoService) {}

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Get('status')
  status() {
    return this.svc.status();
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('checker')
  @Post('reset')
  reset(@Body() dto: ResetDto, @Req() req: Request) {
    const user = req.user as { username: string };
    return this.svc.reset(dto.confirm, user.username);
  }
}

export { RESET_PHRASE };
