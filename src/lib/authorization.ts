import type { Trip, TripMember } from '../domain/types';

export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message = 'You do not have permission to do this') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class TripClosedError extends Error {
  readonly status = 409;
  constructor() {
    super('This trip is closed and can no longer be changed');
    this.name = 'TripClosedError';
  }
}

/**
 * Returns the caller's membership, or throws.
 * Non-members must not learn whether a trip exists. In an HTTP handler, return 404 for them.
 * Only active members (leftAt === null) count as members here.
 */
export function requireActiveMember(members: readonly TripMember[], userId: string): TripMember {
  const member = members.find((m) => m.userId === userId && m.leftAt === null);
  if (!member) {
    throw new ForbiddenError('Only active trip members can access this trip');
  }
  return member;
}

/** Admin-only actions: closing trips, marking members left, overriding late-joiner rules. */
export function requireAdmin(members: readonly TripMember[], userId: string): TripMember {
  const member = requireActiveMember(members, userId);
  if (member.role !== 'admin') {
    throw new ForbiddenError('Only a trip admin can perform this action');
  }
  return member;
}

/** Blocks edits to a closed trip. */
export function requireOpenTrip(trip: Pick<Trip, 'status'>): void {
  if (trip.status !== 'open') {
    throw new TripClosedError();
  }
}
