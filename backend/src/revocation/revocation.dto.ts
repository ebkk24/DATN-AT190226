import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

export class CheckRevocationDto {
  @IsString()
  @Length(1, 64)
  @Matches(/^[A-Za-z0-9:._-]+$/)
  certUid: string;
}

export class RevocationRequestDto {
  @IsString()
  @Length(3, 1000, { message: 'Lý do thu hồi phải từ 3 đến 1000 ký tự' })
  reason: string;
}

export class RevokeDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class RevokeBatchDto {
  @IsArray({ message: 'Danh sách ids phải là một mảng' })
  @ArrayMinSize(1, { message: 'Cần ít nhất 1 văn bằng để thu hồi' })
  @ArrayMaxSize(500, { message: 'Tối đa 500 văn bằng trong một lô thu hồi' })
  @ArrayUnique({ message: 'Danh sách ids không được chứa phần tử trùng lặp' })
  @IsUUID('4', { each: true, message: 'Mỗi id phải là UUID v4 hợp lệ' })
  ids: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
