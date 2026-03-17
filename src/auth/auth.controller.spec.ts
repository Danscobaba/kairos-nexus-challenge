import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

const mockAuthService = () => ({
  register: jest.fn(),
  login: jest.fn(),
  refresh: jest.fn(),
  revokeAll: jest.fn(),
  getProfile: jest.fn(),
});

const tokenPair = (role: UserRole = UserRole.APPLICANT) => ({
  accessToken: 'access.jwt.token',
  refreshToken: 'refresh-uuid-token',
  expiresIn: 900,
  user: { id: 'u1', email: 'alice@example.com', name: 'Alice', role, createdAt: new Date() },
});

const jwtUser = (overrides: any = {}) => ({
  id: 'u1',
  email: 'alice@example.com',
  name: 'Alice',
  role: UserRole.APPLICANT,
  createdAt: new Date(),
  ...overrides,
});

describe('AuthController', () => {
  let controller: AuthController;
  let service: ReturnType<typeof mockAuthService>;

  beforeEach(async () => {
    service = mockAuthService();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: service }],
    }).compile();

    controller = module.get(AuthController);
  });

  afterEach(() => jest.clearAllMocks());

  describe('register()', () => {
    it('delegates to AuthService.register and returns token pair', async () => {
      const dto = { name: 'Alice', email: 'alice@example.com', password: 'Password123!' };
      service.register.mockResolvedValue(tokenPair());

      const result = await controller.register(dto as any);

      expect(service.register).toHaveBeenCalledWith(dto);
      expect(result.accessToken).toBe('access.jwt.token');
      expect(result.user.email).toBe('alice@example.com');
    });

    it('propagates ConflictException from service', async () => {
      service.register.mockRejectedValue(new ConflictException('Email taken'));
      await expect(
        controller.register({ name: 'X', email: 'x@x.com', password: 'pass' } as any),
      ).rejects.toThrow(ConflictException);
    });

    it('registers with a custom role', async () => {
      const dto = {
        name: 'HR',
        email: 'hr@corp.com',
        password: 'Password123!',
        role: UserRole.COMPANY,
      };
      service.register.mockResolvedValue(tokenPair(UserRole.COMPANY));

      const result = await controller.register(dto as any);
      expect(service.register).toHaveBeenCalledWith(dto);
      expect(result.user.role).toBe(UserRole.COMPANY);
    });
  });

  describe('login()', () => {
    it('delegates to AuthService.login and returns token pair', async () => {
      const dto = { email: 'alice@example.com', password: 'Password123!' };
      service.login.mockResolvedValue(tokenPair());

      const result = await controller.login(dto as any);

      expect(service.login).toHaveBeenCalledWith(dto);
      expect(result.refreshToken).toBe('refresh-uuid-token');
    });

    it('propagates UnauthorizedException for bad credentials', async () => {
      service.login.mockRejectedValue(new UnauthorizedException('Invalid credentials'));
      await expect(controller.login({ email: 'x@x.com', password: 'bad' } as any)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('refresh()', () => {
    it('exchanges refresh token for a new pair', async () => {
      service.refresh.mockResolvedValue(tokenPair());
      const result = await controller.refresh({ refreshToken: 'old-uuid' });
      expect(service.refresh).toHaveBeenCalledWith('old-uuid');
      expect(result.accessToken).toBeDefined();
    });

    it('propagates UnauthorizedException for invalid token', async () => {
      service.refresh.mockRejectedValue(new UnauthorizedException('Token invalid'));
      await expect(controller.refresh({ refreshToken: 'bad-token' })).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('logout()', () => {
    it('calls revokeAll with the current user id', async () => {
      service.revokeAll.mockResolvedValue(undefined);
      await controller.logout(jwtUser());
      expect(service.revokeAll).toHaveBeenCalledWith('u1');
    });

    it('resolves without return value (204 No Content)', async () => {
      service.revokeAll.mockResolvedValue(undefined);
      const result = await controller.logout(jwtUser());
      expect(result).toBeUndefined();
    });
  });

  describe('me()', () => {
    it('returns profile with application count', async () => {
      const profile = { ...jwtUser(), _count: { applications: 4 } };
      service.getProfile.mockResolvedValue(profile);

      const result = await controller.me(jwtUser());

      expect(service.getProfile).toHaveBeenCalledWith('u1');
      expect((result as any)._count.applications).toBe(4);
    });

    it('does not expose password in profile', async () => {
      const profileWithoutPw = {
        id: 'u1',
        email: 'alice@example.com',
        name: 'Alice',
        role: 'APPLICANT',
        _count: { applications: 1 },
      };
      service.getProfile.mockResolvedValue(profileWithoutPw);
      const result = (await controller.me(jwtUser())) as any;
      expect(result.password).toBeUndefined();
    });
  });
});
