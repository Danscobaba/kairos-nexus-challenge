import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ApplicationStatus, UserRole } from '@prisma/client';
import { TransitionRoleGuard } from './guards/transition-role.guard';

const createMockContext = (user: any, body: any): ExecutionContext =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ user, body }),
    }),
    getHandler: jest.fn(),
    getClass: jest.fn(),
  }) as any;

describe('TransitionRoleGuard', () => {
  let guard: TransitionRoleGuard;

  beforeEach(() => {
    guard = new TransitionRoleGuard();
  });

  describe('transitioning to INTERVIEWING', () => {
    it('allows COMPANY role', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.COMPANY },
        { status: ApplicationStatus.INTERVIEWING },
      );
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('allows ADMIN role', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.ADMIN },
        { status: ApplicationStatus.INTERVIEWING },
      );
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('blocks APPLICANT role', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.APPLICANT },
        { status: ApplicationStatus.INTERVIEWING },
      );
      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });
  });

  describe('transitioning to CONTRACTED', () => {
    it('allows COMPANY role', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.COMPANY },
        { status: ApplicationStatus.CONTRACTED },
      );
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('allows ADMIN role', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.ADMIN },
        { status: ApplicationStatus.CONTRACTED },
      );
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('blocks APPLICANT role with ForbiddenException', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.APPLICANT },
        { status: ApplicationStatus.CONTRACTED },
      );
      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });

    it('includes target status in the error message', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.APPLICANT },
        { status: ApplicationStatus.CONTRACTED },
      );
      try {
        guard.canActivate(ctx);
      } catch (e) {
        expect(e.message).toContain('CONTRACTED');
      }
    });
  });

  describe('transitioning to non-privileged statuses', () => {
    it('allows any role to transition to COMPLETED', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.APPLICANT },
        { status: ApplicationStatus.COMPLETED },
      );
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('allows any role to transition to CLOSED', () => {
      const ctx = createMockContext(
        { id: 'u1', role: UserRole.APPLICANT },
        { status: ApplicationStatus.CLOSED },
      );
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('allows any role when no status provided in body', () => {
      const ctx = createMockContext({ id: 'u1', role: UserRole.APPLICANT }, {});
      expect(guard.canActivate(ctx)).toBe(true);
    });
  });

  describe('unauthenticated requests', () => {
    it('throws UnauthorizedException when user is missing and target is privileged', () => {
      const ctx = createMockContext(null, { status: ApplicationStatus.INTERVIEWING });
      expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException when user is undefined and target is CONTRACTED', () => {
      const ctx = createMockContext(undefined, { status: ApplicationStatus.CONTRACTED });
      expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
    });

    it('still rejects requests with no user, even for a non-privileged status', () => {
      const ctx = createMockContext(null, { status: ApplicationStatus.COMPLETED });
      expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
    });
  });
});
