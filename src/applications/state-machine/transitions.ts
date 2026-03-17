import { ApplicationStatus } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';

/**
 * Defines all valid status transitions in the job application state machine.
 *
 * Flow:
 *   APPLIED ──► INTERVIEWING ──► CONTRACTED ──► COMPLETED
 *     │               │                │
 *     └───────────────┴────────────────┴──► CLOSED (terminal)
 */
export const VALID_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  [ApplicationStatus.APPLIED]: [ApplicationStatus.INTERVIEWING, ApplicationStatus.CLOSED],
  [ApplicationStatus.INTERVIEWING]: [ApplicationStatus.CONTRACTED, ApplicationStatus.CLOSED],
  [ApplicationStatus.CONTRACTED]: [ApplicationStatus.COMPLETED, ApplicationStatus.CLOSED],
  [ApplicationStatus.COMPLETED]: [], // terminal state
  [ApplicationStatus.CLOSED]: [], // terminal state
};

/**
 * Statuses that require elevated roles (COMPANY or ADMIN) to transition into.
 */
export const PRIVILEGED_TARGET_STATUSES: ApplicationStatus[] = [
  ApplicationStatus.INTERVIEWING,
  ApplicationStatus.CONTRACTED,
];

/**
 * Validates whether a status transition is permitted.
 * Throws a BadRequestException with a descriptive message if invalid.
 */
export function assertValidTransition(current: ApplicationStatus, next: ApplicationStatus): void {
  const allowed = VALID_TRANSITIONS[current];

  if (!allowed || allowed.length === 0) {
    throw new BadRequestException(
      `Application is in terminal state '${current}' and cannot be transitioned further.`,
    );
  }

  if (!allowed.includes(next)) {
    throw new BadRequestException(
      `Invalid status transition: '${current}' → '${next}'. ` +
        `Allowed transitions from '${current}': [${allowed.join(', ')}].`,
    );
  }
}

/**
 * Returns all reachable statuses from a given status.
 */
export function getAvailableTransitions(current: ApplicationStatus): ApplicationStatus[] {
  return VALID_TRANSITIONS[current] ?? [];
}
