/**
 * Money is ALWAYS an integer count of minor units (paise for INR, cents for USD).
 * Never use floating-point numbers for currency amounts.
 */
export type Minor = number;

export const ROLES = ['admin', 'member'] as const;
export type MemberRole = (typeof ROLES)[number];

export const TRIP_STATUSES = ['open', 'closed'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

export const TRAVEL_MODES = [
  'car/cab',
  'bus',
  'train',
  'flight',
  'bike/two-wheeler',
  'walking',
] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export const EXPENSE_CATEGORIES = [
  'stay',
  'food',
  'transport',
  'activities',
  'shopping',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const SPLIT_MODES = ['equal', 'exact', 'fixed_upfront'] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

export interface Trip {
  id: string;
  name: string;
  origin: string;
  destination: string;
  /** ISO date, YYYY-MM-DD */
  startDate: string;
  /** ISO date, YYYY-MM-DD */
  endDate: string;
  /** ISO 4217 code, e.g. "INR" */
  baseCurrency: string;
  status: TripStatus;
  /** SHA-256 hash of the invite token. The raw token is shown once and never stored. */
  inviteTokenHash: string;
  createdAt: Date;
}

export interface TripMember {
  id: string;
  tripId: string;
  /** Reference to the auth user. All money logic keys on userId. */
  userId: string;
  displayName: string;
  role: MemberRole;
  joinedAt: Date;
  /** null means the member is still active. */
  leftAt: Date | null;
}

export interface Stop {
  id: string;
  tripId: string;
  /** Zero-based order along the route. */
  position: number;
  name: string;
  latitude: number | null;
  longitude: number | null;
  plannedArrival: Date | null;
  plannedDeparture: Date | null;
  stayMinutes: number;
  notes: string;
  /** Travel mode for the leg from this stop to the next. null for the last stop. */
  travelModeToNext: TravelMode | null;
}

export interface Expense {
  id: string;
  tripId: string;
  title: string;
  amountMinor: Minor;
  category: ExpenseCategory;
  /** When the expense happened. Used for eligibility checks. */
  occurredAt: Date;
  /** userId of the single person who paid. */
  paidBy: string;
  splitMode: SplitMode;
  /** userIds the expense is split among, before eligibility filtering. */
  participantIds: string[];
  /** Required when splitMode === 'exact'. Keys must match participantIds exactly. */
  exactShares?: Record<string, Minor>;
  /** Admin-approved exceptions: these users are charged even outside their join/leave window. */
  overrideUserIds: string[];
  createdBy: string;
}
