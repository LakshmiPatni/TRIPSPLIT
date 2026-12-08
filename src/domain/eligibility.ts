import type { TripMember } from './types';

export type ExclusionReason =
  | 'not_a_member'
  | 'joined_after_expense'
  | 'left_before_expense';

export interface ParticipantResolution {
  eligibleIds: string[];
  excluded: { userId: string; reason: ExclusionReason }[];
}

export interface ResolveInput {
  expenseAt: Date;
  participantIds: readonly string[];
  members: readonly TripMember[];
  /** Admin-approved exceptions to the join/leave window. */
  overrideUserIds?: readonly string[];
}

/**
 * Checks whether a member was active on the expense date.
 * Rules:
 *  - Before joinedAt: not eligible (late joiner).
 *  - At or after leftAt: not eligible (early leaver).
 * Returns null if the member is eligible.
 */
export function eligibilityAt(member: TripMember, at: Date): ExclusionReason | null {
  const time = at.getTime();
  if (time < member.joinedAt.getTime()) {
    return 'joined_after_expense';
  }
  if (member.leftAt !== null && time >= member.leftAt.getTime()) {
    return 'left_before_expense';
  }
  return null;
}

/**
 * Filters an expense's participants down to those who should actually be charged.
 * Admin overrides let a listed user be charged regardless of their window.
 * The function does not check roles. The server must verify the caller is an admin
 * before passing overrideUserIds.
 */
export function resolveParticipants(input: ResolveInput): ParticipantResolution {
  const memberById = new Map(input.members.map((m) => [m.userId, m] as const));
  const overrides = new Set(input.overrideUserIds ?? []);

  const eligibleIds: string[] = [];
  const excluded: ParticipantResolution['excluded'] = [];

  for (const userId of input.participantIds) {
    const member = memberById.get(userId);
    if (!member) {
      excluded.push({ userId, reason: 'not_a_member' });
      continue;
    }
    const reason = eligibilityAt(member, input.expenseAt);
    if (reason === null || overrides.has(userId)) {
      eligibleIds.push(userId);
    } else {
      excluded.push({ userId, reason });
    }
  }
  return { eligibleIds, excluded };
}
