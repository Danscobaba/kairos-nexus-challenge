import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ApplicationStatus, UserRole } from '@prisma/client';
import { PRIVILEGED_TARGET_STATUSES } from '../state-machine/transitions';

/**
 * TransitionRoleGuard — applied on PATCH /:id/status.
 * Only COMPANY or ADMIN may transition into INTERVIEWING or CONTRACTED.
 * At this point request.user is already populated by JwtStrategy.
 */
@Injectable()
export class TransitionRoleGuard implements CanActivate {
  private readonly logger = new Logger(TransitionRoleGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }

    const targetStatus: ApplicationStatus = request.body?.status;

    if (!targetStatus || !PRIVILEGED_TARGET_STATUSES.includes(targetStatus)) {
      return true; // not a privileged transition — pass through
    }

    const allowed: UserRole[] = [UserRole.COMPANY, UserRole.ADMIN];
    if (!allowed.includes(user.role as UserRole)) {
      this.logger.warn(`Blocked: ${user.email} (${user.role}) tried to set status=${targetStatus}`);
      throw new ForbiddenException(
        `Only COMPANY or ADMIN can transition to '${targetStatus}'. Your role: ${user.role}.`,
      );
    }

    return true;
  }
}
