import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  ParseUUIDPipe,
  Body,
  UseGuards,
  Req,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Roles, RolesGuard } from '../auth/roles.guard';
import type { Request } from 'express';
import { AdminService } from './admin.service';
import {
  ImportStudentsDto,
  RegisterDto,
  ResetStudentPasswordDto,
  UpdateStudentProfileDto,
} from '../auth/auth.dto';
import { AuthService } from '../auth/auth.service';

type AuthUser = { userId: string; username: string; role: string };

// Phân tách nhiệm vụ: Maker quản lý hồ sơ sinh viên; Admin quản lý tài khoản Maker/Checker; Checker chỉ duyệt.
@Controller('api/admin')
export class AdminController {
  constructor(
    private readonly svc: AdminService,
    private readonly auth: AuthService,
  ) {}

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker', 'admin')
  @Get('users')
  list(@Req() req: Request) {
    const user = req.user as AuthUser;
    return this.svc.list(user.role);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Patch('users/:id/student-profile')
  updateStudent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStudentProfileDto,
    @Req() req: Request,
  ) {
    const user = req.user as AuthUser;
    return this.svc.updateStudentProfile(id, dto, user.username, user.role);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Delete('users/:id')
  deleteStudent(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const user = req.user as AuthUser;
    return this.svc.deleteStudent(id, user.username, user.role);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Post('users/:id/student-password')
  resetStudentPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResetStudentPasswordDto,
    @Req() req: Request,
  ) {
    const user = req.user as AuthUser;
    return this.svc.resetStudentPassword(id, dto.password, user.username, user.role);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker')
  @Post('users/import')
  importStudents(@Body() dto: ImportStudentsDto, @Req() req: Request) {
    const user = req.user as AuthUser;
    return this.svc.importStudents(dto.students, Boolean(dto.dryRun), user.username, user.role);
  }

  // Maker tạo được Student; Admin tạo được Maker/Checker (kiểm tra trong AuthService.register).
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('maker', 'admin')
  @Post('users')
  create(@Body() dto: RegisterDto, @Req() req: Request) {
    const user = req.user as AuthUser;
    return this.auth.register(dto, user.username, user.role);
  }
}
