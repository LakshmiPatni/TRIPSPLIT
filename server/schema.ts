import type {
  Expense,
  ExpenseCategory,
  MemberRole,
  Minor,
  SplitMode,
  Stop,
  TravelMode,
  Trip,
  TripMember,
  TripStatus,
} from '../src/domain/types';

export interface SuggestionItemRow {
  kind: 'food' | 'place' | 'travel_tip';
  title: string;
  detail: string;
}

export type MemberActivityStatus = 'invited' | 'active' | 'left';
export type AuthProvider = 'email' | 'google' | 'guest' | 'demo';

export const TRAVEL_PREFERENCES = [
  'adventure',
  'nature',
  'historical',
  'shopping',
  'food',
  'nightlife',
  'relaxation',
  'budget_friendly',
] as const;

export type TravelPreference = (typeof TRAVEL_PREFERENCES)[number];

export const TRAVEL_PREFERENCE_LABELS: Record<TravelPreference, string> = {
  adventure: 'Adventure',
  nature: 'Nature',
  historical: 'Historical places',
  shopping: 'Shopping',
  food: 'Food',
  nightlife: 'Nightlife',
  relaxation: 'Relaxation',
  budget_friendly: 'Budget-friendly',
};

export function parseTravelPreferences(raw: unknown): TravelPreference[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<string>(TRAVEL_PREFERENCES);
  const seen = new Set<TravelPreference>();
  for (const item of raw) {
    if (typeof item === 'string' && valid.has(item)) {
      seen.add(item as TravelPreference);
    }
  }
  return [...seen];
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string | null;
  avatar_url?: string | null;
  upi_id?: string | null;
  preferred_currency?: string;
  auth_provider?: AuthProvider;
  is_demo: boolean;
  is_guest?: boolean;
  created_at: string;
}

export interface SessionRow {
  id: string;
  user_id: string;
  expires_at: string;
  created_at: string;
}

export interface TripRow {
  id: string;
  name: string;
  origin: string;
  destination: string;
  start_date: string;
  end_date: string;
  base_currency: string;
  status: TripStatus;
  invite_token_hash: string;
  join_code?: string;
  join_code_hash?: string;
  cover_image_url?: string | null;
  estimated_budget_minor?: Minor | null;
  require_admin_approval?: boolean;
  version?: number;
  created_by: string | null;
  created_at: string;
}

export interface TripMemberRow {
  id: string;
  trip_id: string;
  user_id: string;
  display_name: string;
  email?: string;
  avatar_url?: string | null;
  upi_id?: string | null;
  role: MemberRole;
  status?: MemberActivityStatus;
  is_guest?: boolean;
  invited_email?: string | null;
  guest_claim_code?: string | null;
  joined_at: string;
  left_at: string | null;
  is_active: boolean;
  preferences?: TravelPreference[];
}

export function resolveMemberStatus(row: Pick<TripMemberRow, 'status' | 'is_active' | 'left_at'>): MemberActivityStatus {
  if (row.status === 'invited' || row.status === 'active' || row.status === 'left') {
    return row.status;
  }
  return !row.is_active || row.left_at !== null ? 'left' : 'active';
}

export interface StopRow {
  id: string;
  trip_id: string;
  position: number;
  name: string;
  latitude: number | null;
  longitude: number | null;
  planned_arrival: string | null;
  planned_departure: string | null;
  stay_minutes: number;
  notes: string;
  leg_mode_to_next: TravelMode | null;
  proposed_by_user_id?: string | null;
  proposed_by_name?: string | null;
  edited_by_user_id?: string | null;
  edited_by_name?: string | null;
  updated_at?: string | null;
  votes?: string[];
}

export interface RouteSegmentRow {
  id: string;
  trip_id: string;
  from_stop_id: string;
  to_stop_id: string;
  position: number;
  travel_mode: TravelMode;
  distance_km: number | null;
  travel_minutes: number | null;
  estimated_cost_minor: Minor | null;
  is_custom_cost?: boolean;
  notes?: string;
}

export interface ItineraryVersionRow {
  id: string;
  trip_id: string;
  version_number: number;
  label: string;
  created_by_user_id: string;
  created_by_name: string;
  created_at: string;
  stops_snapshot: StopRow[];
  segments_snapshot: RouteSegmentRow[];
}

export type ShareConfirmationStatus = 'unpaid' | 'marked_paid' | 'confirmed_received';

export interface ExpenseShareConfirmation {
  debtorUserId: string;
  recipientUserId: string;
  amountMinor: Minor;
  status: ShareConfirmationStatus;
  markedPaidAt: string | null;
  confirmedAt: string | null;
  note?: string | null;
}

export interface ExpenseRow {
  id: string;
  trip_id: string;
  title: string;
  amount_minor: Minor;
  category: ExpenseCategory;
  incurred_at: string;
  paid_by: string;
  contributions?: Record<string, Minor> | null;
  split_type: SplitMode;
  participant_ids: string[];
  exact_shares: Record<string, Minor> | null;
  admin_override_membership: boolean;
  override_user_ids: string[];
  description?: string | null;
  receipt_url?: string | null;
  stop_id?: string | null;
  is_recurring_or_fixed?: boolean;
  share_confirmations?: Record<string, ExpenseShareConfirmation> | null;
  version?: number;
  created_by: string;
  created_at: string;
  updated_at?: string | null;
}

export interface ExpenseAuditRow {
  id: string;
  trip_id: string;
  expense_id: string;
  action: 'created' | 'edited' | 'deleted' | 'share_marked_paid' | 'share_confirmed_received';
  actor_user_id: string;
  actor_name: string;
  summary: string;
  created_at: string;
}

export interface TripNotificationRow {
  id: string;
  trip_id: string;
  kind: 'expense' | 'payment' | 'itinerary' | 'membership' | 'approval' | 'budget' | 'reminder';
  title: string;
  body: string;
  actor_user_id: string;
  actor_name: string;
  target_user_id?: string | null;
  read_by: string[];
  created_at: string;
}

export interface SettlementPaymentRow {
  id: string;
  trip_id: string;
  from_user_id: string;
  to_user_id: string;
  amount_minor: Minor;
  status: 'marked_paid' | 'confirmed_received' | 'rejected';
  note?: string | null;
  marked_paid_at: string;
  confirmed_at?: string | null;
  created_at: string;
}

export interface PendingApprovalRow {
  id: string;
  trip_id: string;
  kind: 'expense_edit' | 'expense_delete' | 'stop_delete';
  target_id: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  requested_by_user_id: string;
  requested_by_name: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  resolved_at?: string | null;
  resolved_by_name?: string | null;
}

export interface ExpenseSplitRow {
  id: string;
  expense_id: string;
  trip_id: string;
  user_id: string;
  share_minor: Minor;
  is_override: boolean;
}

export interface StopSuggestionRow {
  id: string;
  trip_id: string;
  stop_id: string | null;
  stop_name: string;
  source: 'ai' | 'curated';
  notice: string | null;
  items: SuggestionItemRow[];
  created_at: string;
}

export interface MemberLocationRow {
  id: string;
  trip_id: string;
  user_id: string;
  latitude: number;
  longitude: number;
  status_note: string;
  eta_minutes: number | null;
  target_stop_id: string | null;
  updated_at: string;
}

export interface TripMemoryRow {
  id: string;
  trip_id: string;
  stop_id: string | null;
  stop_name: string;
  author_user_id: string;
  author_name: string;
  caption: string;
  image_url: string | null;
  reactions: Record<string, string[]>;
  created_at: string;
}

export interface TripMessageRow {
  id: string;
  trip_id: string;
  sender_user_id: string;
  sender_name: string;
  body: string;
  kind: 'chat' | 'system';
  created_at: string;
}

export interface TripPollOption {
  id: string;
  label: string;
  subtitle: string;
  imageUrl: string;
  voterIds: string[];
}

export interface TripPoll {
  id: string;
  question: string;
  category: 'Restaurant' | 'Hotel' | 'Activity';
  options: TripPollOption[];
  createdByUserId: string;
  createdAt: string;
}

export interface TripChecklistItem {
  id: string;
  text: string;
  assignee: string;
  done: boolean;
}

export interface TripAnnouncement {
  id: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface TripCollabState {
  polls: TripPoll[];
  checklist: TripChecklistItem[];
  announcements: TripAnnouncement[];
}

export interface RelationalTables {
  users: UserRow[];
  sessions: SessionRow[];
  trips: TripRow[];
  trip_members: TripMemberRow[];
  stops: StopRow[];
  route_segments: RouteSegmentRow[];
  itinerary_versions: ItineraryVersionRow[];
  expenses: ExpenseRow[];
  expense_splits: ExpenseSplitRow[];
  expense_audit_logs: ExpenseAuditRow[];
  trip_notifications: TripNotificationRow[];
  pending_approvals: PendingApprovalRow[];
  settlement_payments: SettlementPaymentRow[];
  stop_suggestions: StopSuggestionRow[];
  member_locations: MemberLocationRow[];
  trip_memories: TripMemoryRow[];
  trip_messages: TripMessageRow[];
  trip_collab?: Record<string, TripCollabState>;
}

export interface TripBundle {
  trip: TripRow;
  members: TripMemberRow[];
  stops: StopRow[];
  segments: RouteSegmentRow[];
  itineraryVersions: ItineraryVersionRow[];
  expenses: ExpenseRow[];
  expenseSplits: ExpenseSplitRow[];
  expenseAuditLogs: ExpenseAuditRow[];
  notifications: TripNotificationRow[];
  pendingApprovals: PendingApprovalRow[];
  settlementPayments: SettlementPaymentRow[];
  stopSuggestions: StopSuggestionRow[];
  memberLocations: MemberLocationRow[];
  memories: TripMemoryRow[];
  messages: TripMessageRow[];
  collab?: TripCollabState;
}

export function rowToDomainTrip(row: TripRow): Trip {
  return {
    id: row.id,
    name: row.name,
    origin: row.origin,
    destination: row.destination,
    startDate: row.start_date,
    endDate: row.end_date,
    baseCurrency: row.base_currency,
    status: row.status,
    inviteTokenHash: row.invite_token_hash,
    createdAt: new Date(row.created_at),
  };
}

export function rowToDomainMember(row: TripMemberRow): TripMember {
  return {
    id: row.id,
    tripId: row.trip_id,
    userId: row.user_id,
    displayName: row.display_name,
    role: row.role,
    joinedAt: new Date(row.joined_at),
    leftAt: row.left_at ? new Date(row.left_at) : null,
  };
}

export function rowToDomainStop(row: StopRow): Stop {
  return {
    id: row.id,
    tripId: row.trip_id,
    position: row.position,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    plannedArrival: row.planned_arrival ? new Date(row.planned_arrival) : null,
    plannedDeparture: row.planned_departure ? new Date(row.planned_departure) : null,
    stayMinutes: row.stay_minutes,
    notes: row.notes,
    travelModeToNext: row.leg_mode_to_next,
  };
}

export function domainStopToRow(stop: Stop): StopRow {
  return {
    id: stop.id,
    trip_id: stop.tripId,
    position: stop.position,
    name: stop.name,
    latitude: stop.latitude,
    longitude: stop.longitude,
    planned_arrival: stop.plannedArrival ? stop.plannedArrival.toISOString() : null,
    planned_departure: stop.plannedDeparture ? stop.plannedDeparture.toISOString() : null,
    stay_minutes: stop.stayMinutes,
    notes: stop.notes,
    leg_mode_to_next: stop.travelModeToNext,
  };
}

export function rowToDomainExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    tripId: row.trip_id,
    title: row.title,
    amountMinor: row.amount_minor,
    category: row.category,
    occurredAt: new Date(row.incurred_at),
    paidBy: row.paid_by,
    splitMode: row.split_type,
    participantIds: row.participant_ids,
    exactShares: row.exact_shares ?? undefined,
    overrideUserIds: row.override_user_ids,
    createdBy: row.created_by,
  };
}
