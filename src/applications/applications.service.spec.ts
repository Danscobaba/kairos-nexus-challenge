import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ApplicationStatus, UserRole } from '@prisma/client';
import { ApplicationsService } from './applications.service';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';

const jwtUser = (overrides: any = {}) => ({
  id: 'user-001',
  email: 'hr@techcorp.com',
  name: 'HR Manager',
  role: UserRole.COMPANY,
  ...overrides,
});

const mockApplicant = () => ({
  id: 'applicant-001',
  email: 'alice@example.com',
  name: 'Alice Johnson',
  role: UserRole.APPLICANT,
});

const mockApp = (overrides: any = {}) => ({
  id: 'app-001',
  jobTitle: 'Senior Engineer',
  companyName: 'TechCorp',
  applicantId: 'applicant-001',
  status: ApplicationStatus.APPLIED,
  contractUrl: null,
  metadata: {},
  createdAt: new Date(),
  updatedAt: new Date(),
  applicant: mockApplicant(),
  ...overrides,
});

const buildPrisma = () => {
  const tx = {
    application: { create: jest.fn(), update: jest.fn() },
    statusHistory: { create: jest.fn() },
  };
  return {
    user: { findUnique: jest.fn() },
    application: { findUnique: jest.fn(), update: jest.fn() },
    statusHistory: { findMany: jest.fn() },
    $transaction: jest.fn().mockImplementation(async (fn) => fn(tx)),
    _tx: tx,
  };
};

describe('ApplicationsService', () => {
  let service: ApplicationsService;
  let prisma: ReturnType<typeof buildPrisma>;
  let email: jest.Mocked<EmailService>;

  beforeEach(async () => {
    prisma = buildPrisma();
    const emailMock = {
      sendContractedNotification: jest
        .fn()
        .mockResolvedValue({ success: true, messageId: 'e1', attempts: 1 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ApplicationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: EmailService, useValue: emailMock },
      ],
    }).compile();

    service = module.get(ApplicationsService);
    email = module.get(EmailService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('createApplication()', () => {
    it('creates application + audit entry in a transaction', async () => {
      const createdApp = mockApp();
      prisma.user.findUnique.mockResolvedValue(mockApplicant());
      prisma._tx.application.create.mockResolvedValue(createdApp);
      prisma._tx.statusHistory.create.mockResolvedValue({ id: 'h1' });

      const result = await service.createApplication(
        { jobTitle: 'Engineer', companyName: 'Corp', applicantId: 'applicant-001' },
        jwtUser(),
      );

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma._tx.application.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: ApplicationStatus.APPLIED }),
        }),
      );
      expect(prisma._tx.statusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            previousStatus: null,
            newStatus: ApplicationStatus.APPLIED,
          }),
        }),
      );
      expect(result).toEqual(createdApp);
    });

    it('throws NotFoundException for unknown applicantId', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.createApplication(
          { jobTitle: 'X', companyName: 'Y', applicantId: 'ghost' },
          jwtUser(),
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('findById()', () => {
    it('returns application with applicant info', async () => {
      const app = mockApp();
      prisma.application.findUnique.mockResolvedValue(app);
      expect(await service.findById('app-001')).toEqual(app);
    });

    it('throws NotFoundException for unknown id', async () => {
      prisma.application.findUnique.mockResolvedValue(null);
      await expect(service.findById('ghost')).rejects.toThrow(NotFoundException);
    });
  });

  describe('transitionStatus()', () => {
    it('APPLIED → INTERVIEWING: updates app + writes audit entry', async () => {
      const app = mockApp({ status: ApplicationStatus.APPLIED });
      const updated = mockApp({ status: ApplicationStatus.INTERVIEWING });
      prisma.application.findUnique.mockResolvedValue(app);
      prisma._tx.application.update.mockResolvedValue(updated);
      prisma._tx.statusHistory.create.mockResolvedValue({ id: 'h2' });

      const result = await service.transitionStatus(
        'app-001',
        { status: ApplicationStatus.INTERVIEWING },
        jwtUser(),
      );

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma._tx.application.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: ApplicationStatus.INTERVIEWING }),
        }),
      );
      expect(prisma._tx.statusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            previousStatus: ApplicationStatus.APPLIED,
            newStatus: ApplicationStatus.INTERVIEWING,
            changedById: 'user-001',
          }),
        }),
      );
      expect(result).toEqual(updated);
    });

    it('INTERVIEWING → CONTRACTED: sends email notification', async () => {
      const app = mockApp({ status: ApplicationStatus.INTERVIEWING });
      const updated = mockApp({
        status: ApplicationStatus.CONTRACTED,
        contractUrl: 'https://ex.com/c.pdf',
      });
      prisma.application.findUnique.mockResolvedValue(app);
      prisma._tx.application.update.mockResolvedValue(updated);
      prisma._tx.statusHistory.create.mockResolvedValue({ id: 'h3' });

      await service.transitionStatus(
        'app-001',
        {
          status: ApplicationStatus.CONTRACTED,
          contractUrl: 'https://ex.com/c.pdf',
        },
        jwtUser(),
      );

      expect(email.sendContractedNotification).toHaveBeenCalledTimes(1);
      expect(email.sendContractedNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          applicantEmail: 'alice@example.com',
          contractUrl: 'https://ex.com/c.pdf',
        }),
      );
    });

    it('CONTRACTED → COMPLETED: does NOT send email', async () => {
      const app = mockApp({
        status: ApplicationStatus.CONTRACTED,
        contractUrl: 'https://ex.com/c.pdf',
      });
      const updated = mockApp({ status: ApplicationStatus.COMPLETED });
      prisma.application.findUnique.mockResolvedValue(app);
      prisma._tx.application.update.mockResolvedValue(updated);
      prisma._tx.statusHistory.create.mockResolvedValue({ id: 'h4' });

      await service.transitionStatus('app-001', { status: ApplicationStatus.COMPLETED }, jwtUser());
      expect(email.sendContractedNotification).not.toHaveBeenCalled();
    });

    it('throws BadRequestException for invalid transition APPLIED → COMPLETED', async () => {
      prisma.application.findUnique.mockResolvedValue(
        mockApp({ status: ApplicationStatus.APPLIED }),
      );
      await expect(
        service.transitionStatus('app-001', { status: ApplicationStatus.COMPLETED }, jwtUser()),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when CONTRACTED missing contractUrl', async () => {
      prisma.application.findUnique.mockResolvedValue(
        mockApp({ status: ApplicationStatus.INTERVIEWING }),
      );
      await expect(
        service.transitionStatus('app-001', { status: ApplicationStatus.CONTRACTED }, jwtUser()),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for unknown application', async () => {
      prisma.application.findUnique.mockResolvedValue(null);
      await expect(
        service.transitionStatus('ghost', { status: ApplicationStatus.INTERVIEWING }, jwtUser()),
      ).rejects.toThrow(NotFoundException);
    });

    it('still returns 200 when email dispatch fails (non-fatal)', async () => {
      const app = mockApp({ status: ApplicationStatus.INTERVIEWING });
      const updated = mockApp({
        status: ApplicationStatus.CONTRACTED,
        contractUrl: 'https://ex.com/c.pdf',
      });
      prisma.application.findUnique.mockResolvedValue(app);
      prisma._tx.application.update.mockResolvedValue(updated);
      prisma._tx.statusHistory.create.mockResolvedValue({ id: 'h5' });
      email.sendContractedNotification.mockResolvedValue({
        success: false,
        error: 'timeout',
        attempts: 3,
      });

      const result = await service.transitionStatus(
        'app-001',
        {
          status: ApplicationStatus.CONTRACTED,
          contractUrl: 'https://ex.com/c.pdf',
        },
        jwtUser(),
      );
      expect(result.status).toBe(ApplicationStatus.CONTRACTED);
    });

    it('embeds changedByEmail + changedByRole in audit metadata', async () => {
      const app = mockApp({ status: ApplicationStatus.APPLIED });
      const updated = mockApp({ status: ApplicationStatus.INTERVIEWING });
      prisma.application.findUnique.mockResolvedValue(app);
      prisma._tx.application.update.mockResolvedValue(updated);
      prisma._tx.statusHistory.create.mockResolvedValue({ id: 'h6' });

      const actor = jwtUser({ id: 'admin-1', email: 'admin@kairosnexus.com', role: 'ADMIN' });
      await service.transitionStatus('app-001', { status: ApplicationStatus.INTERVIEWING }, actor);

      expect(prisma._tx.statusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            metadata: expect.objectContaining({
              changedByEmail: 'admin@kairosnexus.com',
              changedByRole: 'ADMIN',
            }),
          }),
        }),
      );
    });
  });

  // ─── getHistory ───────────────────────────────────────────────────────────

  describe('getHistory()', () => {
    it('returns audit history with totalEntries count', async () => {
      const appInfo = {
        id: 'app-001',
        jobTitle: 'Engineer',
        companyName: 'Corp',
        status: 'APPLIED',
      };
      prisma.application.findUnique.mockResolvedValue(appInfo);
      prisma.statusHistory.findMany.mockResolvedValue([
        { id: 'h1', newStatus: 'APPLIED', previousStatus: null, changedBy: jwtUser() },
        { id: 'h2', newStatus: 'INTERVIEWING', previousStatus: 'APPLIED', changedBy: jwtUser() },
      ]);

      const result = await service.getHistory('app-001');
      expect(result.totalEntries).toBe(2);
      expect(result.history).toHaveLength(2);
      expect(result.application).toEqual(appInfo);
    });

    it('throws NotFoundException for unknown application', async () => {
      prisma.application.findUnique.mockResolvedValue(null);
      await expect(service.getHistory('ghost')).rejects.toThrow(NotFoundException);
      expect(prisma.statusHistory.findMany).not.toHaveBeenCalled();
    });
  });
});
