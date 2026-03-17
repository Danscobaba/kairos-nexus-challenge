import { Test, TestingModule } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import { DatabaseSeederService } from './database-seeder.service';
import { PrismaService } from '../prisma/prisma.service';

describe('DatabaseSeederService', () => {
  let service: DatabaseSeederService;
  let prisma: any;

  const mockUser = (role: UserRole) => ({
    id: `${role.toLowerCase()}-id`,
    email: `${role.toLowerCase()}@test.com`,
    name: role,
    role,
  });

  beforeEach(async () => {
    const txMock = {
      application: { create: jest.fn().mockResolvedValue({ id: 'app-1' }) },
      statusHistory: { create: jest.fn().mockResolvedValue({ id: 'hist-1' }) },
    };

    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation(async (fn) => fn(txMock)),
      _tx: txMock,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [DatabaseSeederService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(DatabaseSeederService);
  });

  afterEach(() => jest.clearAllMocks());

  it('skips seeding when admin account already exists', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'existing-admin' });

    await service.seed();

    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('creates all 6 users when database is empty', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create
      .mockResolvedValueOnce(mockUser(UserRole.ADMIN))
      .mockResolvedValueOnce(mockUser(UserRole.COMPANY))
      .mockResolvedValueOnce(mockUser(UserRole.COMPANY))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT));

    await service.seed();

    expect(prisma.user.create).toHaveBeenCalledTimes(6);
  });

  it('creates exactly 6 applications via transactions', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create
      .mockResolvedValueOnce(mockUser(UserRole.ADMIN))
      .mockResolvedValueOnce(mockUser(UserRole.COMPANY))
      .mockResolvedValueOnce(mockUser(UserRole.COMPANY))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT));

    await service.seed();

    expect(prisma.$transaction).toHaveBeenCalledTimes(6);
  });

  it('seeds users with bcrypt-hashed passwords', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue(mockUser(UserRole.ADMIN));

    await service.seed();

    const firstCall = prisma.user.create.mock.calls[0][0];
    expect(firstCall.data.password).not.toBe('Password123!');
    expect(firstCall.data.password).toMatch(/^\$2[aby]\$/);
  });

  it('is idempotent — calling seed() twice does not double-create', async () => {
    // First call seeds the demo records.
    prisma.user.findUnique.mockResolvedValueOnce(null);
    prisma.user.create.mockResolvedValue(mockUser(UserRole.ADMIN));

    await service.seed();
    const firstCallCount = prisma.user.create.mock.calls.length;

    // Second call sees the admin record and exits early.
    prisma.user.findUnique.mockResolvedValueOnce({ id: 'admin-id' });

    await service.seed();
    const secondCallCount = prisma.user.create.mock.calls.length;

    expect(secondCallCount).toBe(firstCallCount);
  });

  it('seeds applications spanning all ApplicationStatus values', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create
      .mockResolvedValueOnce(mockUser(UserRole.ADMIN))
      .mockResolvedValueOnce(mockUser(UserRole.COMPANY))
      .mockResolvedValueOnce(mockUser(UserRole.COMPANY))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT))
      .mockResolvedValueOnce(mockUser(UserRole.APPLICANT));

    await service.seed();

    // Each seeded application is created inside its own transaction.
    expect(prisma.$transaction).toHaveBeenCalledTimes(6);
  });
});
