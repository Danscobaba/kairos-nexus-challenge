import { BadRequestException } from '@nestjs/common';
import { ApplicationStatus } from '@prisma/client';
import {
  assertValidTransition,
  getAvailableTransitions,
  VALID_TRANSITIONS,
  PRIVILEGED_TARGET_STATUSES,
} from './state-machine/transitions';

describe('State Machine — transitions.ts', () => {
  // ─── assertValidTransition ─────────────────────────────────────────────────

  describe('assertValidTransition()', () => {
    describe('Valid transitions', () => {
      const validCases: [ApplicationStatus, ApplicationStatus][] = [
        [ApplicationStatus.APPLIED, ApplicationStatus.INTERVIEWING],
        [ApplicationStatus.APPLIED, ApplicationStatus.CLOSED],
        [ApplicationStatus.INTERVIEWING, ApplicationStatus.CONTRACTED],
        [ApplicationStatus.INTERVIEWING, ApplicationStatus.CLOSED],
        [ApplicationStatus.CONTRACTED, ApplicationStatus.COMPLETED],
        [ApplicationStatus.CONTRACTED, ApplicationStatus.CLOSED],
      ];

      test.each(validCases)('%s → %s should not throw', (from, to) => {
        expect(() => assertValidTransition(from, to)).not.toThrow();
      });
    });

    describe('Invalid transitions', () => {
      it('should throw when transitioning from APPLIED directly to CONTRACTED', () => {
        expect(() =>
          assertValidTransition(ApplicationStatus.APPLIED, ApplicationStatus.CONTRACTED),
        ).toThrow(BadRequestException);
      });

      it('should throw when transitioning from APPLIED directly to COMPLETED', () => {
        expect(() =>
          assertValidTransition(ApplicationStatus.APPLIED, ApplicationStatus.COMPLETED),
        ).toThrow(BadRequestException);
      });

      it('should throw when transitioning from INTERVIEWING directly to COMPLETED', () => {
        expect(() =>
          assertValidTransition(ApplicationStatus.INTERVIEWING, ApplicationStatus.COMPLETED),
        ).toThrow(BadRequestException);
      });

      it('should throw when transitioning from INTERVIEWING back to APPLIED', () => {
        expect(() =>
          assertValidTransition(ApplicationStatus.INTERVIEWING, ApplicationStatus.APPLIED),
        ).toThrow(BadRequestException);
      });

      it('should throw on backwards transition from CONTRACTED to APPLIED', () => {
        expect(() =>
          assertValidTransition(ApplicationStatus.CONTRACTED, ApplicationStatus.APPLIED),
        ).toThrow(BadRequestException);
      });
    });

    describe('Terminal states', () => {
      it('should throw when attempting to transition from COMPLETED', () => {
        expect(() =>
          assertValidTransition(ApplicationStatus.COMPLETED, ApplicationStatus.CLOSED),
        ).toThrow(BadRequestException);
      });

      it('should throw when attempting to transition from CLOSED', () => {
        expect(() =>
          assertValidTransition(ApplicationStatus.CLOSED, ApplicationStatus.APPLIED),
        ).toThrow(BadRequestException);
      });

      it('should include "terminal state" in the error message', () => {
        try {
          assertValidTransition(ApplicationStatus.COMPLETED, ApplicationStatus.APPLIED);
        } catch (e) {
          expect(e.message).toContain('terminal state');
        }
      });
    });

    describe('Error message quality', () => {
      it('should name the current and target status in the error message', () => {
        try {
          assertValidTransition(ApplicationStatus.APPLIED, ApplicationStatus.COMPLETED);
        } catch (e) {
          expect(e.message).toContain('APPLIED');
          expect(e.message).toContain('COMPLETED');
        }
      });
    });
  });

  // ─── getAvailableTransitions ───────────────────────────────────────────────

  describe('getAvailableTransitions()', () => {
    it('returns [INTERVIEWING, CLOSED] for APPLIED', () => {
      const result = getAvailableTransitions(ApplicationStatus.APPLIED);
      expect(result).toEqual(
        expect.arrayContaining([ApplicationStatus.INTERVIEWING, ApplicationStatus.CLOSED]),
      );
      expect(result).toHaveLength(2);
    });

    it('returns [CONTRACTED, CLOSED] for INTERVIEWING', () => {
      const result = getAvailableTransitions(ApplicationStatus.INTERVIEWING);
      expect(result).toEqual(
        expect.arrayContaining([ApplicationStatus.CONTRACTED, ApplicationStatus.CLOSED]),
      );
    });

    it('returns [COMPLETED, CLOSED] for CONTRACTED', () => {
      const result = getAvailableTransitions(ApplicationStatus.CONTRACTED);
      expect(result).toEqual(
        expect.arrayContaining([ApplicationStatus.COMPLETED, ApplicationStatus.CLOSED]),
      );
    });

    it('returns empty array for COMPLETED (terminal)', () => {
      expect(getAvailableTransitions(ApplicationStatus.COMPLETED)).toHaveLength(0);
    });

    it('returns empty array for CLOSED (terminal)', () => {
      expect(getAvailableTransitions(ApplicationStatus.CLOSED)).toHaveLength(0);
    });
  });

  // ─── Constants ────────────────────────────────────────────────────────────

  describe('VALID_TRANSITIONS map', () => {
    it('covers all ApplicationStatus values', () => {
      const allStatuses = Object.values(ApplicationStatus);
      allStatuses.forEach((status) => {
        expect(VALID_TRANSITIONS).toHaveProperty(status);
      });
    });
  });

  describe('PRIVILEGED_TARGET_STATUSES', () => {
    it('includes INTERVIEWING and CONTRACTED', () => {
      expect(PRIVILEGED_TARGET_STATUSES).toContain(ApplicationStatus.INTERVIEWING);
      expect(PRIVILEGED_TARGET_STATUSES).toContain(ApplicationStatus.CONTRACTED);
    });

    it('does not include APPLIED, COMPLETED, or CLOSED', () => {
      expect(PRIVILEGED_TARGET_STATUSES).not.toContain(ApplicationStatus.APPLIED);
      expect(PRIVILEGED_TARGET_STATUSES).not.toContain(ApplicationStatus.COMPLETED);
      expect(PRIVILEGED_TARGET_STATUSES).not.toContain(ApplicationStatus.CLOSED);
    });
  });
});
