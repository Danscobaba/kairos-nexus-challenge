import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy, JwtPayload } from './jwt.strategy';
import { PrismaService } from '../../prisma/prisma.service';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let prisma: any;

  const safeUser = {
    id: 'u1',
    email: 'alice@example.com',
    name: 'Alice',
    role: 'APPLICANT',
    createdAt: new Date(),
  };

  beforeEach(async () => {
    prisma = { user: { findUnique: jest.fn() } };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtStrategy,
        { provide: PrismaService, useValue: prisma },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue('test-secret') },
        },
      ],
    }).compile();

    strategy = module.get(JwtStrategy);
  });

  it('returns user for a valid payload with existing user', async () => {
    prisma.user.findUnique.mockResolvedValue(safeUser);
    const payload: JwtPayload = { sub: 'u1', email: 'alice@example.com', role: 'APPLICANT' };

    const result = await strategy.validate(payload);
    expect(result).toEqual(safeUser);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'u1' },
      select: expect.any(Object),
    });
  });

  it('throws UnauthorizedException when user no longer exists in DB', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const payload: JwtPayload = {
      sub: 'deleted-user',
      email: 'gone@example.com',
      role: 'APPLICANT',
    };

    await expect(strategy.validate(payload)).rejects.toThrow(UnauthorizedException);
  });
});
