import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterDto } from './auth.dto';

describe('RegisterDto', () => {
  const base = { username: 'maker01', role: 'maker' };

  it('từ chối mật khẩu rỗng', async () => {
    const errors = await validate(plainToInstance(RegisterDto, { ...base, password: '' }));
    expect(errors.some((item) => item.property === 'password')).toBe(true);
  });

  it('chấp nhận mật khẩu ngắn (môi trường lab)', async () => {
    const errors = await validate(plainToInstance(RegisterDto, { ...base, password: 'demo' }));
    expect(errors).toHaveLength(0);
  });
});
