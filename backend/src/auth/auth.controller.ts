import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { RegisterDto, LoginDto } from './auth.dto';
import { Roles, RolesGuard } from './roles.guard';
import type { Request } from 'express';

@Controller('api/auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  // Không cho đăng ký công khai; chỉ quản trị hệ thống (admin) tạo tài khoản nghiệp vụ.
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('admin')
  @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    const user = req.user as { username: string; role: string };
    return this.auth.register(dto, user.username, user.role);
  }

  // Hạn chế dò mật khẩu: giới hạn riêng, chặt hơn mức chung của API.
  @Throttle({
    default: {
      limit: Number(process.env.LOGIN_THROTTLE_LIMIT || 20),
      ttl: 60000,
    },
  })
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }
}
