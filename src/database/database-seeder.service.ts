import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ApplicationStatus, Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';

const SALT_ROUNDS = 12;

type JsonObject = {
  [key: string]: string | number | boolean | null | JsonObject | JsonObject[];
};

/**
 * Seeds a demo dataset the first time the app boots with a ready schema.
 * If the admin account already exists, we leave the database alone.
 */
@Injectable()
export class DatabaseSeederService implements OnModuleInit {
  private readonly logger = new Logger(DatabaseSeederService.name);

  constructor(private readonly prisma: PrismaService) {}

  private toJsonValue(value?: JsonObject): Prisma.InputJsonValue {
    return value ?? {};
  }

  async onModuleInit() {
    await this.seed();
  }

  async seed() {
    const already = await this.findSeededAdmin();
    if (already === 'missing_schema') {
      return;
    }

    if (already) {
      this.logger.log('Database already seeded, skipping demo data.');
      return;
    }

    this.logger.log('Seeding database with demo data...');

    const pw = await bcrypt.hash('Password123!', SALT_ROUNDS);

    const [admin, hr, recruiter, alice, bob, carol] = await Promise.all([
      this.prisma.user.create({
        data: {
          email: 'admin@kairosnexus.com',
          name: 'System Admin',
          password: pw,
          role: UserRole.ADMIN,
        },
      }),
      this.prisma.user.create({
        data: {
          email: 'hr@techcorp.com',
          name: 'TechCorp HR',
          password: pw,
          role: UserRole.COMPANY,
        },
      }),
      this.prisma.user.create({
        data: {
          email: 'recruiter@startupxyz.io',
          name: 'StartupXYZ Rec.',
          password: pw,
          role: UserRole.COMPANY,
        },
      }),
      this.prisma.user.create({
        data: {
          email: 'alice@example.com',
          name: 'Alice Johnson',
          password: pw,
          role: UserRole.APPLICANT,
        },
      }),
      this.prisma.user.create({
        data: {
          email: 'bob@example.com',
          name: 'Bob Williams',
          password: pw,
          role: UserRole.APPLICANT,
        },
      }),
      this.prisma.user.create({
        data: {
          email: 'carol@example.com',
          name: 'Carol Martinez',
          password: pw,
          role: UserRole.APPLICANT,
        },
      }),
    ]);

    this.logger.log(`  ✓ Created ${6} users`);

    const apps = await Promise.all([
      // Alice goes all the way to COMPLETED.
      this.createApp(
        alice.id,
        'Senior Full Stack Engineer',
        'TechCorp',
        ApplicationStatus.COMPLETED,
        'https://contracts.techcorp.com/offers/alice-001.pdf',
        hr.id,
        [
          { from: null, to: ApplicationStatus.APPLIED, by: alice.id, meta: { source: 'LinkedIn' } },
          {
            from: ApplicationStatus.APPLIED,
            to: ApplicationStatus.INTERVIEWING,
            by: hr.id,
            meta: { interviewDate: '2024-03-10', interviewer: 'Jane Smith' },
          },
          {
            from: ApplicationStatus.INTERVIEWING,
            to: ApplicationStatus.CONTRACTED,
            by: hr.id,
            meta: {
              salaryBand: 'L5',
              contractUrl: 'https://contracts.techcorp.com/offers/alice-001.pdf',
            },
          },
          {
            from: ApplicationStatus.CONTRACTED,
            to: ApplicationStatus.COMPLETED,
            by: admin.id,
            meta: { onboardingDate: '2024-04-01' },
          },
        ],
      ),

      // Alice has another application that is still in progress.
      this.createApp(
        alice.id,
        'Lead Frontend Developer',
        'StartupXYZ',
        ApplicationStatus.INTERVIEWING,
        null,
        recruiter.id,
        [
          {
            from: null,
            to: ApplicationStatus.APPLIED,
            by: alice.id,
            meta: { source: 'Company website' },
          },
          {
            from: ApplicationStatus.APPLIED,
            to: ApplicationStatus.INTERVIEWING,
            by: recruiter.id,
            meta: { interviewDate: '2024-04-15', format: 'technical' },
          },
        ],
      ),

      // Bob is contracted and waiting on the final step.
      this.createApp(
        bob.id,
        'Backend Engineer (Node.js)',
        'TechCorp',
        ApplicationStatus.CONTRACTED,
        'https://contracts.techcorp.com/offers/bob-001.pdf',
        hr.id,
        [
          { from: null, to: ApplicationStatus.APPLIED, by: bob.id, meta: { source: 'Referral' } },
          {
            from: ApplicationStatus.APPLIED,
            to: ApplicationStatus.INTERVIEWING,
            by: hr.id,
            meta: { interviewDate: '2024-04-01' },
          },
          {
            from: ApplicationStatus.INTERVIEWING,
            to: ApplicationStatus.CONTRACTED,
            by: hr.id,
            meta: {
              salaryBand: 'L4',
              contractUrl: 'https://contracts.techcorp.com/offers/bob-001.pdf',
            },
          },
        ],
      ),

      // Bob also has a closed application.
      this.createApp(
        bob.id,
        'DevOps Engineer',
        'StartupXYZ',
        ApplicationStatus.CLOSED,
        null,
        recruiter.id,
        [
          { from: null, to: ApplicationStatus.APPLIED, by: bob.id, meta: { source: 'Job board' } },
          {
            from: ApplicationStatus.APPLIED,
            to: ApplicationStatus.CLOSED,
            by: recruiter.id,
            meta: { reason: 'Position filled' },
          },
        ],
      ),

      // Carol just applied here.
      this.createApp(
        carol.id,
        'Product Designer',
        'TechCorp',
        ApplicationStatus.APPLIED,
        null,
        carol.id,
        [
          {
            from: null,
            to: ApplicationStatus.APPLIED,
            by: carol.id,
            meta: { source: 'Glassdoor' },
          },
        ],
      ),

      // Carol is already interviewing here.
      this.createApp(
        carol.id,
        'UI/UX Lead',
        'StartupXYZ',
        ApplicationStatus.INTERVIEWING,
        null,
        recruiter.id,
        [
          { from: null, to: ApplicationStatus.APPLIED, by: carol.id, meta: { source: 'Dribbble' } },
          {
            from: ApplicationStatus.APPLIED,
            to: ApplicationStatus.INTERVIEWING,
            by: recruiter.id,
            meta: { interviewDate: '2024-04-20', interviewer: 'Tom Lee' },
          },
        ],
      ),
    ]);

    this.logger.log(`  ✓ Created ${apps.length} applications with full status histories`);
    this.logger.log('✅ Seed complete. Login with any account using password: Password123!');
    this.logger.log('');
    this.logger.log('  👤  admin@kairosnexus.com   (ADMIN)');
    this.logger.log('  👤  hr@techcorp.com          (COMPANY)');
    this.logger.log('  👤  recruiter@startupxyz.io  (COMPANY)');
    this.logger.log('  👤  alice@example.com        (APPLICANT)');
    this.logger.log('  👤  bob@example.com          (APPLICANT)');
    this.logger.log('  👤  carol@example.com        (APPLICANT)');
  }

  private async createApp(
    applicantId: string,
    jobTitle: string,
    companyName: string,
    finalStatus: ApplicationStatus,
    contractUrl: string | null,
    _actorId: string,
    historySteps: Array<{
      from: ApplicationStatus | null;
      to: ApplicationStatus;
      by: string;
      meta?: JsonObject;
    }>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const app = await tx.application.create({
        data: { jobTitle, companyName, applicantId, status: finalStatus, contractUrl },
      });

      const now = new Date();
      for (let i = 0; i < historySteps.length; i++) {
        const step = historySteps[i];
        await tx.statusHistory.create({
          data: {
            applicationId: app.id,
            previousStatus: step.from,
            newStatus: step.to,
            changedById: step.by,
            metadata: this.toJsonValue(step.meta),
            // Spread the sample history out a bit so the timeline feels real.
            createdAt: new Date(now.getTime() - (historySteps.length - i) * 3 * 86_400_000),
          },
        });
      }

      return app;
    });
  }

  private async findSeededAdmin() {
    try {
      return await this.prisma.user.findUnique({
        where: { email: 'admin@kairosnexus.com' },
      });
    } catch (error) {
      if (this.isKnownRequestError(error, 'P2021')) {
        this.logger.warn(
          'Skipping seed because the database schema is not in place yet. Run the Prisma migration first.',
        );
        return 'missing_schema' as const;
      }

      throw error;
    }
  }

  private isKnownRequestError(error: unknown, code: string): error is { code: string } {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === code
    );
  }
}
