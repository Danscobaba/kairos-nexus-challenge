import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { ApplicationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { assertValidTransition } from './state-machine/transitions';
import { UpdateStatusDto, CreateApplicationDto } from './dto/update-status.dto';

type JsonObject = {
  [key: string]: string | number | boolean | null | JsonObject | JsonObject[];
};

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  private toJsonValue(value?: JsonObject): Prisma.InputJsonValue {
    return value ?? {};
  }

  // ─── Create ──────────────────────────────────────────────────────────────

  async createApplication(dto: CreateApplicationDto, user: any) {
    const applicant = await this.prisma.user.findUnique({ where: { id: dto.applicantId } });
    if (!applicant) {
      throw new NotFoundException(`Applicant with id '${dto.applicantId}' not found.`);
    }

    return this.prisma.$transaction(async (tx) => {
      const application = await tx.application.create({
        data: {
          jobTitle: dto.jobTitle,
          companyName: dto.companyName,
          applicantId: dto.applicantId,
          status: ApplicationStatus.APPLIED,
          metadata: this.toJsonValue(dto.metadata),
        },
      });

      await tx.statusHistory.create({
        data: {
          applicationId: application.id,
          previousStatus: null,
          newStatus: ApplicationStatus.APPLIED,
          changedById: user.id,
          metadata: { action: 'APPLICATION_CREATED' } as Prisma.InputJsonValue,
        },
      });

      this.logger.log(`Application ${application.id} created by ${user.email}`);
      return application;
    });
  }

  // ─── Get by ID ───────────────────────────────────────────────────────────

  async findById(id: string) {
    const application = await this.prisma.application.findUnique({
      where: { id },
      include: {
        applicant: { select: { id: true, name: true, email: true, role: true } },
        history: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!application) throw new NotFoundException(`Application '${id}' not found.`);
    return application;
  }

  // ─── Transition Status ───────────────────────────────────────────────────

  async transitionStatus(applicationId: string, dto: UpdateStatusDto, changedBy: any) {
    const { status: newStatus, contractUrl, metadata } = dto;

    const application = await this.prisma.application.findUnique({
      where: { id: applicationId },
      include: { applicant: { select: { id: true, name: true, email: true } } },
    });
    if (!application) throw new NotFoundException(`Application '${applicationId}' not found.`);

    const previousStatus = application.status;

    // Validate state machine
    assertValidTransition(previousStatus, newStatus);

    // contractUrl required for CONTRACTED
    if (newStatus === ApplicationStatus.CONTRACTED && !contractUrl) {
      throw new BadRequestException('Transition to CONTRACTED requires a valid contractUrl.');
    }

    // Atomic commit
    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedApp = await tx.application.update({
        where: { id: applicationId },
        data: {
          status: newStatus,
          ...(contractUrl ? { contractUrl } : {}),
        },
        include: { applicant: { select: { id: true, name: true, email: true } } },
      });

      await tx.statusHistory.create({
        data: {
          applicationId,
          previousStatus,
          newStatus,
          changedById: changedBy.id,
          metadata: {
            ...(this.toJsonValue(metadata) as JsonObject),
            changedByEmail: changedBy.email,
            changedByRole: changedBy.role,
            ...(contractUrl ? { contractUrl } : {}),
          } as Prisma.InputJsonValue,
        },
      });

      return updatedApp;
    });

    this.logger.log(
      `Application ${applicationId}: ${previousStatus} → ${newStatus} by ${changedBy.email}`,
    );

    // Side-effect: email on CONTRACTED
    if (newStatus === ApplicationStatus.CONTRACTED) {
      await this.dispatchContractedEmail(updated, contractUrl!);
    }

    return updated;
  }

  // ─── Audit History ───────────────────────────────────────────────────────

  async getHistory(applicationId: string) {
    const exists = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: { id: true, jobTitle: true, companyName: true, status: true },
    });
    if (!exists) throw new NotFoundException(`Application '${applicationId}' not found.`);

    const history = await this.prisma.statusHistory.findMany({
      where: { applicationId },
      orderBy: { createdAt: 'asc' },
      include: { changedBy: { select: { id: true, name: true, email: true, role: true } } },
    });

    return { application: exists, totalEntries: history.length, history };
  }

  // ─── Private helpers ─────────────────────────────────────────────────────

  private async dispatchContractedEmail(application: any, contractUrl: string) {
    try {
      const result = await this.emailService.sendContractedNotification({
        applicantEmail: application.applicant.email,
        applicantName: application.applicant.name,
        jobTitle: application.jobTitle,
        companyName: application.companyName,
        contractUrl,
        applicationId: application.id,
      });
      if (!result.success) {
        this.logger.error(
          `Email failed for ${application.id} after ${result.attempts} attempts: ${result.error}`,
        );
      }
    } catch (err) {
      this.logger.error(`Unexpected email error for ${application.id}: ${err.message}`);
    }
  }
}
