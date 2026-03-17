import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard';

const makeCtx = (): ExecutionContext =>
  ({
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({ getRequest: () => ({}) }),
  }) as any;

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let reflector: jest.Mocked<Reflector>;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() } as any;
    guard = new JwtAuthGuard(reflector);
  });

  it('passes through public routes without calling super', () => {
    reflector.getAllAndOverride.mockReturnValue(true);
    const ctx = makeCtx();
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('throws UnauthorizedException when user is missing', () => {
    reflector.getAllAndOverride.mockReturnValue(false);
    expect(() => guard.handleRequest(null, null)).toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException with custom error message', () => {
    reflector.getAllAndOverride.mockReturnValue(false);
    const err = new UnauthorizedException('Token expired');
    expect(() => guard.handleRequest(err, null)).toThrow('Token expired');
  });

  it('returns user when valid', () => {
    const user = { id: 'u1', email: 'test@example.com', role: 'ADMIN' };
    expect(guard.handleRequest(null, user)).toBe(user);
  });
});
