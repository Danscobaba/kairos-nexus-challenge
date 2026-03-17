import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';

const hashedPw = bcrypt.hashSync('Password123!', 1); // fast round for tests

const dbUser = (overrides: any = {}) => ({
  id: 'user-001',
  email: 'alice@example.com',
  name: 'Alice Johnson',
  password: hashedPw,
  role: UserRole.APPLICANT,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const safeUser = (overrides: any = {}) => ({
  id: 'user-001',
  email: 'alice@example.com',
  name: 'Alice Johnson',
  role: UserRole.APPLICANT,
  createdAt: new Date(),
  ...overrides,
});

describe('AuthService', () => {
  let service: AuthService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn(), create: jest.fn() },
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: JwtService,
          useValue: { sign: jest.fn().mockReturnValue('mock.jwt.token') },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockImplementation((key: string, def: any) => {
              const map: any = { JWT_EXPIRES_IN_SECONDS: 900, JWT_REFRESH_DAYS: 7 };
              return map[key] ?? def;
            }),
          },
        },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('register()', () => {
    it('creates user, hashes password, returns token pair', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(safeUser());
      prisma.refreshToken.create.mockResolvedValue({ id: 'rt1' });

      const result = await service.register({
        name: 'Alice Johnson',
        email: 'alice@example.com',
        password: 'Password123!',
      });

      expect(prisma.user.create).toHaveBeenCalledTimes(1);
      const createCall = prisma.user.create.mock.calls[0][0];
      // We only want the hash in storage, never the raw password.
      expect(createCall.data.password).not.toBe('Password123!');
      expect(createCall.data.password).toMatch(/^\$2[aby]\$/); // bcrypt prefix

      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.refreshToken).toBeDefined();
      expect(result.user).toBeDefined();
    });

    it('throws ConflictException when email is already registered', async () => {
      prisma.user.findUnique.mockResolvedValue(dbUser());
      await expect(
        service.register({ name: 'X', email: 'alice@example.com', password: 'Password123!' }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });
  });

  describe('validateCredentials()', () => {
    it('returns safe user object for correct credentials', async () => {
      prisma.user.findUnique.mockResolvedValue(dbUser());
      const result = await service.validateCredentials('alice@example.com', 'Password123!');
      expect(result).toBeDefined();
      expect((result as any).password).toBeUndefined();
      expect((result as any).email).toBe('alice@example.com');
    });

    it('returns null for wrong password', async () => {
      prisma.user.findUnique.mockResolvedValue(dbUser());
      const result = await service.validateCredentials('alice@example.com', 'wrong-password');
      expect(result).toBeNull();
    });

    it('returns null for unknown email', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const result = await service.validateCredentials('ghost@example.com', 'anypassword');
      expect(result).toBeNull();
    });
  });

  describe('login()', () => {
    it('returns token pair for valid credentials', async () => {
      prisma.user.findUnique.mockResolvedValue(dbUser());
      prisma.refreshToken.create.mockResolvedValue({ id: 'rt2' });

      const result = await service.login({ email: 'alice@example.com', password: 'Password123!' });
      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.refreshToken).toBeDefined();
    });

    it('throws UnauthorizedException for wrong password', async () => {
      prisma.user.findUnique.mockResolvedValue(dbUser());
      await expect(service.login({ email: 'alice@example.com', password: 'bad' })).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('refresh()', () => {
    it('issues new token pair and revokes old refresh token', async () => {
      const storedToken = {
        id: 'rt-old',
        token: 'old-uuid',
        revoked: false,
        expiresAt: new Date(Date.now() + 3_600_000),
        user: safeUser(),
      };
      prisma.refreshToken.findUnique.mockResolvedValue(storedToken);
      prisma.refreshToken.update.mockResolvedValue({ ...storedToken, revoked: true });
      prisma.refreshToken.create.mockResolvedValue({ id: 'rt-new' });

      const result = await service.refresh('old-uuid');
      expect(prisma.refreshToken.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { revoked: true } }),
      );
      expect(result.accessToken).toBe('mock.jwt.token');
    });

    it('throws UnauthorizedException for revoked token', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1',
        token: 'stale',
        revoked: true,
        expiresAt: new Date(Date.now() + 3_600_000),
        user: safeUser(),
      });
      await expect(service.refresh('stale')).rejects.toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException for expired token', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-2',
        token: 'expired',
        revoked: false,
        expiresAt: new Date(Date.now() - 1000),
        user: safeUser(),
      });
      await expect(service.refresh('expired')).rejects.toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException for unknown token', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue(null);
      await expect(service.refresh('nonexistent')).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('revokeAll()', () => {
    it('revokes all non-revoked tokens for a user', async () => {
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 3 });
      await service.revokeAll('user-001');
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-001', revoked: false },
        data: { revoked: true },
      });
    });
  });

  describe('getProfile()', () => {
    it('returns user with application count', async () => {
      const profile = { ...safeUser(), _count: { applications: 3 } };
      prisma.user.findUnique.mockResolvedValue(profile);
      const result = await service.getProfile('user-001');
      expect(result._count.applications).toBe(3);
    });
  });
});
